-- Spec 0007 AC-5 to AC-12, rules 1, 3, and 7: the five agency `api` functions per caller (own
-- agency, other agency, admin, temporary password, disabled agency, anon), the 168 hour contact window,
-- the seat write with every refusal in order, the guard's agency path, and that an agency reads
-- nothing directly from the tables (now also `agency_contacts`).
begin;
create extension if not exists pgtap with schema extensions;
select plan(66);

-- ---------------------------------------------------------------- fixtures (replica: no guards, no audit)
set local session_replication_role = replica;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000070a1', 'admin.portal@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000070b1', 'one.portal@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000070b2', 'two.portal@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000070b3', 'temp.portal@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000070b4', 'off.portal@test.local', 'authenticated', 'authenticated');

insert into public.agencies (id, slug, name, tagline, office_area, founded_year) values
  ('a0000000-0000-4000-8000-000000000701', 'portal-one', 'Portal Agency One', 'Reef trips', 'Dahab', 2004),
  ('a0000000-0000-4000-8000-000000000702', 'portal-two', 'Portal Agency Two', null, null, null),
  ('a0000000-0000-4000-8000-000000000703', 'portal-temp', 'Portal Agency Temp', null, null, null),
  ('a0000000-0000-4000-8000-000000000704', 'portal-off', 'Portal Agency Off', null, null, null);
update public.agencies set disabled_at = now(), disabled_reason = 'Test: disabled'
  where id = 'a0000000-0000-4000-8000-000000000704';

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000070a1', 'admin', null, 'admin.portal@test.local', 'Admin Portal', false),
  ('00000000-0000-4000-8000-0000000070b1', 'agency', 'a0000000-0000-4000-8000-000000000701', 'one.portal@test.local', 'One', false),
  ('00000000-0000-4000-8000-0000000070b2', 'agency', 'a0000000-0000-4000-8000-000000000702', 'two.portal@test.local', 'Two', false),
  ('00000000-0000-4000-8000-0000000070b3', 'agency', 'a0000000-0000-4000-8000-000000000703', 'temp.portal@test.local', 'Temp', true),
  ('00000000-0000-4000-8000-0000000070b4', 'agency', 'a0000000-0000-4000-8000-000000000704', 'off.portal@test.local', 'Off', false);
