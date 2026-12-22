-- Spec 0027 (media on Cloudflare R2): the record of media files in private.media_objects. A file is
-- reserved in the caller's session with the type and size each kind of file may have, confirmed only
-- by the server (service role) with the same type and size, and only a confirmed file satisfies a
-- guard. Releases return the keys the server then deletes in R2: never a file in use, never a row
-- reserved under 30 minutes ago (security review 2026-12-12), never another agency's file, and a
-- trip's folder only once the trip is gone.
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000177a1', 'r2.admin@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000177b1', 'r2.agency@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000177c1', 'r2.tourist@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000001771', 'r2-agency-one', 'R2 Agency One');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000177a1', 'admin', null, 'r2.admin@test.local', 'Admin', false),
  ('00000000-0000-4000-8000-0000000177b1', 'agency', 'a0000000-0000-4000-8000-000000001771', 'r2.agency@test.local', 'Agency', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000177a1', '00000000-0000-4000-8000-0000000177a1', now(), now(), 'aal2');
insert into public.trips (id, agency_id, destination_id, slug, title)
select v.id::uuid, 'a0000000-0000-4000-8000-000000001771', d.id, v.slug, 'R2 trip'
from (values
  ('c0000000-0000-4000-8000-000000001771', 'r2-trip-one'),
  ('c0000000-0000-4000-8000-000000001772', 'r2-trip-two')
) as v(id, slug)
cross join (select id from public.destinations where slug = 'dahab') d;

-- ---------------------------------------------------------------- privileges
select ok(
  not has_function_privilege('authenticated', 'api.confirm_media_upload(text, text, bigint)', 'execute')
    and not has_function_privilege('anon', 'api.confirm_media_upload(text, text, bigint)', 'execute'),
  'only the server confirms an upload'
);
select ok(
  not has_function_privilege('authenticated', 'api.release_media_folder(uuid)', 'execute'),
  'only the server releases a deleted trip''s folder'
);
select ok(
  not has_schema_privilege('authenticated', 'private', 'usage') or not has_table_privilege('authenticated', 'private.media_objects', 'select, insert, update, delete'),
  'no signed in user touches the record directly'
);

-- ---------------------------------------------------------------- a signed in tourist
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000177c1","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000001779.jpg', 'image/jpeg', 1000) $$,
  '42501', null, 'a tourist cannot upload media'
);
select is_empty(
  $$ select api.release_media_files(array['trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000001779.jpg']) $$,
  'a tourist releases nothing'
);
select is_empty($$ select api.release_stale_media_uploads() $$, 'a tourist has no stale uploads');

-- ---------------------------------------------------------------- admin: the rules per kind of file
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000177a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000177a1"}', true);
set local role authenticated;

select throws_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000001.jpg', 'image/jpeg', 5242881) $$,
  'P0001', 'upload_refused', 'a photo over 5 MiB is refused, even for an admin'
);
select throws_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000002-poster.jpg', 'image/jpeg', 1048577) $$,
  'P0001', 'upload_refused', 'a video poster over 1 MiB is refused'
);
select throws_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000003.mp4', 'video/mp4', 26214401) $$,
  'P0001', 'upload_refused', 'a video over 25 MiB is refused'
);
select throws_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000004.mp4', 'image/jpeg', 1000) $$,
  'P0001', 'upload_refused', 'a type that does not match the name is refused'
);
select throws_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000005.svg', 'image/svg+xml', 1000) $$,
  'P0001', 'upload_refused', 'a kind of file the site never stores is refused'
);
select throws_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000006.jpg', 'image/jpeg', 0) $$,
  'P0001', 'upload_refused', 'an empty file is refused'
);
select lives_ok(
  $$ select api.reserve_media_upload('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000007.mp4', 'video/mp4', 26214400) $$,
  'a video of exactly 25 MiB is reserved'
);
select lives_ok(
  $$ select api.reserve_media_upload(v.name, 'image/jpeg', 2000) from (values
       ('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000008.jpg'),
       ('site/hero-e0000000-0000-4000-8000-000000000009.jpg')) as v(name) $$,
  'an admin reserves a trip photo and a hero image'
);

