-- Spec 0014: an agency login manages its own logo, photos, and videos, and nothing of anyone else's.
-- Storage (new files only, own folder, prepared names, no deleting a file in use), agency_media rows
-- (own agency only; every media guard check still applies; audited with the agency as the actor),
-- and the logo (own row, logo_path only, a logo name in its own folder). A disabled agency gains nothing.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000082b1', 'self.one@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000082b3', 'self.off@test.local', 'authenticated', 'authenticated');

-- 821 active (the login's agency), 822 another agency, 823 disabled (its own login).
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000821', 'self-agency-one', 'Self Agency One'),
  ('a0000000-0000-4000-8000-000000000822', 'self-agency-two', 'Self Agency Two'),
  ('a0000000-0000-4000-8000-000000000823', 'self-agency-off', 'Self Agency Off');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000082b1', 'agency', 'a0000000-0000-4000-8000-000000000821', 'self.one@test.local', 'Self One', false),
  ('00000000-0000-4000-8000-0000000082b3', 'agency', 'a0000000-0000-4000-8000-000000000823', 'self.off@test.local', 'Self Off', false);
update public.agencies set disabled_at = now(), disabled_reason = 'Test: disabled agency'
  where id = 'a0000000-0000-4000-8000-000000000823';

-- A photo of agency 822, registered by the system, to prove 821 cannot touch it.
insert into storage.objects (bucket_id, name, metadata) values
  ('media', 'agencies/a0000000-0000-4000-8000-000000000822/e0000000-0000-4000-8000-000000000001.jpg', '{"mimetype": "image/jpeg", "size": 2000}');
insert into public.agency_media (id, agency_id, kind, storage_path, width, height) values
  ('d0000000-0000-4000-8000-000000000822', 'a0000000-0000-4000-8000-000000000822', 'photo',
   'agencies/a0000000-0000-4000-8000-000000000822/e0000000-0000-4000-8000-000000000001.jpg', 800, 600);

-- ---------------------------------------------------------------- agency login (821)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000082b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

-- storage
select lives_ok(
  $$ insert into storage.objects (bucket_id, name, metadata) values
       ('media', 'agencies/a0000000-0000-4000-8000-000000000821/e0000000-0000-4000-8000-000000000001.jpg', '{"mimetype": "image/jpeg", "size": 3000}'),
       ('media', 'agencies/a0000000-0000-4000-8000-000000000821/e0000000-0000-4000-8000-000000000002.jpg', '{"mimetype": "image/jpeg", "size": 3000}'),
       ('media', 'agencies/a0000000-0000-4000-8000-000000000821/e0000000-0000-4000-8000-0000000000b1.mp4', '{"mimetype": "video/mp4", "size": 900000}'),
       ('media', 'agencies/a0000000-0000-4000-8000-000000000821/e0000000-0000-4000-8000-0000000000b1-poster.jpg', '{"mimetype": "image/jpeg", "size": 900}'),
       ('media', 'agencies/a0000000-0000-4000-8000-000000000821/logo-e0000000-0000-4000-8000-0000000000c1.png', '{"mimetype": "image/png", "size": 4000}'),
       ('media', 'agencies/a0000000-0000-4000-8000-000000000821/logo-e0000000-0000-4000-8000-0000000000c2.webp', '{"mimetype": "image/webp", "size": 4000}') $$,
  'an agency uploads photos, a video with its poster, and logos into its own folder'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, metadata) values
       ('media', 'agencies/a0000000-0000-4000-8000-000000000822/e0000000-0000-4000-8000-000000000009.jpg', '{"mimetype": "image/jpeg", "size": 3000}') $$,
  '42501', null, 'an agency cannot upload into another agency''s folder'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, metadata) values
       ('media', 'trips/a0000000-0000-4000-8000-000000000821/e0000000-0000-4000-8000-000000000009.jpg', '{"mimetype": "image/jpeg", "size": 3000}') $$,
  '42501', null, 'an agency cannot upload trip media'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, metadata) values
       ('media', 'agencies/a0000000-0000-4000-8000-000000000821/notes.html', '{"mimetype": "image/jpeg", "size": 3000}') $$,
  '42501', null, 'an agency uploads only under the names the app prepares'
);
select results_eq(
  $$ with changed as (
       update storage.objects set metadata = '{"mimetype": "image/jpeg", "size": 1}'
       where name = 'agencies/a0000000-0000-4000-8000-000000000821/e0000000-0000-4000-8000-000000000001.jpg' returning 1)
     select count(*)::int from changed $$,
  'values (0)', 'an agency cannot replace a stored file'
);
select is(
  (select count(*)::int from storage.objects where name like 'agencies/%'),
  6, 'an agency lists only the files in its own folder'
);

