-- Admin dashboard phase 4: `api.admin_review_stats` and `api.admin_repeat_customers` are admin only
-- (aal2), return numbers only, count published reviews by Cairo month and star rating, and count
-- customers by lead email with paid bookings only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at, created_at) values
  ('00000000-0000-4000-8000-0000000188c1', 'admin188@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now()),
  ('00000000-0000-4000-8000-0000000188d1', 'agency188@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now());
insert into public.agencies (id, slug, name, name_ar) values
  ('a0000000-0000-4000-8000-000000000188', 'agency-188', 'Agency 188', 'وكالة 188'),
  ('a0000000-0000-4000-8000-000000000189', 'agency-189', 'Agency 189', 'وكالة 189');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000188c1', 'admin', null, 'admin188@test.local', 'Admin 188', false),
  ('00000000-0000-4000-8000-0000000188d1', 'agency', 'a0000000-0000-4000-8000-000000000188', 'agency188@test.local', 'Agency 188', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000188c1', '00000000-0000-4000-8000-0000000188c1', now(), now(), 'aal2');
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select v.id::uuid, v.agency::uuid, d.id, v.slug, v.title, 'Summary', 'Description', 150000, 8, 'Dahab center'
from public.destinations d,
  (values
    ('c0000000-0000-4000-8000-000000000188', 'a0000000-0000-4000-8000-000000000188', 'trip-188', 'Trip 188'),
    ('c0000000-0000-4000-8000-000000000189', 'a0000000-0000-4000-8000-000000000189', 'trip-189', 'Trip 189')
  ) as v(id, agency, slug, title)
where d.slug = 'dahab';

set local session_replication_role = replica;
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000000188', 'c0000000-0000-4000-8000-000000000188', '2026-11-20 08:00+02', 40),
  ('f0000000-0000-4000-8000-000000000189', 'c0000000-0000-4000-8000-000000000189', '2026-11-20 08:00+02', 40);
-- Lead emails: a@ books twice (August and November), b@ once (November), c@ cancelled (November),
-- d@ confirmed in December (after the range), e@ with agency 189 (November).
insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children,
  adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
  free_cancellation_hours, hold_expires_at, locale, lead_email, lead_phone, lead_nationality,
  token_version, confirmed_at)
select ('b0000000-0000-4000-8000-0000000188' || v.n)::uuid, 'BK-R880' || v.n,
  v.trip::uuid, v.departure::uuid, v.agency::uuid, v.status, 1, 0, 150000, 100000, 150000, 0,
  '2026-11-20 08:00+02'::timestamptz, 24, '2026-08-01 00:00+02'::timestamptz, 'en', v.email,
  '+201001234567', 'EG', 1, v.confirmed::timestamptz
from (values
  ('01', 'COMPLETED', 'c0000000-0000-4000-8000-000000000188', 'f0000000-0000-4000-8000-000000000188', 'a0000000-0000-4000-8000-000000000188', 'a@test.local', '2026-08-05 12:00+02'),
  ('02', 'CONFIRMED', 'c0000000-0000-4000-8000-000000000188', 'f0000000-0000-4000-8000-000000000188', 'a0000000-0000-4000-8000-000000000188', 'a@test.local', '2026-11-05 12:00+02'),
  ('03', 'CONFIRMED', 'c0000000-0000-4000-8000-000000000188', 'f0000000-0000-4000-8000-000000000188', 'a0000000-0000-4000-8000-000000000188', 'b@test.local', '2026-11-06 12:00+02'),
  ('04', 'CUSTOMER_CANCELLED', 'c0000000-0000-4000-8000-000000000188', 'f0000000-0000-4000-8000-000000000188', 'a0000000-0000-4000-8000-000000000188', 'c@test.local', '2026-11-07 12:00+02'),
  ('05', 'CONFIRMED', 'c0000000-0000-4000-8000-000000000188', 'f0000000-0000-4000-8000-000000000188', 'a0000000-0000-4000-8000-000000000188', 'b@test.local', '2026-12-10 12:00+02'),
  ('06', 'CONFIRMED', 'c0000000-0000-4000-8000-000000000189', 'f0000000-0000-4000-8000-000000000189', 'a0000000-0000-4000-8000-000000000189', 'e@test.local', '2026-11-08 12:00+02')
) as v(n, status, trip, departure, agency, email, confirmed);
-- Reviews: October 31 at 23:30 Cairo is October (21:30 UTC); November 1 at 00:30 Cairo is
-- November though still October 31 in UTC; one hidden review never counts.
insert into public.reviews (booking_id, trip_id, agency_id, trip_month, rating, comment, locale, via,
  status, hidden_reason, hidden_at, created_at)
values
  ('b0000000-0000-4000-8000-000000018801', 'c0000000-0000-4000-8000-000000000188', 'a0000000-0000-4000-8000-000000000188', '2026-08-01', 5, 'A wonderful day by the sea.', 'en', 'link', 'PUBLISHED', null, null, '2026-10-31 21:30+00'),
  ('b0000000-0000-4000-8000-000000018802', 'c0000000-0000-4000-8000-000000000188', 'a0000000-0000-4000-8000-000000000188', '2026-11-01', 4, 'A lovely day out, thank you.', 'en', 'link', 'PUBLISHED', null, null, '2026-10-31 22:30+00'),
  ('b0000000-0000-4000-8000-000000018803', 'c0000000-0000-4000-8000-000000000188', 'a0000000-0000-4000-8000-000000000188', '2026-11-01', 4, 'Good guide and a calm boat.', 'en', 'link', 'PUBLISHED', null, null, '2026-11-12 10:00+00'),
  ('b0000000-0000-4000-8000-000000018805', 'c0000000-0000-4000-8000-000000000188', 'a0000000-0000-4000-8000-000000000188', '2026-11-01', 1, 'Not what the page described.', 'en', 'link', 'HIDDEN', 'Off topic', '2026-11-13 10:00+00', '2026-11-12 11:00+00'),
  ('b0000000-0000-4000-8000-000000018806', 'c0000000-0000-4000-8000-000000000189', 'a0000000-0000-4000-8000-000000000189', '2026-11-01', 3, 'An okay trip, a bit rushed.', 'en', 'link', 'PUBLISHED', null, null, '2026-11-14 10:00+00');
set local session_replication_role = origin;

-- ================================================================ refusals
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000188d1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ select * from api.admin_review_stats('2026-10-01', '2026-11-30') $$,
  '42501', null, 'an agency login cannot read review stats'
);
select throws_ok(
  $$ select * from api.admin_repeat_customers('2026-11-01', '2026-11-30') $$,
  '42501', null, 'an agency login cannot read repeat customers'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000188c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000188c1","amr":[{"method":"password","timestamp":1764460800},{"method":"totp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ select * from api.admin_review_stats('2026-11-30', '2026-10-01') $$,
  '22023', null, 'a reversed range is refused'
);
select throws_ok(
  $$ select * from api.admin_repeat_customers('2020-01-01', '2026-11-30') $$,
  '22023', null, 'a range over 1200 days is refused'
);

-- ================================================================ review stats
select results_eq(
  $$ select month, rating::int, reviews::int from api.admin_review_stats('2026-10-01', '2026-11-30') $$,
  $$ values ('2026-10-01'::date, 5, 1), ('2026-11-01'::date, 3, 1), ('2026-11-01'::date, 4, 2) $$,
  'published reviews by Cairo month and rating; the hidden one is left out'
);
select results_eq(
  $$ select month, rating::int, reviews::int from api.admin_review_stats('2026-10-01', '2026-11-30', 'a0000000-0000-4000-8000-000000000188') $$,
  $$ values ('2026-10-01'::date, 5, 1), ('2026-11-01'::date, 4, 2) $$,
  'the agency filter keeps that agency''s reviews'
);
select results_eq(
  $$ select month, rating::int, reviews::int from api.admin_review_stats('2026-11-01', '2026-11-30', null, null, 'c0000000-0000-4000-8000-000000000189') $$,
  $$ values ('2026-11-01'::date, 3, 1) $$,
  'the trip filter keeps that trip''s reviews'
);

select results_eq(
  $$ select count(*)::int from api.admin_review_stats('2026-10-01', '2026-11-30', null, (select id from public.destinations where slug <> 'dahab' limit 1)) $$,
  $$ values (0) $$,
  'the destination filter leaves out other destinations'' reviews'
);

-- ================================================================ repeat customers
select results_eq(
  $$ select customers::int, repeat_customers::int from api.admin_repeat_customers('2026-11-01', '2026-11-30') $$,
  $$ values (3, 1) $$,
  'November: a@, b@ and e@ paid; only a@ has two paid bookings by the end of November'
);
select results_eq(
  $$ select customers::int, repeat_customers::int from api.admin_repeat_customers('2026-11-01', '2026-12-31') $$,
  $$ values (3, 2) $$,
  'through December b@ books again and counts as a repeat customer'
);
select results_eq(
  $$ select customers::int, repeat_customers::int from api.admin_repeat_customers('2026-11-01', '2026-11-30', 'a0000000-0000-4000-8000-000000000189') $$,
  $$ values (1, 0) $$,
  'the agency filter counts that agency''s customers'
);
select results_eq(
  $$ select customers::int, repeat_customers::int from api.admin_repeat_customers('2026-09-01', '2026-09-30') $$,
  $$ values (0, 0) $$,
  'an empty range gives zero, not no row'
);
reset role;

select ok(
  not has_function_privilege('anon', 'api.admin_review_stats(date, date, uuid, uuid, uuid)', 'execute')
    and not has_function_privilege('anon', 'api.admin_repeat_customers(date, date, uuid, uuid, uuid)', 'execute'),
  'signed out visitors cannot call either function'
);

select * from finish();
rollback;
