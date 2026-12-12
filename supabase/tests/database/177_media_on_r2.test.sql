-- Spec 0021 (media on Cloudflare R2): the record of media files in private.media_objects. A file is
-- reserved in the caller's session with the type and size each kind of file may have, confirmed only
-- by the server (service role) with the same type and size, and only a confirmed file satisfies a
-- guard. Releases return the keys the server then deletes in R2: never a file in use, an agency's
-- stale uploads only after an hour, and a trip's folder only once the trip is gone.
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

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
select is_empty(
  $$ select api.release_media_files(array[
       'trips/c0000000-0000-4000-8000-000000001771/e0000000-0000-4000-8000-000000000008.jpg',
       'site/hero-e0000000-0000-4000-8000-000000000009.jpg']) $$,
  'not even an admin releases a file in use (a media row, the hero image)'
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
select is_empty($$ select api.release_stale_media_uploads() $$, 'an upload under an hour old is not stale');

reset role;
update private.media_objects set reserved_at = now() - interval '61 minutes'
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
  'after an hour the agency''s unused uploads in its own folders are released'
);

-- ---------------------------------------------------------------- a deleted trip's folder
reset role;
select set_config('request.jwt.claims', '', true);
insert into private.media_objects (name, content_type, byte_size, confirmed_at) values
  ('trips/c0000000-0000-4000-8000-000000001772/e0000000-0000-4000-8000-000000000013.jpg', 'image/jpeg', 1000, now());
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
  'once the trip is gone its folder is released'
);

reset role;
select is(
  (select count(*)::int from private.media_objects where name like 'trips/c0000000-0000-4000-8000-000000001772/%'),
  0, 'nothing of the deleted trip stays on record'
);

select * from finish();
rollback;
