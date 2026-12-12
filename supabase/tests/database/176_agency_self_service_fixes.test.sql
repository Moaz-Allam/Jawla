-- Agency self service review fixes (2026-12-11): trip text follows the contact rule; a departure
-- cancelled with confirmed bookings never strands a paid tourist (no completion, no payout, admin
-- cancel and refund at any time, listed for admins); an agency keeps at most 20 drafts.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

-- ---------------------------------------------------------------- fixtures (no guards)
set local session_replication_role = replica;
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000176a1', 'fix.admin@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000176b1', 'fix.agency@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000001761', 'fix-one', 'Fix One'),
  ('a0000000-0000-4000-8000-000000001762', 'fix-two', 'Fix Two');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000176a1', 'admin', null, 'fix.admin@test.local', 'Admin', false),
  ('00000000-0000-4000-8000-0000000176b1', 'agency', 'a0000000-0000-4000-8000-000000001761', 'fix.agency@test.local', 'Agency', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000176a1', '00000000-0000-4000-8000-0000000176a1', now(), now(), 'aal2');
-- c1 unpublished (no photo), with text an admin wrote long ago that the rule would refuse today.
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area, pickup_instructions, status, first_published_at, published_at)
select 'c0000000-0000-4000-8000-000000001761', 'a0000000-0000-4000-8000-000000001761', d.id, 'fix-trip',
  'Fix trip', 'Summary', 'Description', 100000, 4, 'Dahab', 'Call 01012345678 at pickup', 'unpublished', now(), now()
from public.destinations d where d.slug = 'dahab';
-- c2: another agency's draft.
insert into public.trips (id, agency_id, destination_id, slug, title)
select 'c0000000-0000-4000-8000-000000001762', 'a0000000-0000-4000-8000-000000001762', d.id, 'fix-other', 'Other'
from public.destinations d where d.slug = 'dahab';
-- d1 cancelled and past its departure + 24 hours; d2 scheduled and past it; d3 cancelled, tomorrow.
insert into public.departures (id, trip_id, departs_at, allocated_seats, status, cancelled_at) values
  ('f0000000-0000-4000-8000-000000001761', 'c0000000-0000-4000-8000-000000001761', now() - interval '3 days', 10, 'cancelled', now() - interval '4 days'),
  ('f0000000-0000-4000-8000-000000001762', 'c0000000-0000-4000-8000-000000001761', now() - interval '3 days', 10, 'scheduled', null),
  ('f0000000-0000-4000-8000-000000001763', 'c0000000-0000-4000-8000-000000001761', now() + interval '1 day', 10, 'cancelled', now());
insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children,
  adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
  free_cancellation_hours, hold_expires_at, hold_extended, locale, lead_email, lead_phone, lead_nationality, confirmed_at)
select v.id::uuid, v.ref, d.trip_id, d.id, 'a0000000-0000-4000-8000-000000001761', 'CONFIRMED', 2, 0,
  100000, 100000, 200000, 0, d.departs_at, 24, d.departs_at - interval '10 days', true, 'en', 'fix@example.com', '+201001234567', 'EG', now() - interval '10 days'
from (values
  ('b0000000-0000-4000-8000-000000001761', 'BK-FXC001', 'f0000000-0000-4000-8000-000000001761'),
  ('b0000000-0000-4000-8000-000000001762', 'BK-FXC002', 'f0000000-0000-4000-8000-000000001762'),
  ('b0000000-0000-4000-8000-000000001763', 'BK-FXC003', 'f0000000-0000-4000-8000-000000001763')
) as v(id, ref, dep)
join public.departures d on d.id = v.dep::uuid;
insert into public.payments (booking_id, provider, provider_session_id, checkout_url, provider_payment_id,
  status, amount_piasters, paid_amount_piasters, paid_currency, paid_at)
select b.id, 'fake', 'cs_fix_' || right(b.reference, 1), 'https://pay.example/fix', 'pi_fix_' || right(b.reference, 1),
  'PAID', 200000, 200000, 'EGP', now() - interval '10 days'
from public.bookings b where b.trip_id = 'c0000000-0000-4000-8000-000000001761';
insert into public.settlements (booking_id, agency_id, gross_piasters, commission_piasters, amount_piasters, status, eligible_at)
select b.id, b.agency_id, 200000, 0, 200000,
  case when b.reference = 'BK-FXC003' then 'ELIGIBLE' else 'NOT_ELIGIBLE' end, b.departs_at - interval '24 hours'
from public.bookings b where b.trip_id = 'c0000000-0000-4000-8000-000000001761';
-- 20 drafts for the cap.
insert into public.trips (agency_id, destination_id, slug, title)
select 'a0000000-0000-4000-8000-000000001761', d.id, 'fix-draft-' || n, 'Draft ' || n
from generate_series(1, 20) n cross join (select id from public.destinations where slug = 'dahab') d;
set local session_replication_role = origin;

-- ---------------------------------------------------------------- the operations job
select lives_ok($$ select * from private.operations_tick() $$, 'the operations job runs');
select is((select status from public.bookings where reference = 'BK-FXC002'), 'COMPLETED',
  'a booking on a departure that ran still completes');
select is((select status from public.bookings where reference = 'BK-FXC001'), 'CONFIRMED',
  'a booking on a cancelled departure never completes');
select is(
  (select s.status from public.settlements s join public.bookings b on b.id = s.booking_id where b.reference = 'BK-FXC001'),
  'NOT_ELIGIBLE', 'and its settlement never becomes payable');

