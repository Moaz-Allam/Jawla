-- Spec 0007 AC-13, rule 1: an agency's seat decrease (api.agency_set_departure_seats, run in a real
-- agency session) races a checkout hold and a late payment confirmation, each in both orders. Seats
-- never drop below confirmed + held: one side waits on the departure lock, then is refused, or the
-- late payment is not confirmed.
--
-- Like 041 and 051: fixtures are committed through dblink in `session_replication_role = replica`
-- and removed at the start and the end; the main session only watches.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(18);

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
      select id::text from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace07'
      union all
      select p.id::text from public.payments p join public.bookings b on b.id = p.booking_id
        where b.trip_id = 'c0000000-0000-4000-8000-0000000ace07'
      union all
      select r.id::text from public.refunds r join public.bookings b on b.id = r.booking_id
        where b.trip_id = 'c0000000-0000-4000-8000-0000000ace07'
      union all
      select id::text from public.departures where trip_id = 'c0000000-0000-4000-8000-0000000ace07'
    );
    delete from public.payment_events where event_id like 'evt_seatrace_%';
    delete from public.refunds where booking_id in (
      select id from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace07');
    delete from public.payments where booking_id in (
      select id from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace07');
    delete from public.booking_travelers where booking_id in (
      select id from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace07');
    delete from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace07';
    delete from public.departures where trip_id = 'c0000000-0000-4000-8000-0000000ace07';
    delete from public.trips where id = 'c0000000-0000-4000-8000-0000000ace07';
    delete from public.staff_members where user_id = '00000000-0000-4000-8000-00000000ace7';
    delete from auth.users where id = '00000000-0000-4000-8000-00000000ace7';
    delete from public.agencies where id = 'a0000000-0000-4000-8000-0000000ace07';
    commit;
  $$),
  ('fixtures', $$
    begin;
    set local session_replication_role = replica;
    insert into public.agencies (id, slug, name) values ('a0000000-0000-4000-8000-0000000ace07', 'seat-race-agency', 'Seat Race Agency');
    insert into auth.users (id, email, aud, role)
      values ('00000000-0000-4000-8000-00000000ace7', 'seat.race@test.local', 'authenticated', 'authenticated');
    insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password)
      values ('00000000-0000-4000-8000-00000000ace7', 'agency', 'a0000000-0000-4000-8000-0000000ace07',
              'seat.race@test.local', 'Seat Race', false);
    insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
      price_per_person_piasters, duration_hours, pickup_area, status, first_published_at, published_at)
      select 'c0000000-0000-4000-8000-0000000ace07', 'a0000000-0000-4000-8000-0000000ace07', d.id, 'seat-race-trip',
        'Seat race trip', 'Summary', 'Description', 100000, 4, 'Dahab', 'published', now(), now()
      from public.destinations d where d.slug = 'dahab';
    -- 71: a hold races a cut; 72: a cut races a hold; 73 and 74: a late payment (hold ended) on 2 seats;
    -- 75: a payment confirms a hold that is still live.
    insert into public.departures (id, trip_id, departs_at, allocated_seats) values
      ('f0000000-0000-4000-8000-000000ace071', 'c0000000-0000-4000-8000-0000000ace07', now() + interval '5 days', 5),
      ('f0000000-0000-4000-8000-000000ace072', 'c0000000-0000-4000-8000-0000000ace07', now() + interval '6 days', 5),
      ('f0000000-0000-4000-8000-000000ace073', 'c0000000-0000-4000-8000-0000000ace07', now() + interval '7 days', 2),
      ('f0000000-0000-4000-8000-000000ace074', 'c0000000-0000-4000-8000-0000000ace07', now() + interval '8 days', 2),
      ('f0000000-0000-4000-8000-000000ace075', 'c0000000-0000-4000-8000-0000000ace07', now() + interval '9 days', 2);
    insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children,
      adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
      free_cancellation_hours, hold_expires_at, hold_extended, locale, lead_email, lead_phone, lead_nationality)
      select v.id::uuid, v.ref, d.trip_id, d.id, 'a0000000-0000-4000-8000-0000000ace07', 'PAYMENT_PENDING', 2, 0,
        100000, 100000, 200000, 0, d.departs_at, 24, now() + v.hold, true, 'en',
        'race@example.com', '+201001234567', 'EG'
      from (values
        ('b0000000-0000-4000-8000-000000ace073', 'BK-SEAT73', 'f0000000-0000-4000-8000-000000ace073', interval '-1 minute'),
        ('b0000000-0000-4000-8000-000000ace074', 'BK-SEAT74', 'f0000000-0000-4000-8000-000000ace074', interval '-1 minute'),
        ('b0000000-0000-4000-8000-000000ace075', 'BK-SEAT75', 'f0000000-0000-4000-8000-000000ace075', interval '10 minutes')
      ) as v(id, ref, dep, hold)
      join public.departures d on d.id = v.dep::uuid;
    insert into public.booking_travelers (booking_id, position, full_name, type)
      select b.id, n, 'Racer ' || n, 'adult'
      from public.bookings b cross join generate_series(1, 2) n
      where b.trip_id = 'c0000000-0000-4000-8000-0000000ace07';
    insert into public.payments (booking_id, provider, provider_session_id, checkout_url, status, amount_piasters)
      select b.id, 'fake', 'cs_seatrace_' || right(b.reference, 2), 'https://pay.example/race', 'PENDING', 200000
      from public.bookings b where b.trip_id = 'c0000000-0000-4000-8000-0000000ace07';
    commit;
  $$);

