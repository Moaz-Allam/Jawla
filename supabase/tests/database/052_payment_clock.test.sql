-- Spec 0004 AC-21, AC-24, AC-28, rule 1 (review fix 2026-10-11): hold decisions in
-- api.checkout_start_payment and api.apply_payment_result use the clock after their locks, not the
-- transaction start, so a call that waited across a hold's end treats it as ended; a late result
-- counts the booking's own seats back when the seat count still sees its hold. And the booking page's
-- rate limit peek (api.rate_limit_retry_after) reports without counting.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

-- ---------------------------------------------------------------- fixtures (system context)
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000052', 'clock-agency', 'Clock Agency');

insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area, extra_costs)
select 'c0000000-0000-4000-8000-000000000052', 'a0000000-0000-4000-8000-000000000052', d.id, 'clock-trip', 'Clock trip',
  'Summary', 'Description', 150000, 8, 'Dahab center', '[]'
from public.destinations d where d.slug = 'dahab';

insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  values
    ('media', 'trips/c0000000-0000-4000-8000-000000000052/e0000000-0000-4000-8000-000000000052.jpg', '{"mimetype": "image/jpeg", "size": 2000}')
) as f(bucket_id, name, metadata);
insert into public.trip_media (trip_id, kind, storage_path, width, height) values
  ('c0000000-0000-4000-8000-000000000052', 'photo', 'trips/c0000000-0000-4000-8000-000000000052/e0000000-0000-4000-8000-000000000052.jpg', 1600, 1200);
update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000000052';

-- k1 start, k2 late with seats gone, k3 late with only its own seats free.
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-0000000005c1', 'c0000000-0000-4000-8000-000000000052', now() + interval '5 days', 10),
  ('f0000000-0000-4000-8000-0000000005c2', 'c0000000-0000-4000-8000-000000000052', now() + interval '6 days', 4),
  ('f0000000-0000-4000-8000-0000000005c3', 'c0000000-0000-4000-8000-000000000052', now() + interval '7 days', 3);

create function pg_temp.hold(p_dep uuid, p_adults integer, p_client text)
returns uuid language sql as $$
  select h.booking_id
  from api.checkout_create_hold(p_dep, p_adults, 0, repeat(p_client, 64), 'en', 10, 24, 10, 2, 0, 24, null) h
$$;

create function pg_temp.details(p_booking uuid)
returns void language sql as $$
  select api.checkout_save_details(p_booking, 'lead@example.com', '+201001234567', 'EG',
    (select jsonb_agg(jsonb_build_object('full_name', 'Traveler ' || n, 'type', 'adult'))
     from generate_series(1, (select b.adults from public.bookings b where b.id = p_booking)) n))
$$;

create function pg_temp.open_payment(p_booking uuid, p_session text)
returns void language sql as $$
  select api.checkout_payment_session(
    (select s.payment_id from api.checkout_start_payment(p_booking, 'fake', 3, 10, 3) s),
    p_session, 'https://pay.example/' || p_session)
$$;

create function pg_temp.paid(p_session text, p_amount integer)
returns table (outcome text, reason text) language sql as $$
  select r.outcome, r.reason from api.apply_payment_result(
    'fake', p_session, null, true, null, p_amount, 'EGP', 'pi_' || p_session, 'evt_' || p_session, 'checkout.session.completed', false) r
$$;

-- Time passing, written directly (replica mode skips the guards and the audit trigger).
create function pg_temp.raw(p_sql text)
returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  execute p_sql;
  set local session_replication_role = origin;
end;
$$;

create temporary table ids (name text primary key, id uuid);
grant all on ids to service_role;

-- ---------------------------------------------------------------- start: clock after the lock
insert into ids values ('k1', pg_temp.hold('f0000000-0000-4000-8000-0000000005c1', 2, 'a'));
select pg_temp.details((select id from ids where name = 'k1'));
-- Ends half a second after this transaction began: by now() it still lasts, by the clock it ended.
select pg_temp.raw(format(
  'update public.bookings set hold_expires_at = %L where id = %L',
  clock_timestamp() + interval '0.4 seconds', (select id from ids where name = 'k1')));
