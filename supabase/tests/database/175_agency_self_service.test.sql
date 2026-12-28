-- Agency self service (owner, 2026-12-11): an agency login edits its public profile text, runs its
-- own trips (live at once, unless an admin hid the trip), uploads its trips' media, and the trip's
-- unlimited seats switch lifts the cap without breaking rule 1 when it is switched off again.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000175a1', 'self.admin@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000175b1', 'self.agency@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000001751', 'service-one', 'Service One'),
  ('a0000000-0000-4000-8000-000000001752', 'service-two', 'Service Two');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000175a1', 'admin', null, 'self.admin@test.local', 'Admin', false),
  ('00000000-0000-4000-8000-0000000175b1', 'agency', 'a0000000-0000-4000-8000-000000001751', 'self.agency@test.local', 'Agency', false);
-- Spec 0028: an agency login sells only once its payout details exist (sample number, nobody's).
insert into public.agency_payout_details (agency_id, method, account_name, account, created_by) values
  ('a0000000-0000-4000-8000-000000001751', 'vodafone_cash', 'Sample Agency', '01000000000', '00000000-0000-4000-8000-0000000175b1');
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000175a1', '00000000-0000-4000-8000-0000000175a1', now(), now(), 'aal2');

-- c1: agency one, ready to publish (photo registered); c2: agency two.
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select v.id::uuid, v.agency::uuid, d.id, v.slug, v.title, 'Summary', 'Description', 150000, 8, 'Dahab center'
from (values
  ('c0000000-0000-4000-8000-000000001751', 'a0000000-0000-4000-8000-000000001751', 'service-trip', 'Service trip'),
  ('c0000000-0000-4000-8000-000000001752', 'a0000000-0000-4000-8000-000000001752', 'service-other', 'Other trip')
) as v(id, agency, slug, title)
cross join (select id from public.destinations where slug = 'dahab') d;
insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  values
    ('media', 'trips/c0000000-0000-4000-8000-000000001751/e0000000-0000-4000-8000-000000001751.jpg', '{"mimetype": "image/jpeg", "size": 2000}')
) as f(bucket_id, name, metadata);
insert into public.trip_media (trip_id, kind, storage_path, width, height) values
  ('c0000000-0000-4000-8000-000000001751', 'photo', 'trips/c0000000-0000-4000-8000-000000001751/e0000000-0000-4000-8000-000000001751.jpg', 800, 600);
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000001751', 'c0000000-0000-4000-8000-000000001751', now() + interval '5 days', 2);

create function pg_temp.hold(p_dep uuid, p_adults integer, p_client text)
returns uuid language sql as $$
  select h.booking_id
  from api.checkout_create_hold(p_dep, p_adults, 0, p_client, 'en', 10, 24, 10, 2, 0, 24, null) h
$$;
create function pg_temp.available(p_dep uuid) returns integer language sql security definer as $$
  select c.available from private.departure_seat_counts(p_dep) c
$$;

-- ---------------------------------------------------------------- agency login: profile text
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000175b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

select results_eq(
  $$ with changed as (
       update public.agencies set name = 'Service One Tours', name_ar = 'رحلات', about = 'We run reef trips.',
         tagline = 'Reef trips', office_area = 'Dahab', founded_year = 2010
       where id = 'a0000000-0000-4000-8000-000000001751' returning 1)
     select count(*)::int from changed $$,
  'values (1)', 'an agency edits its own name and public profile text'
);
select throws_ok(
  $$ update public.agencies set about = 'Mail us at a@b.com' where id = 'a0000000-0000-4000-8000-000000001751' $$,
  'P0001', 'contact_in_text', 'the contact rule still applies to the agency''s own text'
);
select throws_ok(
  $$ update public.agencies set verified_at = now() where id = 'a0000000-0000-4000-8000-000000001751' $$,
  '42501', null, 'an agency never sets its own Verified mark'
);
select throws_ok(
  $$ update public.agencies set disabled_at = now(), disabled_reason = 'x' where id = 'a0000000-0000-4000-8000-000000001751' $$,
  '42501', null, 'an agency never disables itself'
);
select results_eq(
  $$ with changed as (update public.agencies set name = 'Hijacked' where id = 'a0000000-0000-4000-8000-000000001752' returning 1)
     select count(*)::int from changed $$,
  'values (0)', 'an agency cannot rename another agency'
);
select is_empty(
  $$ select 1 from public.agency_verifications $$,
  'an agency reads no verification records'
);

-- ---------------------------------------------------------------- agency login: trips
-- Spec 0031: a trip made before the form moves to it before the agency can publish it.
select throws_ok(
  $$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000001751' $$,
  'P0001', 'trip_form_required', 'an agency publishes through the form'
);
reset role;
select set_config('request.jwt.claims', '', true);
update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000001751';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000175b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ update public.trips set is_featured = true where id = 'c0000000-0000-4000-8000-000000001751' $$,
  'P0001', 'forbidden_column', 'an agency never features its trip'
);
select throws_ok(
  $$ update public.trips set status = 'unpublished', hidden_by_admin = true where id = 'c0000000-0000-4000-8000-000000001751' $$,
  'P0001', 'forbidden_column', 'an agency never sets the admin''s hide'
);
select results_eq(
  $$ with changed as (update public.trips set title = 'Hijacked' where id = 'c0000000-0000-4000-8000-000000001752' returning 1)
     select count(*)::int from changed $$,
  'values (0)', 'an agency cannot change another agency''s trip'
);
select throws_ok(
  $$ update public.trips set agency_id = 'a0000000-0000-4000-8000-000000001752' where id = 'c0000000-0000-4000-8000-000000001751' $$,
  'P0001', 'immutable_column', 'an agency cannot hand its trip to another agency'
);