-- Spec 0028: an agency login sells only once its payout details exist (sample number, nobody's).
insert into public.agency_payout_details (agency_id, method, account_name, account, created_by) values
  ('a0000000-0000-4000-8000-000000000701', 'vodafone_cash', 'Sample Agency', '01000000000', '00000000-0000-4000-8000-0000000070b1');

insert into public.agency_contacts (agency_id, phone, whatsapp, email, contact_person, notes) values
  ('a0000000-0000-4000-8000-000000000701', '+20 100 000 0101', '+20 100 000 0102', 'one@agency.test', 'Mona', 'Internal: slow to answer');

-- One: c1 published "Alpha reef trip", c2 unpublished "Beta desert trip", c3 draft. Two: c4 published.
insert into public.trips (id, agency_id, destination_id, slug, title, status, price_per_person_piasters,
  child_price_per_person_piasters, child_max_age, first_published_at, published_at)
select v.id::uuid, v.agency::uuid, d.id, v.slug, v.title, v.status, 150000, v.child, v.age,
  case when v.status = 'draft' then null else now() end, case when v.status = 'draft' then null else now() end
from (values
  ('c0000000-0000-4000-8000-000000000701', 'a0000000-0000-4000-8000-000000000701', 'portal-alpha', 'Alpha reef trip', 'published', 100000, 11),
  ('c0000000-0000-4000-8000-000000000702', 'a0000000-0000-4000-8000-000000000701', 'portal-beta', 'Beta desert trip', 'unpublished', null, null),
  ('c0000000-0000-4000-8000-000000000703', 'a0000000-0000-4000-8000-000000000701', 'portal-draft', 'Draft trip', 'draft', null, null),
  ('c0000000-0000-4000-8000-000000000704', 'a0000000-0000-4000-8000-000000000702', 'portal-other', 'Other agency trip', 'published', null, null)
) as v(id, agency, slug, title, status, child, age)
cross join (select id from public.destinations where slug = 'dahab') d;

-- On c1: f1 (+2 days, 10 seats), f2 (+3 days, 5 seats, bookings), f3 (left 1 day ago), f4 (cancelled,
-- +1 day), f8 (left 8 days ago). f5 on c2 (+4 days), f6 on the draft, f7 on the other agency's trip.
insert into public.departures (id, trip_id, departs_at, allocated_seats, status, cancelled_at) values
  ('f0000000-0000-4000-8000-000000000701', 'c0000000-0000-4000-8000-000000000701', now() + interval '2 days', 10, 'scheduled', null),
  ('f0000000-0000-4000-8000-000000000702', 'c0000000-0000-4000-8000-000000000701', now() + interval '3 days', 5, 'scheduled', null),
  ('f0000000-0000-4000-8000-000000000703', 'c0000000-0000-4000-8000-000000000701', now() - interval '1 day', 5, 'scheduled', null),
  ('f0000000-0000-4000-8000-000000000704', 'c0000000-0000-4000-8000-000000000701', now() + interval '1 day', 5, 'cancelled', now()),
  ('f0000000-0000-4000-8000-000000000708', 'c0000000-0000-4000-8000-000000000701', now() - interval '8 days', 5, 'scheduled', null),
  ('f0000000-0000-4000-8000-000000000705', 'c0000000-0000-4000-8000-000000000702', now() + interval '4 days', 5, 'scheduled', null),
  ('f0000000-0000-4000-8000-000000000706', 'c0000000-0000-4000-8000-000000000703', now() + interval '4 days', 5, 'scheduled', null),
  ('f0000000-0000-4000-8000-000000000707', 'c0000000-0000-4000-8000-000000000704', now() + interval '4 days', 5, 'scheduled', null);

-- Bookings: 01 confirmed and 03 cancelled after confirming (f2); 02 a live hold (f2); 04 never
-- confirmed (f2); 05 confirmed on f3 (inside 168 h); 06 confirmed on f8 (outside); 07 the other agency.
insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children,
  adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
  free_cancellation_hours, hold_expires_at, locale, lead_email, lead_phone, lead_nationality,
  confirmed_at, cancelled_at, cancelled_by)
select v.id::uuid, v.ref, dp.trip_id, dp.id, t.agency_id, v.status, v.adults, 0, 100000, 100000, v.adults * 100000, 0,
  dp.departs_at, 24, now() + v.hold, 'en',
  case when v.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') then null else 'lead@example.com' end,
  case when v.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') then null else v.phone end,
  case when v.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') then null else 'EG' end,
  case when v.confirmed is null then null else now() - v.confirmed end,
  case when v.status = 'CUSTOMER_CANCELLED' then now() - interval '1 hour' end,
  case when v.status = 'CUSTOMER_CANCELLED' then 'customer' end
from (values
  ('b0000000-0000-4000-8000-000000000701', 'BK-PRT001', 'f0000000-0000-4000-8000-000000000702', 'CONFIRMED', 2, interval '10 minutes', interval '1 hour', '+201001110001'),
  ('b0000000-0000-4000-8000-000000000702', 'BK-PRT002', 'f0000000-0000-4000-8000-000000000702', 'CHECKOUT_HOLD', 1, interval '10 minutes', null, null),
  ('b0000000-0000-4000-8000-000000000703', 'BK-PRT003', 'f0000000-0000-4000-8000-000000000702', 'CUSTOMER_CANCELLED', 1, interval '10 minutes', interval '3 hours', '+201001110003'),
  ('b0000000-0000-4000-8000-000000000704', 'BK-PRT004', 'f0000000-0000-4000-8000-000000000702', 'PAYMENT_PENDING', 1, interval '-1 minute', null, null),
  ('b0000000-0000-4000-8000-000000000705', 'BK-PRT005', 'f0000000-0000-4000-8000-000000000703', 'CONFIRMED', 1, interval '10 minutes', interval '2 days', '+201001110005'),
  ('b0000000-0000-4000-8000-000000000706', 'BK-PRT006', 'f0000000-0000-4000-8000-000000000708', 'CONFIRMED', 1, interval '10 minutes', interval '9 days', '+201001110006'),
  ('b0000000-0000-4000-8000-000000000707', 'BK-PRT007', 'f0000000-0000-4000-8000-000000000707', 'CONFIRMED', 1, interval '10 minutes', interval '1 hour', '+201001110007')
) as v(id, ref, dep, status, adults, hold, confirmed, phone)
join public.departures dp on dp.id = v.dep::uuid
join public.trips t on t.id = dp.trip_id;

