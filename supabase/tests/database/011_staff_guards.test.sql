-- Spec 0002 AC-5, AC-6, AC-10: database guards on agencies and staff accounts. They hold even
-- against direct API calls: fixed columns stay fixed, one login per agency, no self disable, at least
-- one active admin (the lock that serializes it: 013), no enabling a user of a disabled agency.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

-- Fixtures, written as the database owner with no JWT (system context).
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin.a@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000a2', 'admin.b@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b1', 'user.one@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b2', 'user.two@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b3', 'user.three@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b4', 'user.four@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000d1', 'new.user@test.local', 'authenticated', 'authenticated');

insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000001', 'agency-one', 'Agency One'),
  ('a0000000-0000-4000-8000-000000000002', 'agency-two', 'Agency Two'),
  ('a0000000-0000-4000-8000-000000000003', 'agency-three', 'Agency Three'),
  ('a0000000-0000-4000-8000-000000000004', 'agency-four', 'Agency Four'),
  ('a0000000-0000-4000-8000-000000000005', 'agency-five', 'Agency Five');

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin', null, 'admin.a@test.local', 'Admin A', false),
  ('00000000-0000-4000-8000-0000000000a2', 'admin', null, 'admin.b@test.local', 'Admin B', false),
  ('00000000-0000-4000-8000-0000000000b1', 'agency', 'a0000000-0000-4000-8000-000000000001', 'user.one@test.local', 'User One', false),
  ('00000000-0000-4000-8000-0000000000b2', 'agency', 'a0000000-0000-4000-8000-000000000002', 'user.two@test.local', 'User Two', false),
  ('00000000-0000-4000-8000-0000000000b3', 'agency', 'a0000000-0000-4000-8000-000000000003', 'user.three@test.local', 'User Three', false),
  ('00000000-0000-4000-8000-0000000000b4', 'agency', 'a0000000-0000-4000-8000-000000000004', 'user.four@test.local', 'User Four', false);

update public.agencies set disabled_at = now(), disabled_reason = 'Test: disabled agency'
  where id = 'a0000000-0000-4000-8000-000000000003';
update public.staff_members set disabled_at = now(), disabled_reason = 'Test: disabled user'
  where user_id in ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000b4');

-- Isolation: on a seeded local database other admins exist, which would let the "last active
-- admin" checks below pass. Disable them inside this (rolled back) transaction.
update public.staff_members set disabled_at = now(), disabled_reason = 'pgTAP isolation'
  where role = 'admin' and disabled_at is null
    and user_id not in ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a2');

-- ---------------------------------------------------------------- as admin A
-- Spec 0011: an admin session passed the authenticator (aal2) and still exists in auth.sessions.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', now(), now(), 'aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;

-- Fixed after creation (AC-5, AC-10)
select throws_ok(
  $$ update public.staff_members set role = 'admin' where user_id = '00000000-0000-4000-8000-0000000000b2' $$,
  'P0001', 'immutable_column', 'role never changes'
);
select throws_ok(
  $$ update public.staff_members set agency_id = 'a0000000-0000-4000-8000-000000000005' where user_id = '00000000-0000-4000-8000-0000000000b2' $$,
  'P0001', 'immutable_column', 'agency never changes'
);
select throws_ok(
  $$ update public.staff_members set email = 'other@test.local' where user_id = '00000000-0000-4000-8000-0000000000b2' $$,
  'P0001', 'immutable_column', 'email never changes'
);
select throws_ok(
  $$ update public.agencies set slug = 'renamed-slug' where id = 'a0000000-0000-4000-8000-000000000002' $$,
  'P0001', 'immutable_column', 'agency slug never changes'
);
select throws_ok(
  $$ insert into public.agencies (slug, name) values ('Bad Slug', 'Bad') $$,
  '23514', null, 'slug must be lowercase letters, digits, and single hyphens'
);
select throws_ok(
  $$ insert into public.agencies (slug, name) values ('agency-one', 'Duplicate') $$,
  '23505', null, 'slug is unique'
);

-- Database managed columns
insert into public.agencies (slug, name, created_by)
  values ('agency-six', 'Agency Six', '00000000-0000-4000-8000-0000000000b1');
select results_eq(
  $$ select created_by from public.agencies where slug = 'agency-six' $$,
  $$ values ('00000000-0000-4000-8000-0000000000a1'::uuid) $$,
  'created_by is set by the database, not the caller'
);

