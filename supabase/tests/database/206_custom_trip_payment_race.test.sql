-- Spec 0033 AC-15: two payments for two offers of one request, confirmed at the same moment. The second waits
-- for the first, then is refunded: one request never ends in two confirmed bookings. And a traveler
-- who cancels the request while the payment confirms waits too, then has nothing left to cancel.
--
-- Like 199: fixtures are committed through dblink in `session_replication_role = replica` and removed at the
-- start and the end; the main session only watches.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(8);

create temporary table race_connection as
  select format('dbname=postgres user=postgres password=postgres host=%s port=%s',
    coalesce(host(inet_server_addr()), '127.0.0.1'), inet_server_port()) as dsn;
select extensions.dblink_connect('setup', (select dsn from race_connection));
select extensions.dblink_connect('holder', (select dsn from race_connection));
select extensions.dblink_connect('racer', (select dsn from race_connection));

create temporary table race_sql (name text primary key, body text);
insert into race_sql values
  ('cleanup', $$
    begin;
    set local session_replication_role = replica;
    delete from public.audit_log where entity_id in (
      select 'c0000000-0000-4000-8000-000000ace206'
      union all select id::text from public.trips where agency_id = 'a0000000-0000-4000-8000-000000ace206'
      union all select id::text from public.bookings where agency_id = 'a0000000-0000-4000-8000-000000ace206'
      union all select p.id::text from public.payments p join public.bookings b on b.id = p.booking_id where b.agency_id = 'a0000000-0000-4000-8000-000000ace206'
      union all select r.id::text from public.refunds r join public.bookings b on b.id = r.booking_id where b.agency_id = 'a0000000-0000-4000-8000-000000ace206'
      union all select s.id::text from public.settlements s where s.agency_id = 'a0000000-0000-4000-8000-000000ace206'
      union all select d.id::text from public.departures d join public.trips t on t.id = d.trip_id where t.agency_id = 'a0000000-0000-4000-8000-000000ace206');
    delete from public.settlements where agency_id = 'a0000000-0000-4000-8000-000000ace206';
    delete from public.refunds where booking_id in (select id from public.bookings where agency_id = 'a0000000-0000-4000-8000-000000ace206');
    delete from public.payments where booking_id in (select id from public.bookings where agency_id = 'a0000000-0000-4000-8000-000000ace206');
    delete from public.payment_events where event_id like 'race206-%';
    delete from public.bookings where agency_id = 'a0000000-0000-4000-8000-000000ace206';
    delete from public.departures where trip_id in (select id from public.trips where agency_id = 'a0000000-0000-4000-8000-000000ace206');
    delete from public.trips where agency_id = 'a0000000-0000-4000-8000-000000ace206';
    delete from public.custom_offers where request_id = 'c0000000-0000-4000-8000-000000ace206';
    delete from public.custom_request_agencies where request_id = 'c0000000-0000-4000-8000-000000ace206';
    delete from public.custom_requests where id = 'c0000000-0000-4000-8000-000000ace206';
    delete from public.agencies where id = 'a0000000-0000-4000-8000-000000ace206';
    delete from auth.users where id = '00000000-0000-4000-8000-000000ace206';
    commit;
  $$),
  ('fixtures', $$
    begin;
    set local session_replication_role = replica;
    insert into public.agencies (id, slug, name) values ('a0000000-0000-4000-8000-000000ace206', 'pay-race', 'Pay Race');
    insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at) values
      ('00000000-0000-4000-8000-000000ace206', 'pay.race@test.local', 'authenticated', 'authenticated',
       '{"account":"tourist","tourist_email":"pay.race@test.local"}', now());
    insert into public.custom_requests (id, user_id, trip_date, flexible, city, nights, group_type, adults, child_ages, activities, own_activities, locale, closes_at)
      values ('c0000000-0000-4000-8000-000000ace206', '00000000-0000-4000-8000-000000ace206', current_date + 30, false, 'cairo', 1, 'solo', 1,
        '{}', array['snorkel'], '{}', 'en', now() + interval '5 days');
    insert into public.trips (id, agency_id, destination_id, slug, title, status, standard, answers, page, group_max, group_min, group_price_piasters,
        custom_request_id, custom_offer_id, custom_offer_version, summary, duration_hours, itinerary, pickup_area)
      select ('b0000000-0000-4000-8000-00000ace206' || n)::uuid, 'a0000000-0000-4000-8000-000000ace206', (select id from public.destinations order by slug limit 1),
        'race206-' || n, 'Race ' || n, 'private', true, '{}', '{"en": {}, "ar": {}}', 1, 1, 100000, 'c0000000-0000-4000-8000-000000ace206', gen_random_uuid(), 1,
        'Race', 5, '[{"title": "A"}]', 'Hotel' from generate_series(1, 2) n;
    insert into public.departures (id, trip_id, departs_at, allocated_seats, status)
      select ('d0000000-0000-4000-8000-00000ace206' || n)::uuid, ('b0000000-0000-4000-8000-00000ace206' || n)::uuid, now() + interval '30 days', 1, 'scheduled' from generate_series(1, 2) n;
    insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children, group_price_piasters, total_piasters, currency,
        commission_bps, departs_at, mandatory_fees, free_cancellation_hours, hold_expires_at, locale, client_hash, lead_email, lead_phone, lead_nationality)
      select ('e0000000-0000-4000-8000-00000ace206' || n)::uuid, 'BK-RACE6' || n, ('b0000000-0000-4000-8000-00000ace206' || n)::uuid, ('d0000000-0000-4000-8000-00000ace206' || n)::uuid,
        'a0000000-0000-4000-8000-000000ace206', 'PAYMENT_PENDING', 1, 0, 100000, 100000, 'EGP', 1000, now() + interval '30 days', '[]', 24,
        now() + interval '10 minutes', 'en', repeat('b', 64), 'pay.race@test.local', '+201001234567', 'EG' from generate_series(1, 2) n;
    insert into public.payments (booking_id, provider, provider_session_id, checkout_url, status, amount_piasters)
      select ('e0000000-0000-4000-8000-00000ace206' || n)::uuid, 'fake', 'race206-' || n, 'https://pay.example/race', 'PENDING', 100000 from generate_series(1, 2) n;
    commit;
  $$);