insert into public.booking_travelers (booking_id, position, full_name, type) values
  ('b0000000-0000-4000-8000-000000000701', 1, 'Lead One', 'adult'),
  ('b0000000-0000-4000-8000-000000000701', 2, 'Second Traveler', 'adult'),
  ('b0000000-0000-4000-8000-000000000703', 1, 'Lead Three', 'adult'),
  ('b0000000-0000-4000-8000-000000000705', 1, 'Lead Five', 'adult'),
  ('b0000000-0000-4000-8000-000000000706', 1, 'Lead Six', 'adult'),
  ('b0000000-0000-4000-8000-000000000707', 1, 'Lead Seven', 'adult');

set local session_replication_role = origin;

-- The error detail of a statement (as JSON), or null when it succeeded.
create function pg_temp.error_detail(p_sql text) returns jsonb language plpgsql as $$
declare
  v_detail text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return v_detail::jsonb;
end;
$$;

-- ---------------------------------------------------------------- privileges (AC-11)
select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'api' and p.proname like 'agency\_%'
       and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute')) $$,
  'anon and the secret key cannot execute the agency functions'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'api' and p.proname like 'agency\_%' and has_function_privilege('authenticated', p.oid, 'execute')),
  11,
  'signed in users may execute the eleven agency functions (each decides by the caller''s agency)'
);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok('select * from api.agency_trips()', '42501', null, 'anon calling an agency function is refused');
reset role;

-- ---------------------------------------------------------------- agency one reads (AC-3 to AC-10)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000070b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

