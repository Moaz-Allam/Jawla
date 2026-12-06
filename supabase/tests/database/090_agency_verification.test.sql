-- Spec 0006 slice 08b, AC-15 to AC-20 (database half), rules 3 and 7: the verification record and its
-- items, the private `verification` bucket, `agencies.verified_at` (written only by the status
-- trigger), Suspended disabling the agency and blocking Enable, and audit entries that carry no notes,
-- values, or document paths. Runs as anon, an agency login, and an admin; privileges are asserted
-- directly, so a later grant that widens access fails here.
begin;
create extension if not exists pgtap with schema extensions;
select plan(85);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000090a1', 'admin.verify@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000090b1', 'agency.verify@test.local', 'authenticated', 'authenticated');

insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000901', 'verify-agency-one', 'Verify Agency One'),
  ('a0000000-0000-4000-8000-000000000902', 'verify-agency-two', 'Verify Agency Two');

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000090a1', 'admin', null, 'admin.verify@test.local', 'Admin Verify', false),
  ('00000000-0000-4000-8000-0000000090b1', 'agency', 'a0000000-0000-4000-8000-000000000901', 'agency.verify@test.local', 'Agency Verify', false);

-- Documents "uploaded" to the private bucket (the Storage API writes these rows): two good ones, a
-- PDF name holding a PNG, a file over 10 MiB, one in the other agency's folder, and a name that
-- exists only in the public bucket.
insert into storage.objects (bucket_id, name, metadata) values
  ('verification', 'a0000000-0000-4000-8000-000000000901/d0000000-0000-4000-8000-000000000001.pdf', '{"mimetype": "application/pdf", "size": 5000}'),
  ('verification', 'a0000000-0000-4000-8000-000000000901/d0000000-0000-4000-8000-000000000002.png', '{"mimetype": "image/png", "size": 2000}'),
  ('verification', 'a0000000-0000-4000-8000-000000000901/d0000000-0000-4000-8000-000000000003.pdf', '{"mimetype": "image/png", "size": 2000}'),
  ('verification', 'a0000000-0000-4000-8000-000000000901/d0000000-0000-4000-8000-000000000004.pdf', '{"mimetype": "application/pdf", "size": 11000000}'),
  ('verification', 'a0000000-0000-4000-8000-000000000902/d0000000-0000-4000-8000-000000000005.pdf', '{"mimetype": "application/pdf", "size": 5000}'),
  ('media', 'a0000000-0000-4000-8000-000000000901/d0000000-0000-4000-8000-000000000006.pdf', '{"mimetype": "application/pdf", "size": 5000}');

