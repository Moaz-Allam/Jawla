-- Spec 0025 (optional activities and trip notes, owner 2026-12-21), AC-1: an itinerary step's
-- optional flag and its whole EGP price (only on an optional step), up to 5 notes of 1 to 200
-- characters, the contact rule on notes, and anon's read.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

-- ---------------------------------------------------------------- fixtures (no guards)
set local session_replication_role = replica;
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000185b1', 'oa.admin@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000001851', 'oa-one', 'OA One');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000185b1', 'admin', null, 'oa.admin@test.local', 'Admin', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000185b1', '00000000-0000-4000-8000-0000000185b1', now(), now(), 'aal2');
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area, status, first_published_at, published_at)
select 'c0000000-0000-4000-8000-000000001851', 'a0000000-0000-4000-8000-000000001851', d.id, 'oa-trip',
  'OA trip', 'Summary', 'Description', 100000, 4, 'Aswan', 'published', now(), now()
from public.destinations d where d.slug = 'dahab';
insert into public.trip_media (trip_id, kind, storage_path, width, height) values
  ('c0000000-0000-4000-8000-000000001851', 'photo',
   'trips/c0000000-0000-4000-8000-000000001851/e0000000-0000-4000-8000-000000001851.jpg', 800, 600);
set local session_replication_role = origin;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000185b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000185b1"}', true);
set local role authenticated;

-- ---------------------------------------------------------------- itinerary
select lives_ok(
  $$ update public.trips set itinerary = '[
       {"title": "Felucca ride"},
       {"title": "Kayaking on the Nile", "optional": true, "amount_piasters": 35000},
       {"title": "Abu Simbel visit", "optional": true},
       {"title": "Lunch", "optional": false}
     ]' where id = 'c0000000-0000-4000-8000-000000001851' $$,
  'an admin marks steps optional, with or without a price'
);
select throws_ok(
  $$ update public.trips set itinerary = '[{"title": "Lunch", "amount_piasters": 35000}]'
     where id = 'c0000000-0000-4000-8000-000000001851' $$,
  '23514', null, 'a step that is not optional carries no price'
);
select throws_ok(
  $$ update public.trips set itinerary = '[{"title": "Lunch", "optional": false, "amount_piasters": 35000}]'
     where id = 'c0000000-0000-4000-8000-000000001851' $$,
  '23514', null, 'nor does one marked not optional'
);
select throws_ok(
  $$ update public.trips set itinerary = '[{"title": "Balloon", "optional": true, "amount_piasters": 35050}]'
     where id = 'c0000000-0000-4000-8000-000000001851' $$,
  '23514', null, 'a price is whole pounds'
);
select throws_ok(
  $$ update public.trips set itinerary = '[{"title": "Balloon", "optional": true, "amount_piasters": 0}]'
     where id = 'c0000000-0000-4000-8000-000000001851' $$,
  '23514', null, 'of at least one pound'
);
select throws_ok(
  $$ update public.trips set itinerary = '[{"title": "Balloon", "optional": true, "amount_piasters": "350"}]'
     where id = 'c0000000-0000-4000-8000-000000001851' $$,
  '23514', null, 'and a number'
);
select throws_ok(
  $$ update public.trips set itinerary = '[{"title": "Balloon", "optional": "yes"}]'
     where id = 'c0000000-0000-4000-8000-000000001851' $$,
  '23514', null, 'optional is true or false'
);

-- ---------------------------------------------------------------- notes
select lives_ok(
  $$ update public.trips set notes = array['Bring a passport copy', 'Single rooms on request']
     where id = 'c0000000-0000-4000-8000-000000001851' $$,
  'an admin writes notes'
);
select throws_ok(
  $$ update public.trips set notes = array['a', 'b', 'c', 'd', 'e', 'f']
     where id = 'c0000000-0000-4000-8000-000000001851' $$,
  '23514', null, 'at most 5 notes'
);
select throws_ok(
  $$ update public.trips set notes = array[repeat('x', 201)]
     where id = 'c0000000-0000-4000-8000-000000001851' $$,
  '23514', null, 'each at most 200 characters'
);
select throws_ok(
  $$ update public.trips set notes = array['  ']
     where id = 'c0000000-0000-4000-8000-000000001851' $$,
  '23514', null, 'and never empty'
);
select throws_ok(
  $$ update public.trips set notes = array[E'\u00a0\u200b\n']
     where id = 'c0000000-0000-4000-8000-000000001851' $$,
  '23514', null, 'nor only invisible characters'
);
select throws_ok(
  $$ update public.trips set notes = array[null::text]
     where id = 'c0000000-0000-4000-8000-000000001851' $$,
  '23514', null, 'nor null'
);
select throws_ok(
  $$ update public.trips set notes = array['Call 01012345678 to add a balloon ride']
     where id = 'c0000000-0000-4000-8000-000000001851' $$,
  'P0001', 'contact_in_text', 'the contact rule covers notes'
);

-- ---------------------------------------------------------------- anon reads
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select results_eq(
  $$ select notes, itinerary -> 1 ->> 'amount_piasters' from public.trips
     where id = 'c0000000-0000-4000-8000-000000001851' $$,
  $$ values (array['Bring a passport copy', 'Single rooms on request'], '35000') $$,
  'anon reads the notes and the optional step''s price'
);
reset role;
select ok(
  exists (
    select 1 from public.audit_log l
    where l.entity_type = 'trip' and l.entity_id = 'c0000000-0000-4000-8000-000000001851'
      and l.new_value ? 'notes'
  ),
  'a notes change is audited'
);
select ok(
  not has_function_privilege('anon', 'private.text_items_fit(text[], integer)', 'execute'),
  'anon cannot call the notes check helper'
);

select * from finish();
rollback;