select extensions.dblink_exec('setup', (select body from race_sql where name = 'cleanup'));
select extensions.dblink_exec('setup', (select body from race_sql where name = 'fixtures'));

create function pg_temp.pay(n integer) returns text language sql as $$
  select format('select outcome, reason /* race-pay */ from api.apply_payment_result(''fake'', ''race206-%s'', null, true, null, 100000, ''EGP'', ''race206-pi-%s'', ''race206-ev-%s'', ''paid'', false)', n, n, n)
$$;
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

select extensions.dblink_exec('holder', 'begin');
select results_eq($$ select * from extensions.dblink('holder', (select pg_temp.pay(1))) as t(outcome text, reason text) $$,
  $$ values ('confirmed', null::text) $$, 'the first payment confirms its booking');
select extensions.dblink_send_query('racer', pg_temp.pay(2));
select is(pg_temp.waits_on_lock('race-pay'), true, 'the second, for another offer, waits');
select extensions.dblink_connect('ender', (select dsn from race_connection));
select * from extensions.dblink('ender', $$ select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000ace206","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', false) $$) as t(v text);
select extensions.dblink_send_query('ender', $$ select api.cancel_my_custom_request('c0000000-0000-4000-8000-000000ace206') /* race-close */ $$);
select is(pg_temp.waits_on_lock('race-close'), true, 'cancelling the request waits for the payment too');
select extensions.dblink_exec('holder', 'commit');
select results_eq($$ select * from extensions.dblink_get_result('racer') as t(outcome text, reason text) $$,
  $$ values ('refund_needed', 'departure_unavailable') $$, 'then its money goes back');
create function pg_temp.ender_error() returns text language plpgsql as $$
begin
  perform * from extensions.dblink_get_result('ender', false) as t(result text);
  return extensions.dblink_error_message('ender');
end;
$$;
select matches(pg_temp.ender_error(), 'not_found', 'and there is no open request left to cancel');
select results_eq($$ select * from extensions.dblink('setup', 'select status, count(*)::int from public.bookings where agency_id = ''a0000000-0000-4000-8000-000000ace206'' group by 1 order by 1') as t(s text, n int) $$,
  $$ values ('ADMIN_CANCELLED', 1), ('CONFIRMED', 1) $$, 'one booking is confirmed');
select results_eq($$ select * from extensions.dblink('setup', 'select status, booking_id from public.custom_requests where id = ''c0000000-0000-4000-8000-000000ace206''') as t(s text, b uuid) $$,
  $$ values ('BOOKED', 'e0000000-0000-4000-8000-00000ace2061'::uuid) $$, 'the request is booked with it');
select results_eq($$ select * from extensions.dblink('setup', 'select amount_piasters from public.refunds where booking_id = ''e0000000-0000-4000-8000-00000ace2062''') as t(n int) $$,
  $$ values (100000) $$, 'and the other is refunded in full');

select extensions.dblink_disconnect('holder');
select extensions.dblink_disconnect('racer');
select extensions.dblink_disconnect('ender');
select extensions.dblink_exec('setup', (select body from race_sql where name = 'cleanup'));
select extensions.dblink_disconnect('setup');
select * from finish();
rollback;
