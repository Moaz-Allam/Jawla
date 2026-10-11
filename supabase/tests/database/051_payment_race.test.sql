-- Spec 0004 AC-22 to AC-25, rule 1: payment results racing each other across sessions. A webhook and
-- a lookup applying the same payment at once confirm it once; the same event delivered twice at once
-- is applied once; a cancel that fails the payment while XPay took the money still ends confirmed
-- (money never stranded); a late confirmation and a seat reduction serialize on the departure, so
-- seats never drop below what is confirmed; a pay start (the one hold extension) waits for the
-- departure lock, so it serializes with new holds (G1 review). Every path locks booking -> payment ->
-- departure.
--
-- Like 041: fixtures are committed through dblink in `session_replication_role = replica` (no guards,
-- no audit residue) and removed at the start and the end; the main session only watches.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(14);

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
    delete from public.audit_log where entity_id in (
      select id::text from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace05'
      union all
      select p.id::text from public.payments p join public.bookings b on b.id = p.booking_id
        where b.trip_id = 'c0000000-0000-4000-8000-0000000ace05'
      union all
      select r.id::text from public.refunds r join public.bookings b on b.id = r.booking_id
        where b.trip_id = 'c0000000-0000-4000-8000-0000000ace05'
      union all
      select id::text from public.departures where trip_id = 'c0000000-0000-4000-8000-0000000ace05'
    );
    delete from public.payment_events where event_id like 'evt_race_%';
    delete from public.refunds where booking_id in (
      select id from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace05');
    delete from public.payments where booking_id in (
      select id from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace05');
    delete from public.booking_travelers where booking_id in (
      select id from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace05');
    delete from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace05';
    delete from public.departures where trip_id = 'c0000000-0000-4000-8000-0000000ace05';
    delete from public.trips where id = 'c0000000-0000-4000-8000-0000000ace05';
    delete from public.agencies where id = 'a0000000-0000-4000-8000-0000000ace05';
    commit;
  $$),
  ('fixtures', $$
    begin;
    set local session_replication_role = replica;
    insert into public.agencies (id, slug, name) values ('a0000000-0000-4000-8000-0000000ace05', 'pay-race-agency', 'Pay Race Agency');
    insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
      price_per_person_piasters, duration_hours, pickup_area, status, first_published_at, published_at)
      select 'c0000000-0000-4000-8000-0000000ace05', 'a0000000-0000-4000-8000-0000000ace05', d.id, 'pay-race-trip',
        'Pay race trip', 'Summary', 'Description', 100000, 4, 'Dahab', 'published', now(), now()
      from public.destinations d where d.slug = 'dahab';
    insert into public.departures (id, trip_id, departs_at, allocated_seats) values
      ('f0000000-0000-4000-8000-000000ace051', 'c0000000-0000-4000-8000-0000000ace05', now() + interval '5 days', 10),
      ('f0000000-0000-4000-8000-000000ace052', 'c0000000-0000-4000-8000-0000000ace05', now() + interval '6 days', 2);
    -- Four bookings with an open payment: 1 and 2 race a webhook against a lookup and itself, 3 a
    -- cancel against a payment, 4 (hold already ended) a late confirmation against a seat reduction.
    insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children,
      adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
      free_cancellation_hours, hold_expires_at, hold_extended, locale, lead_email, lead_phone, lead_nationality)
      select v.id::uuid, v.ref, d.trip_id, d.id, 'a0000000-0000-4000-8000-0000000ace05', 'PAYMENT_PENDING', 2, 0,
        100000, 100000, 200000, 0, d.departs_at, 24, now() + v.hold, true, 'en', 'race@example.com', '+201001234567', 'EG'
      from (values
        ('b0000000-0000-4000-8000-000000ace051', 'BK-PAYR01', 'f0000000-0000-4000-8000-000000ace051', interval '10 minutes'),
        ('b0000000-0000-4000-8000-000000ace052', 'BK-PAYR02', 'f0000000-0000-4000-8000-000000ace051', interval '10 minutes'),
        ('b0000000-0000-4000-8000-000000ace053', 'BK-PAYR03', 'f0000000-0000-4000-8000-000000ace051', interval '10 minutes'),
        ('b0000000-0000-4000-8000-000000ace054', 'BK-PAYR04', 'f0000000-0000-4000-8000-000000ace052', interval '-1 minute'),
        ('b0000000-0000-4000-8000-000000ace055', 'BK-PAYR05', 'f0000000-0000-4000-8000-000000ace051', interval '10 minutes')
      ) as v(id, ref, dep, hold)
      join public.departures d on d.id = v.dep::uuid;
    insert into public.booking_travelers (booking_id, position, full_name, type)
      select b.id, n, 'Racer ' || n, 'adult'
      from public.bookings b cross join generate_series(1, 2) n
      where b.trip_id = 'c0000000-0000-4000-8000-0000000ace05';
    insert into public.payments (booking_id, provider, provider_session_id, checkout_url, status, amount_piasters)
      select b.id, 'fake', 'cs_race_' || right(b.reference, 1), 'https://pay.example/race', 'PENDING', 200000
      from public.bookings b where b.trip_id = 'c0000000-0000-4000-8000-0000000ace05' and b.reference <> 'BK-PAYR05';
    -- 5 is a plain hold with details and no payment yet: its pay start races a lock on the departure.
    update public.bookings set status = 'CHECKOUT_HOLD', hold_extended = false where reference = 'BK-PAYR05';
    commit;
  $$);