-- A reservation alone satisfies no guard: the server has not seen the file in R2.
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height) values
       ('c0000000-0000-4000-8000-000000001771', 'photo', 'trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000008.jpg', 800, 600) $$,
  'P0001', 'upload_missing', 'an unconfirmed trip photo is refused'
);
select throws_ok(
  $$ update public.site_settings set hero_image_path = 'site/hero-e0000000-0000-4000-8000-000000000009.jpg' $$,
  'P0001', 'upload_missing', 'an unconfirmed hero image is refused'
);

-- ---------------------------------------------------------------- the server confirms
reset role;
select set_config('request.jwt.claims', '', true);
set local role service_role;
select throws_ok(
  $$ select api.confirm_media_upload('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000008.jpg', 'image/jpeg', 2001) $$,
  'P0001', 'upload_missing', 'a confirmation with another size is refused'
);
select throws_ok(
  $$ select api.confirm_media_upload('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000008.jpg', 'image/png', 2000) $$,
  'P0001', 'upload_missing', 'a confirmation with another type is refused'
);
select throws_ok(
  $$ select api.confirm_media_upload('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-0000000000ff.jpg', 'image/jpeg', 2000) $$,
  'P0001', 'upload_missing', 'a file nobody reserved cannot be confirmed'
);
select lives_ok(
  $$ select api.confirm_media_upload(v.name, 'image/jpeg', 2000) from (values
       ('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000008.jpg'),
       ('site/hero-e0000000-0000-4000-8000-000000000009.jpg')) as v(name) $$,
  'the server confirms the uploads it found in R2'
);
select lives_ok(
  $$ select api.confirm_media_upload('site/hero-e0000000-0000-4000-8000-000000000009.jpg', 'image/jpeg', 2000) $$,
  'confirming twice is harmless'
);

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000177a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000177a1"}', true);
set local role authenticated;
select lives_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height) values
       ('c0000000-0000-4000-8000-000000001771', 'photo', 'trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000008.jpg', 800, 600) $$,
  'a confirmed trip photo is registered'
);
select lives_ok(
  $$ update public.site_settings set hero_image_path = 'site/hero-e0000000-0000-4000-8000-000000000009.jpg' $$,
  'a confirmed hero image is set'
);
-- Aged past the hold, so only "in use" can keep them.
reset role;
update private.media_objects set reserved_at = now() - interval '31 minutes'
where name in ('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000008.jpg',
               'site/hero-e0000000-0000-4000-8000-000000000009.jpg');
set local role authenticated;
select is_empty(
  $$ select api.release_media_files(array[
       'trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000008.jpg',
       'site/hero-e0000000-0000-4000-8000-000000000009.jpg']) $$,
  'not even an admin releases a file in use (a media row, the hero image)'
);

-- AC-6 for the other uses: an agency logo, a destination image, and a video poster (all past the hold).
reset role;
select set_config('request.jwt.claims', '', true);
insert into private.media_objects (name, content_type, byte_size, reserved_at, confirmed_at) values
  ('agencies/a0000000-0000-4000-8000-000000001771/logo-e0000000-0000-4000-8000-000000000041.png', 'image/png', 1000, now() - interval '2 hours', now()),
  ((select format('destinations/%s/e0000000-0000-4000-8000-000000000042.jpg', d.id) from public.destinations d where d.slug = 'dahab'),
   'image/jpeg', 1000, now() - interval '2 hours', now()),
  ('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000043.mp4', 'video/mp4', 5000, now() - interval '2 hours', now()),
  ('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000043-poster.jpg', 'image/jpeg', 1000, now() - interval '2 hours', now());
