-- Spec 0003 AC-1, AC-10, AC-15, AC-19 (database half), rule 3: who can read and write destinations,
-- trips, trip media, agency contacts, and the `media` bucket. Column and table privileges are
-- asserted directly, so a later grant that widens anon's access fails here.
begin;
create extension if not exists pgtap with schema extensions;
select plan(54);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin.a@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b1', 'user.one@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b2', 'user.two@test.local', 'authenticated', 'authenticated');

insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000001', 'agency-one', 'Agency One'),
  ('a0000000-0000-4000-8000-000000000002', 'agency-two', 'Agency Two'),
  ('a0000000-0000-4000-8000-000000000003', 'agency-three', 'Agency Three');

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin', null, 'admin.a@test.local', 'Admin A', false),
  ('00000000-0000-4000-8000-0000000000b1', 'agency', 'a0000000-0000-4000-8000-000000000001', 'user.one@test.local', 'User One', false),
  ('00000000-0000-4000-8000-0000000000b2', 'agency', 'a0000000-0000-4000-8000-000000000002', 'user.two@test.local', 'User Two', false);

insert into public.agency_contacts (agency_id, phone, email) values
  ('a0000000-0000-4000-8000-000000000001', '+20 100 000 0001', 'one@agency.test'),
  ('a0000000-0000-4000-8000-000000000002', '+20 100 000 0002', 'two@agency.test');

-- c1 published (agency one), c2 draft (agency one), c3 unpublished (agency one),
-- c4 published by agency three, which is then disabled.
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select v.id::uuid, v.agency::uuid, d.id, v.slug, v.title, 'Summary', 'Description', 150000, 8, 'Dahab center'
from (values
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'access-published', 'Published'),
  ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'access-draft', 'Draft'),
  ('c0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'access-unpublished', 'Unpublished'),
  ('c0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000003', 'access-hidden', 'Hidden')
) as v(id, agency, slug, title)
cross join (select id from public.destinations where slug = 'dahab') d;

insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  select 'media', format('trips/%s/e0000000-0000-4000-8000-00000000000%s.jpg', t, n), '{"mimetype": "image/jpeg", "size": 2000}'
  from (values
    ('c0000000-0000-4000-8000-000000000001', '1'),
    ('c0000000-0000-4000-8000-000000000002', '2'),
    ('c0000000-0000-4000-8000-000000000003', '3'),
    ('c0000000-0000-4000-8000-000000000004', '4')
  ) as v(t, n)
) as f(bucket_id, name, metadata);

insert into public.trip_media (id, trip_id, kind, storage_path, width, height)
select format('d0000000-0000-4000-8000-00000000000%s', n)::uuid, t::uuid, 'photo',
  format('trips/%s/e0000000-0000-4000-8000-00000000000%s.jpg', t, n), 1600, 1200
from (values
  ('c0000000-0000-4000-8000-000000000001', '1'),
  ('c0000000-0000-4000-8000-000000000002', '2'),
  ('c0000000-0000-4000-8000-000000000003', '3'),
  ('c0000000-0000-4000-8000-000000000004', '4')
) as v(t, n);

update public.trips set status = 'published'
  where id in ('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000004');
update public.trips set status = 'unpublished' where id = 'c0000000-0000-4000-8000-000000000003';
update public.agencies set disabled_at = now(), disabled_reason = 'Test: disabled agency'
  where id = 'a0000000-0000-4000-8000-000000000003';

-- ---------------------------------------------------------------- privileges (AC-15)
select is(
  array(
    select c.table_name || '.' || c.column_name
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name in ('destinations', 'agencies', 'trips', 'trip_media', 'agency_contacts')
      and has_column_privilege('anon', format('public.%I', c.table_name), c.column_name, 'SELECT')
    order by 1
  ),
  array[
    'agencies.about', 'agencies.disabled_at', 'agencies.founded_year', 'agencies.id', 'agencies.logo_path',
    'agencies.name', 'agencies.name_ar', 'agencies.office_area', 'agencies.slug', 'agencies.tagline', 'agencies.verified_at',
    'destinations.id', 'destinations.image_credit', 'destinations.image_credit_url', 'destinations.image_path', 'destinations.name', 'destinations.name_ar', 'destinations.slug',
    'trip_media.byte_size', 'trip_media.caption', 'trip_media.created_at', 'trip_media.height', 'trip_media.id',
    'trip_media.kind', 'trip_media.on_page', 'trip_media.position', 'trip_media.poster_path', 'trip_media.review', 'trip_media.slot',
    'trip_media.storage_path',
    'trip_media.trip_id', 'trip_media.width',
    'trips.activity_type', 'trips.agency_id', 'trips.audience', 'trips.child_max_age', 'trips.child_price_per_person_piasters', 'trips.created_at', 'trips.departure_location', 'trips.description', 'trips.description_ar', 'trips.destination_id', 'trips.difficulty', 'trips.duration_days',
    'trips.duration_hours', 'trips.duration_nights', 'trips.extra_costs', 'trips.first_published_at', 'trips.group_max', 'trips.group_min', 'trips.id',
    'trips.incl_accommodation', 'trips.incl_entry_tickets', 'trips.incl_equipment', 'trips.incl_guide',
    'trips.incl_meals', 'trips.incl_transport', 'trips.included_other', 'trips.is_featured', 'trips.itinerary', 'trips.kind',
    'trips.meeting_point_map_url', 'trips.min_age', 'trips.not_included_other', 'trips.notes', 'trips.page', 'trips.pickup_area', 'trips.pickup_instructions',
    'trips.price_per_person_piasters', 'trips.published_at', 'trips.slug', 'trips.standard', 'trips.status', 'trips.summary', 'trips.summary_ar',
    'trips.title', 'trips.title_ar', 'trips.transport_at_destination', 'trips.transport_to_destination',
    'trips.updated_at'
  ],
  'anon can read exactly the public columns: no created_by, contacts, or disabled_reason'
);

