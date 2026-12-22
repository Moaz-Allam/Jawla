-- Spec 0003 AC-1 to AC-7, rule 2: the guard triggers and checks behind trips, media, destinations,
-- contacts, and logos. Everything runs as an admin session (`authenticated`), which also proves that
-- the security definer guards can read Storage's own table for that caller.
begin;
create extension if not exists pgtap with schema extensions;
select plan(82);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin.a@test.local', 'authenticated', 'authenticated');
insert into public.staff_members (user_id, role, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin', 'admin.a@test.local', 'Admin A', false);

insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000001', 'agency-one', 'Agency One'),
  ('a0000000-0000-4000-8000-000000000002', 'agency-two', 'Agency Two'),
  ('a0000000-0000-4000-8000-000000000003', 'agency-off', 'Agency Off');
update public.agencies set disabled_at = now(), disabled_reason = 'Test: disabled agency'
  where id = 'a0000000-0000-4000-8000-000000000003';

-- Files "uploaded" to the bucket (the Storage API writes these rows).
insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  values
    -- trip c1: photos p1..p3, a video with its poster, and wrong files
    ('media', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000001.jpg', '{"mimetype": "image/jpeg", "size": 2000}'),
    ('media', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000002.jpg', '{"mimetype": "image/jpeg", "size": 3000}'),
    ('media', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000003.jpg', '{"mimetype": "image/jpeg", "size": 4000}'),
    ('media', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000b1.mp4', '{"mimetype": "video/mp4", "size": 900000}'),
    ('media', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000b1-poster.jpg', '{"mimetype": "image/jpeg", "size": 900}'),
    ('media', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000f1.jpg', '{"mimetype": "image/png", "size": 2000}'),
    ('media', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000f2.jpg', '{"mimetype": "image/jpeg", "size": 6000000}'),
    ('media', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000b2.mp4', '{"mimetype": "video/mp4", "size": 900000}'),
    -- logos
    ('media', 'agencies/a0000000-0000-4000-8000-000000000001/logo-e0000000-0000-4000-8000-000000000001.png', '{"mimetype": "image/png", "size": 50000}'),
    ('media', 'agencies/a0000000-0000-4000-8000-000000000001/logo-e0000000-0000-4000-8000-000000000002.png', '{"mimetype": "image/png", "size": 2000000}'),
    ('media', 'agencies/a0000000-0000-4000-8000-000000000002/logo-e0000000-0000-4000-8000-000000000001.png', '{"mimetype": "image/png", "size": 50000}')
) as f(bucket_id, name, metadata);

-- Trip c3: 16 photos and 4 videos uploaded, for the limits (15 photos and 3 videos, owner 2026-12-12).
insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  select 'media', format('trips/c0000000-0000-4000-8000-000000000003/e0000000-0000-4000-8000-%s.jpg', lpad(n::text, 12, '0')),
    '{"mimetype": "image/jpeg", "size": 1000}'
  from generate_series(1, 16) n
) as f(bucket_id, name, metadata);
insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  select 'media', format('trips/c0000000-0000-4000-8000-000000000003/e0000000-0000-4000-8000-%s%s', lpad(n::text, 12, '9'), suffix),
    format('{"mimetype": "%s", "size": 1000}', mime)::jsonb
  from generate_series(1, 4) n,
    (values ('.mp4', 'video/mp4'), ('-poster.jpg', 'image/jpeg')) as v(suffix, mime)
) as f(bucket_id, name, metadata);

-- ---------------------------------------------------------------- admin session from here on
-- Spec 0011: an admin session passed the authenticator (aal2) and still exists in auth.sessions.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', now(), now(), 'aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;

-- ---------------------------------------------------------------- destinations (AC-1)
select throws_ok(
  $$ update public.destinations set slug = 'dahab-new' where slug = 'dahab' $$,
  'P0001', 'immutable_column', 'a destination''s slug never changes'
);
select throws_ok(
  $$ insert into public.destinations (slug, name) values ('dahab-2', 'DAHAB') $$,
  '23505', null, 'destination names are unique ignoring case'
);
select throws_ok(
  $$ insert into public.destinations (slug, name) values ('dahab', 'Dahab Two') $$,
  '23505', null, 'destination slugs are unique'
);
select throws_ok(
  $$ insert into public.destinations (slug, name) values ('Bad Slug', 'Bad') $$,
  '23514', null, 'destination slugs follow the agency slug rules'
);
select throws_ok(
  $$ delete from public.destinations where slug = 'siwa' $$,
  '42501', null, 'an admin cannot delete a destination'
);
reset role;
select throws_ok(
  $$ delete from public.destinations where slug = 'siwa' $$,
  '42501', 'forbidden', 'not even the database owner can delete a destination'
);
set local role authenticated;

-- ---------------------------------------------------------------- creating trips (AC-2)
select throws_ok(
  $$ insert into public.trips (agency_id, destination_id, slug, title)
     values ('a0000000-0000-4000-8000-000000000003', (select id from public.destinations where slug = 'dahab'), 'off-trip', 'Off') $$,
  'P0001', 'agency_disabled', 'a trip for a disabled agency is refused'
);
select lives_ok(
  $$ insert into public.trips (id, agency_id, destination_id, slug, title, status, first_published_at, published_at)
     values ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
             (select id from public.destinations where slug = 'dahab'), 'blue-hole-snorkel', 'Blue Hole snorkel',
             'published', now(), now()) $$,
  'admin creates a trip'
);
select results_eq(
  $$ select status, first_published_at, published_at, created_by from public.trips where id = 'c0000000-0000-4000-8000-000000000001' $$,
  $$ values ('draft'::text, null::timestamptz, null::timestamptz, '00000000-0000-4000-8000-0000000000a1'::uuid) $$,
  'a new trip is always a draft with empty publish times, created by the caller'
);
select throws_ok(
  $$ insert into public.trips (agency_id, destination_id, slug, title)
     values ('a0000000-0000-4000-8000-000000000002', (select id from public.destinations where slug = 'dahab'), 'blue-hole-snorkel', 'Copy') $$,
  '23505', null, 'trip slugs are unique'
);
select throws_ok(
  $$ insert into public.trips (agency_id, destination_id, slug, title)
     values ('a0000000-0000-4000-8000-000000000002', (select id from public.destinations where slug = 'dahab'), 'Blue Hole', 'Bad slug') $$,
  '23514', null, 'trip slugs follow the agency slug rules'
);
select throws_ok(
  $$ update public.trips set agency_id = 'a0000000-0000-4000-8000-000000000002' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'immutable_column', 'a trip''s agency never changes'
);
insert into public.trips (id, agency_id, destination_id, slug, title)
values
  ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', (select id from public.destinations where slug = 'siwa'), 'siwa-draft', 'Siwa draft'),
  ('c0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', (select id from public.destinations where slug = 'luxor'), 'luxor-limits', 'Luxor limits');

-- ---------------------------------------------------------------- field rules (AC-3, rule 2)
select throws_ok(
  $$ update public.trips set price_per_person_piasters = 150050 where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'prices are whole EGP (a multiple of 100 piasters)'
);
select throws_ok(
  $$ update public.trips set price_per_person_piasters = 100000100 where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'prices are at most 1,000,000 EGP'
);
select throws_ok(
  $$ update public.trips set duration_hours = 2.25 where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'hours come in half hour steps'
);
select throws_ok(
  $$ update public.trips set duration_hours = 6, duration_days = 1, duration_nights = 1 where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'a duration is hours or days and nights, never both'
);
select throws_ok(
  $$ update public.trips set duration_days = 1, duration_nights = 0 where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'never 1 day with 0 nights'
);
select throws_ok(
  $$ update public.trips set duration_days = 3, duration_nights = 1 where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'nights equal days or days minus one'
);
select lives_ok(
  $$ update public.trips set duration_days = 3, duration_nights = 2 where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '3 days and 2 nights is a valid duration'
);
select throws_ok(
  $$ update public.trips set extra_costs = '[{"label": "Park fee", "mandatory": true, "per": "person"}]' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'a mandatory extra cost needs an amount'
);
select throws_ok(
  $$ update public.trips set extra_costs = '[{"label": "Snacks", "mandatory": false, "per": "person", "amount_piasters": 1050}]' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'extra cost amounts are whole EGP'
);
select lives_ok(
  $$ update public.trips set extra_costs = '[{"label": "Park fee", "mandatory": true, "per": "person", "amount_piasters": 30000},
                                            {"label": "Snacks", "mandatory": false, "per": "booking"}]'
     where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'an optional extra cost may have no amount'
);
select throws_ok(
  $$ update public.trips set extra_costs = '[{"label": "Park fee", "mandatory": "true", "per": "person"}]' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'an extra cost''s mandatory flag is a real boolean (rule 2 cannot be dodged with "true")'
);
select throws_ok(
  $$ update public.trips set extra_costs = '[null]' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'every extra cost is an object with a label, a flag, and a unit'
);
select throws_ok(
  $$ update public.trips set itinerary = '[{"title": {"a": 1}}]' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'every itinerary step has a text title'
);
select throws_ok(
  $$ update public.trips set incl_meals = 'maybe' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'inclusion items are included, not included, or not stated'
);
select throws_ok(
  $$ update public.trips set included_other = array['1','2','3','4','5','6','7','8','9','10','11'] where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'at most 10 other included items'
);
select throws_ok(
  $$ update public.trips set itinerary = (select jsonb_agg(jsonb_build_object('title', 'Step')) from generate_series(1, 31))
     where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'at most 30 itinerary steps'
);
select throws_ok(
  $$ update public.trips set summary = '   ' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'a summary is never blank'
);
select throws_ok(
  $$ update public.trips set summary = repeat('x', 161) where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'a summary is at most 160 characters'
);

-- ---------------------------------------------------------------- media (AC-5)
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height)
     values ('c0000000-0000-4000-8000-000000000001', 'photo', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000099.jpg', 1600, 1200) $$,
  'P0001', 'upload_missing', 'a media row needs its file in the bucket'
);
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height)
     values ('c0000000-0000-4000-8000-000000000001', 'photo', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000f1.jpg', 1600, 1200) $$,
  'P0001', 'upload_missing', 'a photo file must be JPEG'
);
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height)
     values ('c0000000-0000-4000-8000-000000000001', 'photo', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000f2.jpg', 1600, 1200) $$,
  'P0001', 'upload_missing', 'a photo file is at most 5 MB'
);
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height)
     values ('c0000000-0000-4000-8000-000000000002', 'photo', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000001.jpg', 1600, 1200) $$,
  '23514', null, 'a media row points only into its own trip''s folder'
);
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, poster_path, width, height)
     values ('c0000000-0000-4000-8000-000000000001', 'video', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000b2.mp4',
             'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000b2-poster.jpg', 1280, 720) $$,
  'P0001', 'upload_missing', 'a video needs its poster in the bucket'
);
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height)
     values ('c0000000-0000-4000-8000-000000000001', 'video', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000b1.mp4', 1280, 720) $$,
  '23514', null, 'a video row needs a poster path'
);
select lives_ok(
  $$ insert into public.trip_media (id, trip_id, kind, storage_path, poster_path, width, height, position, byte_size)
     values ('d0000000-0000-4000-8000-0000000000b1', 'c0000000-0000-4000-8000-000000000001', 'video',
             'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000b1.mp4',
             'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000b1-poster.jpg', 1280, 720, 7, 1) $$,
  'admin adds a video with its poster'
);
insert into public.trip_media (id, trip_id, kind, storage_path, width, height, caption) values
  ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'photo',
   'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000001.jpg', 1600, 1200, 'Reef');