select extensions.dblink_exec('setup', (select body from race_sql where name = 'cleanup'));
select extensions.dblink_exec('setup', (select body from race_sql where name = 'fixtures'));

-- True once a session running a query with this marker waits on a lock (up to 5 s).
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

-- The racer's error message, else its first column; drains the connection.
create function pg_temp.racer_result() returns text language plpgsql as $$
declare
  result text;
  message text;
begin
  select r into result from extensions.dblink_get_result('racer', false) as t(r text);
  message := extensions.dblink_error_message('racer');
  perform * from extensions.dblink_get_result('racer', false) as t(r text);
  return coalesce(nullif(message, 'OK'), result);
end;
$$;

create function pg_temp.seats(p_departure uuid) returns text language sql as $$
  select n from extensions.dblink('setup', format(
    $q$ select c.allocated || '/' || c.confirmed || '/' || c.held from private.departure_seat_counts(%L) c $q$, p_departure
  )) as t(n text)
$$;

-- The agency session's settings (role and claims), for a whole connection or one transaction.
create temporary table agency_session (sql text);
insert into agency_session values (
  $$ set role authenticated;
     set request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000ace7","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}' $$
);

-- ---------------------------------------------------------------- a cut waits for a hold, then is refused
select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', 'set local role service_role');
select * from extensions.dblink('holder', $$
  select h.booking_reference from api.checkout_create_hold('f0000000-0000-4000-8000-000000ace071', 3, 0, repeat('7', 64),
    'en', 10, 24, 10, 2, 0, 24) h
$$) as t(reference text);
select extensions.dblink_exec('racer', (select sql from agency_session));
select extensions.dblink_send_query('racer', $$
  select s.allocated::text /* seat-cut-vs-hold */ from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000ace071', 2) s
$$);
select is(pg_temp.waits_on_lock('seat-cut-vs-hold'), true, 'the agency''s cut waits while the hold is being made');
select extensions.dblink_exec('holder', 'commit');
select matches(pg_temp.racer_result(), 'allocation_below_floor', 'then sees the held seats and is refused');
select is(pg_temp.seats('f0000000-0000-4000-8000-000000ace071'), '5/0/3', 'the allocation stays above confirmed + held');

-- ---------------------------------------------------------------- a hold waits for a cut, then is refused
select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', $$
  set local role authenticated;
  set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000ace7","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}'
$$);
select * from extensions.dblink('holder', $$
  select s.allocated from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000ace072', 1) s
$$) as t(allocated int);
select extensions.dblink_exec('racer', $$ reset role; reset request.jwt.claims; set role service_role $$);
select extensions.dblink_send_query('racer', $$
  select h.booking_reference /* hold-vs-seat-cut */ from api.checkout_create_hold('f0000000-0000-4000-8000-000000ace072', 2, 0,
    repeat('8', 64), 'en', 10, 24, 10, 2, 0, 24) h
$$);
select is(pg_temp.waits_on_lock('hold-vs-seat-cut'), true, 'the hold waits while the agency lowers the seats');
select extensions.dblink_exec('holder', 'commit');
select matches(pg_temp.racer_result(), 'seats_unavailable', 'then sees the lowered allocation and is refused');
select is(pg_temp.seats('f0000000-0000-4000-8000-000000ace072'), '1/0/0', 'no hold beyond the lowered allocation');