select extensions.dblink_exec('setup', (select body from race_sql where name = 'cleanup'));
select extensions.dblink_exec('setup', (select body from race_sql where name = 'fixtures'));

-- True once a session running a query with this marker waits on a lock (up to 5 s), never a fixed sleep.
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

-- The racer's single text result, or its error message; drains the connection.
create function pg_temp.racer_result() returns text language plpgsql as $$
declare
  value text;
  message text;
begin
  select t.result into value from extensions.dblink_get_result('racer', false) as t(result text);
  message := extensions.dblink_error_message('racer');
  perform * from extensions.dblink_get_result('racer', false) as t(result text);
  return coalesce(nullif(message, 'OK'), value);
end;
$$;

create function pg_temp.count_audit(p_action text, p_reference text) returns integer language sql as $$
  select n from extensions.dblink('setup', format($q$
    select count(*)::int from public.audit_log a
    where a.action = %L and (
      a.entity_id = (select id::text from public.bookings where reference = %L)
      or a.entity_id in (select p.id::text from public.payments p join public.bookings b on b.id = p.booking_id where b.reference = %L)
    ) $q$, p_action, p_reference, p_reference)) as t(n int)
$$;

select extensions.dblink_exec('racer', 'set role service_role');

-- ---------------------------------------------------------------- webhook versus lookup (AC-22, AC-27)
select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', 'set local role service_role');
select * from extensions.dblink('holder', $$
  select r.outcome from api.apply_payment_result('fake', 'cs_race_1', null, true, null, 200000, 'EGP', 'pi_race_1',
    'evt_race_1', 'checkout.session.completed', false) r
$$) as t(outcome text);
select extensions.dblink_send_query('racer', $$
  select r.outcome /* race-lookup */ from api.apply_payment_result('fake', 'cs_race_1', null, true, null, 200000, 'EGP',
    'pi_race_1', null, null, null) r
$$);
select is(pg_temp.waits_on_lock('race-lookup'), true, 'the lookup waits for the webhook on the booking lock');
select extensions.dblink_exec('holder', 'commit');
select is(pg_temp.racer_result(), 'noop', 'then finds the payment already applied');
select is(pg_temp.count_audit('booking.confirmed', 'BK-PAYR01'), 1, 'the booking is confirmed exactly once');
select is(pg_temp.count_audit('payment.paid', 'BK-PAYR01'), 1, 'and the payment paid exactly once');

