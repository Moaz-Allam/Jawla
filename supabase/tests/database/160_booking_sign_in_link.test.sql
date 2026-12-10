-- Spec 0020 AC-3: a confirmation email sign in link works once. `booking_link_uses` has no direct
-- readers or writers; only the service role may call api.use_booking_sign_in_link(), which is true
-- exactly once per booking and link expiry, false for an unconfirmed or unknown booking and for an
-- expiry that passed or lies more than a day ahead, and drops rows a day past their expiry.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- ---------------------------------------------------------------- fixtures (system context)
insert into public.agencies (id, slug, name, name_ar) values
  ('a0000000-0000-4000-8000-000000000160', 'agency-160', 'Agency 160', 'وكالة 160');
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select 'c0000000-0000-4000-8000-000000000160', 'a0000000-0000-4000-8000-000000000160', d.id,
  'trip-160', 'Trip 160', 'Summary', 'Description', 150000, 8, 'Dahab center'
from public.destinations d where d.slug = 'dahab';

set local session_replication_role = replica;
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000000160', 'c0000000-0000-4000-8000-000000000160', now() + interval '10 days', 40);
-- 01, 02: confirmed; 03: still a hold (never confirmed).
insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children,
  adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
  free_cancellation_hours, hold_expires_at, locale, lead_email, lead_phone, lead_nationality,
  confirmed_at)
select ('b0000000-0000-4000-8000-0000000160' || v.n)::uuid, 'BK-M600' || v.n,
  'c0000000-0000-4000-8000-000000000160', 'f0000000-0000-4000-8000-000000000160',
  'a0000000-0000-4000-8000-000000000160', v.status, 1, 0, 150000, 100000, 150000, 0,
  now() + interval '10 days', 24,
  now() + case when v.status = 'CHECKOUT_HOLD' then interval '10 minutes' else interval '-1 day' end,
  'en', 'mona.tourist160@test.local', '+201001234567', 'EG',
  case when v.status = 'CONFIRMED' then now() - interval '5 minutes' end
from (values ('01', 'CONFIRMED'), ('02', 'CONFIRMED'), ('03', 'CHECKOUT_HOLD')) as v(n, status);
set local session_replication_role = origin;

-- ---------------------------------------------------------------- privileges
select ok(
  has_function_privilege('service_role', 'api.use_booking_sign_in_link(uuid, timestamptz)', 'execute')
    and not has_function_privilege('anon', 'api.use_booking_sign_in_link(uuid, timestamptz)', 'execute')
    and not has_function_privilege('authenticated', 'api.use_booking_sign_in_link(uuid, timestamptz)', 'execute'),
  'only the service role may record a sign in link use'
);
select ok(
  not has_table_privilege('anon', 'public.booking_link_uses', 'select')
    and not has_table_privilege('authenticated', 'public.booking_link_uses', 'select')
    and not has_table_privilege('service_role', 'public.booking_link_uses', 'select')
    and not has_table_privilege('authenticated', 'public.booking_link_uses', 'insert')
    and not has_table_privilege('service_role', 'public.booking_link_uses', 'insert')
    and not has_table_privilege('service_role', 'public.booking_link_uses', 'delete'),
  'no role reads or writes booking_link_uses directly'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.booking_link_uses'::regclass),
  'booking_link_uses has row level security on'
);

set local role anon;
select throws_ok(
  $$ select api.use_booking_sign_in_link('b0000000-0000-4000-8000-000000016001', now() + interval '1 hour') $$,
  '42501', null, 'a visitor cannot record a use'
);
reset role;
set local role authenticated;
select throws_ok(
  $$ select api.use_booking_sign_in_link('b0000000-0000-4000-8000-000000016001', now() + interval '1 hour') $$,
  '42501', null, 'a signed in user cannot record a use'
);
reset role;

-- ---------------------------------------------------------------- once only (AC-3)
create temporary table expiry on commit drop as select date_trunc('second', now() + interval '1 hour') as at;
grant select on expiry to service_role;
set local role service_role;
select is(
  api.use_booking_sign_in_link('b0000000-0000-4000-8000-000000016001', (select at from expiry)),
  true, 'the first use of a link is accepted'
);
select is(
  api.use_booking_sign_in_link('b0000000-0000-4000-8000-000000016001', (select at from expiry)),
  false, 'the same link a second time is refused'
);
select is(
  api.use_booking_sign_in_link('b0000000-0000-4000-8000-000000016001', (select at from expiry) + interval '1 second'),
  true, 'a later link for the same booking (a resent email) works once too'
);
select is(
  api.use_booking_sign_in_link('b0000000-0000-4000-8000-000000016002', (select at from expiry)),
  true, 'the same expiry on another booking is its own link'
);
select is(
  api.use_booking_sign_in_link('b0000000-0000-4000-8000-000000016003', (select at from expiry)),
  false, 'a booking that was never confirmed has no sign in link'
);
select is(
  api.use_booking_sign_in_link('b0000000-0000-4000-8000-000000016099', (select at from expiry)),
  false, 'an unknown booking has no sign in link'
);
select is(
  api.use_booking_sign_in_link('b0000000-0000-4000-8000-000000016002', now() - interval '1 second'),
  false, 'an expired link is refused'
);
select is(
  api.use_booking_sign_in_link('b0000000-0000-4000-8000-000000016002', now() + interval '25 hours'),
  false, 'an expiry more than a day ahead is refused'
);
select is(
  api.use_booking_sign_in_link(null, (select at from expiry)),
  false, 'a missing booking is refused'
);
select is(
  api.use_booking_sign_in_link('b0000000-0000-4000-8000-000000016002', null),
  false, 'a missing expiry is refused'
);
reset role;

-- ---------------------------------------------------------------- housekeeping
select is(
  (select count(*)::integer from public.booking_link_uses where booking_id in (
    'b0000000-0000-4000-8000-000000016001', 'b0000000-0000-4000-8000-000000016002')),
  3, 'each accepted use is one row'
);
insert into public.booking_link_uses (booking_id, expires_at, used_at) values
  ('b0000000-0000-4000-8000-000000016002', now() - interval '2 days', now() - interval '2 days');
set local role service_role;
select is(
  api.use_booking_sign_in_link('b0000000-0000-4000-8000-000000016002', (select at from expiry) + interval '2 seconds'),
  true, 'a new use is accepted while an old row is waiting to go'
);
reset role;
select is(
  (select count(*)::integer from public.booking_link_uses where expires_at < now() - interval '1 day'),
  0, 'rows a day past their expiry are dropped'
);

select * from finish();
rollback;