select results_eq(
  $$ select name, tagline, office_area, founded_year, phone, whatsapp, email, contact_person from api.agency_profile() $$,
  $$ values ('Portal Agency One'::text, 'Reef trips'::text, 'Dahab'::text, 2004::smallint, '+20 100 000 0101'::text,
            '+20 100 000 0102'::text, 'one@agency.test'::text, 'Mona'::text) $$,
  'the agency reads its own profile and contacts'
);
select throws_ok('select notes from api.agency_profile()', '42703', null, 'our internal notes are never returned to the agency');
select results_eq(
  $$ select id, status, destination_name, child_max_age from api.agency_trips() $$,
  $$ values ('c0000000-0000-4000-8000-000000000701'::uuid, 'published'::text, 'Dahab'::text, 11::smallint),
            ('c0000000-0000-4000-8000-000000000702'::uuid, 'unpublished'::text, 'Dahab'::text, null::smallint),
            ('c0000000-0000-4000-8000-000000000703'::uuid, 'draft'::text, 'Dahab'::text, null::smallint) $$,
  'its trips by title, drafts included (owner 2026-12-11), never another agency''s trip'
);
-- The owner (with the agency's claims) can read the departure to compare; the agency itself cannot.
reset role;
select results_eq(
  $$ select next_departs_at = (select departs_at from public.departures where id = 'f0000000-0000-4000-8000-000000000701')
     from api.agency_trips() where id = 'c0000000-0000-4000-8000-000000000701' $$,
  'values (true)',
  'the next date is the earliest scheduled one after now (a cancelled earlier date does not count)'
);
reset role;
select results_eq(
  $$ select next_departs_at from api.agency_trips() where id = 'c0000000-0000-4000-8000-000000000702' $$,
  $$ select departs_at from public.departures where id = 'f0000000-0000-4000-8000-000000000705' $$,
  'the unpublished trip shows its next date too'
);
set local role authenticated;
select results_eq(
  $$ select id, allocated_seats, confirmed_seats, held_seats, available_seats, departed, booking_count, total_count
     from api.agency_departures('c0000000-0000-4000-8000-000000000701') $$,
  $$ values ('f0000000-0000-4000-8000-000000000701'::uuid, 10, 0, 0, 0 + 10, false, 0, 2::bigint),
            ('f0000000-0000-4000-8000-000000000702'::uuid, 5, 2, 1, 2, false, 2, 2::bigint) $$,
  'upcoming departures of a trip with live counts (an expired payment holds nothing) and bookings ever confirmed'
);
select results_eq(
  $$ select id, status, departed from api.agency_departures('c0000000-0000-4000-8000-000000000701', true) $$,
  $$ values ('f0000000-0000-4000-8000-000000000704'::uuid, 'cancelled'::text, false),
            ('f0000000-0000-4000-8000-000000000703'::uuid, 'scheduled'::text, true),
            ('f0000000-0000-4000-8000-000000000708'::uuid, 'scheduled'::text, true) $$,
  'past and cancelled departures, newest first'
);
select results_eq(
  $$ select id from api.agency_departures() $$,
  $$ values ('f0000000-0000-4000-8000-000000000701'::uuid), ('f0000000-0000-4000-8000-000000000702'::uuid),
            ('f0000000-0000-4000-8000-000000000705'::uuid), ('f0000000-0000-4000-8000-000000000706'::uuid) $$,
  'all upcoming departures of its trips, its draft''s included, never another agency''s'
);
select is_empty(
  $$ select 1 from api.agency_departures(p_departure_id => 'f0000000-0000-4000-8000-000000000707') $$,
  'one departure by id: another agency''s is invisible'
);
select results_eq(
  $$ select id, trip_title from api.agency_departures(p_trip_id => 'c0000000-0000-4000-8000-000000000702', p_past => true,
       p_departure_id => 'f0000000-0000-4000-8000-000000000702') $$,
  $$ values ('f0000000-0000-4000-8000-000000000702'::uuid, 'Alpha reef trip'::text) $$,
  'a departure id ignores the other filters'
);
select results_eq(
  $$ select count(*)::int, max(total_count)::int from api.agency_departures(p_limit => 0) $$,
  'values (1, 4)',
  'the page size is clamped to at least 1 and the total still counts every row'
);
select results_eq(
  $$ select count(*)::int from api.agency_departures(p_limit => 100000, p_offset => -5) $$,
  'values (4)',
  'a huge page size and a negative offset are clamped'
);
select results_eq(
  $$ select reference, status, lead_name, lead_phone, total_count from api.agency_bookings() $$,
  $$ values ('BK-PRT001'::text, 'CONFIRMED'::text, 'Lead One'::text, '+201001110001'::text, 2::bigint),
            ('BK-PRT003'::text, 'CUSTOMER_CANCELLED'::text, null::text, null::text, 2::bigint) $$,
  'upcoming bookings ever confirmed; contacts only for a confirmed booking; no holds or pending payments'
);
select results_eq(
  $$ select reference, lead_name, lead_phone from api.agency_bookings('past') $$,
  $$ values ('BK-PRT005'::text, 'Lead Five'::text, '+201001110005'::text),
            ('BK-PRT006'::text, null::text, null::text) $$,
  'past bookings newest first; contacts stop 168 hours after departure'
);
select results_eq(
  $$ select reference, lead_name, lead_phone from api.agency_bookings('recent') $$,
  $$ values ('BK-PRT001'::text, null::text, null::text), ('BK-PRT003'::text, null::text, null::text),
            ('BK-PRT005'::text, null::text, null::text), ('BK-PRT006'::text, null::text, null::text) $$,
  'the recent view: newest confirmation first, never contacts'
);
select results_eq(
  $$ select reference from api.agency_bookings(p_reference => 'BK-PRT001') $$,
  $$ values ('BK-PRT001'::text) $$,
  'an exact reference finds one booking'
);
select results_eq(
  $$ select reference, lead_name from api.agency_bookings('upcoming', p_trip_id => 'c0000000-0000-4000-8000-000000000702',
       p_reference => 'BK-PRT005') $$,
  $$ values ('BK-PRT005'::text, 'Lead Five'::text) $$,
  'a reference finds a past booking from the upcoming view, whatever the trip filter (AC-8, amended)'
);
select results_eq(
  $$ select reference from api.agency_bookings('past', p_departure_id => 'f0000000-0000-4000-8000-000000000702') $$,
  $$ values ('BK-PRT001'::text), ('BK-PRT003'::text) $$,
  'a departure id ignores the view''s time filter'
);
select is_empty(
  $$ select 1 from api.agency_bookings(p_trip_id => 'c0000000-0000-4000-8000-000000000704')
     union all select 1 from api.agency_bookings(p_reference => 'BK-PRT007') $$,
  'another agency''s bookings are invisible'
);
select throws_ok($$ select * from api.agency_bookings('everything') $$, 'P0001', 'invalid_view', 'an unknown view is refused');
select throws_ok('select lead_email from api.agency_bookings()', '42703', null, 'the lead email is never returned');
select throws_ok('select lead_nationality from api.agency_bookings()', '42703', null, 'nor the nationality');

-- ---------------------------------------------------------------- the 168 hour edge (AC-9)
-- Two confirmed bookings on departures that left 167 and 169 hours ago (added here, so the lists above
-- stay as they are); each is read through its own departure.
reset role;
set local session_replication_role = replica;
insert into public.departures (id, trip_id, departs_at, allocated_seats, status) values
  ('f0000000-0000-4000-8000-000000000709', 'c0000000-0000-4000-8000-000000000701', now() - interval '167 hours', 5, 'scheduled'),
  ('f0000000-0000-4000-8000-000000000710', 'c0000000-0000-4000-8000-000000000701', now() - interval '169 hours', 5, 'scheduled');
insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children,
  adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
  free_cancellation_hours, hold_expires_at, locale, lead_email, lead_phone, lead_nationality, confirmed_at)
