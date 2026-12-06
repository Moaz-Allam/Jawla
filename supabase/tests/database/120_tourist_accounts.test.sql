-- Spec 0012 (position 14), AC-7, AC-8, AC-10, AC-11, AC-14, AC-17, rules 3, 7, 9: tourist accounts.
-- A tourist (an auth user marked `app_metadata.account = 'tourist'`, email confirmed, no staff row)
-- sees, through three definer functions, only the bookings whose lead email is their own in the
-- My bookings states; reads nothing from any staff table; every staff function refuses them. Staff
-- rights need a password sign in (`amr`). A tourist marked user can never become staff. The daily
-- purge removes only unconfirmed tourists past 24 hours and audits the count.
begin;
create extension if not exists pgtap with schema extensions;
select plan(97);

-- ---------------------------------------------------------------- fixtures (system context)
-- T1 is written in mixed case on purpose: the match lowercases the Auth email.
insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at, created_at, recovery_sent_at, banned_until) values
  ('00000000-0000-4000-8000-0000000120a1', 'Tourist.One@Test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"tourist.one@test.local","provider":"email"}', now(), now(), now(), null),
  ('00000000-0000-4000-8000-0000000120a2', 'tourist.two@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"tourist.two@test.local","provider":"email"}', now(), now(), now(), null),
  ('00000000-0000-4000-8000-0000000120a3', 'tourist.unconfirmed@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"tourist.unconfirmed@test.local","provider":"email"}', null, now(), now(), null),
  ('00000000-0000-4000-8000-0000000120a4', 'tourist.banned@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"tourist.banned@test.local","provider":"email"}', now(), now(), now(), now() + interval '1 day'),
  ('00000000-0000-4000-8000-0000000120a5', 'tourist.staffed@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"tourist.staffed@test.local","provider":"email"}', now(), now(), now(), null),
  -- T6: the Auth email was moved to another address after sign up (security review H1).
  ('00000000-0000-4000-8000-0000000120a6', 'moved.target@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"tourist.six@test.local","provider":"email"}', now(), now(), now(), null),
  ('00000000-0000-4000-8000-0000000120b1', 'plain.user@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now(), null, null),
  ('00000000-0000-4000-8000-0000000120c1', 'tourist.admin@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now(), null, null),
  ('00000000-0000-4000-8000-0000000120c2', 'tourist.agency@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now(), null, null),
  -- Purge candidates (AC-14).
  ('00000000-0000-4000-8000-0000000120d1', 'purge.old@test.local', 'authenticated', 'authenticated', '{"account":"tourist"}', null, now() - interval '25 hours', now() - interval '25 hours', null),
  ('00000000-0000-4000-8000-0000000120d2', 'purge.recent.code@test.local', 'authenticated', 'authenticated', '{"account":"tourist"}', null, now() - interval '25 hours', now() - interval '1 hour', null),
  ('00000000-0000-4000-8000-0000000120d3', 'purge.confirmed@test.local', 'authenticated', 'authenticated', '{"account":"tourist"}', now() - interval '25 hours', now() - interval '25 hours', now() - interval '25 hours', null),
  ('00000000-0000-4000-8000-0000000120d4', 'purge.unmarked@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', null, now() - interval '25 hours', now() - interval '25 hours', null),
  ('00000000-0000-4000-8000-0000000120d5', 'purge.new@test.local', 'authenticated', 'authenticated', '{"account":"tourist"}', null, now() - interval '1 hour', null, null),
  ('00000000-0000-4000-8000-0000000120d6', 'purge.never.sent@test.local', 'authenticated', 'authenticated', '{"account":"tourist"}', null, now() - interval '25 hours', null, null);

insert into public.agencies (id, slug, name, name_ar) values
  ('a0000000-0000-4000-8000-000000000120', 'tourist-agency', 'Tourist Agency', 'وكالة السياح');

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000120c1', 'admin', null, 'tourist.admin@test.local', 'Tourist Admin', false),
  ('00000000-0000-4000-8000-0000000120c2', 'agency', 'a0000000-0000-4000-8000-000000000120', 'tourist.agency@test.local', 'Tourist Agency Staff', false);

-- Only a broken write (the guard skipped) could give a tourist a staff row; the match still refuses.
set local session_replication_role = replica;
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000120a5', 'admin', null, 'tourist.staffed@test.local', 'Staffed Tourist', false);
set local session_replication_role = origin;

insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000120c1', '00000000-0000-4000-8000-0000000120c1', now(), now(), 'aal2');

insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select 'c0000000-0000-4000-8000-000000000120', 'a0000000-0000-4000-8000-000000000120', d.id,
  'tourist-trip', 'Tourist trip', 'Summary', 'Description', 150000, 8, 'Dahab center'
from public.destinations d where d.slug = 'dahab';

-- Bookings in every state, written directly (replica mode skips the guards and the audit trigger).
set local session_replication_role = replica;
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000000120', 'c0000000-0000-4000-8000-000000000120', now() + interval '10 days', 40);

insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children,
  adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
  free_cancellation_hours, hold_expires_at, locale, lead_email, lead_phone, lead_nationality)
select b.id, b.reference, 'c0000000-0000-4000-8000-000000000120', 'f0000000-0000-4000-8000-000000000120',
  'a0000000-0000-4000-8000-000000000120', b.status, 2, 1, 150000, 100000, 400000, 0, now() + b.departs,
  24, now() + b.hold, 'en', b.email, '+201001234567', 'EG'
from (values
  ('b0000000-0000-4000-8000-000000012001'::uuid, 'BK-T00001', 'CONFIRMED', interval '20 days', interval '-1 day', 'tourist.one@test.local'),
  ('b0000000-0000-4000-8000-000000012002'::uuid, 'BK-T00002', 'CONFIRMED', interval '5 days', interval '-1 day', 'tourist.one@test.local'),
  ('b0000000-0000-4000-8000-000000012003'::uuid, 'BK-T00003', 'CONFIRMED', interval '-3 days', interval '-5 days', 'tourist.one@test.local'),
  ('b0000000-0000-4000-8000-000000012004'::uuid, 'BK-T00004', 'COMPLETED', interval '-10 days', interval '-12 days', 'tourist.one@test.local'),
  ('b0000000-0000-4000-8000-000000012005'::uuid, 'BK-T00005', 'ADMIN_CANCELLED', interval '7 days', interval '-1 day', 'tourist.one@test.local'),
  ('b0000000-0000-4000-8000-000000012006'::uuid, 'BK-T00006', 'CUSTOMER_CANCELLED', interval '-1 day', interval '-3 days', 'tourist.one@test.local'),
  ('b0000000-0000-4000-8000-000000012007'::uuid, 'BK-T00007', 'CHECKOUT_HOLD', interval '9 days', interval '8 minutes', 'tourist.one@test.local'),
  ('b0000000-0000-4000-8000-000000012008'::uuid, 'BK-T00008', 'PAYMENT_PENDING', interval '9 days', interval '8 minutes', 'tourist.one@test.local'),
  ('b0000000-0000-4000-8000-000000012009'::uuid, 'BK-T00009', 'CHECKOUT_HOLD', interval '9 days', interval '-1 hour', 'tourist.one@test.local'),
  ('b0000000-0000-4000-8000-00000001200a'::uuid, 'BK-T0000A', 'CONFIRMED', interval '30 days', interval '-1 day', 'tourist.one@test.local'),
  ('b0000000-0000-4000-8000-00000001200b'::uuid, 'BK-T0000B', 'AGENCY_CANCELLED', interval '-20 days', interval '-22 days', 'tourist.one@test.local'),
  ('b0000000-0000-4000-8000-000000012021'::uuid, 'BK-T20001', 'CONFIRMED', interval '8 days', interval '-1 day', 'tourist.two@test.local'),
  ('b0000000-0000-4000-8000-000000012031'::uuid, 'BK-T30001', 'CONFIRMED', interval '8 days', interval '-1 day', 'tourist.unconfirmed@test.local'),
  ('b0000000-0000-4000-8000-000000012041'::uuid, 'BK-T40001', 'CONFIRMED', interval '8 days', interval '-1 day', 'tourist.banned@test.local'),
  ('b0000000-0000-4000-8000-000000012051'::uuid, 'BK-T50001', 'CONFIRMED', interval '8 days', interval '-1 day', 'tourist.staffed@test.local'),
  ('b0000000-0000-4000-8000-000000012061'::uuid, 'BK-T60001', 'CONFIRMED', interval '8 days', interval '-1 day', 'plain.user@test.local'),
  ('b0000000-0000-4000-8000-000000012071'::uuid, 'BK-T70001', 'CONFIRMED', interval '8 days', interval '-1 day', 'tourist.admin@test.local'),
  ('b0000000-0000-4000-8000-000000012081'::uuid, 'BK-T80001', 'CONFIRMED', interval '8 days', interval '-1 day', 'moved.target@test.local')
) b(id, reference, status, departs, hold, email);

insert into public.booking_travelers (booking_id, position, full_name, type) values
  ('b0000000-0000-4000-8000-000000012001', 1, 'Lead Traveler', 'adult');

-- Payments and refunds: BK-T00005 has two refunds (the newer one REFUNDED), BK-T00006 one pending,
-- BK-T0000A a refunded duplicate payment (the booking stays confirmed, so it never labels the row).
insert into public.payments (id, booking_id, provider, provider_session_id, status, amount_piasters,
  paid_amount_piasters, paid_currency, paid_at, created_at) values
  ('e0000000-0000-4000-8000-000000012051', 'b0000000-0000-4000-8000-000000012005', 'fake', 's-t5a', 'REFUND_PENDING', 400000, 400000, 'EGP', now() - interval '3 days', now() - interval '3 days'),
  ('e0000000-0000-4000-8000-000000012052', 'b0000000-0000-4000-8000-000000012005', 'fake', 's-t5b', 'REFUNDED', 400000, 400000, 'EGP', now() - interval '2 days', now() - interval '2 days'),
  ('e0000000-0000-4000-8000-000000012061', 'b0000000-0000-4000-8000-000000012006', 'fake', 's-t6', 'REFUND_PENDING', 400000, 400000, 'EGP', now() - interval '4 days', now() - interval '4 days'),
  ('e0000000-0000-4000-8000-0000000120a1', 'b0000000-0000-4000-8000-00000001200a', 'fake', 's-tA1', 'PAID', 400000, 400000, 'EGP', now() - interval '2 days', now() - interval '2 days'),
  ('e0000000-0000-4000-8000-0000000120a2', 'b0000000-0000-4000-8000-00000001200a', 'fake', 's-tA2', 'REFUNDED', 400000, 400000, 'EGP', now() - interval '2 days', now() - interval '2 days');
insert into public.refunds (payment_id, booking_id, amount_piasters, currency, status, reason, refunded_at, created_at) values
  ('e0000000-0000-4000-8000-000000012052', 'b0000000-0000-4000-8000-000000012005', 400000, 'EGP', 'REFUNDED', 'booking_cancelled', now() - interval '1 day', now() - interval '1 day'),
  ('e0000000-0000-4000-8000-000000012051', 'b0000000-0000-4000-8000-000000012005', 400000, 'EGP', 'REFUND_PENDING', 'seats_unavailable', null, now() - interval '2 days'),
  ('e0000000-0000-4000-8000-000000012061', 'b0000000-0000-4000-8000-000000012006', 400000, 'EGP', 'REFUND_PENDING', 'booking_cancelled', null, now() - interval '1 day'),
  ('e0000000-0000-4000-8000-0000000120a2', 'b0000000-0000-4000-8000-00000001200a', 400000, 'EGP', 'REFUNDED', 'duplicate_payment', now() - interval '1 day', now() - interval '1 day');
set local session_replication_role = origin;

-- Stored files of the test agency in both buckets (AC-10: a tourist reads none of them).
insert into storage.objects (bucket_id, name, metadata) values
  ('media', 'agencies/c0000000-0000-4000-8000-000000000120/logo-120t.jpg', '{}'),
  ('verification', 'agencies/c0000000-0000-4000-8000-000000000120/licence-120t.pdf', '{}');

-- Rows of a table the current role can see (dynamic, run as that role).
create function pg_temp.visible_rows(p_table text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute format('select count(*) from public.%I', p_table) into n;
  return n;
end;
$$;

-- True when a statement raises, or returns no rows: either way the caller got nothing.
create function pg_temp.refused(q text) returns boolean language plpgsql as $$
declare n bigint;
begin
  execute format('select count(*) from (%s) x', q) into n;
  return n = 0;
exception when others then
  return true;
end;
$$;

-- The message (code) a statement raises, or null when it succeeds.
create function pg_temp.error_message(q text) returns text language plpgsql as $$
begin
  execute q;
  return null;
exception when others then
  return sqlerrm;
end;
$$;
grant execute on function pg_temp.visible_rows(text), pg_temp.refused(text), pg_temp.error_message(text) to authenticated, anon;

-- ---------------------------------------------------------------- grants and objects
select ok(has_function_privilege('authenticated', 'api.my_tourist_email()', 'execute'), 'signed in users may call my_tourist_email');
select ok(has_function_privilege('authenticated', 'api.my_bookings()', 'execute'), 'signed in users may call my_bookings');
select ok(has_function_privilege('authenticated', 'api.my_booking_access(text)', 'execute'), 'signed in users may call my_booking_access');
select ok(
  not has_function_privilege('anon', 'api.my_tourist_email()', 'execute')
    and not has_function_privilege('anon', 'api.my_bookings()', 'execute')
    and not has_function_privilege('anon', 'api.my_booking_access(text)', 'execute'),
  'anon cannot call any tourist function'
);
select ok(
  not has_function_privilege('service_role', 'api.my_tourist_email()', 'execute')
    and not has_function_privilege('service_role', 'api.my_bookings()', 'execute')
    and not has_function_privilege('service_role', 'api.my_booking_access(text)', 'execute'),
  'the secret key cannot call the tourist functions (they answer for the caller only)'
);
select ok(has_function_privilege('service_role', 'api.is_tourist_email(text)', 'execute'), 'the secret key may ask whether an email is a tourist account');
select ok(
  not has_function_privilege('authenticated', 'api.is_tourist_email(text)', 'execute')
    and not has_function_privilege('anon', 'api.is_tourist_email(text)', 'execute'),
  'nobody else may probe tourist emails'
);
select ok(
  not has_function_privilege('authenticated', 'private.tourist_email()', 'execute')
    and not has_function_privilege('anon', 'private.tourist_email()', 'execute')
    and not has_function_privilege('service_role', 'private.tourist_email()', 'execute'),
  'private.tourist_email is internal'
);
select ok(
  not has_function_privilege('authenticated', 'private.purge_unconfirmed_tourists()', 'execute')
    and not has_function_privilege('anon', 'private.purge_unconfirmed_tourists()', 'execute')
    and not has_function_privilege('service_role', 'private.purge_unconfirmed_tourists()', 'execute'),
  'only the database job runs the purge'
);
select ok(
  not has_function_privilege('authenticated', 'private.guard_staff_tourist()', 'execute'),
  'signed in users cannot call the tourist staff guard directly'
);
select has_index('public', 'bookings', 'bookings_lead_email_idx', 'bookings are indexed by lead email');
select results_eq(
  $$ select schedule, command from cron.job where jobname = 'purge-unconfirmed-tourists' $$,
  $$ values ('41 0 * * *'::text, 'select private.purge_unconfirmed_tourists()'::text) $$,
  'the purge runs daily'
);

-- ---------------------------------------------------------------- anon
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok('select * from api.my_bookings()', '42501', null, 'anon cannot list bookings');
select throws_ok($$ select api.my_booking_access('BK-T00001') $$, '42501', null, 'anon cannot check booking access');

-- ---------------------------------------------------------------- tourist one (code session)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000120a1","role":"authenticated","aal":"aal1","amr":[{"method":"otp","timestamp":1764460800}],"app_metadata":{"account":"tourist"}}', true);
set local role authenticated;

select is(api.my_tourist_email(), 'tourist.one@test.local', 'a confirmed tourist gets their lowercased email');
select results_eq(
  'select reference from api.my_bookings()',
  $$ values ('BK-T00002'::text), ('BK-T00001'), ('BK-T0000A'), ('BK-T00005'), ('BK-T00006'), ('BK-T00003'), ('BK-T00004'), ('BK-T0000B') $$,
  'upcoming confirmed bookings first (soonest first), then the rest by latest departure; holds, pending payments, and expired holds left out'
);
select results_eq(
  $$ select trip_title, agency_name, agency_name_ar, adults, children, total_piasters, status
     from api.my_bookings() where reference = 'BK-T00001' $$,
  $$ values ('Tourist trip'::text, 'Tourist Agency'::text, 'وكالة السياح'::text, 2, 1, 400000, 'CONFIRMED'::text) $$,
  'each row carries the live trip title and agency names and the booking snapshot'
);
select ok(
  (select departs_at from api.my_bookings() where reference = 'BK-T00002') between now() + interval '4 days' and now() + interval '6 days',
  'the departure time is the booking snapshot'
);
select is((select latest_refund_status from api.my_bookings() where reference = 'BK-T00005'), 'REFUNDED', 'the latest refund by time decides the label (REFUNDED after an older pending one)');
select is((select latest_refund_status from api.my_bookings() where reference = 'BK-T00006'), 'REFUND_PENDING', 'a pending refund is reported');
select is((select latest_refund_status from api.my_bookings() where reference = 'BK-T0000A'), null, 'a refunded duplicate payment never labels a confirmed booking');
select is((select latest_refund_status from api.my_bookings() where reference = 'BK-T00001'), null, 'no refund, no refund status');
select is(
  (select count(*)::integer from api.my_bookings() where reference in ('BK-T20001', 'BK-T30001', 'BK-T60001', 'BK-T70001')),
  0,
  'other emails'' bookings never show'
);

select ok(api.my_booking_access('BK-T00001'), 'access to an own confirmed booking');
select ok(api.my_booking_access('BK-T00004'), 'access to an own completed booking');
select ok(api.my_booking_access('BK-T00006'), 'access to an own cancelled booking');
select ok(not api.my_booking_access('BK-T00007'), 'no access to an own active hold');
select ok(not api.my_booking_access('BK-T00008'), 'no access to an own pending payment');
select ok(not api.my_booking_access('BK-T00009'), 'no access to an own expired hold');
select ok(not api.my_booking_access('BK-T20001'), 'no access to another tourist''s booking');
select ok(not api.my_booking_access('BK-T70001'), 'no access to a staff email''s booking');
select ok(not api.my_booking_access('BK-ZZZZZZ'), 'no access to an unknown reference');
select ok(not coalesce(api.my_booking_access(null), false), 'no access without a reference');

-- AC-10: nothing from any staff table, and every staff function refuses.
select is(
  array(
    select t from unnest(array[
      'agencies', 'agency_contacts', 'agency_media', 'agency_verification_items', 'agency_verifications',
      'audit_log', 'booking_notes', 'booking_travelers', 'bookings', 'departures', 'payment_events',
      'payments', 'rate_limits', 'refunds', 'settlements', 'staff_members', 'trip_media', 'trips'
    ]) t
    where pg_temp.refused(format('select 1 from public.%I', t)) is false
  ),
  '{}'::text[],
  'a tourist reads nothing from bookings, travelers, payments, refunds, staff, or agency tables'
);
select is(pg_temp.visible_rows('bookings'), 0::bigint, 'a tourist reads no booking rows, not even their own');
select ok(pg_temp.refused($$ select 1 from storage.objects where name like '%-120t.%' $$), 'a tourist reads no stored file, private or public');
select ok(private.current_staff() is null or (private.current_staff()).user_id is null, 'a tourist has no staff row');
select ok(not private.is_admin(), 'a tourist is not an admin');
select is(private.my_agency_id(), null, 'a tourist has no agency');
select is(private.my_user_id(), null, 'a tourist has no staff user id');
select ok(pg_temp.refused('select * from api.agency_profile()'), 'agency_profile refuses a tourist');
select ok(pg_temp.refused('select * from api.agency_trips()'), 'agency_trips refuses a tourist');
select ok(pg_temp.refused($$ select * from api.agency_bookings('upcoming', null, null, null, 25, 0) $$), 'agency_bookings refuses a tourist');
select ok(pg_temp.refused($$ select * from api.agency_departures('c0000000-0000-4000-8000-000000000120', false, null, 25, 0) $$), 'agency_departures refuses a tourist');
select isnt(pg_temp.error_message($$ select api.agency_set_departure_seats('f0000000-0000-4000-8000-000000000120', 50) $$), null, 'agency_set_departure_seats refuses a tourist');
select ok(pg_temp.refused($$ select * from api.admin_trip_departures('c0000000-0000-4000-8000-000000000120') $$), 'admin_trip_departures refuses a tourist');
select isnt(pg_temp.error_message($$ select api.admin_cancel_booking('b0000000-0000-4000-8000-000000012001', 'customer', 'Tourist asked', true, 100) $$), null, 'admin_cancel_booking refuses a tourist');
select isnt(pg_temp.error_message('select api.record_two_step_enrolled()'), null, 'record_two_step_enrolled refuses a tourist');
select is(
  pg_temp.error_message($$ insert into public.staff_members (user_id, role, email, display_name) values ('00000000-0000-4000-8000-0000000120a1', 'admin', 'tourist.one@test.local', 'Me') $$) is not null,
  true,
  'a tourist cannot make themselves staff'
);
reset role;
select is((select status from public.bookings where reference = 'BK-T00001'), 'CONFIRMED', 'the refused cancel changed nothing');
select is((select allocated_seats from public.departures where id = 'f0000000-0000-4000-8000-000000000120'), 40, 'the refused seat change changed nothing');

-- ---------------------------------------------------------------- tourist two
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000120a2","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select results_eq('select reference from api.my_bookings()', $$ values ('BK-T20001'::text) $$, 'another tourist sees only their own booking');
select ok(not api.my_booking_access('BK-T00001'), 'another tourist gets no access to tourist one''s booking');

-- ---------------------------------------------------------------- users who are not tourists
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000120a3","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select is(api.my_tourist_email(), null, 'an unconfirmed tourist has no email to match');
select is_empty('select reference from api.my_bookings()', 'an unconfirmed tourist sees no bookings');
select ok(not api.my_booking_access('BK-T30001'), 'an unconfirmed tourist gets no access');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000120a4","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select is(api.my_tourist_email(), null, 'a banned tourist has no email to match');
select is_empty('select reference from api.my_bookings()', 'a banned tourist sees no bookings');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000120a6","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select is(api.my_tourist_email(), null, 'a tourist whose email moved off the proved address has no email to match');
select is_empty('select reference from api.my_bookings()', 'a moved account sees none of the new address''s bookings');
select ok(not api.my_booking_access('BK-T80001'), 'a moved account gets no access to the new address''s booking');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000120a5","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select is(api.my_tourist_email(), null, 'a tourist mark with a staff row never counts as a tourist');
select is_empty('select reference from api.my_bookings()', 'a tourist mark with a staff row sees no bookings');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000120b1","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select is(api.my_tourist_email(), null, 'a user without the tourist mark is not a tourist');
select is_empty('select reference from api.my_bookings()', 'a user without the tourist mark sees no bookings');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000120c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000120c1","amr":[{"method":"totp","timestamp":1764460900},{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select is(api.my_tourist_email(), null, 'staff are never tourists');
select is_empty('select reference from api.my_bookings()', 'staff get no My bookings list, even for bookings made with their email');
select ok(not api.my_booking_access('BK-T70001'), 'staff get no tourist access');

-- ---------------------------------------------------------------- AC-17: staff need a password sign in
select ok(private.is_admin(), 'an admin signed in with a password and an authenticator is an admin');
select is((private.current_staff()).user_id, '00000000-0000-4000-8000-0000000120c1'::uuid, 'and has their staff row');
select isnt_empty($$ select id from public.agencies where id = 'a0000000-0000-4000-8000-000000000120' $$, 'and reads agencies');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000120c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000120c1","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select ok(not private.is_admin(), 'an admin email signed in with an emailed code (amr otp) is not an admin');
select is((private.current_staff()).user_id, null, 'an emailed code session gets no staff row');
select is(private.my_login_id(), null, 'an emailed code session cannot even read its own login');
select is_empty('select user_id from public.staff_members', 'an emailed code session reads no staff rows');
select is_empty($$ select id from public.agencies where id = 'a0000000-0000-4000-8000-000000000120' $$, 'an emailed code session reads no agencies');
select is_empty('select id from public.bookings', 'an emailed code session reads no bookings');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000120c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000120c1"}', true);
set local role authenticated;
select ok(not private.is_admin(), 'an admin token without amr is not an admin');
select is((private.current_staff()).user_id, null, 'a token without amr gets no staff row');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000120c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000120c1","amr":"password"}', true);
set local role authenticated;
select ok(not private.is_admin(), 'an amr claim that is not a list of methods counts as no password');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000120c2","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select is(private.my_agency_id(), 'a0000000-0000-4000-8000-000000000120'::uuid, 'agency staff signed in with a password get their agency');
select isnt_empty('select * from api.agency_profile()', 'and their agency profile');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000120c2","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select is(private.my_agency_id(), null, 'agency staff signed in with an emailed code get no agency');
select ok(pg_temp.refused('select * from api.agency_profile()'), 'and no agency profile');
select is_empty('select id from public.trips', 'and no trips');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000120c2","role":"authenticated"}', true);
set local role authenticated;
select is(private.my_agency_id(), null, 'agency staff with no amr get no agency');

-- ---------------------------------------------------------------- AC-11: tourists never become staff
reset role;
select set_config('request.jwt.claims', '', true);
select is(
  pg_temp.error_message($$ insert into public.staff_members (user_id, role, email, display_name, must_change_password)
    values ('00000000-0000-4000-8000-0000000120a2', 'admin', 'tourist.two@test.local', 'Tourist Two', false) $$),
  'tourist_account',
  'a staff row for a tourist marked user is refused with tourist_account'
);
select is(
  pg_temp.error_message($$ insert into public.staff_members (user_id, role, email, display_name, must_change_password)
    values ('00000000-0000-4000-8000-0000000120d4', 'admin', 'purge.unmarked@test.local', 'Unmarked', false) $$),
  null,
  'a staff row for an unmarked user is still allowed'
);
delete from public.staff_members where user_id = '00000000-0000-4000-8000-0000000120d4';

set local role service_role;
select ok(api.is_tourist_email('tourist.two@test.local'), 'is_tourist_email: a tourist account');
select ok(api.is_tourist_email('TOURIST.TWO@test.local'), 'is_tourist_email ignores case');
select ok(not api.is_tourist_email('tourist.admin@test.local'), 'is_tourist_email: a staff email is not');
select ok(not api.is_tourist_email('nobody@test.local'), 'is_tourist_email: an unknown email is not');
-- The staff message names the account that holds the address, even one moved there (it still
-- carries the mark, so the staff guard refuses it either way).
select ok(api.is_tourist_email('moved.target@test.local'), 'is_tourist_email: a tourist account moved onto an address still holds it');
reset role;

-- ---------------------------------------------------------------- AC-14: the purge
create temporary table purge_expected as
  select count(*)::integer as n from auth.users u
  where u.raw_app_meta_data ->> 'account' = 'tourist' and u.email_confirmed_at is null
    and u.created_at < now() - interval '24 hours'
    and (u.recovery_sent_at is null or u.recovery_sent_at < now() - interval '24 hours');
select is(private.purge_unconfirmed_tourists(), (select n from purge_expected), 'the purge returns how many it removed');
select is(
  array(select email from auth.users where id in (
    '00000000-0000-4000-8000-0000000120d1', '00000000-0000-4000-8000-0000000120d2', '00000000-0000-4000-8000-0000000120d3',
    '00000000-0000-4000-8000-0000000120d4', '00000000-0000-4000-8000-0000000120d5', '00000000-0000-4000-8000-0000000120d6',
    '00000000-0000-4000-8000-0000000120a3') order by email),
  array['purge.confirmed@test.local', 'purge.new@test.local', 'purge.recent.code@test.local', 'purge.unmarked@test.local',
    'tourist.unconfirmed@test.local']::varchar[],
  'it removes unconfirmed tourists created and last sent a code over 24 hours ago, and keeps the rest'
);
select results_eq(
  $$ select actor_role, actor_user_id, entity_type, (new_value ->> 'count')::integer, new_value::text like '%@%'
     from public.audit_log where action = 'tourist.purged_unconfirmed' and occurred_at = now() $$,
  $$ select 'system'::text, null::uuid, 'tourist'::text, n, false from purge_expected $$,
  'one audit entry by system with the count and no email'
);
select is((select count(*)::integer from public.bookings where reference like 'BK-T%'), 18, 'bookings are never touched by the purge');

select * from finish();
rollback;