select is_empty(
  $$ select t, p
     from unnest(array['public.destinations', 'public.agencies', 'public.trips', 'public.trip_media', 'public.agency_contacts']) t,
          unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege('anon', t, p)
        or (p in ('INSERT', 'UPDATE', 'REFERENCES') and has_any_column_privilege('anon', t, p)) $$,
  'anon holds no write, truncate, or other rights on these tables'
);

select is_empty(
  $$ select r, t
     from unnest(array['authenticated', 'service_role']) r,
          unnest(array['public.destinations', 'public.trips', 'public.trip_media', 'public.agency_contacts']) t
     where has_table_privilege(r, t, 'TRUNCATE') or has_table_privilege(r, t, 'TRIGGER')
        or has_table_privilege(r, t, 'REFERENCES') $$,
  'signed in users and the secret key cannot truncate the new tables'
);

select is(
  array(
    select c.column_name::text from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'trip_media'
      and has_column_privilege('authenticated', 'public.trip_media', c.column_name, 'UPDATE')
    order by 1
  ),
  array['approved_for', 'caption', 'position', 'reject_reason', 'review'],
  'after upload only a media row''s position, caption, and check can be updated'
);

select ok(
  not has_table_privilege('authenticated', 'public.destinations', 'DELETE')
    and not has_table_privilege('service_role', 'public.destinations', 'DELETE'),
  'nobody can delete a destination through the API'
);

select results_eq(
  $$ select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'media' $$,
  $$ values (true, 26214400::bigint, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4']) $$,
  'the media bucket is public, capped at 25 MB, and takes only JPEG, PNG, WebP, and MP4'
);

-- ---------------------------------------------------------------- anonymous
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

select results_eq(
  $$ select slug from public.destinations
     where slug in ('dahab', 'siwa', 'marsa-alam', 'hurghada', 'luxor', 'aswan') order by slug $$,
  $$ values ('aswan'), ('dahab'), ('hurghada'), ('luxor'), ('marsa-alam'), ('siwa') $$,
  'anon reads the seeded destinations (AC-1)'
);
select throws_ok('select * from public.destinations', '42501', null, 'anon cannot select * from destinations');
select results_eq(
  $$ select id from public.trips where id::text like 'c0000000-%' $$,
  $$ values ('c0000000-0000-4000-8000-000000000001'::uuid) $$,
  'anon reads only published trips of active agencies: no draft, unpublished, or disabled agency trip'
);
select is_empty(
  $$ select 1 from public.trips where slug in ('access-draft', 'access-unpublished', 'access-hidden') $$,
  'anon cannot read a hidden trip by slug either'
);
select throws_ok('select * from public.trips', '42501', null, 'anon cannot select * from trips');
select throws_ok('select created_by from public.trips', '42501', null, 'anon cannot read who created a trip');
select results_eq(
  $$ select trip_id from public.trip_media where trip_id::text like 'c0000000-%' $$,
  $$ values ('c0000000-0000-4000-8000-000000000001'::uuid) $$,
  'anon reads only the media of visible trips'
);
select results_eq(
  $$ select id from public.agencies where id::text like 'a0000000-%' order by id $$,
  $$ values ('a0000000-0000-4000-8000-000000000001'::uuid), ('a0000000-0000-4000-8000-000000000002'::uuid) $$,
  'anon reads active agencies only'
);
select is_empty(
  $$ select 1 from public.agencies where disabled_at is not null $$,
  'every agency anon can see has an empty disabled_at'
);
select throws_ok('select disabled_reason from public.agencies', '42501', null, 'anon cannot read disabled_reason');
select throws_ok('select * from public.agency_contacts', '42501', null, 'anon cannot read agency contacts');
select throws_ok(
  $$ insert into public.trips (agency_id, destination_id, slug, title)
     values ('a0000000-0000-4000-8000-000000000001', (select id from public.destinations where slug = 'dahab'), 'anon-trip', 'Anon') $$,
  '42501', null, 'anon cannot create trips'
);
select throws_ok(
  $$ select 1 from private.media_objects $$,
  '42501', null, 'anon cannot read the record of media files'
);
select throws_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000a0.jpg', 'image/jpeg', 10) $$,
  '42501', null, 'anon cannot upload media'
);