insert into public.trip_media (id, trip_id, kind, storage_path, width, height) values
  ('d0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'photo',
   'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000002.jpg', 1600, 1200);
select results_eq(
  $$ select id, position, byte_size from public.trip_media where trip_id = 'c0000000-0000-4000-8000-000000000001' order by position $$,
  $$ values ('d0000000-0000-4000-8000-0000000000b1'::uuid, 0::smallint, 900000),
            ('d0000000-0000-4000-8000-000000000001'::uuid, 1::smallint, 2000),
            ('d0000000-0000-4000-8000-000000000002'::uuid, 2::smallint, 3000) $$,
  'new media goes to the end of the order and its size comes from the stored file, whatever the caller sent'
);
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, poster_path, width, height, caption)
     values ('c0000000-0000-4000-8000-000000000001', 'video', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000b2.mp4',
             'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000b1-poster.jpg', 1280, 720, 'Video caption') $$,
  '23514', null, 'only photos carry a caption'
);

select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, poster_path, width, height)
     values ('c0000000-0000-4000-8000-000000000001', 'video', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000b2.mp4',
             'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-0000000000b1-poster.jpg', 1280, 720) $$,
  '23505', null, 'two videos never share a poster file'
);
select throws_ok(
  $$ update public.trip_media set position = 1001 where id = 'd0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'positions stay small (at most 1000)'
);