update public.agencies
set logo_path = 'agencies/a0000000-0000-4000-8000-000000001771/logo-e0000000-0000-4000-8000-000000000041.png'
where id = 'a0000000-0000-4000-8000-000000001771';
update public.destinations
set image_path = format('destinations/%s/e0000000-0000-4000-8000-000000000042.jpg', id)
where slug = 'dahab';
insert into public.trip_media (trip_id, kind, storage_path, poster_path, width, height) values
  ('c0000000-0000-4000-8000-000000001771', 'video',
   'trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000043.mp4',
   'trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000043-poster.jpg', 1280, 720);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000177a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000177a1"}', true);
set local role authenticated;
select is_empty(
  $$ select api.release_media_files(array[
       'agencies/a0000000-0000-4000-8000-000000001771/logo-e0000000-0000-4000-8000-000000000041.png',
       (select format('destinations/%s/e0000000-0000-4000-8000-000000000042.jpg', d.id) from public.destinations d where d.slug = 'dahab'),
       'trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000043-poster.jpg']) $$,
  'not even an admin releases a logo, a destination image, or a video poster in use'
);

-- ---------------------------------------------------------------- agency: stale uploads
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000177b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select lives_ok(
  $$ select api.reserve_media_upload(v.name, 'image/jpeg', 1000) from (values
       ('trips/c0000000-0000-4000-8000-000000001772/e0000000-0000-4000-8000-000000000011.jpg'),
       ('agencies/a0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000012.jpg')) as v(name) $$,
  'the agency reserves a trip photo and an agency photo'
);
select is_empty($$ select api.release_stale_media_uploads() $$, 'an upload under 30 minutes old is not stale');
select is_empty(
  $$ select api.release_media_files(array['agencies/a0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000012.jpg']) $$,
  'security review 2026-12-12: an upload under 30 minutes old is not released on request either (its URL may still work)'
);

reset role;
update private.media_objects set reserved_at = now() - interval '31 minutes'
where name in ('trips/c0000000-0000-4000-8000-000000001772/e0000000-0000-4000-8000-000000000011.jpg',
               'agencies/a0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000012.jpg',
               'trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000007.mp4');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000177b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select results_eq(
  $$ select name from api.release_stale_media_uploads() as name order by 1 $$,
  $$ values ('agencies/a0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000012.jpg'),
            ('trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000007.mp4'),
            ('trips/c0000000-0000-4000-8000-000000001772/e0000000-0000-4000-8000-000000000011.jpg') $$,
  'after 30 minutes the agency''s unused uploads in its own folders are released'
);

-- ---------------------------------------------------------------- another agency's files (rule 3)
reset role;
select set_config('request.jwt.claims', '', true);
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000001773', 'r2-agency-two', 'R2 Agency Two');
insert into public.trips (id, agency_id, destination_id, slug, title)
select 'c0000000-0000-4000-8000-000000001773', 'a0000000-0000-4000-8000-000000001773', d.id, 'r2-trip-three', 'R2 trip'
from public.destinations d where d.slug = 'dahab';
insert into private.media_objects (name, content_type, byte_size, reserved_at) values
  ('agencies/a0000000-0000-4000-8000-000000001773/e0000000-0000-4000-8000-000000000021.jpg', 'image/jpeg', 1000, now() - interval '2 hours'),
  ('trips/c0000000-0000-4000-8000-000000001773/e0000000-0000-4000-8000-000000000022.jpg', 'image/jpeg', 1000, now() - interval '2 hours');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000177b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select is_empty(
  $$ select api.release_media_files(array[
       'agencies/a0000000-0000-4000-8000-000000001773/e0000000-0000-4000-8000-000000000021.jpg',
       'trips/c0000000-0000-4000-8000-000000001773/e0000000-0000-4000-8000-000000000022.jpg']) $$,
  'an agency cannot release another agency''s unused uploads'
);
select is_empty(
  $$ select api.release_stale_media_uploads() $$,
  'an agency''s sweep never takes another agency''s stale uploads'
);
reset role;
select is(
  (select count(*)::int from private.media_objects
   where name in ('agencies/a0000000-0000-4000-8000-000000001773/e0000000-0000-4000-8000-000000000021.jpg',
                  'trips/c0000000-0000-4000-8000-000000001773/e0000000-0000-4000-8000-000000000022.jpg')),
  2, 'the other agency''s uploads are still on record'
);

