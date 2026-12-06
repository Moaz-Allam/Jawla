-- Spec 0014 security review fixes: an agency login holds at most 4 unused files in its folder, can
-- never upload under a name a media row or logo uses, and deletes only unused files of its own (the
-- delete policy tested with a real delete). Plus the review's test gaps: a logo of the wrong type or
-- size, and a disabled agency against media rows and the logo.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000083b1', 'limit.one@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000083b3', 'limit.off@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000831', 'limit-agency-one', 'Limit Agency One'),
  ('a0000000-0000-4000-8000-000000000833', 'limit-agency-off', 'Limit Agency Off');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000083b1', 'agency', 'a0000000-0000-4000-8000-000000000831', 'limit.one@test.local', 'Limit One', false),
  ('00000000-0000-4000-8000-0000000083b3', 'agency', 'a0000000-0000-4000-8000-000000000833', 'limit.off@test.local', 'Limit Off', false);

-- The disabled agency already has a photo file and a row (added while it was active).
insert into storage.objects (bucket_id, name, metadata) values
  ('media', 'agencies/a0000000-0000-4000-8000-000000000833/e0000000-0000-4000-8000-000000000001.jpg', '{"mimetype": "image/jpeg", "size": 2000}'),
  ('media', 'agencies/a0000000-0000-4000-8000-000000000833/logo-e0000000-0000-4000-8000-0000000000c1.png', '{"mimetype": "image/png", "size": 2000}');
insert into public.agency_media (id, agency_id, kind, storage_path, width, height) values
  ('d0000000-0000-4000-8000-000000000833', 'a0000000-0000-4000-8000-000000000833', 'photo',
   'agencies/a0000000-0000-4000-8000-000000000833/e0000000-0000-4000-8000-000000000001.jpg', 800, 600);
update public.agencies set disabled_at = now(), disabled_reason = 'Test: disabled agency'
  where id = 'a0000000-0000-4000-8000-000000000833';

-- ---------------------------------------------------------------- agency login (831)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000083b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

-- One upload per statement, as the Storage API does.
select lives_ok(
  $$ insert into storage.objects (bucket_id, name, metadata) values
       ('media', 'agencies/a0000000-0000-4000-8000-000000000831/e0000000-0000-4000-8000-000000000001.jpg', '{"mimetype": "image/jpeg", "size": 3000}') $$,
  'unused file 1 of 4'
);
select lives_ok(
  $$ insert into storage.objects (bucket_id, name, metadata) values
       ('media', 'agencies/a0000000-0000-4000-8000-000000000831/e0000000-0000-4000-8000-000000000002.jpg', '{"mimetype": "image/jpeg", "size": 3000}') $$,
  'unused file 2 of 4'
);
select lives_ok(
  $$ insert into storage.objects (bucket_id, name, metadata) values
       ('media', 'agencies/a0000000-0000-4000-8000-000000000831/logo-e0000000-0000-4000-8000-0000000000c1.webp', '{"mimetype": "text/html", "size": 3000}') $$,
  'unused file 3 of 4 (a logo declared with the wrong type)'
);
select lives_ok(
  $$ insert into storage.objects (bucket_id, name, metadata) values
       ('media', 'agencies/a0000000-0000-4000-8000-000000000831/logo-e0000000-0000-4000-8000-0000000000c2.png', '{"mimetype": "image/png", "size": 2000000}') $$,
  'unused file 4 of 4 (a logo over 1 MB)'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, metadata) values
       ('media', 'agencies/a0000000-0000-4000-8000-000000000831/e0000000-0000-4000-8000-000000000003.jpg', '{"mimetype": "image/jpeg", "size": 3000}') $$,
  '42501', null, 'a fifth unused file is refused'
);