-- ---------------------------------------------------------------- admin
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000176a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000176a1"}', true);
set local role authenticated;
select results_eq(
  $$ select reference from api.admin_bookings_on_cancelled_departures()
     where reference like 'BK-FXC%' order by reference $$,
  $$ values ('BK-FXC001'), ('BK-FXC003') $$,
  'admins see the confirmed bookings waiting on cancelled departures'
);
select throws_ok(
  $$ update public.settlements s set status = 'PROCESSING'
     from public.bookings b where b.id = s.booking_id and b.reference = 'BK-FXC003' $$,
  'P0001', 'refund_review_pending', 'a payable settlement on a cancelled departure is never processed'
);
select is(
  (select c.outcome from api.admin_cancel_booking(
    'b0000000-0000-4000-8000-000000001761', 'agency', 'Departure cancelled by the agency', false, 100) c),
  'cancelled', 'an admin cancels it past departure + 24 hours because the departure was cancelled'
);
select is(
  (select r.status from public.refunds r where r.booking_id = 'b0000000-0000-4000-8000-000000001761'),
  'REFUND_PENDING', 'with a full refund'
);
select throws_ok(
  $$ select * from api.admin_cancel_booking(
    'b0000000-0000-4000-8000-000000001762', 'agency', 'Too late', false, 100) $$,
  'P0001', 'booking_not_cancellable', 'a past booking on a departure that ran still is not cancellable'
);

-- ---------------------------------------------------------------- trip text (admin too)
select throws_ok(
  $$ update public.trips set description = 'Book direct at www.fix-tours.example' where id = 'c0000000-0000-4000-8000-000000001761' $$,
  'P0001', 'contact_in_text', 'an admin cannot put a web address in a trip either'
);
select lives_ok(
  $$ update public.trips set summary = 'New summary' where id = 'c0000000-0000-4000-8000-000000001761' $$,
  'text already there is not checked again when another field changes'
);

-- ---------------------------------------------------------------- agency
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000176b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ select * from api.admin_bookings_on_cancelled_departures() $$,
  '42501', 'forbidden', 'agencies do not read the admin list'
);
select throws_ok(
  $$ update public.trips set title_ar = 'اتصل 01012345678' where id = 'c0000000-0000-4000-8000-000000001761' $$,
  'P0001', 'contact_in_text', 'an agency cannot put a phone number in the Arabic title'
);
select throws_ok(
  $$ update public.trips set itinerary = '[{"title": "Meet", "details": "Mail us: tours@fix.example"}]' where id = 'c0000000-0000-4000-8000-000000001761' $$,
  'P0001', 'contact_in_text', 'nor an email in an itinerary step'
);
select throws_ok(
  $$ update public.trips set extra_costs = '[{"label": "Fee, see fixtours.com", "mandatory": false, "per": "person"}]' where id = 'c0000000-0000-4000-8000-000000001761' $$,
  'P0001', 'contact_in_text', 'nor a web address in an extra cost'
);
select lives_ok(
  $$ update public.trips set included_other = array['1','2','3','4','5','6','7','8','9','10'] where id = 'c0000000-0000-4000-8000-000000001761' $$,
  'numbered list items are not read as a phone number'
);
select throws_ok(
  $$ update public.trips set included_other = array[repeat('x', 101)] where id = 'c0000000-0000-4000-8000-000000001761' $$,
  'P0001', 'invalid_input', 'a list item has at most 100 characters'
);
select throws_ok(
  $$ insert into public.trips (agency_id, destination_id, slug, title)
     select 'a0000000-0000-4000-8000-000000001761', id, 'fix-draft-21', 'Draft 21' from public.destinations where slug = 'dahab' $$,
  'P0001', 'too_many_drafts', 'an agency keeps at most 20 drafts'
);
select results_eq(
  $$ with gone as (delete from public.trips where slug = 'fix-draft-1' returning 1) select count(*)::int from gone $$,
  'values (1)', 'it deletes a draft of its own to make room'
);
select results_eq(
  $$ with gone as (delete from public.trips where id = 'c0000000-0000-4000-8000-000000001762' returning 1) select count(*)::int from gone $$,
  'values (0)', 'nor another agency''s draft'
);
select throws_ok(
  $$ delete from public.trips where id = 'c0000000-0000-4000-8000-000000001761' $$,
  'P0001', 'trip_was_published', 'a trip that was ever published is never deleted'
);
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height)
     values ('c0000000-0000-4000-8000-000000001762', 'photo', 'trips/c0000000-0000-4000-8000-000000001762/e0000000-0000-4000-8000-000000001762.jpg', 800, 600) $$,
  '42501', null, 'an agency adds no media to another agency''s trip'
);
select lives_ok(
  $$ update public.agencies set tagline = 'Reef days' where id = 'a0000000-0000-4000-8000-000000001761' $$,
  'an agency edits its own tagline'
);

-- ---------------------------------------------------------------- audit and a disabled agency
reset role;
select set_config('request.jwt.claims', '', true);
select results_eq(
  $$ select actor_role, action from public.audit_log
     where entity_type = 'agency' and entity_id = 'a0000000-0000-4000-8000-000000001761' and new_value ? 'tagline'
     order by id desc limit 1 $$,
  $$ values ('agency', 'agency.updated') $$,
  'the agency''s own profile edit is audited with the agency as actor'
);
update public.agencies set disabled_at = now(), disabled_reason = 'Test' where id = 'a0000000-0000-4000-8000-000000001761';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000176b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select results_eq(
  $$ with changed as (update public.trips set summary = 'Disabled' where agency_id = 'a0000000-0000-4000-8000-000000001761' returning 1)
     select count(*)::int from changed $$,
  'values (0)', 'a disabled agency''s login changes no trip'
);

select * from finish();
rollback;