-- ---------------------------------------------------------------- admin: the sweep covers every folder
insert into private.media_objects (name, content_type, byte_size, reserved_at) values
  ((select format('destinations/%s/e0000000-0000-4000-8000-000000000031.jpg', d.id) from public.destinations d where d.slug = 'dahab'),
   'image/jpeg', 1000, now() - interval '2 hours'),
  ('site/hero-e0000000-0000-4000-8000-000000000032.jpg', 'image/jpeg', 1000, now() - interval '2 hours');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000177a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000177a1"}', true);
set local role authenticated;
select results_eq(
  $$ select name from api.release_stale_media_uploads() as name
     where name like 'destinations/%/e0000000-0000-4000-8000-000000000031.jpg'
        or name = 'site/hero-e0000000-0000-4000-8000-000000000032.jpg'
     order by 1 $$,
  $$ select name from (values
       ((select format('destinations/%s/e0000000-0000-4000-8000-000000000031.jpg', d.id) from public.destinations d where d.slug = 'dahab')),
       ('site/hero-e0000000-0000-4000-8000-000000000032.jpg')) as v(name) order by 1 $$,
  'an admin''s sweep releases stale destination and hero uploads (never an agency''s alone)'
);

-- ---------------------------------------------------------------- a deleted trip's folder
reset role;
select set_config('request.jwt.claims', '', true);
insert into private.media_objects (name, content_type, byte_size, reserved_by, reserved_at, confirmed_at) values
  ('trips/c0000000-0000-4000-8000-000000001772/e0000000-0000-4000-8000-000000000013.jpg', 'image/jpeg', 1000, null, now() - interval '31 minutes', now()),
  ('trips/c0000000-0000-4000-8000-000000001772/e0000000-0000-4000-8000-000000000014.jpg', 'image/jpeg', 1000, '00000000-0000-4000-8000-0000000177b1', now(), null);
set local role service_role;
select is_empty(
  $$ select api.release_media_folder('c0000000-0000-4000-8000-000000001772') $$,
  'the folder of a trip that still exists is kept'
);
reset role;
delete from public.trips where id = 'c0000000-0000-4000-8000-000000001772';
set local role service_role;
select results_eq(
  $$ select api.release_media_folder('c0000000-0000-4000-8000-000000001772') $$,
  $$ values ('trips/c0000000-0000-4000-8000-000000001772/e0000000-0000-4000-8000-000000000013.jpg') $$,
  'once the trip is gone its folder is released, but for a row still within the hold'
);

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000177b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
select ok(
  exists (select 1 from private.media_objects
          where name = 'trips/c0000000-0000-4000-8000-000000001772/e0000000-0000-4000-8000-000000000014.jpg')
  and private.my_unused_trip_file_count() >= 1,
  'the row kept back stays on record and counts for the login that reserved it'
);
update private.media_objects set reserved_at = now() - interval '31 minutes'
where name = 'trips/c0000000-0000-4000-8000-000000001772/e0000000-0000-4000-8000-000000000014.jpg';
set local role authenticated;
select results_eq(
  $$ select api.release_stale_media_uploads() $$,
  $$ values ('trips/c0000000-0000-4000-8000-000000001772/e0000000-0000-4000-8000-000000000014.jpg') $$,
  'the login that reserved it sweeps it once the hold is over'
);

reset role;
select is(
  (select count(*)::int from private.media_objects where name like 'trips/c0000000-0000-4000-8000-000000001772/%'),
  0, 'nothing of the deleted trip stays on record'
);

select * from finish();
rollback;