-- Registering a file frees a place.
select lives_ok(
  $$ insert into public.agency_media (id, agency_id, kind, storage_path, width, height) values
       ('d0000000-0000-4000-8000-000000000831', 'a0000000-0000-4000-8000-000000000831', 'photo',
        'agencies/a0000000-0000-4000-8000-000000000831/e0000000-0000-4000-8000-000000000001.jpg', 1600, 1200) $$,
  'the agency registers one of its uploads'
);
select lives_ok(
  $$ insert into storage.objects (bucket_id, name, metadata) values
       ('media', 'agencies/a0000000-0000-4000-8000-000000000831/e0000000-0000-4000-8000-000000000003.jpg', '{"mimetype": "image/jpeg", "size": 3000}') $$,
  'once a file is in use, another upload fits'
);

-- The review's logo gaps: wrong declared type, and over 1 MB.
select throws_ok(
  $$ update public.agencies
     set logo_path = 'agencies/a0000000-0000-4000-8000-000000000831/logo-e0000000-0000-4000-8000-0000000000c1.webp'
     where id = 'a0000000-0000-4000-8000-000000000831' $$,
  'P0001', 'upload_missing', 'a logo file of the wrong type is refused'
);
select throws_ok(
  $$ update public.agencies
     set logo_path = 'agencies/a0000000-0000-4000-8000-000000000831/logo-e0000000-0000-4000-8000-0000000000c2.png'
     where id = 'a0000000-0000-4000-8000-000000000831' $$,
  'P0001', 'upload_missing', 'a logo file over 1 MB is refused'
);

-- The delete policy, with a real delete (the Storage API's own switch allows SQL deletes).
set local storage.allow_delete_query = 'true';
select results_eq(
  $$ with removed as (
       delete from storage.objects
       where name = 'agencies/a0000000-0000-4000-8000-000000000831/e0000000-0000-4000-8000-000000000001.jpg' returning 1)
     select count(*)::int from removed $$,
  'values (0)', 'the agency cannot delete a file a media row uses'
);
select results_eq(
  $$ with removed as (
       delete from storage.objects
       where name = 'agencies/a0000000-0000-4000-8000-000000000831/e0000000-0000-4000-8000-000000000002.jpg' returning 1)
     select count(*)::int from removed $$,
  'values (1)', 'the agency deletes an unused file of its own'
);

-- The race the review found: a row whose file is gone. Re-uploading under that name is refused, so
-- different content can never take the name after the guard checked it.
reset role;
delete from storage.objects
  where name = 'agencies/a0000000-0000-4000-8000-000000000831/e0000000-0000-4000-8000-000000000001.jpg';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000083b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, metadata) values
       ('media', 'agencies/a0000000-0000-4000-8000-000000000831/e0000000-0000-4000-8000-000000000001.jpg', '{"mimetype": "video/mp4", "size": 20000000}') $$,
  '42501', null, 'nobody in the agency role uploads under a name a media row uses'
);

-- ---------------------------------------------------------------- disabled agency login (833)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000083b3","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select is(
  (select count(*)::int from public.agency_media where agency_id = 'a0000000-0000-4000-8000-000000000833'),
  0, 'a disabled agency cannot read its media rows through its own policy'
);
select results_eq(
  $$ with removed as (delete from public.agency_media where id = 'd0000000-0000-4000-8000-000000000833' returning 1)
     select count(*)::int from removed $$,
  'values (0)', 'a disabled agency cannot delete its media'
);
select results_eq(
  $$ with changed as (
       update public.agencies
       set logo_path = 'agencies/a0000000-0000-4000-8000-000000000833/logo-e0000000-0000-4000-8000-0000000000c1.png'
       where id = 'a0000000-0000-4000-8000-000000000833' returning 1)
     select count(*)::int from changed $$,
  'values (0)', 'a disabled agency cannot set its logo'
);
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, width, height) values
       ('a0000000-0000-4000-8000-000000000833', 'photo',
        'agencies/a0000000-0000-4000-8000-000000000833/e0000000-0000-4000-8000-000000000001.jpg', 800, 600) $$,
  '42501', null, 'a disabled agency cannot add media'
);

select * from finish();
rollback;