-- One login per agency, active agencies only (AC-6)
select throws_ok(
  $$ insert into public.staff_members (user_id, role, agency_id, email, display_name)
     values ('00000000-0000-4000-8000-0000000000d1', 'agency', 'a0000000-0000-4000-8000-000000000001', 'new.user@test.local', 'Second login') $$,
  '23505', null, 'an agency has at most one login'
);
select throws_ok(
  $$ insert into public.staff_members (user_id, role, agency_id, email, display_name)
     values ('00000000-0000-4000-8000-0000000000d1', 'agency', 'a0000000-0000-4000-8000-000000000003', 'new.user@test.local', 'Disabled agency login') $$,
  'P0001', 'agency_disabled', 'no login for a disabled agency'
);
select throws_ok(
  $$ insert into public.staff_members (user_id, role, agency_id, email, display_name)
     values ('00000000-0000-4000-8000-0000000000d1', 'admin', 'a0000000-0000-4000-8000-000000000005', 'new.user@test.local', 'Admin with agency') $$,
  '23514', null, 'an admin has no agency'
);
select throws_ok(
  $$ insert into public.staff_members (user_id, role, agency_id, email, display_name)
     values ('00000000-0000-4000-8000-0000000000d1', 'agency', null, 'new.user@test.local', 'Agency user without agency') $$,
  '23514', null, 'an agency user always has an agency'
);
select throws_ok(
  $$ insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password)
     values ('00000000-0000-4000-8000-0000000000d1', 'agency', 'a0000000-0000-4000-8000-000000000005', 'new.user@test.local', 'No mark', false) $$,
  'P0001', 'forbidden_column', 'admin created accounts start marked must change password'
);

-- Disabling (AC-9, AC-10)
select throws_ok(
  $$ update public.staff_members set disabled_at = now() where user_id = '00000000-0000-4000-8000-0000000000b2' $$,
  '23514', null, 'disabling requires a reason'
);
select throws_ok(
  $$ update public.staff_members set disabled_at = now(), disabled_reason = 'Leaving'
     where user_id = '00000000-0000-4000-8000-0000000000a1' $$,
  'P0001', 'cannot_disable_self', 'an admin cannot disable themself'
);
select throws_ok(
  $$ update public.agencies set disabled_at = clock_timestamp(), disabled_reason = 'Again'
     where id = 'a0000000-0000-4000-8000-000000000003' $$,
  'P0001', 'already_disabled', 'disabling an already disabled agency is refused'
);
select throws_ok(
  $$ update public.staff_members set disabled_at = clock_timestamp(), disabled_reason = 'Again'
     where user_id = '00000000-0000-4000-8000-0000000000b4' $$,
  'P0001', 'already_disabled', 'disabling an already disabled user is refused'
);
select throws_ok(
  $$ update public.agencies set disabled_at = null where id = 'a0000000-0000-4000-8000-000000000003' $$,
  '23514', null, 'enabling must clear the reason too'
);
select throws_ok(
  $$ update public.staff_members set disabled_at = null, disabled_reason = null
     where user_id = '00000000-0000-4000-8000-0000000000b3' $$,
  'P0001', 'agency_disabled', 'a user of a disabled agency cannot be enabled'
);

-- The last active admin (AC-10). Two active: disabling the other one is fine.
select lives_ok(
  $$ update public.staff_members set disabled_at = now(), disabled_reason = 'Test'
     where user_id = '00000000-0000-4000-8000-0000000000a2' $$,
  'an admin disables another admin while one active admin remains'
);

reset role;
select set_config('request.jwt.claims', '', true);

select throws_ok(
  $$ update public.staff_members set disabled_at = now(), disabled_reason = 'Script'
     where user_id = '00000000-0000-4000-8000-0000000000a1' $$,
  'P0001', 'last_admin', 'even a script cannot disable the last active admin'
);
select throws_ok(
  $$ delete from public.staff_members where user_id = '00000000-0000-4000-8000-0000000000a1' $$,
  'P0001', 'last_admin', 'the last active admin cannot be deleted'
);

-- The password mark: admins may set it, only the service role (system) may clear it (AC-7, AC-8)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;

select lives_ok(
  $$ update public.staff_members set must_change_password = true, password_issued_at = now()
     where user_id = '00000000-0000-4000-8000-0000000000b2' $$,
  'an admin marks a user must change password when issuing a temporary password'
);
select throws_ok(
  $$ update public.staff_members set must_change_password = false where user_id = '00000000-0000-4000-8000-0000000000b2' $$,
  'P0001', 'forbidden_column', 'an admin cannot clear the password mark'
);
select lives_ok(
  $$ update public.staff_members set disabled_at = null, disabled_reason = null
     where user_id = '00000000-0000-4000-8000-0000000000a2' $$,
  'an admin re enables another admin'
);

reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;

select lives_ok(
  $$ update public.staff_members set must_change_password = false where user_id = '00000000-0000-4000-8000-0000000000b2' $$,
  'the service role clears the password mark after the user sets a password'
);

select * from finish();
rollback;
