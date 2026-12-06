-- Spec 0009 AC-12, rule 1, rule 8: an admin cancel racing a refund event on the same booking across
-- sessions never refunds twice and never leaves seats counted. Both paths lock booking -> payment,
-- so the second waits for the first and then sees what it did:
--   1. a dashboard refund being applied, then the cancel: the cancel finds the payment already
--      refunded and makes no second refund;
--   2. the cancel, then the dashboard refund's event: the event links to the cancel's pending refund.
--
-- Like 051: fixtures are committed through dblink in `session_replication_role = replica` (no guards,
-- no audit residue) and removed at the start and the end; the main session only watches. The admin
-- session sets the admin's JWT claims itself.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(13);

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
      select id::text from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace11'
      union all
      select p.id::text from public.payments p join public.bookings b on b.id = p.booking_id
        where b.trip_id = 'c0000000-0000-4000-8000-0000000ace11'
      union all
      select r.id::text from public.refunds r join public.bookings b on b.id = r.booking_id
        where b.trip_id = 'c0000000-0000-4000-8000-0000000ace11'
      union all
      select s.id::text from public.settlements s join public.bookings b on b.id = s.booking_id
        where b.trip_id = 'c0000000-0000-4000-8000-0000000ace11'
    );
    delete from public.payment_events where event_id like 'evt_cancel_race_%';
    delete from public.settlements where booking_id in (
      select id from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace11');
    delete from public.refunds where booking_id in (
      select id from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace11');
    delete from public.payments where booking_id in (
      select id from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace11');
    delete from public.booking_travelers where booking_id in (
      select id from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace11');
    delete from public.bookings where trip_id = 'c0000000-0000-4000-8000-0000000ace11';
    delete from public.departures where trip_id = 'c0000000-0000-4000-8000-0000000ace11';
    delete from public.trips where id = 'c0000000-0000-4000-8000-0000000ace11';
    delete from public.staff_members where user_id = '00000000-0000-4000-8000-0000000ace1a';
    delete from auth.sessions where user_id = '00000000-0000-4000-8000-0000000ace1a';
    delete from auth.users where id = '00000000-0000-4000-8000-0000000ace1a';
    delete from public.agencies where id = 'a0000000-0000-4000-8000-0000000ace11';
    commit;
  $$),
  ('fixtures', $$
    begin;
    set local session_replication_role = replica;
    insert into auth.users (id, email, aud, role)
      values ('00000000-0000-4000-8000-0000000ace1a', 'admin.cancel.race@test.local', 'authenticated', 'authenticated');
    insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password)
      values ('00000000-0000-4000-8000-0000000ace1a', 'admin', null, 'admin.cancel.race@test.local', 'Admin Race', false);
    insert into auth.sessions (id, user_id, created_at, updated_at, aal)
      values ('00000000-0000-4000-8000-0000000ace1a', '00000000-0000-4000-8000-0000000ace1a', now(), now(), 'aal2');
    insert into public.agencies (id, slug, name) values ('a0000000-0000-4000-8000-0000000ace11', 'cancel-race-agency', 'Cancel Race Agency');
    insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
      price_per_person_piasters, duration_hours, pickup_area, status, first_published_at, published_at)
      select 'c0000000-0000-4000-8000-0000000ace11', 'a0000000-0000-4000-8000-0000000ace11', d.id, 'cancel-race-trip',
        'Cancel race trip', 'Summary', 'Description', 100000, 4, 'Dahab', 'published', now(), now()
      from public.destinations d where d.slug = 'dahab';
    insert into public.departures (id, trip_id, departs_at, allocated_seats) values
      ('f0000000-0000-4000-8000-000000ace111', 'c0000000-0000-4000-8000-0000000ace11', now() + interval '5 days', 10);
    insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children,
      adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
      free_cancellation_hours, hold_expires_at, hold_extended, locale, lead_email, lead_phone, lead_nationality, confirmed_at)
      select v.id::uuid, v.ref, d.trip_id, d.id, 'a0000000-0000-4000-8000-0000000ace11', 'CONFIRMED', 2, 0,
        100000, 100000, 200000, 0, d.departs_at, 24, now() - interval '1 hour', true, 'en', 'race@example.com', '+201001234567', 'EG', now()
      from (values
        ('b0000000-0000-4000-8000-000000ace111', 'BK-CNCR01'),
        ('b0000000-0000-4000-8000-000000ace112', 'BK-CNCR02'),
        ('b0000000-0000-4000-8000-000000ace113', 'BK-CNCR03')
      ) as v(id, ref)
      cross join public.departures d where d.id = 'f0000000-0000-4000-8000-000000ace111';
    insert into public.payments (booking_id, provider, provider_session_id, checkout_url, provider_payment_id,
      status, amount_piasters, paid_amount_piasters, paid_currency, paid_at)
      select b.id, 'fake', 'cs_cancel_race_' || right(b.reference, 1), 'https://pay.example/race', 'pi_cancel_race_' || right(b.reference, 1),
        'PAID', 200000, 200000, 'EGP', now()
      from public.bookings b where b.trip_id = 'c0000000-0000-4000-8000-0000000ace11';
    -- 3 also has a second payment still open: its late paid result races the cancel.
    insert into public.payments (booking_id, provider, provider_session_id, checkout_url, status, amount_piasters)
      values ('b0000000-0000-4000-8000-000000ace113', 'fake', 'cs_cancel_race_3b', 'https://pay.example/race', 'PENDING', 200000);
    insert into public.settlements (booking_id, agency_id, gross_piasters, commission_piasters, amount_piasters, status, eligible_at)
      select b.id, b.agency_id, 200000, 0, 200000, 'NOT_ELIGIBLE', b.departs_at - interval '24 hours'
      from public.bookings b where b.trip_id = 'c0000000-0000-4000-8000-0000000ace11';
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

create function pg_temp.state(p_reference text) returns text language sql as $$
  select v from extensions.dblink('setup', format($q$
    select b.status || '/' || p.status || '/' || (select count(*) from public.refunds r where r.booking_id = b.id)
      || '/' || s.status
    from public.bookings b
    join public.payments p on p.booking_id = b.id
    join public.settlements s on s.booking_id = b.id
    where b.reference = %L $q$, p_reference)) as t(v text)
$$;

-- ---------------------------------------------------------------- 1. refund event first, then the cancel
select extensions.dblink_exec('holder', 'begin');
select * from extensions.dblink('holder', $$
  select r.outcome from api.apply_refund_result('fake', 're_cancel_race_1', 'pi_cancel_race_1', false,
    'evt_cancel_race_1', 'charge.refunded', false) r
$$) as t(outcome text);
select extensions.dblink_exec('racer', 'begin');
select extensions.dblink_exec('racer', 'set local role authenticated');
select * from extensions.dblink('racer',
  $$ select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000ace1a","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000ace1a"}', true) $$) as t(v text);
select extensions.dblink_send_query('racer', $$
  select (c.refund_id is null)::text || '/' || c.already_refunded::text
  from api.admin_cancel_booking('b0000000-0000-4000-8000-000000ace111', 'agency', 'race-cancel-1', false, 100) c;
$$);
select is(pg_temp.waits_on_lock('race-cancel-1'), true, 'the cancel waits for the refund event on the booking lock');
select extensions.dblink_exec('holder', 'commit');
select is(pg_temp.racer_result(), 'true/true', 'the cancel then sees the payment already refunded and asks for no refund');
select extensions.dblink_exec('racer', 'commit');
select is(pg_temp.state('BK-CNCR01'), 'AGENCY_CANCELLED/REFUND_PENDING/1/HELD', 'one refund, the booking cancelled, the settlement held');

-- ---------------------------------------------------------------- 2. the cancel first, then the refund event
select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', 'set local role authenticated');
select * from extensions.dblink('holder',
  $$ select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000ace1a","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000ace1a"}', true) $$) as t(v text);
select * from extensions.dblink('holder', $$
  select c.outcome from api.admin_cancel_booking('b0000000-0000-4000-8000-000000ace112', 'customer', 'race-cancel-2', false, 100) c
$$) as t(outcome text);
select extensions.dblink_send_query('racer', $$
  select r.outcome from api.apply_refund_result('fake', 're_cancel_race_2', 'pi_cancel_race_2', true,
    'evt_cancel_race_2', 'charge.refunded', false) r -- race-event-2
$$);
select is(pg_temp.waits_on_lock('race-event-2'), true, 'the refund event waits for the cancel on the booking lock');
select extensions.dblink_exec('holder', 'commit');
select is(pg_temp.racer_result(), 'refunded', 'the event completes the cancel''s own refund');
select is(pg_temp.state('BK-CNCR02'), 'CUSTOMER_CANCELLED/REFUNDED/1/HELD', 'still one refund, now refunded, with the settlement held');
select is(
  (select v from extensions.dblink('setup', $q$
     select r.reason || '/' || r.provider_refund_id from public.refunds r
     where r.booking_id = 'b0000000-0000-4000-8000-000000ace112' $q$) as t(v text)),
  'booking_cancelled/re_cancel_race_2',
  'the provider''s refund id is linked to the cancel''s refund'
);
select is(
  (select v from extensions.dblink('setup', $q$
     select c.confirmed::text from private.departure_seat_counts('f0000000-0000-4000-8000-000000ace111') c $q$) as t(v text)),
  '2',
  'neither cancelled booking counts against the departure (only booking 3, still confirmed, does)'
);

-- ---------------------------------------------------------------- 3. the cancel first, then a late payment
select extensions.dblink_exec('holder', 'begin');
select extensions.dblink_exec('holder', 'set local role authenticated');
select * from extensions.dblink('holder',
  $$ select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000ace1a","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000ace1a"}', true) $$) as t(v text);
select * from extensions.dblink('holder', $$
  select c.outcome from api.admin_cancel_booking('b0000000-0000-4000-8000-000000ace113', 'customer', 'race-cancel-3', false, 100) c
$$) as t(outcome text);
select extensions.dblink_send_query('racer', $$
  select r.outcome from api.apply_payment_result('fake', 'cs_cancel_race_3b', null, true, null, 200000, 'EGP',
    'pi_cancel_race_3b', 'evt_cancel_race_3', 'checkout.session.completed', false) r -- race-pay-3
$$);
select is(pg_temp.waits_on_lock('race-pay-3'), true, 'the late payment waits for the cancel on the booking lock');
select extensions.dblink_exec('holder', 'commit');
select is(pg_temp.racer_result(), 'refund_needed', 'the late payment is refunded as a duplicate, never confirming');
select is(
  (select v from extensions.dblink('setup', $q$
     select string_agg(r.reason, ',' order by r.reason) from public.refunds r
     where r.booking_id = 'b0000000-0000-4000-8000-000000ace113' $q$) as t(v text)),
  'booking_cancelled,duplicate_payment',
  'one refund for the cancel and one for the duplicate, never two for one payment'
);
select is(
  (select v from extensions.dblink('setup', $q$
     select b.status || '/' || s.status from public.bookings b join public.settlements s on s.booking_id = b.id
     where b.id = 'b0000000-0000-4000-8000-000000ace113' $q$) as t(v text)),
  'CUSTOMER_CANCELLED/HELD',
  'the booking stays cancelled and its settlement held'
);
select is(
  (select v from extensions.dblink('setup', $q$
     select c.confirmed::text from private.departure_seat_counts('f0000000-0000-4000-8000-000000ace111') c $q$) as t(v text)),
  '0',
  'no cancelled booking counts against the departure, after the late payment too'
);

select extensions.dblink_exec('setup', (select body from race_sql where name = 'cleanup'));
select extensions.dblink_disconnect('setup');
select extensions.dblink_disconnect('holder');
select extensions.dblink_disconnect('racer');

select * from finish();
rollback;