-- ---------------------------------------------------------------- agency user one
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

-- Owner 2026-12-11: an agency reads, writes, and uploads for its own trips only.
select results_eq(
  'select count(*)::int from public.trips', 'values (3)', 'agency user reads its own trips in any status, and only those'
);
select results_eq(
  'select count(*)::int from public.trip_media', 'values (3)', 'agency user reads its own trips'' media only'
);
select ok(
  (select count(*) from public.destinations where slug in ('dahab', 'siwa', 'marsa-alam', 'hurghada', 'luxor', 'aswan')) = 6,
  'agency user reads destinations'
);
-- Spec 0007 AC-10: contacts reach the agency only through api.agency_profile() (never our notes).
select is_empty(
  'select agency_id, phone from public.agency_contacts',
  'agency user reads no contacts row directly (spec 0007: through api.agency_profile, without notes)'
);
select results_eq(
  $$ with changed as (
       update public.agency_contacts set phone = '+20 199 999 9999'
       where agency_id = 'a0000000-0000-4000-8000-000000000001' returning 1)
     select count(*)::int from changed $$,
  'values (0)',
  'agency user cannot change their contacts'
);
select throws_ok(
  $$ insert into public.agency_contacts (agency_id, phone) values ('a0000000-0000-4000-8000-000000000001', '+20 100 000 0003') $$,
  '42501', null, 'agency user cannot create contacts'
);
select throws_ok(
  $$ insert into public.trips (agency_id, destination_id, slug, title)
     values ('a0000000-0000-4000-8000-000000000002', (select id from public.destinations where slug = 'dahab'), 'agency-trip-other', 'Agency') $$,
  '42501', null, 'agency user cannot create a trip for another agency'
);
select lives_ok(
  $$ insert into public.trips (agency_id, destination_id, slug, title)
     values ('a0000000-0000-4000-8000-000000000001', (select id from public.destinations where slug = 'dahab'), 'agency-trip', 'Agency') $$,
  'agency user creates a trip for its own agency'
);
select results_eq(
  $$ with changed as (update public.trips set title = 'Hijacked' where agency_id <> 'a0000000-0000-4000-8000-000000000001' returning 1)
     select count(*)::int from changed $$,
  'values (0)',
  'agency user cannot change another agency''s trips'
);
select throws_ok(
  $$ insert into public.destinations (slug, name) values ('rogue', 'Rogue') $$,
  '42501', null, 'agency user cannot create destinations'
);
select throws_ok(
  $$ select 1 from private.media_objects $$,
  '42501', null, 'agency user cannot read the record of media files'
);
select throws_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000000004/e0000000-0000-4000-8000-0000000000a4.jpg', 'image/jpeg', 10) $$,
  '42501', null, 'agency user cannot upload into another agency''s trip folder'
);
select throws_ok(
  $$ select api.reserve_media_upload('trips/agency/x.jpg', 'image/jpeg', 10) $$,
  '42501', null, 'agency user cannot upload outside a trip or agency folder'
);
select results_eq(
  $$ select count(*)::int from api.release_media_files(array(
       select format('trips/c0000000-0000-4000-8000-00000000000%s/e0000000-0000-4000-8000-00000000000%s.jpg', n, n)
       from generate_series(1, 4) n)) $$,
  'values (0)',
  'agency user cannot delete files in use or in another agency''s folder'
);

-- ---------------------------------------------------------------- agency user two
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

select is_empty(
  $$ select 1 from public.agency_contacts where agency_id = 'a0000000-0000-4000-8000-000000000001' $$,
  'another agency cannot read agency one''s contacts'
);

-- ---------------------------------------------------------------- admin
reset role;
-- Spec 0011: an admin session passed the authenticator (aal2) and still exists in auth.sessions.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', now(), now(), 'aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;