-- ---------------------------------------------------------------- agency login: trip uploads
-- Spec 0027: uploads are reserved (api.reserve_media_upload), then confirmed by the server.
select lives_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000001751/e0000000-0000-4000-8000-000000001752.jpg', 'image/jpeg', 3000) $$,
  'an agency uploads a photo into its own trip''s folder'
);
select throws_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000001752/e0000000-0000-4000-8000-000000001753.jpg', 'image/jpeg', 3000) $$,
  '42501', null, 'an agency cannot upload into another agency''s trip folder'
);
select throws_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000001751/page.jpg', 'image/jpeg', 3000) $$,
  '42501', null, 'an agency uploads only under the names the app prepares'
);
select throws_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000001751/e0000000-0000-4000-8000-000000001751.jpg', 'image/jpeg', 3000) $$,
  'P0001', 'upload_refused', 'an agency cannot upload under a name a media row uses'
);
reset role;
select api.confirm_media_upload('trips/c0000000-0000-4000-8000-000000001751/e0000000-0000-4000-8000-000000001752.jpg', 'image/jpeg', 3000);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000175b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select lives_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height, slot) values
       ('c0000000-0000-4000-8000-000000001751', 'photo', 'trips/c0000000-0000-4000-8000-000000001751/e0000000-0000-4000-8000-000000001752.jpg', 1600, 1000, 'cover') $$,
  'an agency registers the photo it uploaded'
);
select lives_ok(
  $$ select api.reserve_media_upload(format('trips/c0000000-0000-4000-8000-000000001751/e0000000-0000-4000-8000-00000000176%s.jpg', n), 'image/jpeg', 1)
     from generate_series(1, 4) n $$,
  'four unused uploads fit'
);
select throws_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000001751/e0000000-0000-4000-8000-000000001765.jpg', 'image/jpeg', 1) $$,
  'P0001', 'upload_limit', 'a fifth unused upload is refused'
);

-- ---------------------------------------------------------------- admin hides the trip
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000175a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000175a1"}', true);
set local role authenticated;
select lives_ok(
  $$ update public.trips set status = 'unpublished', hidden_by_admin = true where id = 'c0000000-0000-4000-8000-000000001751' $$,
  'an admin hides a trip'
);
select is(
  (select status from public.trips where id = 'c0000000-0000-4000-8000-000000001751'),
  'unpublished', 'the hidden trip is off the site'
);

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000175b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000001751' $$,
  'P0001', 'trip_hidden_by_admin', 'the agency cannot publish a trip the admin hid'
);
select throws_ok(
  $$ update public.trips set unlimited_seats = true where id = 'c0000000-0000-4000-8000-000000001751' $$,
  'P0001', 'trip_form_required', 'nor switch on unlimited seats, which are no longer offered (spec 0031)'
);

-- An old trip that already had them keeps them.
reset role;
select set_config('request.jwt.claims', '', true);
update public.trips set unlimited_seats = true where id = 'c0000000-0000-4000-8000-000000001751';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000175a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000175a1"}', true);
set local role authenticated;
select lives_ok(
  $$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000001751' $$,
  'an admin publishes the hidden trip again'
);
select is(
  (select hidden_by_admin from public.trips where id = 'c0000000-0000-4000-8000-000000001751'),
  false, 'the admin''s publish lifts the hide'
);

-- ---------------------------------------------------------------- unlimited seats (rule 1)
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.available('f0000000-0000-4000-8000-000000001751'), 100000, 'an unlimited trip reports 100000 free seats');
select isnt(
  pg_temp.hold('f0000000-0000-4000-8000-000000001751', 5, repeat('a', 64)), null,
  'a hold larger than the allocation of 2 succeeds on an unlimited trip'
);
select throws_ok(
  $$ update public.trips set unlimited_seats = false where id = 'c0000000-0000-4000-8000-000000001751' $$,
  'P0001', 'allocation_below_floor', 'unlimited cannot be switched off while a departure holds more than its allocation'
);
select lives_ok(
  $$ update public.departures set allocated_seats = 1 where id = 'f0000000-0000-4000-8000-000000001751' $$,
  'an unlimited trip''s allocation has no floor'
);
select lives_ok(
  $$ update public.departures set allocated_seats = 6 where id = 'f0000000-0000-4000-8000-000000001751' $$,
  'raising the allocation to cover the held seats'
);
select lives_ok(
  $$ update public.trips set unlimited_seats = false where id = 'c0000000-0000-4000-8000-000000001751' $$,
  'then unlimited switches off'
);
select is(pg_temp.available('f0000000-0000-4000-8000-000000001751'), 1, 'the cap is back: 6 allocated, 5 held, 1 free');

select * from finish();
rollback;
