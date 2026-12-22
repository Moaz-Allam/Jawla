-- Owner 2026-12-22: `api.admin_approve_agency_without_checks` approves an agency without its five
-- requirement checks. Admins only; the record carries the flag, no item is marked checked,
-- `verified_at` is set, the audit says so, the checks route still needs every check, and the flag
-- goes when the status leaves Approved.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at, created_at) values
  ('00000000-0000-4000-8000-0000000189c1', 'admin189@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now()),
  ('00000000-0000-4000-8000-0000000189d1', 'agency189@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now());
insert into public.agencies (id, slug, name, name_ar) values
  ('a0000000-0000-4000-8000-000000000189', 'agency-189v', 'Agency 189', 'وكالة 189'),
  ('a0000000-0000-4000-8000-000000000190', 'agency-190v', 'Agency 190', 'وكالة 190');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000189c1', 'admin', null, 'admin189@test.local', 'Admin 189', false),
  ('00000000-0000-4000-8000-0000000189d1', 'agency', 'a0000000-0000-4000-8000-000000000189', 'agency189@test.local', 'Agency 189', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000189c1', '00000000-0000-4000-8000-0000000189c1', now(), now(), 'aal2');

select is(
  (select approved_without_checks from public.agency_verifications where agency_id = 'a0000000-0000-4000-8000-000000000189'),
  false, 'a new record is not approved without checks'
);

-- ================================================================ refusals
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000189d1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ select api.admin_approve_agency_without_checks('a0000000-0000-4000-8000-000000000189') $$,
  '42501', null, 'an agency login cannot approve'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000189c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000189c1","amr":[{"method":"password","timestamp":1764460800},{"method":"totp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ update public.agency_verifications set approved_without_checks = true where agency_id = 'a0000000-0000-4000-8000-000000000189' $$,
  '42501', null, 'an admin cannot set the flag directly'
);
select throws_ok(
  $$ update public.agency_verifications set status = 'approved' where agency_id = 'a0000000-0000-4000-8000-000000000189' $$,
  'P0001', 'unchecked_items', 'the checks route still needs every check'
);
select throws_ok(
  $$ select api.admin_approve_agency_without_checks('a0000000-0000-4000-8000-0000000001ff') $$,
  'P0001', 'not_found', 'an unknown agency is refused'
);

-- ================================================================ approval without checks
select lives_ok(
  $$ select api.admin_approve_agency_without_checks('a0000000-0000-4000-8000-000000000189') $$,
  'an admin approves without checks'
);
select throws_ok(
  $$ select api.admin_approve_agency_without_checks('a0000000-0000-4000-8000-000000000189') $$,
  'P0001', 'already_approved', 'an approved agency is refused'
);
reset role;

select results_eq(
  $$ select status, approved_without_checks from public.agency_verifications where agency_id = 'a0000000-0000-4000-8000-000000000189' $$,
  $$ values ('approved'::text, true) $$,
  'the record is approved and says it was without checks'
);
select isnt(
  (select verified_at from public.agencies where id = 'a0000000-0000-4000-8000-000000000189'),
  null, 'the agency shows the Verified Provider mark'
);
select is(
  (select count(*)::int from public.agency_verification_items where agency_id = 'a0000000-0000-4000-8000-000000000189' and checked_at is not null),
  0, 'no requirement is marked checked'
);
select ok(
  exists (
    select 1 from public.audit_log l
    where l.action = 'agency_verification.approved_without_checks'
      and l.entity_id = 'a0000000-0000-4000-8000-000000000189'
      and l.actor_user_id = '00000000-0000-4000-8000-0000000189c1'
      and l.old_value ->> 'status' = 'pending'
      and l.new_value ->> 'status' = 'approved' and (l.new_value ->> 'without_checks')::boolean
  ),
  'the audit names the admin and says it was without checks'
);

-- ================================================================ leaving Approved
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000189c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000189c1","amr":[{"method":"password","timestamp":1764460800},{"method":"totp","timestamp":1764460800}]}', true);
set local role authenticated;
update public.agency_verifications set status = 'under_review' where agency_id = 'a0000000-0000-4000-8000-000000000189';
reset role;
select results_eq(
  $$ select v.status, v.approved_without_checks, a.verified_at is null
     from public.agency_verifications v join public.agencies a on a.id = v.agency_id
     where v.agency_id = 'a0000000-0000-4000-8000-000000000189' $$,
  $$ values ('under_review'::text, false, true) $$,
  'leaving Approved clears the flag and the mark'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000189c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000189c1","amr":[{"method":"password","timestamp":1764460800},{"method":"totp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ update public.agency_verifications set status = 'approved' where agency_id = 'a0000000-0000-4000-8000-000000000189' $$,
  'P0001', 'unchecked_items', 'after that, the checks route needs every check again'
);
reset role;

select ok(
  not has_function_privilege('anon', 'api.admin_approve_agency_without_checks(uuid)', 'execute'),
  'signed out visitors cannot call it'
);

select * from finish();
rollback;
