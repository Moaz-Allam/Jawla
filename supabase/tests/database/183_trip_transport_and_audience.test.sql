-- Trip transport details and audience (owner 2026-12-21, migration trip_transport_and_audience):
-- set on a trip made before the form (spec 0031); the contact rule covers the new texts; the map link takes
-- Google Maps addresses only; the audience takes the five known values, each once; anon reads them.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- ---------------------------------------------------------------- fixtures (no guards)
set local session_replication_role = replica;
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000183b1', 'ta.admin@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000001831', 'ta-one', 'TA One');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000183b1', 'admin', null, 'ta.admin@test.local', 'Admin', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000183b1', '00000000-0000-4000-8000-0000000183b1', now(), now(), 'aal2');
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area, status, first_published_at, published_at)
select 'c0000000-0000-4000-8000-000000001831', 'a0000000-0000-4000-8000-000000001831', d.id, 'ta-trip',
  'TA trip', 'Summary', 'Description', 100000, 4, 'Dahab', 'published', now(), now()
from public.destinations d where d.slug = 'dahab';
insert into public.trip_media (trip_id, kind, storage_path, width, height) values
  ('c0000000-0000-4000-8000-000000001831', 'photo',
   'trips/c0000000-0000-4000-8000-000000001831/e0000000-0000-4000-8000-000000001831.jpg', 800, 600);
set local session_replication_role = origin;

-- ---------------------------------------------------------------- an admin on an old trip (spec 0031: an agency uses the form)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000183b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000183b1"}', true);
set local role authenticated;

select lives_ok(
  $$ update public.trips set
       departure_location = 'Cairo',
       transport_to_destination = 'Air conditioned minibus from Cairo',
       transport_at_destination = '4x4 cars inside Siwa',
       meeting_point_map_url = 'https://maps.app.goo.gl/AbCdEf123',
       audience = array['families', 'couples'],
       min_age = 6
     where id = 'c0000000-0000-4000-8000-000000001831' $$,
  'an admin sets the transport details and audience of an old trip'
);
select is(
  (select array[departure_location, transport_at_destination, audience::text, min_age::text]
   from public.trips where id = 'c0000000-0000-4000-8000-000000001831'),
  array['Cairo', '4x4 cars inside Siwa', '{families,couples}', '6'],
  'and they are stored'
);

select throws_ok(
  $$ update public.trips set transport_to_destination = 'Call 01012345678 for the bus' where id = 'c0000000-0000-4000-8000-000000001831' $$,
  'P0001', 'contact_in_text', 'the contact rule covers the transport text'
);
select throws_ok(
  $$ update public.trips set departure_location = 'www.ta-tours.example' where id = 'c0000000-0000-4000-8000-000000001831' $$,
  'P0001', 'contact_in_text', 'and the departure location'
);
select throws_ok(
  $$ update public.trips set transport_at_destination = 'ask ta@example.com' where id = 'c0000000-0000-4000-8000-000000001831' $$,
  'P0001', 'contact_in_text', 'and the transport at the destination'
);

select lives_ok(
  $$ update public.trips set meeting_point_map_url = 'https://www.google.com/maps/place/Dahab/@28.49,34.51,15z' where id = 'c0000000-0000-4000-8000-000000001831' $$,
  'a google.com/maps link passes'
);
select lives_ok(
  $$ update public.trips set meeting_point_map_url = 'https://maps.google.com/?q=28.49,34.51' where id = 'c0000000-0000-4000-8000-000000001831' $$,
  'a maps.google.com link passes'
);
select throws_ok(
  $$ update public.trips set meeting_point_map_url = 'https://ta-tours.example/maps' where id = 'c0000000-0000-4000-8000-000000001831' $$,
  '23514', null, 'any other site is refused'
);
select throws_ok(
  $$ update public.trips set meeting_point_map_url = 'http://maps.app.goo.gl/AbCdEf123' where id = 'c0000000-0000-4000-8000-000000001831' $$,
  '23514', null, 'plain http is refused'
);
select throws_ok(
  $$ update public.trips set meeting_point_map_url = 'https://www.google.com.evil.example/maps' where id = 'c0000000-0000-4000-8000-000000001831' $$,
  '23514', null, 'a look alike host is refused'
);
select throws_ok(
  $$ update public.trips set meeting_point_map_url = 'https://www.google.com/mapsx' where id = 'c0000000-0000-4000-8000-000000001831' $$,
  '23514', null, 'a path that only starts with maps is refused'
);
select throws_ok(
  $$ update public.trips set meeting_point_map_url = 'https://www.google.com/maps/x y' where id = 'c0000000-0000-4000-8000-000000001831' $$,
  '23514', null, 'spaces are refused'
);

select throws_ok(
  $$ update public.trips set audience = array['pets'] where id = 'c0000000-0000-4000-8000-000000001831' $$,
  '23514', null, 'an unknown audience is refused'
);
select throws_ok(
  $$ update public.trips set audience = array['solo', 'solo'] where id = 'c0000000-0000-4000-8000-000000001831' $$,
  '23514', null, 'a repeated audience is refused'
);
select throws_ok(
  $$ update public.trips set min_age = 0 where id = 'c0000000-0000-4000-8000-000000001831' $$,
  '23514', null, 'a minimum age under 1 is refused'
);
select throws_ok(
  $$ update public.trips set min_age = 100 where id = 'c0000000-0000-4000-8000-000000001831' $$,
  '23514', null, 'a minimum age over 99 is refused'
);

-- ---------------------------------------------------------------- anon
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select is(
  (select array[departure_location, transport_to_destination, audience::text, min_age::text]
   from public.trips where id = 'c0000000-0000-4000-8000-000000001831'),
  array['Cairo', 'Air conditioned minibus from Cairo', '{families,couples}', '6'],
  'anon reads the new columns of a published trip'
);
select ok(
  (select meeting_point_map_url = 'https://maps.google.com/?q=28.49,34.51'
   from public.trips where id = 'c0000000-0000-4000-8000-000000001831'),
  'including the map link'
);

select * from finish();
rollback;