select v.id::uuid, v.ref, dp.trip_id, dp.id, 'a0000000-0000-4000-8000-000000000701', 'CONFIRMED', 1, 0, 100000,
  100000, 100000, 0, dp.departs_at, 24, now() + interval '10 minutes', 'en', 'lead@example.com', v.phone, 'EG',
  dp.departs_at - interval '1 day'
from (values
  ('b0000000-0000-4000-8000-000000000708', 'BK-PRT008', 'f0000000-0000-4000-8000-000000000709', '+201001110008'),
  ('b0000000-0000-4000-8000-000000000709', 'BK-PRT009', 'f0000000-0000-4000-8000-000000000710', '+201001110009')
) as v(id, ref, dep, phone)
join public.departures dp on dp.id = v.dep::uuid;
insert into public.booking_travelers (booking_id, position, full_name, type) values
  ('b0000000-0000-4000-8000-000000000708', 1, 'Lead Eight', 'adult'),
  ('b0000000-0000-4000-8000-000000000709', 1, 'Lead Nine', 'adult');
set local session_replication_role = origin;
set local role authenticated;
select results_eq(
  $$ select reference, lead_name, lead_phone from api.agency_bookings('past', p_departure_id => 'f0000000-0000-4000-8000-000000000709') $$,
  $$ values ('BK-PRT008'::text, 'Lead Eight'::text, '+201001110008'::text) $$,
  'contacts still show 167 hours after departure'
);
select results_eq(
  $$ select reference, lead_name, lead_phone from api.agency_bookings('past', p_departure_id => 'f0000000-0000-4000-8000-000000000710') $$,
  $$ values ('BK-PRT009'::text, null::text, null::text) $$,
  'and are gone 169 hours after departure'
);

