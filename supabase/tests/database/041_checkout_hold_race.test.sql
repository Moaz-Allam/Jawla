-- Spec 0004 AC-3, AC-12, AC-13, rule 1 (brief test 2): races between sessions. Two buyers for the last
-- seat: exactly one hold. A seat reduction racing a hold (both ways): seats never drop below what is
-- held. Two tabs from one address racing past the active holds limit: the advisory lock makes the
-- second wait, then refuses it.
--
-- Like 023: fixtures are committed through dblink in `session_replication_role = replica` (no guards,
-- no audit residue) and removed at the start and the end; the main session only watches.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(15);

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
    delete from public.audit_log where entity_type = 'departure' and entity_id like 'f0000000-0000-4000-8000-000000ace0%';
    delete from public.booking_travelers where booking_id in (
      select id from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace02');
    delete from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace02';
    delete from public.departures where trip_id = 'c0000000-0000-4000-8000-0000000ace02';
    delete from public.trips where id = 'c0000000-0000-4000-8000-0000000ace02';
    delete from public.agencies where id = 'a0000000-0000-4000-8000-0000000ace02';
    commit;
  $$),
  ('fixtures', $$
    begin;
    set local session_replication_role = replica;
    insert into public.agencies (id, slug, name) values ('a0000000-0000-4000-8000-0000000ace02', 'hold-race-agency', 'Hold Race Agency');
    insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
      price_per_person_piasters, duration_hours, pickup_area, status, first_published_at, published_at)
      select 'c0000000-0000-4000-8000-0000000ace02', 'a0000000-0000-4000-8000-0000000ace02', d.id, 'hold-race-trip',
        'Hold race trip', 'Summary', 'Description', 100000, 4, 'Dahab', 'published', now(), now()
      from public.destinations d where d.slug = 'dahab';
    insert into public.departures (id, trip_id, departs_at, allocated_seats) values
      ('f0000000-0000-4000-8000-000000ace001', 'c0000000-0000-4000-8000-0000000ace02', now() + interval '5 days', 1),
      ('f0000000-0000-4000-8000-000000ace002', 'c0000000-0000-4000-8000-0000000ace02', now() + interval '6 days', 5),
      ('f0000000-0000-4000-8000-000000ace003', 'c0000000-0000-4000-8000-0000000ace02', now() + interval '7 days', 10),
      ('f0000000-0000-4000-8000-000000ace004', 'c0000000-0000-4000-8000-0000000ace02', now() + interval '8 days', 10);
    -- The address that races itself already holds one seat.
    insert into public.bookings (reference, trip_id, departure_id, agency_id, status, adults, children,
      adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
      free_cancellation_hours, hold_expires_at, locale, client_hash)
      select 'BK-RACE01', d.trip_id, d.id, 'a0000000-0000-4000-8000-0000000ace02', 'CHECKOUT_HOLD', 1, 0,
        100000, 100000, 100000, 0, d.departs_at, 24, now() + interval '10 minutes', 'en', repeat('5', 64)
      from public.departures d where d.id = 'f0000000-0000-4000-8000-000000ace003';
    commit;
  $$);

select extensions.dblink_exec('setup', (select body from race_sql where name = 'cleanup'));
select extensions.dblink_exec('setup', (select body from race_sql where name = 'fixtures'));

-- True once a session running a query with this marker waits on a lock (up to 5 s), never a fixed sleep.
-- pg_stat_activity is cached for the whole transaction, so each look clears that cache first.
create function pg_temp.waits_on_lock(p_marker text, p_event text default null) returns boolean language plpgsql as $$
declare
  tries int := 0;
  waiting boolean := false;
begin
  while tries < 50 and not waiting loop
    perform pg_sleep(0.1);
    perform pg_stat_clear_snapshot();
    select exists (
      select 1 from pg_stat_activity
      where wait_event_type = 'Lock' and (p_event is null or wait_event = p_event)
        and pid <> pg_backend_pid() and query like '%' || p_marker || '%'
    ) into waiting;
    tries := tries + 1;
  end loop;
  return waiting;
end;
$$;

-- The error of the racer's finished query (null when it succeeded); drains the connection.
create function pg_temp.racer_error() returns text language plpgsql as $$
declare
  message text;
begin
  perform * from extensions.dblink_get_result('racer', false) as t(result text);
  message := extensions.dblink_error_message('racer');
  perform * from extensions.dblink_get_result('racer', false) as t(result text);
  return nullif(message, 'OK');
end;
$$;

select extensions.dblink_exec('racer', 'set role service_role');