select pg_sleep(0.6);

select throws_ok(
  format($$ select * from api.checkout_start_payment(%L, 'fake', 3, 10, 3) $$, (select id from ids where name = 'k1')),
  'P0001', 'hold_expired',
  'a pay start that reaches the booking after its hold ended is refused, even inside an older transaction'
);
select is(
  (select hold_extended from public.bookings where id = (select id from ids where name = 'k1')),
  false,
  'an ended hold is never extended'
);

-- ---------------------------------------------------------------- late result: seats gone
-- k2a confirms 2 of 4; k2 holds the other 2 and opens a payment.
insert into ids values ('k2a', pg_temp.hold('f0000000-0000-4000-8000-0000000005c2', 2, 'b'));
insert into ids values ('k2', pg_temp.hold('f0000000-0000-4000-8000-0000000005c2', 2, 'c'));
select pg_temp.details((select id from ids where name = 'k2a'));
select pg_temp.open_payment((select id from ids where name = 'k2a'), 'cs_clock_a');
select is((select outcome from pg_temp.paid('cs_clock_a', 300000)), 'confirmed', 'fixture: the first booking confirms');
select pg_temp.details((select id from ids where name = 'k2'));
select pg_temp.open_payment((select id from ids where name = 'k2'), 'cs_clock_b');
-- The seats k2 held go elsewhere once its hold ends (written directly: no guard would allow it while
-- the hold counts), and its hold ends while this transaction is already running.
select pg_temp.raw($$ update public.departures set allocated_seats = 2 where id = 'f0000000-0000-4000-8000-0000000005c2' $$);
select pg_temp.raw(format(
  'update public.bookings set hold_expires_at = %L where id = %L',
  clock_timestamp() + interval '0.4 seconds', (select id from ids where name = 'k2')));
select pg_sleep(0.6);

select results_eq(
  $$ select outcome, reason from pg_temp.paid('cs_clock_b', 300000) $$,
  $$ values ('refund_needed'::text, 'seats_unavailable'::text) $$,
  'a payment applied after the hold ended (by the clock) passes the late seat check and is refunded when the seats are gone (rule 1)'
);
select is(
  (select c.confirmed from private.departure_seat_counts('f0000000-0000-4000-8000-0000000005c2') c),
  2,
  'nothing beyond the allocation was confirmed'
);

-- ---------------------------------------------------------------- late result: own seats counted back
-- k3 holds 2 of 3, k3b holds 1; k3's hold ends while the transaction runs. Its own 2 seats are free.
insert into ids values ('k3', pg_temp.hold('f0000000-0000-4000-8000-0000000005c3', 2, 'd'));
insert into ids values ('k3b', pg_temp.hold('f0000000-0000-4000-8000-0000000005c3', 1, 'e'));
select pg_temp.details((select id from ids where name = 'k3'));
select pg_temp.open_payment((select id from ids where name = 'k3'), 'cs_clock_c');
select pg_temp.raw(format(
  'update public.bookings set hold_expires_at = %L where id = %L',
  clock_timestamp() + interval '0.4 seconds', (select id from ids where name = 'k3')));
select pg_sleep(0.6);

select is(
  (select outcome from pg_temp.paid('cs_clock_c', 300000)),
  'confirmed',
  'a late payment whose own seats are still free confirms (the count no longer holds them against it)'
);

-- ---------------------------------------------------------------- rate limit peek (AC-28)
select is(api.rate_limit_retry_after('link:clock-test', 3, 600), 0, 'no failures yet: checks are allowed');
select api.consume_rate_limit('link:clock-test', 3, 600) from generate_series(1, 3);
select ok(api.rate_limit_retry_after('link:clock-test', 3, 600) > 0, 'after 3 failures in the window, checks are refused with the seconds left');
select is(
  (select count from public.rate_limits where key = 'link:clock-test'),
  3,
  'peeking never counts'
);

select * from finish();
rollback;