-- ---------------------------------------------------------------- the seat write (AC-6, AC-7)
select results_eq(
  $$ select * from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000701', 15) $$,
  'values (15, 0, 0, 15)',
  'the agency adds 5 seats and gets the fresh counts'
);
reset role;
select results_eq(
  $$ select actor_user_id, actor_role, old_value ->> 'allocated_seats', new_value ->> 'allocated_seats' from public.audit_log
     where entity_type = 'departure' and entity_id = 'f0000000-0000-4000-8000-000000000701' and action = 'departure.updated' $$,
  $$ values ('00000000-0000-4000-8000-0000000070b1'::uuid, 'agency'::text, '10'::text, '15'::text) $$,
  'the change writes departure.updated naming the agency user and role, with old and new seats'
);
set local role authenticated;
select results_eq(
  $$ select * from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000701', 15) $$,
  'values (15, 0, 0, 15)',
  'saving the current value answers the counts'
);
reset role;
select results_eq(
  $$ select count(*)::int from public.audit_log
     where entity_type = 'departure' and entity_id = 'f0000000-0000-4000-8000-000000000701' $$,
  'values (1)',
  'and writes no second audit entry'
);
set local role authenticated;
select throws_ok(
  $$ select * from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000702', 2) $$,
  'P0001', 'allocation_below_floor', 'seats below confirmed + held are refused (brief test 5)'
);
reset role;
select is(
  pg_temp.error_detail($$ select * from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000702', 2) $$),
  '{"floor": 3, "confirmed": 2, "held": 1}'::jsonb,
  'the refusal carries the floor, confirmed, and held seats read under the lock'
);
set local role authenticated;
select results_eq(
  $$ select allocated from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000702', 3) $$,
  'values (3)',
  'exactly the floor is allowed'
);
select throws_ok(
  $$ select * from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000704', 999) $$,
  'P0001', 'departure_cancelled', 'a cancelled departure is refused before the seat range is checked'
);
select throws_ok(
  $$ select * from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000703', 6) $$,
  'P0001', 'departure_departed', 'a departure that left is refused'
);
select throws_ok(
  $$ select * from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000701', 501) $$,
  'P0001', 'invalid_seats', 'more than 500 seats are refused'
);
select throws_ok(
  $$ select * from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000701', -1) $$,
  'P0001', 'invalid_seats', 'negative seats are refused'
);
select throws_ok(
  $$ select * from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000701', null) $$,
  'P0001', 'invalid_seats', 'no seat number is refused'
);
select throws_ok(
  $$ select * from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000707', 9) $$,
  'P0001', 'not_found', 'another agency''s departure is not found'
);
select results_eq(
  $$ select allocated from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000706', 9) $$,
  'values (9)', 'a departure on its own draft takes a seat change'
);
select throws_ok(
  $$ select * from api.agency_set_departure_seats('f0000000-0000-4000-8000-0000000007ff', 9) $$,
  'P0001', 'not_found', 'an unknown departure is not found'
);
select throws_ok(
  $$ select * from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000707', 999) $$,
  'P0001', 'not_found', 'another agency''s departure is not found even with an out of range number (ownership first)'
);

-- ---------------------------------------------------------------- direct table access (AC-11)
-- Owner 2026-12-11: its own trips and their departures are readable; nothing else is.
select results_eq(
  $$ select (select count(*) from public.trips)::int,
            (select count(*) from public.departures where trip_id <> all (array[
               'c0000000-0000-4000-8000-000000000701', 'c0000000-0000-4000-8000-000000000702',
               'c0000000-0000-4000-8000-000000000703']::uuid[]))::int,
            (select count(*) from public.bookings)::int, (select count(*) from public.booking_travelers)::int,
            (select count(*) from public.payments)::int, (select count(*) from public.refunds)::int,
            (select count(*) from public.agency_contacts)::int $$,
  'values (3, 0, 0, 0, 0, 0, 0)',
  'an agency reads its own trips and departures only, and no bookings, payments, or contacts'
);
select results_eq(
  $$ with changed as (update public.departures set allocated_seats = 99
       where id = 'f0000000-0000-4000-8000-000000000707' returning 1)
     select count(*)::int from changed $$,
  'values (0)',
  'a direct update of another agency''s departure changes nothing'
);

-- ---------------------------------------------------------------- the guard's agency path (AC-12)
-- The database owner with the agency's claims reaches the guard as that agency user, past RLS.
reset role;
-- Owner 2026-12-11: an agency moves, cancels, and adds its own departures under the admin rules.
select throws_ok(
  $$ update public.departures set departs_at = departs_at + interval '1 hour' where id = 'f0000000-0000-4000-8000-000000000702' $$,
  'P0001', 'departure_has_bookings', 'an agency cannot move a departure that has bookings'
);
select throws_ok(
  $$ do $b$ begin
       update public.departures set allocated_seats = 20, status = 'cancelled' where id = 'f0000000-0000-4000-8000-000000000702';
       raise exception 'rolled_back';
     end $b$ $$,
  'P0001', 'rolled_back', 'an agency cancels its own departure, bookings and all'
);
select lives_ok(
  $$ insert into public.departures (trip_id, departs_at, allocated_seats)
     values ('c0000000-0000-4000-8000-000000000701', now() + interval '9 days', 5) $$,
  'an agency adds a departure to its own trip'
);
select throws_ok(
  $$ delete from public.departures where id = 'f0000000-0000-4000-8000-000000000701' $$,
  '42501', null, 'an agency cannot delete a departure'
);
select throws_ok(
  $$ update public.departures set allocated_seats = 9 where id = 'f0000000-0000-4000-8000-000000000707' $$,
  '42501', null, 'an agency cannot change another agency''s seats'
);
select lives_ok(
  $$ update public.departures set allocated_seats = 9 where id = 'f0000000-0000-4000-8000-000000000706' $$,
  'an agency changes seats on its draft''s departure'
);
select throws_ok(
  $$ update public.departures set allocated_seats = 9 where id = 'f0000000-0000-4000-8000-000000000703' $$,
  'P0001', 'departure_departed', 'an agency cannot change seats once the departure left'
);
select lives_ok(
  $$ update public.departures set allocated_seats = 16, departs_at = departs_at + interval '1 hour'
     where id = 'f0000000-0000-4000-8000-000000000701' $$,
  'an agency moves and resizes its own upcoming departure that has no bookings'
);
update public.departures set cancelled_at = now() where id = 'f0000000-0000-4000-8000-000000000701';
select is(
  (select cancelled_at from public.departures where id = 'f0000000-0000-4000-8000-000000000701'),
  null,
  'the cancellation time is never set without cancelling'
);
select throws_ok(
  $$ update public.departures set trip_id = 'c0000000-0000-4000-8000-000000000702' where id = 'f0000000-0000-4000-8000-000000000701' $$,
  'P0001', 'immutable_column', 'an agency cannot move a departure to another of its own trips'
);
select throws_ok(
  $$ update public.departures set allocated_seats = 9 where id = 'f0000000-0000-4000-8000-000000000704' $$,
  'P0001', 'invalid_transition', 'an agency cannot change seats on its own cancelled departure'
);

-- ---------------------------------------------------------------- other callers get nothing (AC-11)
-- Spec 0011: an admin session passed the authenticator (aal2) and still exists in auth.sessions.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000070a1', '00000000-0000-4000-8000-0000000070a1', now(), now(), 'aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000070a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000070a1"}', true);
set local role authenticated;
select results_eq(
  $$ select (select count(*) from api.agency_profile())::int, (select count(*) from api.agency_trips())::int,
            (select count(*) from api.agency_departures())::int, (select count(*) from api.agency_bookings('recent'))::int $$,
  'values (0, 0, 0, 0)',
  'an admin gets no rows from the agency functions'
);
select throws_ok(
  $$ select * from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000701', 20) $$,
  'P0001', 'not_found', 'and the seat write answers not_found'
);
select results_eq(
  $$ select notes from public.agency_contacts where agency_id = 'a0000000-0000-4000-8000-000000000701' $$,
  $$ values ('Internal: slow to answer'::text) $$,
  'admins still read agency contacts, notes included'
);

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000070b3","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select results_eq(
  $$ select (select count(*) from api.agency_profile())::int, (select count(*) from api.agency_trips())::int,
            (select count(*) from api.agency_departures())::int, (select count(*) from api.agency_bookings('recent'))::int $$,
  'values (0, 0, 0, 0)',
  'a login on a temporary password gets no rows'
);
select throws_ok(
  $$ select * from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000701', 20) $$,
  'P0001', 'not_found', 'and its seat write answers not_found'
);
reset role;
select throws_ok(
  $$ update public.departures set allocated_seats = 20 where id = 'f0000000-0000-4000-8000-000000000701' $$,
  '42501', null, 'the guard refuses a login on a temporary password'
);

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000070b4","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select results_eq(
  $$ select (select count(*) from api.agency_profile())::int, (select count(*) from api.agency_trips())::int,
            (select count(*) from api.agency_departures())::int, (select count(*) from api.agency_bookings('recent'))::int $$,
  'values (0, 0, 0, 0)',
  'a disabled agency''s login gets no rows'
);
select throws_ok(
  $$ select * from api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000701', 20) $$,
  'P0001', 'not_found', 'and its seat write answers not_found'
);
reset role;
select throws_ok(
  $$ update public.departures set allocated_seats = 20 where id = 'f0000000-0000-4000-8000-000000000701' $$,
  '42501', null, 'the guard refuses a disabled agency''s login'
);

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000070b2","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select results_eq(
  $$ select (select string_agg(id::text, ',') from api.agency_trips()), (select string_agg(reference, ',') from api.agency_bookings())  $$,
  $$ values ('c0000000-0000-4000-8000-000000000704'::text, 'BK-PRT007'::text) $$,
  'the other agency sees only its own trip and booking'
);

select * from finish();
rollback;