select results_eq(
  $$ select count(*)::int from public.trips where id::text like 'c0000000-%' $$,
  'values (4)', 'admin reads every trip in any status'
);
select results_eq(
  $$ select count(*)::int from public.trip_media where trip_id::text like 'c0000000-%' $$,
  'values (4)', 'admin reads every media row'
);
select results_eq(
  $$ select count(*)::int from public.agency_contacts where agency_id::text like 'a0000000-%' $$,
  'values (2)', 'admin reads every agency''s contacts'
);
select lives_ok(
  $$ insert into public.agency_contacts (agency_id, contact_person) values ('a0000000-0000-4000-8000-000000000003', 'Owner') $$,
  'admin creates contacts'
);
select results_eq(
  $$ with changed as (
       update public.agency_contacts set notes = 'Call mornings'
       where agency_id = 'a0000000-0000-4000-8000-000000000001' returning 1)
     select count(*)::int from changed $$,
  'values (1)', 'admin changes contacts'
);
select lives_ok(
  $$ insert into public.destinations (slug, name) values ('fayoum', 'Fayoum') $$,
  'admin creates destinations'
);
select lives_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-0000000000aa/x.jpg', 'image/jpeg', 10) $$,
  'admin uploads into a trip folder'
);
select throws_ok(
  $$ select api.reserve_media_upload('banner.jpg', 'image/jpeg', 10) $$,
  '42501', null, 'admin cannot upload outside the trips/, agencies/, destinations/, and site/ folders'
);
select throws_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000001.jpg', 'image/jpeg', 2000) $$,
  'P0001', 'upload_refused', 'admin cannot replace a stored file (keys are never reused)'
);
select ok(
  not has_table_privilege('authenticated', 'private.media_objects', 'select'),
  'no signed in user reads the record of media files directly'
);
select is_empty(
  $$ select api.release_media_files(array['trips/c0000000-0000-4000-8000-0000000000aa/x.jpg']) $$,
  'a file reserved under 30 minutes ago stays (its upload URL may still work)'
);
reset role;
update private.media_objects set reserved_at = now() - interval '31 minutes'
where name = 'trips/c0000000-0000-4000-8000-0000000000aa/x.jpg';
set local role authenticated;
select results_eq(
  $$ select api.release_media_files(array['trips/c0000000-0000-4000-8000-0000000000aa/x.jpg']) $$,
  $$ values ('trips/c0000000-0000-4000-8000-0000000000aa/x.jpg') $$,
  'admin deletes an unused file'
);
select results_eq(
  $$ with changed as (
       update public.trip_media set caption = 'Sunset', position = 3
       where id = 'd0000000-0000-4000-8000-000000000002' returning 1)
     select count(*)::int from changed $$,
  'values (1)', 'admin changes a media row''s caption and position'
);
select throws_ok(
  $$ update public.trip_media set trip_id = 'c0000000-0000-4000-8000-000000000001' where id = 'd0000000-0000-4000-8000-000000000002' $$,
  '42501', null, 'admin cannot move a media row to another trip'
);
select throws_ok(
  $$ update public.trip_media set kind = 'video' where id = 'd0000000-0000-4000-8000-000000000002' $$,
  '42501', null, 'admin cannot change a media row''s kind'
);
select throws_ok(
  $$ update public.trip_media set storage_path = 'trips/c0000000-0000-4000-8000-000000000002/e0000000-0000-4000-8000-000000000009.jpg'
     where id = 'd0000000-0000-4000-8000-000000000002' $$,
  '42501', null, 'admin cannot point a media row at another file'
);

-- ---------------------------------------------------------------- a disabled agency's trips return when it is enabled (AC-10)
reset role;
select set_config('request.jwt.claims', '', true);
update public.agencies set disabled_at = null, disabled_reason = null
  where id = 'a0000000-0000-4000-8000-000000000003';

select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select results_eq(
  $$ select id, status from public.trips where id::text like 'c0000000-%' order by id $$,
  $$ values ('c0000000-0000-4000-8000-000000000001'::uuid, 'published'::text),
            ('c0000000-0000-4000-8000-000000000004'::uuid, 'published'::text) $$,
  'enabling the agency shows its published trip again with no status change'
);
select results_eq(
  $$ select count(*)::int from public.trip_media where trip_id = 'c0000000-0000-4000-8000-000000000004' $$,
  'values (1)', 'and its media'
);

-- ---------------------------------------------------------------- the secret key holds nothing it did not earn
reset role;
select set_config('request.jwt.claims', '', true);
-- Slice 04 (spec 0004) earned read access to trips and destinations for the checkout page; writes
-- and the other tables stay closed.
select is_empty(
  $$ select t || ':' || p from unnest(array['public.destinations', 'public.trips', 'public.trip_media', 'public.agency_contacts']) t
     cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
     where has_table_privilege('service_role', t, p)
       and (t || ':' || p) not in ('public.destinations:SELECT', 'public.trips:SELECT') $$,
  'the secret key holds only the rights a slice earned (checkout reads trips and destinations)'
);

select * from finish();
rollback;