-- ---------------------------------------------------------------- privileges (AC-18, AC-20)
select ok(
  has_column_privilege('anon', 'public.agencies', 'verified_at', 'SELECT'),
  'anon may read agencies.verified_at (the one public verification fact)'
);
select is_empty(
  $$ select t, p
     from unnest(array['public.agency_verifications', 'public.agency_verification_items']) t,
          unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege('anon', t, p)
        or (p in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') and has_any_column_privilege('anon', t, p)) $$,
  'anon holds no right of any kind on the verification tables'
);
select is_empty(
  $$ select t, p
     from unnest(array['public.agency_verifications', 'public.agency_verification_items']) t,
          unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege('service_role', t, p)
        or (p in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') and has_any_column_privilege('service_role', t, p)) $$,
  'the secret key holds no right on the verification tables (no slice earned one)'
);
select is_empty(
  $$ select t, p
     from unnest(array['public.agency_verifications', 'public.agency_verification_items']) t,
          unnest(array['DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege('authenticated', t, p) $$,
  'signed in users cannot delete or truncate verification records (items are never deleted)'
);
select ok(
  not has_table_privilege('authenticated', 'public.agency_verifications', 'INSERT'),
  'records are created by the database, never by a signed in user'
);
select is(
  array(
    select c.column_name::text from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'agency_verifications'
      and has_column_privilege('authenticated', 'public.agency_verifications', c.column_name, 'UPDATE')
    order by 1
  ),
  array['notes', 'status'],
  'an admin changes only the status and notes of a record'
);
select is(
  array(
    select c.column_name::text from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'agency_verification_items'
      and has_column_privilege('authenticated', 'public.agency_verification_items', c.column_name, 'UPDATE')
    order by 1
  ),
  array['checked_at', 'document_path', 'value'],
  'an admin changes only an item''s value, document, and mark'
);
select results_eq(
  $$ select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'verification' $$,
  $$ values (false, 10485760::bigint, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']) $$,
  'the verification bucket is private, 10 MiB, PDF and images only'
);

select is(
  private.verification_requirements(),
  array['tourism_license', 'commercial_registration', 'company_identity', 'office_contact', 'authorized_representative'],
  'the database requirement list equals platform.verificationRequirements (same literal in the unit test)'
);

-- ---------------------------------------------------------------- records exist (AC-15)
select is(
  (select count(*) from public.agency_verifications),
  (select count(*) from public.agencies),
  'every agency has a verification record'
);
select is(
  (select status from public.agency_verifications where agency_id = 'a0000000-0000-4000-8000-000000000901'),
  'pending',
  'a new agency starts Pending'
);
select is(
  (select count(*)::int from public.audit_log
   where action = 'agency_verification.created' and entity_id = 'a0000000-0000-4000-8000-000000000901'
     and new_value = '{"status": "pending"}'::jsonb),
  1,
  'creating the record writes agency_verification.created'
);
insert into public.agencies (id, slug, name, verified_at) values
  ('a0000000-0000-4000-8000-000000000903', 'verify-agency-three', 'Verify Agency Three', now());
select is(
  (select verified_at from public.agencies where id = 'a0000000-0000-4000-8000-000000000903'),
  null,
  'an inserted agency is never verified, whatever the insert says'
);
select throws_ok(
  $$ update public.agencies set verified_at = now() where id = 'a0000000-0000-4000-8000-000000000901' $$,
  'P0001', 'forbidden_column',
  'not even the database owner writes verified_at outside the status trigger'
);

-- ---------------------------------------------------------------- admin: status (AC-16, AC-18)
-- Spec 0011: an admin session passed the authenticator (aal2) and still exists in auth.sessions.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000090a1', '00000000-0000-4000-8000-0000000090a1', now(), now(), 'aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000090a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000090a1"}', true);
set local role authenticated;

select throws_ok(
  $$ update public.agencies set verified_at = now() where id = 'a0000000-0000-4000-8000-000000000901' $$,
  'P0001', 'forbidden_column',
  'an admin cannot write verified_at directly'
);
select throws_ok(
  $$ insert into public.agency_verifications (agency_id) values ('a0000000-0000-4000-8000-000000000901') $$,
  '42501', null,
  'an admin cannot insert a record'
);
select throws_ok(
  $$ update public.agency_verifications set status = 'verified' where agency_id = 'a0000000-0000-4000-8000-000000000901' $$,
  '23514', null,
  'only the six statuses exist'
);
select throws_ok(
  $$ update public.agency_verifications set notes = repeat('n', 2001) where agency_id = 'a0000000-0000-4000-8000-000000000901' $$,
  '23514', null,
  'notes stop at 2000 characters'
);

update public.agency_verifications set status = 'under_review' where agency_id = 'a0000000-0000-4000-8000-000000000902';
select results_eq(
  $$ select actor_user_id, actor_role, old_value, new_value from public.audit_log
     where action = 'agency_verification.under_review' and entity_id = 'a0000000-0000-4000-8000-000000000902' $$,
  $$ values ('00000000-0000-4000-8000-0000000090a1'::uuid, 'admin', '{"status": "pending"}'::jsonb, '{"status": "under_review"}'::jsonb) $$,
  'a status change is audited with the house verb, old and new status, and the admin'
);
select is(
  (select verified_at from public.agencies where id = 'a0000000-0000-4000-8000-000000000902'),
  null,
  'Under review shows no mark'
);

-- Amended 2026-11-20 (owner): Approved needs every requirement checked.
select throws_ok(
  $$ update public.agency_verifications set status = 'approved' where agency_id = 'a0000000-0000-4000-8000-000000000902' $$,
  'P0001', 'unchecked_items',
  'approving with an unchecked requirement is refused'
);
insert into public.agency_verification_items (agency_id, requirement, checked_at)
  select 'a0000000-0000-4000-8000-000000000902', r, now()
  from unnest(array['tourism_license', 'commercial_registration', 'company_identity', 'office_contact', 'authorized_representative']) r;

update public.agency_verifications set status = 'approved' where agency_id = 'a0000000-0000-4000-8000-000000000902';
select isnt(
  (select verified_at from public.agencies where id = 'a0000000-0000-4000-8000-000000000902'),
  null,
  'Approved sets verified_at in the same transaction'
);
select is(
  (select count(*)::int from public.audit_log
   where action = 'agency_verification.approved' and entity_id = 'a0000000-0000-4000-8000-000000000902'),
  1,
  'approving writes agency_verification.approved'
);
select is(
  (select count(*)::int from public.audit_log
   where entity_type = 'agency' and entity_id = 'a0000000-0000-4000-8000-000000000902'
     and (old_value ? 'verified_at' or new_value ? 'verified_at')),
  0,
  'the mark itself adds no agency audit entry (the status entry records it)'
);

create temporary table audit_count on commit drop as
  select count(*) as n from public.audit_log where entity_type like 'agency_verification%';
update public.agency_verifications set status = 'approved' where agency_id = 'a0000000-0000-4000-8000-000000000902';
select is(
  (select count(*) from public.audit_log where entity_type like 'agency_verification%'),
  (select n from audit_count),
  're saving the same status writes nothing'
);

update public.agency_verifications set notes = 'NOTE-SECRET-902 license seen at the office'
  where agency_id = 'a0000000-0000-4000-8000-000000000902';
select results_eq(
  $$ select old_value, new_value from public.audit_log
     where action = 'agency_verification.updated' and entity_id = 'a0000000-0000-4000-8000-000000000902' $$,
  $$ values (null::jsonb, null::jsonb) $$,
  'a notes only save writes agency_verification.updated with no values'
);
select is(
  (select updated_by from public.agency_verifications where agency_id = 'a0000000-0000-4000-8000-000000000902'),
  '00000000-0000-4000-8000-0000000090a1'::uuid,
  'a change records who made it'
);

-- While Approved, no mark can be cleared (amended 2026-11-20).
select throws_ok(
  $$ update public.agency_verification_items set checked_at = null
     where agency_id = 'a0000000-0000-4000-8000-000000000902' and requirement = 'office_contact' $$,
  'P0001', 'verification_approved',
  'while Approved, an item cannot be unchecked'
);
select throws_ok(
  $$ update public.agency_verification_items set value = 'a new license number'
     where agency_id = 'a0000000-0000-4000-8000-000000000902' and requirement = 'tourism_license' $$,
  'P0001', 'verification_approved',
  'while Approved, a checked item''s value cannot change (it would clear the mark)'
);
select throws_ok(
  $$ update public.agency_verification_items
       set document_path = 'a0000000-0000-4000-8000-000000000902/d0000000-0000-4000-8000-000000000005.pdf'
     where agency_id = 'a0000000-0000-4000-8000-000000000902' and requirement = 'company_identity' $$,
  'P0001', 'verification_approved',
  'while Approved, a checked item''s document cannot change (it would clear the mark)'
);

update public.agency_verifications set status = 'more_info_required' where agency_id = 'a0000000-0000-4000-8000-000000000902';
select is(
  (select verified_at from public.agencies where id = 'a0000000-0000-4000-8000-000000000902'),
  null,
  'leaving Approved removes the mark at once'
);
select lives_ok(
  $$ update public.agency_verification_items set checked_at = null
     where agency_id = 'a0000000-0000-4000-8000-000000000902' and requirement = 'office_contact' $$,
  'off Approved, an item can be unchecked again'
);
update public.agency_verification_items set checked_at = now()
  where agency_id = 'a0000000-0000-4000-8000-000000000902' and requirement = 'office_contact';
update public.agency_verifications set status = 'approved' where agency_id = 'a0000000-0000-4000-8000-000000000902';
select isnt(
  (select verified_at from public.agencies where id = 'a0000000-0000-4000-8000-000000000902'),
  null,
  'approving again brings the mark back'
);

-- ---------------------------------------------------------------- admin: items (AC-15, AC-16, AC-17)
select throws_ok(
  $$ insert into public.agency_verification_items (agency_id, requirement) values ('a0000000-0000-4000-8000-000000000901', 'Tourism-License') $$,
  '23514', null,
  'a requirement is lowercase snake case'
);
select throws_ok(
  $$ insert into public.agency_verification_items (agency_id, requirement, value) values ('a0000000-0000-4000-8000-000000000901', 'office_contact', repeat('v', 301)) $$,
  '23514', null,
  'a value stops at 300 characters'
);

insert into public.agency_verification_items (agency_id, requirement, value, checked_at)
  values ('a0000000-0000-4000-8000-000000000901', 'tourism_license', 'VALUE-SECRET-1', '2000-01-01');
select results_eq(
  $$ select checked_at = now(), checked_by from public.agency_verification_items
     where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license' $$,
  $$ values (true, '00000000-0000-4000-8000-0000000090a1'::uuid) $$,
  'checking an item records the admin and the time, whatever time the caller sent'
);
select results_eq(
  $$ select old_value, new_value from public.audit_log
     where action = 'agency_verification_item.updated'
       and entity_id = (select id::text from public.agency_verification_items
                        where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license') $$,
  $$ values (null::jsonb, '{"checked": true}'::jsonb) $$,
  'an item change is audited with the checked state only'
);
select throws_ok(
  $$ insert into public.agency_verification_items (agency_id, requirement) values ('a0000000-0000-4000-8000-000000000901', 'tourism_license') $$,
  '23505', null,
  'one item per requirement per agency'
);
select throws_ok(
  $$ update public.agency_verification_items set checked_by = null where requirement = 'tourism_license' $$,
  '42501', null,
  'nobody writes checked_by'
);
select throws_ok(
  $$ update public.agency_verification_items set requirement = 'office_contact' where requirement = 'tourism_license' $$,
  '42501', null,
  'an item''s requirement never changes'
);

-- now() is fixed inside this transaction, so give the mark a known past time first (guard and audit
-- off for that one write), then re tick as the admin.
reset role;
alter table public.agency_verification_items disable trigger agency_verification_items_guard;
alter table public.agency_verification_items disable trigger agency_verification_items_audit;
update public.agency_verification_items set checked_at = '2026-01-01T00:00:00Z'
  where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license';
alter table public.agency_verification_items enable trigger agency_verification_items_guard;
alter table public.agency_verification_items enable trigger agency_verification_items_audit;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000090a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000090a1"}', true);
set local role authenticated;
update public.agency_verification_items set checked_at = '2000-01-01'
  where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license';
select is(
  (select checked_at from public.agency_verification_items
   where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license'),
  '2026-01-01T00:00:00Z'::timestamptz,
  'keeping an item checked keeps its original mark'
);

update public.agency_verification_items set value = 'VALUE-SECRET-2'
  where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license';
select results_eq(
  $$ select checked_at, checked_by from public.agency_verification_items
     where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license' $$,
  $$ values (null::timestamptz, null::uuid) $$,
  'changing the value clears the mark'
);
select results_eq(
  $$ select old_value, new_value from public.audit_log
     where action = 'agency_verification_item.updated' and old_value is not null
       and entity_id = (select id::text from public.agency_verification_items
                        where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license') $$,
  $$ values ('{"checked": true}'::jsonb, '{"checked": false}'::jsonb) $$,
  'the cleared mark is audited, without the value'
);

update public.agency_verification_items set checked_at = now()
  where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license';
update public.agency_verification_items
  set document_path = 'a0000000-0000-4000-8000-000000000901/d0000000-0000-4000-8000-000000000001.pdf'
  where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license';
select results_eq(
  $$ select document_path, checked_at from public.agency_verification_items
     where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license' $$,
  $$ values ('a0000000-0000-4000-8000-000000000901/d0000000-0000-4000-8000-000000000001.pdf', null::timestamptz) $$,
  'a stored document is saved, and adding it clears the mark'
);
select lives_ok(
  $$ update public.agency_verification_items
       set document_path = 'a0000000-0000-4000-8000-000000000901/d0000000-0000-4000-8000-000000000002.png'
       where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license' $$,
  'a document can be replaced by another stored file'
);
select throws_ok(
  $$ update public.agency_verification_items
       set document_path = 'a0000000-0000-4000-8000-000000000902/d0000000-0000-4000-8000-000000000005.pdf'
       where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license' $$,
  '23514', null,
  'a document must sit in the agency''s own folder'
);
select throws_ok(
  $$ update public.agency_verification_items
       set document_path = 'a0000000-0000-4000-8000-000000000901/d0000000-0000-4000-8000-000000000003.pdf'
       where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license' $$,
  'P0001', 'upload_missing',
  'a file whose type does not match its name is refused'
);
select throws_ok(
  $$ update public.agency_verification_items
       set document_path = 'a0000000-0000-4000-8000-000000000901/d0000000-0000-4000-8000-000000000004.pdf'
       where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license' $$,
  'P0001', 'upload_missing',
  'a file over 10 MiB is refused'
);
select throws_ok(
  $$ update public.agency_verification_items
       set document_path = 'a0000000-0000-4000-8000-000000000901/d0000000-0000-4000-8000-000000000006.pdf'
       where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license' $$,
  'P0001', 'upload_missing',
  'a file in the public bucket is not a verification document'
);
select throws_ok(
  $$ insert into public.agency_verification_items (agency_id, requirement, document_path)
     values ('a0000000-0000-4000-8000-000000000901', 'company_identity', 'a0000000-0000-4000-8000-000000000901/d0000000-0000-4000-8000-000000000002.png') $$,
  '23505', null,
  'one document belongs to one item'
);
-- A file an item points at cannot be deleted (a delete and re upload would swap a checked document).
-- The Storage API sets this flag for its own deletes; storage.protect_delete refuses without it.
select set_config('storage.allow_delete_query', 'true', true);
select is_empty(
  $$ delete from storage.objects
     where bucket_id = 'verification' and name = 'a0000000-0000-4000-8000-000000000901/d0000000-0000-4000-8000-000000000002.png'
     returning name $$,
  'a document an item still uses cannot be deleted'
);
update public.agency_verification_items set document_path = null
  where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license';
select isnt_empty(
  $$ delete from storage.objects
     where bucket_id = 'verification' and name = 'a0000000-0000-4000-8000-000000000901/d0000000-0000-4000-8000-000000000002.png'
     returning name $$,
  'once no item uses it, the file can be deleted'
);
select is(
  (select document_path from public.agency_verification_items
   where agency_id = 'a0000000-0000-4000-8000-000000000901' and requirement = 'tourism_license'),
  null,
  'a document can be removed'
);
select throws_ok(
  $$ delete from public.agency_verification_items where agency_id = 'a0000000-0000-4000-8000-000000000901' $$,
  '42501', null,
  'items are never deleted'
);
select is_empty(
  $$ select id from public.audit_log
     where (entity_type like 'agency_verification%' or entity_type = 'agency')
       and (coalesce(old_value::text, '') || coalesce(new_value::text, '')) ~ '(SECRET|d0000000|notes|value|document)' $$,
  'no audit entry carries notes, values, or document paths (AC-16)'
);

-- Storage (AC-17): admins upload only uuid names into an agency folder; no update policy.
select lives_ok(
  $$ insert into storage.objects (bucket_id, name, metadata)
     values ('verification', 'a0000000-0000-4000-8000-000000000902/d0000000-0000-4000-8000-000000000007.webp', '{"mimetype": "image/webp", "size": 900}') $$,
  'an admin uploads a document into an agency folder'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, metadata)
     values ('verification', 'a0000000-0000-4000-8000-000000000902/license.pdf', '{"mimetype": "application/pdf", "size": 900}') $$,
  '42501', null,
  'a document name is a server generated uuid'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, metadata)
     values ('verification', 'a0000000-0000-4000-8000-000000000902/d0000000-0000-4000-8000-000000000008.exe', '{"mimetype": "application/pdf", "size": 900}') $$,
  '42501', null,
  'a document has a PDF or image extension'
);
select is(
  (select count(*)::int from storage.objects where bucket_id = 'verification'),
  5,
  'an admin can read the verification bucket (to sign a link)'
);
select is_empty(
  $$ update storage.objects set metadata = '{"mimetype": "application/pdf", "size": 1}'
     where bucket_id = 'verification' returning name $$,
  'a stored document is never replaced in place'
);

-- ---------------------------------------------------------------- Suspended (AC-19)
update public.agency_verifications set status = 'suspended' where agency_id = 'a0000000-0000-4000-8000-000000000901';
select results_eq(
  $$ select disabled_at is not null, disabled_reason, verified_at from public.agencies
     where id = 'a0000000-0000-4000-8000-000000000901' $$,
  $$ values (true, 'Verification suspended', null::timestamptz) $$,
  'Suspended disables the agency and removes the mark in the same transaction'
);
select results_eq(
  $$ select actor_user_id, actor_role from public.audit_log
     where action = 'agency.disabled' and entity_id = 'a0000000-0000-4000-8000-000000000901' $$,
  $$ values ('00000000-0000-4000-8000-0000000090a1'::uuid, 'admin') $$,
  'the disable inside the status trigger is audited as the admin'
);
select throws_ok(
  $$ update public.agencies set disabled_at = null, disabled_reason = null where id = 'a0000000-0000-4000-8000-000000000901' $$,
  'P0001', 'verification_suspended',
  'Enable is refused while the status is Suspended'
);
update public.agency_verifications set status = 'suspended', notes = 'retry after a ban sync failure'
  where agency_id = 'a0000000-0000-4000-8000-000000000901';
select is(
  (select count(*)::int from public.audit_log where action = 'agency.disabled' and entity_id = 'a0000000-0000-4000-8000-000000000901'),
  1,
  're saving Suspended does not disable twice'
);
update public.agency_verifications set status = 'under_review' where agency_id = 'a0000000-0000-4000-8000-000000000901';
select isnt(
  (select disabled_at from public.agencies where id = 'a0000000-0000-4000-8000-000000000901'),
  null,
  'moving off Suspended does not re enable the agency'
);
select lives_ok(
  $$ update public.agencies set disabled_at = null, disabled_reason = null where id = 'a0000000-0000-4000-8000-000000000901' $$,
  'after Suspended, Enable works again'
);

update public.agencies set disabled_at = now(), disabled_reason = 'Test: disabled by hand'
  where id = 'a0000000-0000-4000-8000-000000000902';
update public.agency_verifications set status = 'suspended' where agency_id = 'a0000000-0000-4000-8000-000000000902';
select is(
  (select disabled_reason from public.agencies where id = 'a0000000-0000-4000-8000-000000000902'),
  'Test: disabled by hand',
  'suspending an agency that is already disabled keeps its reason'
);

-- The rules carried forward in the replaced agency guard (spec 0003, spec 0006 08a).
select throws_ok(
  $$ update public.agencies set logo_path = 'agencies/a0000000-0000-4000-8000-000000000901/logo-missing.png'
     where id = 'a0000000-0000-4000-8000-000000000901' $$,
  'P0001', 'upload_missing',
  'the replaced agency guard still checks the logo file'
);
select throws_ok(
  $$ update public.agencies set about = 'Write to bookings@agency-one.test' where id = 'a0000000-0000-4000-8000-000000000901' $$,
  'P0001', 'contact_in_text',
  'the replaced agency guard still refuses contact details'
);
select throws_ok(
  $$ update public.agencies set slug = 'renamed' where id = 'a0000000-0000-4000-8000-000000000901' $$,
  'P0001', 'immutable_column',
  'the replaced agency guard still keeps the slug fixed'
);
select throws_ok(
  $$ update public.agencies set disabled_at = now() - interval '1 day' where id = 'a0000000-0000-4000-8000-000000000902' $$,
  'P0001', 'already_disabled',
  'the replaced agency guard still refuses re disabling'
);
select lives_ok(
  $$ update public.agencies set name = 'Verify Agency One Renamed' where id = 'a0000000-0000-4000-8000-000000000901' $$,
  'an ordinary agency change still works'
);

-- ---------------------------------------------------------------- agency login (AC-20)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000090b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

select is((select count(*)::int from public.agency_verifications), 0, 'an agency login reads no verification record, not even its own');
select is((select count(*)::int from public.agency_verification_items), 0, 'an agency login reads no verification item');
select is((select count(*)::int from storage.objects where bucket_id = 'verification'), 0, 'an agency login sees no verification document');
select is_empty(
  $$ delete from storage.objects where bucket_id = 'verification' returning name $$,
  'an agency login cannot delete a verification document'
);
select is_empty(
  $$ update public.agency_verifications set status = 'approved'
     where agency_id = 'a0000000-0000-4000-8000-000000000901' returning agency_id $$,
  'an agency login cannot approve itself'
);
select throws_ok(
  $$ insert into public.agency_verification_items (agency_id, requirement) values ('a0000000-0000-4000-8000-000000000901', 'office_contact') $$,
  '42501', null,
  'an agency login cannot add an item'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, metadata)
     values ('verification', 'a0000000-0000-4000-8000-000000000901/d0000000-0000-4000-8000-000000000009.pdf', '{"mimetype": "application/pdf", "size": 900}') $$,
  '42501', null,
  'an agency login cannot upload a document'
);
select throws_ok(
  $$ update public.agencies set verified_at = now() where id = 'a0000000-0000-4000-8000-000000000901' $$,
  '42501', null,
  'an agency login cannot mark itself verified (spec 0014: its row takes only a logo change)'
);

-- ---------------------------------------------------------------- anon (AC-18, AC-20)
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

select throws_ok(
  $$ select status from public.agency_verifications $$,
  '42501', null,
  'anon cannot read verification records'
);
select throws_ok(
  $$ select value from public.agency_verification_items $$,
  '42501', null,
  'anon cannot read verification items'
);
select is((select count(*)::int from storage.objects where bucket_id = 'verification'), 0, 'anon sees no verification document');
select results_eq(
  $$ select slug, verified_at is not null from public.agencies
     where id in ('a0000000-0000-4000-8000-000000000901', 'a0000000-0000-4000-8000-000000000903') order by slug $$,
  $$ values ('verify-agency-one', false), ('verify-agency-three', false) $$,
  'anon reads verified_at of active agencies'
);

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000090a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000090a1"}', true);
set local role authenticated;
insert into public.agency_verification_items (agency_id, requirement, checked_at)
  select 'a0000000-0000-4000-8000-000000000903', r, now()
  from unnest(array['tourism_license', 'commercial_registration', 'company_identity', 'office_contact', 'authorized_representative']) r;
update public.agency_verifications set status = 'approved' where agency_id = 'a0000000-0000-4000-8000-000000000903';
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select is(
  (select verified_at is not null from public.agencies where id = 'a0000000-0000-4000-8000-000000000903'),
  true,
  'anon sees an approved agency as verified'
);

reset role;
select * from finish();
rollback;