-- limits on trip c3: 15 photos, 3 videos
insert into public.trip_media (trip_id, kind, storage_path, width, height)
select 'c0000000-0000-4000-8000-000000000003', 'photo',
  format('trips/c0000000-0000-4000-8000-000000000003/e0000000-0000-4000-8000-%s.jpg', lpad(n::text, 12, '0')), 800, 600
from generate_series(1, 15) n;
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height)
     values ('c0000000-0000-4000-8000-000000000003', 'photo', 'trips/c0000000-0000-4000-8000-000000000003/e0000000-0000-4000-8000-000000000016.jpg', 800, 600) $$,
  'P0001', 'media_limit', 'a trip holds at most 15 photos'
);
insert into public.trip_media (trip_id, kind, storage_path, poster_path, width, height)
select 'c0000000-0000-4000-8000-000000000003', 'video',
  format('trips/c0000000-0000-4000-8000-000000000003/e0000000-0000-4000-8000-%s.mp4', lpad(n::text, 12, '9')),
  format('trips/c0000000-0000-4000-8000-000000000003/e0000000-0000-4000-8000-%s-poster.jpg', lpad(n::text, 12, '9')), 1280, 720
from generate_series(1, 3) n;
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, poster_path, width, height)
     values ('c0000000-0000-4000-8000-000000000003', 'video',
             'trips/c0000000-0000-4000-8000-000000000003/e0000000-0000-4000-8000-999999999994.mp4',
             'trips/c0000000-0000-4000-8000-000000000003/e0000000-0000-4000-8000-999999999994-poster.jpg', 1280, 720) $$,
  'P0001', 'media_limit', 'a trip holds at most 3 videos'
);
select results_eq(
  $$ select array_agg(position order by position) from public.trip_media where trip_id = 'c0000000-0000-4000-8000-000000000003' $$,
  $$ values (array[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17]::smallint[]) $$,
  '18 media rows numbered in upload order'
);
reset role;
select throws_ok(
  $$ update public.trip_media set kind = 'video' where id = 'd0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'immutable_column', 'even the database owner changes only position and caption'
);
set local role authenticated;

