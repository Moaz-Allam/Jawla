-- Spec 0003 AC-5: two uploads racing for a trip's last photo slot (fifteenth) leave exactly 15 photos. The
-- media guard locks the trip row before counting, so the second upload waits for the first and then
-- sees the limit.
--
-- A race needs rows other sessions can see, so this file commits its fixtures through dblink and
-- removes them at the end (and at the start, after a crashed run). Fixture writes and cleanup run in
-- `session_replication_role = replica`, which skips triggers, so they leave no audit entries. The
-- main session never touches these tables itself, so it holds no locks the other sessions wait on.
-- Its own file, like 013: the second sessions must not wait on locks this transaction holds.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(5);

-- Loopback connections are trusted (no password), which dblink refuses for non superusers, so
-- connect back over the address this session came in on, where a password is required.
create temporary table race_connection as
  select format(
    'dbname=postgres user=postgres password=postgres host=%s port=%s',
    coalesce(host(inet_server_addr()), '127.0.0.1'), inet_server_port()
  ) as dsn;
select extensions.dblink_connect('setup', (select dsn from race_connection));
select extensions.dblink_connect('holder', (select dsn from race_connection));
select extensions.dblink_connect('racer', (select dsn from race_connection));

create temporary table race_sql (name text primary key, body text);
insert into race_sql values
  ('cleanup', $$
    begin;
    set local session_replication_role = replica;
    delete from storage.objects where bucket_id = 'media' and name like 'trips/c0000000-0000-4000-8000-0000000ace01/%';
    delete from public.trip_media where trip_id = 'c0000000-0000-4000-8000-0000000ace01';
    delete from public.trips where id = 'c0000000-0000-4000-8000-0000000ace01';
    delete from public.agencies where id = 'a0000000-0000-4000-8000-0000000ace01';
    commit;
  $$),
  ('fixtures', $$
    begin;
    set local session_replication_role = replica;
    insert into public.agencies (id, slug, name) values ('a0000000-0000-4000-8000-0000000ace01', 'race-agency', 'Race Agency');
    insert into public.trips (id, agency_id, destination_id, slug, title)
      select 'c0000000-0000-4000-8000-0000000ace01', 'a0000000-0000-4000-8000-0000000ace01', d.id, 'race-trip', 'Race trip'
      from public.destinations d where d.slug = 'dahab';
    insert into storage.objects (bucket_id, name, metadata)
      select 'media', format('trips/c0000000-0000-4000-8000-0000000ace01/e0000000-0000-4000-8000-%s.jpg', lpad(n::text, 12, '0')),
        '{"mimetype": "image/jpeg", "size": 1000}'
      from generate_series(1, 16) n;
    insert into public.trip_media (trip_id, kind, storage_path, width, height, position, byte_size)
      select 'c0000000-0000-4000-8000-0000000ace01', 'photo',
        format('trips/c0000000-0000-4000-8000-0000000ace01/e0000000-0000-4000-8000-%s.jpg', lpad(n::text, 12, '0')), 800, 600, n - 1, 1000
      from generate_series(1, 14) n;
    commit;
  $$);

select extensions.dblink_exec('setup', (select body from race_sql where name = 'cleanup'));
select extensions.dblink_exec('setup', (select body from race_sql where name = 'fixtures'));

select is(
  (select n from extensions.dblink('setup',
     $$ select count(*)::int from public.trip_media where trip_id = 'c0000000-0000-4000-8000-0000000ace01' $$) as t(n int)),
  14,
  'the trip starts with 14 photos'
);

-- First upload: holds the trip row lock, as the guard does, and adds the fifteenth photo.
select extensions.dblink_exec('holder', 'begin');
select * from extensions.dblink('holder',
  $$ select 1 from public.trips where id = 'c0000000-0000-4000-8000-0000000ace01' for update $$) as t(locked int);
select extensions.dblink_exec('holder', $$
  set local session_replication_role = replica;
  insert into public.trip_media (trip_id, kind, storage_path, width, height, position, byte_size)
  values ('c0000000-0000-4000-8000-0000000ace01', 'photo',
          'trips/c0000000-0000-4000-8000-0000000ace01/e0000000-0000-4000-8000-000000000015.jpg', 800, 600, 14, 1000);
  set local session_replication_role = origin;
$$);

-- Second upload, through the real guard, at the same time.
select extensions.dblink_send_query('racer', $$
  insert into public.trip_media (trip_id, kind, storage_path, width, height)
  values ('c0000000-0000-4000-8000-0000000ace01', 'photo',
          'trips/c0000000-0000-4000-8000-0000000ace01/e0000000-0000-4000-8000-000000000016.jpg', 800, 600)
$$);
-- Wait (up to 5 s) until the second upload is blocked on a lock, rather than a fixed sleep.
create temporary table race_wait (blocked boolean);
do $$
declare
  tries int := 0;
  waiting boolean := false;
begin
  while tries < 50 and not waiting loop
    perform pg_sleep(0.1);
    select exists (
      select 1 from pg_stat_activity
      where wait_event_type = 'Lock' and pid <> pg_backend_pid()
        and query like '%e0000000-0000-4000-8000-000000000016.jpg%'
    ) into waiting;
    tries := tries + 1;
  end loop;
  insert into race_wait values (waiting);
end
$$;
select is((select blocked from race_wait), true, 'the second upload waits on the trip lock while the first holds it');

select extensions.dblink_exec('holder', 'commit');
select is_empty(
  $$ select * from extensions.dblink_get_result('racer', false) as t(status text) $$,
  'the second upload fails once the first commits'
);
select matches(
  extensions.dblink_error_message('racer'),
  'media_limit',
  'it is refused with media_limit'
);
-- Drain the finished query so the connection can be closed.
select * from extensions.dblink_get_result('racer', false) as t(status text);

select is(
  (select n from extensions.dblink('setup',
     $$ select count(*)::int from public.trip_media where trip_id = 'c0000000-0000-4000-8000-0000000ace01' and kind = 'photo' $$) as t(n int)),
  15,
  'exactly 15 photos remain'
);

select extensions.dblink_exec('setup', (select body from race_sql where name = 'cleanup'));
select extensions.dblink_disconnect('racer');
select extensions.dblink_disconnect('holder');
select extensions.dblink_disconnect('setup');

select * from finish();
rollback;
