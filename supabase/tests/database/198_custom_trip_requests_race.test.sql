-- Spec 0032 AC-5: two requests sent at the same moment from one account. The second waits for the first,
-- then is refused; exactly one is open.
--
-- Like 041: fixtures are committed through dblink in `session_replication_role = replica` and removed at
-- the start and the end; the main session only watches.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(3);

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
    delete from public.audit_log where entity_type = 'custom_request' and actor_user_id = '00000000-0000-4000-8000-000000ace198';
    delete from public.custom_request_agencies where agency_id = 'a0000000-0000-4000-8000-000000ace198';
    delete from public.custom_requests where user_id = '00000000-0000-4000-8000-000000ace198';
    delete from public.agency_destinations where agency_id = 'a0000000-0000-4000-8000-000000ace198';
    delete from auth.users where id = '00000000-0000-4000-8000-000000ace198';
    delete from public.rate_limits where key = 'custom_request:' || encode(sha256('ask.race@test.local'), 'hex');
    delete from public.agencies where id = 'a0000000-0000-4000-8000-000000ace198';
    update public.site_settings set custom_trips = 'off', custom_trips_test_agency_id = null;
    commit;
  $$),
  ('fixtures', $$
    begin;
    set local session_replication_role = replica;
    insert into public.agencies (id, slug, name) values ('a0000000-0000-4000-8000-000000ace198', 'ask-race', 'Ask Race');
    insert into public.agency_destinations (agency_id, destination_id)
      select 'a0000000-0000-4000-8000-000000ace198', id from public.destinations where slug = 'dahab';
    insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at) values
      ('00000000-0000-4000-8000-000000ace198', 'ask.race@test.local', 'authenticated', 'authenticated',
       '{"account":"tourist","tourist_email":"ask.race@test.local"}', now());
    update public.site_settings set custom_trips = 'test', custom_trips_test_agency_id = 'a0000000-0000-4000-8000-000000ace198';
    commit;
  $$),
  ('sign_in', $$
    select set_config('request.jwt.claims',
      '{"sub":"00000000-0000-4000-8000-000000ace198","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', false)
  $$),
  ('ask', $$
    select agency_count /* race-ask */ from api.create_custom_request(current_date + 30, false, 'cairo', 1, 'solo', 1,
      '{}', array['snorkel'], '{}', null, null, null, '{}', 'en')
  $$);

select extensions.dblink_exec('setup', (select body from race_sql where name = 'cleanup'));
select extensions.dblink_exec('setup', (select body from race_sql where name = 'fixtures'));
select * from extensions.dblink('holder', (select body from race_sql where name = 'sign_in')) as t(v text);
select * from extensions.dblink('racer', (select body from race_sql where name = 'sign_in')) as t(v text);
select extensions.dblink_exec('racer', 'set role authenticated');

create function pg_temp.waits_on_lock(p_marker text) returns boolean language plpgsql as $$
declare
  tries int := 0;
  waiting boolean := false;
begin
  while tries < 50 and not waiting loop
    perform pg_sleep(0.1);
    perform pg_stat_clear_snapshot();
    select exists (
      select 1 from pg_stat_activity
      where wait_event_type = 'Lock' and pid <> pg_backend_pid() and query like '%' || p_marker || '%'
    ) into waiting;
    tries := tries + 1;
  end loop;
  return waiting;
end;
$$;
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

select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', 'set local role authenticated');
select * from extensions.dblink('holder', (select body from race_sql where name = 'ask')) as t(n int);
select extensions.dblink_send_query('racer', (select body from race_sql where name = 'ask'));
select is(pg_temp.waits_on_lock('race-ask'), true, 'the second request waits for the first');
select extensions.dblink_exec('holder', 'commit');
select matches(pg_temp.racer_error(), 'request_open', 'then is refused');
select is(
  (select n from extensions.dblink('setup',
     $$ select count(*)::int from public.custom_requests where user_id = '00000000-0000-4000-8000-000000ace198' $$) as t(n int)),
  1, 'exactly one request exists'
);

select extensions.dblink_exec('racer', 'reset role');
select extensions.dblink_exec('setup', (select body from race_sql where name = 'cleanup'));
select extensions.dblink_disconnect('setup');
select extensions.dblink_disconnect('holder');
select extensions.dblink_disconnect('racer');
select * from finish();
rollback;