-- ---------------------------------------------------------------- publishing (AC-6)
select throws_ok(
  $$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000000002' $$,
  'P0001', 'trip_incomplete', 'publishing a draft with missing fields and no photo is refused'
);
update public.trips set summary = 'Snorkel the Blue Hole', description = 'A day at the reef.',
  price_per_person_piasters = 150000, pickup_area = 'Dahab center', duration_days = null, duration_nights = null,
  duration_hours = 8
  where id = 'c0000000-0000-4000-8000-000000000002';
select throws_ok(
  $$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000000002' $$,
  'P0001', 'trip_incomplete', 'publishing with every field but no photo is refused'
);
update public.trips set summary = null where id = 'c0000000-0000-4000-8000-000000000001';
update public.trips set description = 'Reef day.', price_per_person_piasters = 150000, pickup_area = 'Lighthouse'
  where id = 'c0000000-0000-4000-8000-000000000001';
select throws_ok(
  $$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'trip_incomplete', 'publishing without a summary is refused'
);
update public.trips set summary = 'Snorkel the Blue Hole' where id = 'c0000000-0000-4000-8000-000000000001';
select throws_ok(
  $$ update public.trips set status = 'unpublished' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'invalid_transition', 'a draft cannot be unpublished'
);
select lives_ok(
  $$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'a complete trip with a photo publishes'
);
select results_eq(
  $$ select first_published_at = now() and published_at = now() from public.trips where id = 'c0000000-0000-4000-8000-000000000001' $$,
  $$ values (true) $$,
  'the first publish records both publish times'
);
select throws_ok(
  $$ update public.trips set status = 'draft' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'invalid_transition', 'a published trip never goes back to draft'
);
select throws_ok(
  $$ update public.trips set price_per_person_piasters = null where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'trip_incomplete', 'blanking the price of a published trip is refused (AC-3)'
);
select throws_ok(
  $$ update public.trips set duration_days = null, duration_nights = null where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'trip_incomplete', 'blanking the duration of a published trip is refused'
);
select lives_ok(
  $$ update public.trips set title = 'Blue Hole snorkel day', price_per_person_piasters = 160000 where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'edits to a published trip take effect at once'
);
select throws_ok(
  $$ update public.trips set slug = 'blue-hole' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'slug_locked', 'the slug is fixed once published (AC-4)'
);
select lives_ok(
  $$ update public.trips set slug = 'siwa-oasis-day' where id = 'c0000000-0000-4000-8000-000000000002' $$,
  'a draft''s slug can still change'
);