-- ---------------------------------------------------------------- the last seat (brief test 2)
select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', 'set local role service_role');
select * from extensions.dblink('holder', $$
  select h.booking_reference from api.checkout_create_hold('f0000000-0000-4000-8000-000000ace001', 1, 0, repeat('1', 64),
    'en', 10, 24, 10, 2, 0, 24) h
$$) as t(reference text);
select extensions.dblink_send_query('racer', $$
  select h.booking_reference /* race-last-seat */ from api.checkout_create_hold('f0000000-0000-4000-8000-000000ace001', 1, 0,
    repeat('2', 64), 'en', 10, 24, 10, 2, 0, 24) h
$$);
select is(pg_temp.waits_on_lock('race-last-seat'), true, 'the second buyer waits on the departure lock');
select extensions.dblink_exec('holder', 'commit');
select matches(pg_temp.racer_error(), 'seats_unavailable', 'the second buyer is refused once the first commits');
select is(
  (select n from extensions.dblink('setup',
     $$ select count(*)::int from public.bookings where departure_id = 'f0000000-0000-4000-8000-000000ace001' $$) as t(n int)),
  1,
  'exactly one hold exists for the last seat'
);
select is(
  (select n from extensions.dblink('setup',
     $$ select available from private.departure_seat_counts('f0000000-0000-4000-8000-000000ace001') $$) as t(n int)),
  0,
  'and nothing is oversold'
);

-- ---------------------------------------------------------------- a seat reduction waits for a hold (AC-3)
select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', 'set local role service_role');
select * from extensions.dblink('holder', $$
  select h.booking_reference from api.checkout_create_hold('f0000000-0000-4000-8000-000000ace002', 3, 0, repeat('3', 64),
    'en', 10, 24, 10, 2, 0, 24) h
$$) as t(reference text);
select extensions.dblink_exec('racer', 'reset role');
select extensions.dblink_send_query('racer', $$
  update public.departures /* race-reduce */ set allocated_seats = 2 where id = 'f0000000-0000-4000-8000-000000ace002'
$$);
select is(pg_temp.waits_on_lock('race-reduce'), true, 'the seat reduction waits while the hold is being made');
select extensions.dblink_exec('holder', 'commit');
select matches(pg_temp.racer_error(), 'allocation_below_floor', 'then sees the held seats and is refused');
select is(
  (select n from extensions.dblink('setup',
     $$ select allocated_seats from public.departures where id = 'f0000000-0000-4000-8000-000000ace002' $$) as t(n int)),
  5,
  'the allocation stays above confirmed + held'
);

-- ---------------------------------------------------------------- a hold waits for a seat reduction (AC-3)
select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', $$
  update public.departures set allocated_seats = 1 where id = 'f0000000-0000-4000-8000-000000ace004'
$$);
select extensions.dblink_exec('racer', 'set role service_role');
select extensions.dblink_send_query('racer', $$
  select h.booking_reference /* race-hold-after-reduce */ from api.checkout_create_hold('f0000000-0000-4000-8000-000000ace004', 2, 0,
    repeat('4', 64), 'en', 10, 24, 10, 2, 0, 24) h
$$);
select is(pg_temp.waits_on_lock('race-hold-after-reduce'), true, 'the hold waits while the seats are being lowered');
select extensions.dblink_exec('holder', 'commit');
select matches(pg_temp.racer_error(), 'seats_unavailable', 'then sees the new allocation and is refused');
select is(
  (select n from extensions.dblink('setup',
     $$ select count(*)::int from public.bookings where departure_id = 'f0000000-0000-4000-8000-000000ace004' $$) as t(n int)),
  0,
  'no hold was made beyond the lowered allocation'
);

-- ---------------------------------------------------------------- one address in two tabs (AC-12)
select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', 'set local role service_role');
select * from extensions.dblink('holder', $$
  select h.booking_reference from api.checkout_create_hold('f0000000-0000-4000-8000-000000ace003', 1, 0, repeat('5', 64),
    'en', 10, 24, 10, 2, 0, 24) h
$$) as t(reference text);
select extensions.dblink_send_query('racer', $$
  select h.booking_reference /* race-same-address */ from api.checkout_create_hold('f0000000-0000-4000-8000-000000ace003', 1, 0,
    repeat('5', 64), 'en', 10, 24, 10, 2, 0, 24) h
$$);
select is(
  pg_temp.waits_on_lock('race-same-address', 'advisory'),
  true,
  'the second tab waits on the address lock, not just the departure'
);
select extensions.dblink_exec('holder', 'commit');
select matches(pg_temp.racer_error(), 'too_many_holds', 'then counts the first tab''s hold and is refused');
select is(
  (select n from extensions.dblink('setup',
     $$ select count(*)::int from public.bookings where client_hash = repeat('5', 64) and hold_expires_at > now() $$) as t(n int)),
  2,
  'the address ends with exactly 2 active holds'
);

-- ---------------------------------------------------------------- holds never appear in the audit log
select is(
  (select n from extensions.dblink('setup',
     $$ select count(*)::int from public.audit_log where entity_type = 'booking'
        and entity_id in (select id::text from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace02') $$) as t(n int)),
  0,
  'committed holds wrote no audit entries'
);

select extensions.dblink_exec('racer', 'reset role');
select extensions.dblink_exec('setup', (select body from race_sql where name = 'cleanup'));
select is(
  (select n from extensions.dblink('setup',
     $$ select count(*)::int from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace02' $$) as t(n int)),
  0,
  'the fixtures are removed'
);
select extensions.dblink_disconnect('racer');
select extensions.dblink_disconnect('holder');
select extensions.dblink_disconnect('setup');

select * from finish();
rollback;