-- ---------------------------------------------------------------- one event delivered twice at once (AC-22)
select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', 'set local role service_role');
select * from extensions.dblink('holder', $$
  select r.outcome from api.apply_payment_result('fake', 'cs_race_2', null, true, null, 200000, 'EGP', 'pi_race_2',
    'evt_race_2', 'checkout.session.completed', false) r
$$) as t(outcome text);
select extensions.dblink_send_query('racer', $$
  select r.outcome /* race-replay */ from api.apply_payment_result('fake', 'cs_race_2', null, true, null, 200000, 'EGP',
    'pi_race_2', 'evt_race_2', 'checkout.session.completed', false) r
$$);
select is(pg_temp.waits_on_lock('race-replay'), true, 'the second delivery waits on the first one''s event row');
select extensions.dblink_exec('holder', 'commit');
select is(pg_temp.racer_result(), 'noop', 'then is a duplicate');
select is(
  (select n from extensions.dblink('setup', $$ select count(*)::int from public.payment_events where event_id = 'evt_race_2' $$) as t(n int)),
  1,
  'the event is recorded once'
);

-- ---------------------------------------------------------------- cancel versus payment (AC-16, AC-24)
select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', 'set local role service_role');
select * from extensions.dblink('holder', $$
  select r.outcome from api.apply_payment_result('fake', 'cs_race_3', null, false, 'cancelled', null, null, null,
    null, null, null) r
$$) as t(outcome text);
select extensions.dblink_send_query('racer', $$
  select r.outcome /* race-paid-after-cancel */ from api.apply_payment_result('fake', 'cs_race_3', null, true, null, 200000,
    'EGP', 'pi_race_3', 'evt_race_3', 'checkout.session.completed', false) r
$$);
select is(pg_temp.waits_on_lock('race-paid-after-cancel'), true, 'the payment waits while the cancel fails it');
select extensions.dblink_exec('holder', 'commit');
select is(pg_temp.racer_result(), 'confirmed', 'XPay took the money, so the booking is confirmed anyway (never stranded)');

-- ---------------------------------------------------------------- pay start versus a new hold (rule 1, G1 review)
select extensions.dblink_exec('holder', 'begin');
select * from extensions.dblink('holder', $$
  select id::text from public.departures where id = 'f0000000-0000-4000-8000-000000ace051' for update
$$) as t(id text);
select extensions.dblink_send_query('racer', $$
  select s.payment_id::text /* race-start-lock */ from api.checkout_start_payment(
    'b0000000-0000-4000-8000-000000ace055', 'fake', 3, 10, 3) s
$$);
select is(pg_temp.waits_on_lock('race-start-lock'), true, 'extending a hold waits for the departure lock, like a new hold');
select extensions.dblink_exec('holder', 'commit');
select matches(pg_temp.racer_result(), '^[0-9a-f-]{36}$', 'then starts the payment once the departure is free');

-- ---------------------------------------------------------------- late confirmation versus seat reduction (rule 1)
select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', 'set local role service_role');
select * from extensions.dblink('holder', $$
  select r.outcome from api.apply_payment_result('fake', 'cs_race_4', null, true, null, 200000, 'EGP', 'pi_race_4',
    'evt_race_4', 'checkout.session.completed', false) r
$$) as t(outcome text);
select extensions.dblink_exec('racer', 'reset role');
select extensions.dblink_send_query('racer', $$
  update public.departures /* race-reduce-after-late */ set allocated_seats = 1
  where id = 'f0000000-0000-4000-8000-000000ace052' returning allocated_seats::text
$$);
select is(pg_temp.waits_on_lock('race-reduce-after-late'), true, 'the seat reduction waits for the late confirmation');
select extensions.dblink_exec('holder', 'commit');
select matches(pg_temp.racer_result(), 'allocation_below_floor', 'then sees the confirmed seats and is refused');
select is(
  (select n from extensions.dblink('setup', $$
     select c.confirmed from private.departure_seat_counts('f0000000-0000-4000-8000-000000ace052') c $$) as t(n int)),
  2,
  'the late payer keeps both seats and nothing is oversold'
);

select extensions.dblink_exec('setup', (select body from race_sql where name = 'cleanup'));
select extensions.dblink_disconnect('racer');
select extensions.dblink_disconnect('holder');
select extensions.dblink_disconnect('setup');

select * from finish();
rollback;