-- Publish times can only change through a publish transition.
update public.trips set published_at = null, first_published_at = null where id = 'c0000000-0000-4000-8000-000000000001';
update public.trips set first_published_at = now() where id = 'c0000000-0000-4000-8000-000000000002';
select results_eq(
  $$ select id, first_published_at is not null, published_at is not null from public.trips
     where id in ('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002') order by id $$,
  $$ values ('c0000000-0000-4000-8000-000000000001'::uuid, true, true),
            ('c0000000-0000-4000-8000-000000000002'::uuid, false, false) $$,
  'clearing or setting publish times directly has no effect'
);

-- last photo: c1 is published and has photos d1, d2 and a video
select lives_ok(
  $$ delete from public.trip_media where id = 'd0000000-0000-4000-8000-000000000001' $$,
  'a published trip can lose a photo while another remains'
);
select throws_ok(
  $$ delete from public.trip_media where id = 'd0000000-0000-4000-8000-000000000002' $$,
  'P0001', 'last_photo', 'deleting the last photo of a published trip is refused'
);
select lives_ok(
  $$ delete from public.trip_media where id = 'd0000000-0000-4000-8000-0000000000b1' $$,
  'a published trip can lose its video'
);

-- unpublish and publish again (pin the first publish in the past to tell the two apart)
reset role;
alter table public.trips disable trigger trips_guard;
update public.trips set first_published_at = '2026-01-01 10:00+00', published_at = '2026-01-01 10:00+00'
  where id = 'c0000000-0000-4000-8000-000000000001';
alter table public.trips enable trigger trips_guard;
set local role authenticated;