-- media rows
select lives_ok(
  $$ insert into public.agency_media (id, agency_id, kind, storage_path, width, height) values
       ('d0000000-0000-4000-8000-000000000821', 'a0000000-0000-4000-8000-000000000821', 'photo',
        'agencies/a0000000-0000-4000-8000-000000000821/e0000000-0000-4000-8000-000000000001.jpg', 1600, 1200) $$,
  'an agency adds a photo it uploaded'
);
select lives_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, poster_path, width, height) values
       ('a0000000-0000-4000-8000-000000000821', 'video',
        'agencies/a0000000-0000-4000-8000-000000000821/e0000000-0000-4000-8000-0000000000b1.mp4',
        'agencies/a0000000-0000-4000-8000-000000000821/e0000000-0000-4000-8000-0000000000b1-poster.jpg', 1280, 720) $$,
  'an agency adds a video with its poster'
);
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, width, height) values
       ('a0000000-0000-4000-8000-000000000821', 'photo',
        'agencies/a0000000-0000-4000-8000-000000000821/e0000000-0000-4000-8000-000000000077.jpg', 1600, 1200) $$,
  'P0001', 'upload_missing', 'the guard still refuses a file that is not in the bucket'
);
select throws_ok(
  $$ insert into public.agency_media (agency_id, kind, storage_path, width, height, caption) values
       ('a0000000-0000-4000-8000-000000000821', 'photo',
        'agencies/a0000000-0000-4000-8000-000000000821/e0000000-0000-4000-8000-000000000002.jpg', 1600, 1200, 'Call +20 100 123 4567') $$,
  'P0001', 'contact_in_text', 'the contact rule still applies to an agency''s captions'
);
select results_eq(
  $$ select id from public.agency_media order by position $$,
  $$ select id from public.agency_media where agency_id = 'a0000000-0000-4000-8000-000000000821' order by position $$,
  'an agency reads only its own media rows'
);
select lives_ok(
  $$ update public.agency_media set caption = 'Our boat in Hurghada', position = 5
     where id = 'd0000000-0000-4000-8000-000000000821' $$,
  'an agency captions and moves its own photo'
);
select results_eq(
  $$ with changed as (
       update public.agency_media set caption = 'Hijacked' where id = 'd0000000-0000-4000-8000-000000000822' returning 1)
     select count(*)::int from changed $$,
  'values (0)', 'an agency cannot caption another agency''s photo'
);
select results_eq(
  $$ with removed as (delete from public.agency_media where id = 'd0000000-0000-4000-8000-000000000822' returning 1)
     select count(*)::int from removed $$,
  'values (0)', 'an agency cannot delete another agency''s photo'
);
-- Storage refuses direct deletes in SQL (only its API deletes), so the delete policy's "not in use"
-- condition is tested through its helper, and the policy is checked to use it.
select ok(
  private.agency_file_in_use('agencies/a0000000-0000-4000-8000-000000000821/e0000000-0000-4000-8000-000000000001.jpg'),
  'a file a media row uses counts as in use (the agency cannot delete it)'
);
select results_eq(
  $$ with removed as (delete from public.agency_media where id = 'd0000000-0000-4000-8000-000000000821' returning 1)
     select count(*)::int from removed $$,
  'values (1)', 'an agency deletes its own photo'
);
select ok(
  not private.agency_file_in_use('agencies/a0000000-0000-4000-8000-000000000821/e0000000-0000-4000-8000-000000000001.jpg'),
  'once its row is deleted the file is unused, so the agency may delete it'
);

-- logo
select lives_ok(
  $$ update public.agencies
     set logo_path = 'agencies/a0000000-0000-4000-8000-000000000821/logo-e0000000-0000-4000-8000-0000000000c1.png'
     where id = 'a0000000-0000-4000-8000-000000000821' $$,
  'an agency sets its own logo'
);
select throws_ok(
  $$ update public.agencies
     set logo_path = 'agencies/a0000000-0000-4000-8000-000000000821/logo-e0000000-0000-4000-8000-0000000000c2.webp', verified_at = now()
     where id = 'a0000000-0000-4000-8000-000000000821' $$,
  '42501', null, 'an agency cannot set its own Verified mark (owner 2026-12-11: admin only)'
);
select throws_ok(
  $$ update public.agencies
     set logo_path = 'agencies/a0000000-0000-4000-8000-000000000822/e0000000-0000-4000-8000-000000000001.jpg'
     where id = 'a0000000-0000-4000-8000-000000000821' $$,
  'P0001', 'upload_missing', 'an agency cannot point its logo at another agency''s file'
);
select results_eq(
  $$ with changed as (
       update public.agencies set logo_path = null where id = 'a0000000-0000-4000-8000-000000000822' returning 1)
     select count(*)::int from changed $$,
  'values (0)', 'an agency cannot change another agency''s logo'
);

-- ---------------------------------------------------------------- audit (system context)
reset role;
select results_eq(
  $$ select action, actor_role, actor_user_id from public.audit_log
     where entity_type = 'agency_media' and entity_id = 'd0000000-0000-4000-8000-000000000821' order by occurred_at, action $$,
  $$ values ('agency_media.created'::text, 'agency'::text, '00000000-0000-4000-8000-0000000082b1'::uuid),
            ('agency_media.deleted'::text, 'agency'::text, '00000000-0000-4000-8000-0000000082b1'::uuid) $$,
  'an agency''s adds and deletes are audited with the agency login as the actor'
);
select ok(
  exists (select 1 from public.audit_log
          where entity_type = 'agency' and entity_id = 'a0000000-0000-4000-8000-000000000821'
            and actor_user_id = '00000000-0000-4000-8000-0000000082b1'
            and new_value ->> 'logo_path' like '%logo-e0000000-0000-4000-8000-0000000000c1.png'),
  'an agency''s logo change is audited'
);

-- ---------------------------------------------------------------- disabled agency login (823)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000082b3","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, metadata) values
       ('media', 'agencies/a0000000-0000-4000-8000-000000000823/e0000000-0000-4000-8000-000000000001.jpg', '{"mimetype": "image/jpeg", "size": 3000}') $$,
  '42501', null, 'a disabled agency cannot upload'
);

reset role;
select ok(
  (select qual from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'media_agency_delete')
    like '%agency_file_in_use%',
  'the agency storage delete policy refuses files in use'
);

select * from finish();
rollback;