-- ---------------------------------------------------------------- a cut waits for a late confirmation
select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', 'set local role service_role');
select * from extensions.dblink('holder', $$
  select r.outcome from api.apply_payment_result('fake', 'cs_seatrace_73', null, true, null, 200000, 'EGP', 'pi_seatrace_73',
    'evt_seatrace_73', 'checkout.session.completed', false) r
$$) as t(outcome text);
select extensions.dblink_exec('racer', 'reset role');
select extensions.dblink_exec('racer', (select sql from agency_session));
select extensions.dblink_send_query('racer', $$
  select s.allocated::text /* seat-cut-vs-late */ from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000ace073', 1) s
$$);
select is(pg_temp.waits_on_lock('seat-cut-vs-late'), true, 'the agency''s cut waits for the late confirmation');
select extensions.dblink_exec('holder', 'commit');
select matches(pg_temp.racer_result(), 'allocation_below_floor', 'then sees the confirmed seats and is refused');
select is(pg_temp.seats('f0000000-0000-4000-8000-000000ace073'), '2/2/0', 'the late payer keeps both seats; nothing oversold');

-- ---------------------------------------------------------------- a late confirmation waits for a cut
-- The ended hold counts as nothing, so the agency may cut to 0; the late payment then finds no seat.
select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', $$
  set local role authenticated;
  set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000ace7","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}'
$$);
select * from extensions.dblink('holder', $$
  select s.allocated from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000ace074', 0) s
$$) as t(allocated int);
select extensions.dblink_exec('racer', $$ reset role; reset request.jwt.claims; set role service_role $$);
select extensions.dblink_send_query('racer', $$
  select r.outcome /* late-vs-seat-cut */ from api.apply_payment_result('fake', 'cs_seatrace_74', null, true, null, 200000, 'EGP',
    'pi_seatrace_74', 'evt_seatrace_74', 'checkout.session.completed', false) r
$$);
select is(pg_temp.waits_on_lock('late-vs-seat-cut'), true, 'the late confirmation waits for the agency''s cut');
select extensions.dblink_exec('holder', 'commit');
select is(pg_temp.racer_result(), 'refund_needed', 'then finds no seat and needs a refund');
select is(pg_temp.seats('f0000000-0000-4000-8000-000000ace074'), '0/0/0', 'nothing is oversold: no confirmed seat beyond the allocation');
select is(
  (select s from extensions.dblink('setup',
     $$ select status from public.bookings where id = 'b0000000-0000-4000-8000-000000ace074' $$) as t(s text)),
  'ADMIN_CANCELLED',
  'the booking is cancelled by the system, never confirmed'
);
select is(
  (select s from extensions.dblink('setup',
     $$ select reason from public.refunds where booking_id = 'b0000000-0000-4000-8000-000000ace074' $$) as t(s text)),
  'seats_unavailable',
  'and the payment goes back to the tourist as seats_unavailable'
);

-- ---------------------------------------------------------------- a cut waits for a live hold's payment
select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', 'set local role service_role');
select * from extensions.dblink('holder', $$
  select r.outcome from api.apply_payment_result('fake', 'cs_seatrace_75', null, true, null, 200000, 'EGP', 'pi_seatrace_75',
    'evt_seatrace_75', 'checkout.session.completed', false) r
$$) as t(outcome text);
select extensions.dblink_exec('racer', 'reset role');
select extensions.dblink_exec('racer', (select sql from agency_session));
select extensions.dblink_send_query('racer', $$
  select s.allocated::text /* seat-cut-vs-live-pay */ from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000ace075', 1) s
$$);
select is(pg_temp.waits_on_lock('seat-cut-vs-live-pay'), true, 'the agency''s cut waits while a live hold is being paid');
select extensions.dblink_exec('holder', 'commit');
select matches(pg_temp.racer_result(), 'allocation_below_floor', 'then sees the confirmed seats and is refused');
select is(pg_temp.seats('f0000000-0000-4000-8000-000000ace075'), '2/2/0', 'the payer keeps both seats; nothing oversold');

select extensions.dblink_exec('racer', 'reset role');
select extensions.dblink_exec('setup', (select body from race_sql where name = 'cleanup'));
select is(
  (select n from extensions.dblink('setup',
     $$ select count(*)::int from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace07' $$) as t(n int)),
  0,
  'the fixtures are removed'
);
select extensions.dblink_disconnect('racer');
select extensions.dblink_disconnect('holder');
select extensions.dblink_disconnect('setup');

select * from finish();
rollback;