select lives_ok(
  $$ update public.trips set status = 'unpublished' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'a published trip unpublishes'
);
select results_eq(
  $$ select first_published_at, published_at from public.trips where id = 'c0000000-0000-4000-8000-000000000001' $$,
  $$ values ('2026-01-01 10:00+00'::timestamptz, '2026-01-01 10:00+00'::timestamptz) $$,
  'unpublishing keeps both publish times'
);
select lives_ok(
  $$ delete from public.trip_media where id = 'd0000000-0000-4000-8000-000000000002' $$,
  'an unpublished trip may lose its last photo'
);
select throws_ok(
  $$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'trip_incomplete', 'republishing without a photo is refused'
);
insert into public.trip_media (trip_id, kind, storage_path, width, height) values
  ('c0000000-0000-4000-8000-000000000001', 'photo', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000003.jpg', 1600, 1200);
select lives_ok(
  $$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'an unpublished trip publishes again'
);
select results_eq(
  $$ select first_published_at, published_at = now() from public.trips where id = 'c0000000-0000-4000-8000-000000000001' $$,
  $$ values ('2026-01-01 10:00+00'::timestamptz, true) $$,
  'republishing keeps the first publish time and records a new publish time'
);
select throws_ok(
  $$ update public.trips set slug = 'blue-hole' where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'slug_locked', 'the slug stays fixed after unpublishing and republishing'
);

-- a disabled agency cannot publish
reset role;
update public.agencies set disabled_at = now(), disabled_reason = 'Test: disable after drafting'
  where id = 'a0000000-0000-4000-8000-000000000002';
set local role authenticated;
select throws_ok(
  $$ update public.trips set summary = 'S', description = 'D', price_per_person_piasters = 100, pickup_area = 'P',
       duration_hours = 1, status = 'published' where id = 'c0000000-0000-4000-8000-000000000003' $$,
  'P0001', 'agency_disabled', 'publishing a trip of a disabled agency is refused'
);

-- ---------------------------------------------------------------- deleting trips (AC-7)
select throws_ok(
  $$ delete from public.trips where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'trip_was_published', 'a trip that was ever published is never deleted'
);
select results_eq(
  $$ with removed as (delete from public.trips where id = 'c0000000-0000-4000-8000-000000000003' returning 1) select count(*)::int from removed $$,
  'values (1)', 'a draft with media is deleted'
);
select is_empty(
  $$ select 1 from public.trip_media where trip_id = 'c0000000-0000-4000-8000-000000000003' $$,
  'its media rows go with it'
);

-- ---------------------------------------------------------------- contacts (AC-19)
reset role;
insert into public.agency_contacts (agency_id, phone) values ('a0000000-0000-4000-8000-000000000001', '+20 100 000 0001');
alter table public.agency_contacts disable trigger agency_contacts_guard;
update public.agency_contacts set updated_at = '2026-01-01 10:00+00' where agency_id = 'a0000000-0000-4000-8000-000000000001';
alter table public.agency_contacts enable trigger agency_contacts_guard;
set local role authenticated;

update public.agency_contacts set phone = '+20 100 000 0001' where agency_id = 'a0000000-0000-4000-8000-000000000001';
select results_eq(
  $$ select updated_at from public.agency_contacts where agency_id = 'a0000000-0000-4000-8000-000000000001' $$,
  $$ values ('2026-01-01 10:00+00'::timestamptz) $$,
  'a save without changes keeps updated_at'
);
update public.agency_contacts set email = 'ops@agency.test' where agency_id = 'a0000000-0000-4000-8000-000000000001';
select results_eq(
  $$ select updated_at = now() from public.agency_contacts where agency_id = 'a0000000-0000-4000-8000-000000000001' $$,
  $$ values (true) $$,
  'a real change moves updated_at'
);
select throws_ok(
  $$ update public.agency_contacts set agency_id = 'a0000000-0000-4000-8000-000000000002' where agency_id = 'a0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'immutable_column', 'contacts never move to another agency'
);
select throws_ok(
  $$ update public.agency_contacts set phone = 'call me' where agency_id = 'a0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'phone numbers follow the staff phone rule'
);
select throws_ok(
  $$ update public.agency_contacts set email = 'Ops@Agency.test' where agency_id = 'a0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'contact emails are stored lowercased'
);

-- ---------------------------------------------------------------- logos (AC-18)
select throws_ok(
  $$ update public.agencies set logo_path = 'agencies/a0000000-0000-4000-8000-000000000002/logo-e0000000-0000-4000-8000-000000000001.png'
     where id = 'a0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'a logo sits in its own agency''s folder'
);
select throws_ok(
  $$ update public.agencies set logo_path = 'agencies/a0000000-0000-4000-8000-000000000001/logo-e0000000-0000-4000-8000-000000000009.png'
     where id = 'a0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'upload_missing', 'a logo needs its file in the bucket'
);
select throws_ok(
  $$ update public.agencies set logo_path = 'agencies/a0000000-0000-4000-8000-000000000001/logo-e0000000-0000-4000-8000-000000000002.png'
     where id = 'a0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'upload_missing', 'a logo file is at most 1 MB'
);
select lives_ok(
  $$ update public.agencies set logo_path = 'agencies/a0000000-0000-4000-8000-000000000001/logo-e0000000-0000-4000-8000-000000000001.png',
       about = 'Family run since 2001.', office_area = 'Dahab', founded_year = 2001
     where id = 'a0000000-0000-4000-8000-000000000001' $$,
  'admin sets the agency''s public profile and logo'
);
select throws_ok(
  $$ update public.agencies set founded_year = 1899 where id = 'a0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'founding years start at 1900'
);

select * from finish();
rollback;
