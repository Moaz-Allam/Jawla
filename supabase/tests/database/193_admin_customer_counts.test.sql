-- Admin Overview, "Customers": `api.admin_customer_counts` is admin only (aal2), returns numbers
-- only, counts confirmed tourist accounts (never staff, unconfirmed, or banned ones), and counts
-- paying customers once per lead email, by the same test as `api.admin_repeat_customers`.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at, created_at, banned_until) values
  ('00000000-0000-4000-8000-0000000193c1', 'admin193@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now(), null),
  ('00000000-0000-4000-8000-0000000193d1', 'agency193@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now(), null),
  -- Counted: a@ (has bookings) and b@ (none yet).
  ('00000000-0000-4000-8000-0000000193a1', 'a193@test.local', 'authenticated', 'authenticated', '{"account":"tourist"}', now(), now(), null),
  ('00000000-0000-4000-8000-0000000193a2', 'b193@test.local', 'authenticated', 'authenticated', '{"account":"tourist"}', now(), now(), null),
  -- Not counted: never used the code; banned; no tourist mark.
  ('00000000-0000-4000-8000-0000000193a3', 'c193@test.local', 'authenticated', 'authenticated', '{"account":"tourist"}', null, now(), null),
  ('00000000-0000-4000-8000-0000000193a4', 'd193@test.local', 'authenticated', 'authenticated', '{"account":"tourist"}', now(), now(), now() + interval '1 year'),
  ('00000000-0000-4000-8000-0000000193a5', 'e193@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now(), null);
insert into public.agencies (id, slug, name, name_ar) values
  ('a0000000-0000-4000-8000-000000000193', 'agency-193', 'Agency 193', 'وكالة 193');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000193c1', 'admin', null, 'admin193@test.local', 'Admin 193', false),
  ('00000000-0000-4000-8000-0000000193d1', 'agency', 'a0000000-0000-4000-8000-000000000193', 'agency193@test.local', 'Agency 193', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000193c1', '00000000-0000-4000-8000-0000000193c1', now(), now(), 'aal2');

-- ================================================================ refusals
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000193d1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ select * from api.admin_customer_counts() $$,
  '42501', null, 'an agency login cannot read the customer counts'
);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000193a1","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ select * from api.admin_customer_counts() $$,
  '42501', null, 'a tourist cannot read the customer counts'
);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000193c1","role":"authenticated","aal":"aal1","session_id":"00000000-0000-4000-8000-0000000193c1","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ select * from api.admin_customer_counts() $$,
  '42501', null, 'an admin without the second step cannot read the customer counts'
);
reset role;
select ok(
  not has_function_privilege('anon', 'api.admin_customer_counts()', 'execute')
    and not has_function_privilege('service_role', 'api.admin_customer_counts()', 'execute'),
  'signed out visitors and the service role cannot call it'
);

-- ================================================================ sign ups, no bookings yet
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000193c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000193c1","amr":[{"method":"password","timestamp":1764460800},{"method":"totp","timestamp":1764460800}]}', true);
set local role authenticated;
select results_eq(
  $$ select signed_up::int, paid::int, paid_without_account::int from api.admin_customer_counts() $$,
  $$ values (2, 0, 0) $$,
  'only confirmed tourist accounts count: no staff, unconfirmed, banned, or unmarked user'
);
reset role;

-- ================================================================ paying customers
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select 'c0000000-0000-4000-8000-000000000193', 'a0000000-0000-4000-8000-000000000193', d.id, 'trip-193',
  'Trip 193', 'Summary', 'Description', 150000, 8, 'Dahab center'
from public.destinations d where d.slug = 'dahab';
set local session_replication_role = replica;
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000000193', 'c0000000-0000-4000-8000-000000000193', '2026-11-20 08:00+02', 40);
-- a@ (account) paid twice, g@ (guest) paid once; h@ cancelled, i@ never finished paying.
insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children,
  adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
  free_cancellation_hours, hold_expires_at, locale, lead_email, lead_phone, lead_nationality,
  token_version, confirmed_at)
select ('b0000000-0000-4000-8000-0000000193' || v.n)::uuid, 'BK-R930' || v.n,
  'c0000000-0000-4000-8000-000000000193', 'f0000000-0000-4000-8000-000000000193',
  'a0000000-0000-4000-8000-000000000193', v.status, 1, 0, 150000, 100000, 150000, 0,
  '2026-11-20 08:00+02'::timestamptz, 24, '2026-08-01 00:00+02'::timestamptz, 'en', v.email,
  '+201001234567', 'EG', 1, v.confirmed::timestamptz
from (values
  ('01', 'COMPLETED', 'a193@test.local', '2026-08-05 12:00+02'),
  ('02', 'CONFIRMED', 'a193@test.local', '2026-11-05 12:00+02'),
  ('03', 'CONFIRMED', 'g193@test.local', '2026-11-06 12:00+02'),
  ('04', 'CUSTOMER_CANCELLED', 'h193@test.local', '2026-11-07 12:00+02'),
  ('05', 'PAYMENT_PENDING', 'i193@test.local', null)
) as v(n, status, email, confirmed);
set local session_replication_role = origin;

set local role authenticated;
select results_eq(
  $$ select signed_up::int, paid::int, paid_without_account::int from api.admin_customer_counts() $$,
  $$ values (2, 2, 1) $$,
  'a@ counts once for two bookings, g@ as a guest; cancelled and unpaid bookings never count'
);
select results_eq(
  $$ select paid::int from api.admin_customer_counts() $$,
  $$ select customers::int from api.admin_repeat_customers('2026-01-01', '2026-12-31') $$,
  'paying customers agree with the Analytics page over a range that covers every booking'
);
reset role;

set local session_replication_role = replica;
update public.bookings set lead_email = 'd193@test.local' where reference = 'BK-R93003';
set local session_replication_role = origin;
set local role authenticated;
select results_eq(
  $$ select signed_up::int, paid::int, paid_without_account::int from api.admin_customer_counts() $$,
  $$ values (2, 2, 1) $$,
  'a banned account''s paid booking still counts, as one without an account'
);
reset role;

set local session_replication_role = replica;
update public.bookings set status = 'ADMIN_CANCELLED' where reference in ('BK-R93001', 'BK-R93002', 'BK-R93003');
set local session_replication_role = origin;
set local role authenticated;
select results_eq(
  $$ select signed_up::int, paid::int, paid_without_account::int from api.admin_customer_counts() $$,
  $$ values (2, 0, 0) $$,
  'once every paid booking is cancelled, nobody counts as paid; the accounts stay'
);
reset role;

select * from finish();
rollback;
