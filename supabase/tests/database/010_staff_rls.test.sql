-- Spec 0002 AC-4, AC-9, AC-11: who can read and write agencies, staff accounts, and the audit log.
-- Rule 3: an agency sees only its own rows; disabled accounts and disabled agencies see nothing;
-- anonymous callers get nothing; nobody writes the audit log directly.
begin;
create extension if not exists pgtap with schema extensions;
select plan(57);

-- Fixtures, written as the database owner with no JWT (system context).
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin.a@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000a2', 'admin.b@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b1', 'user.one@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b2', 'user.two@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b3', 'user.three@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b4', 'user.four@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000c1', 'nobody@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000a3', 'admin.marked@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b5', 'user.marked@test.local', 'authenticated', 'authenticated');

insert into public.agencies (id, slug, name, name_ar) values
  ('a0000000-0000-4000-8000-000000000001', 'agency-one', 'Agency One', 'الوكالة الأولى'),
  ('a0000000-0000-4000-8000-000000000002', 'agency-two', 'Agency Two', null),
  ('a0000000-0000-4000-8000-000000000003', 'agency-three', 'Agency Three', null),
  ('a0000000-0000-4000-8000-000000000004', 'agency-four', 'Agency Four', null),
  ('a0000000-0000-4000-8000-000000000006', 'agency-marked', 'Agency Marked', null);

insert into public.staff_members (user_id, role, agency_id, email, display_name, phone, must_change_password) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin', null, 'admin.a@test.local', 'Admin A', null, false),
  ('00000000-0000-4000-8000-0000000000a2', 'admin', null, 'admin.b@test.local', 'Admin B', null, false),
  ('00000000-0000-4000-8000-0000000000b1', 'agency', 'a0000000-0000-4000-8000-000000000001', 'user.one@test.local', 'User One', '+20 100 000 0001', false),
  ('00000000-0000-4000-8000-0000000000b2', 'agency', 'a0000000-0000-4000-8000-000000000002', 'user.two@test.local', 'User Two', null, false),
  ('00000000-0000-4000-8000-0000000000b3', 'agency', 'a0000000-0000-4000-8000-000000000003', 'user.three@test.local', 'User Three', null, false),
  ('00000000-0000-4000-8000-0000000000b4', 'agency', 'a0000000-0000-4000-8000-000000000004', 'user.four@test.local', 'User Four', null, false),
  -- Signed in with a temporary password, not yet changed (spec 0002 AC-8).
  ('00000000-0000-4000-8000-0000000000a3', 'admin', null, 'admin.marked@test.local', 'Admin Marked', null, true),
  ('00000000-0000-4000-8000-0000000000b5', 'agency', 'a0000000-0000-4000-8000-000000000006', 'user.marked@test.local', 'User Marked', null, true);

update public.agencies set disabled_at = now(), disabled_reason = 'Test: disabled agency'
  where id = 'a0000000-0000-4000-8000-000000000003';
update public.staff_members set disabled_at = now(), disabled_reason = 'Test: disabled user'
  where user_id = '00000000-0000-4000-8000-0000000000b4';

-- ---------------------------------------------------------------- anonymous
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

select throws_ok('select * from public.agencies', '42501', null, 'anon cannot read agencies');
select throws_ok('select * from public.staff_members', '42501', null, 'anon cannot read staff');
select throws_ok('select * from public.audit_log', '42501', null, 'anon cannot read the audit log');
select throws_ok('select private.is_admin()', '42501', null, 'anon cannot reach the private helpers');

-- ---------------------------------------------------------------- admin A
reset role;
-- Spec 0011: an admin session passed the authenticator (aal2) and still exists in auth.sessions.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', now(), now(), 'aal2'),
  ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000a3', now(), now(), 'aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;

-- Counted over this file's fixtures only, so seeded or leftover local rows don't matter.
select results_eq(
  $$ select count(*)::int from public.agencies where id::text like 'a0000000-0000-4000-8000-%' $$,
  'values (5)', 'admin reads every agency'
);
select results_eq(
  $$ select count(*)::int from public.staff_members where user_id::text like '00000000-0000-4000-8000-%' $$,
  'values (8)', 'admin reads every staff account'
);
select ok((select count(*) from public.audit_log) > 0, 'admin reads the audit log');
select results_eq(
  $$ with changed as (
       update public.agencies set name = 'Agency Two Renamed'
       where id = 'a0000000-0000-4000-8000-000000000002' returning 1)
     select count(*)::int from changed $$,
  'values (1)',
  'admin renames any agency'
);
select lives_ok(
  $$ insert into public.agencies (slug, name) values ('agency-five', 'Agency Five') $$,
  'admin creates agencies'
);

-- ---------------------------------------------------------------- agency user one
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

select results_eq(
  'select id from public.agencies',
  $$ values ('a0000000-0000-4000-8000-000000000001'::uuid) $$,
  'agency user reads only their own agency'
);
select results_eq(
  'select user_id from public.staff_members',
  $$ values ('00000000-0000-4000-8000-0000000000b1'::uuid) $$,
  'agency user reads only their own staff row'
);
select is_empty('select * from public.audit_log', 'agency user reads no audit entries');
select is_empty(
  $$ select * from public.agencies where id = 'a0000000-0000-4000-8000-000000000002' $$,
  'agency user cannot read another agency by id'
);
select results_eq(
  $$ with changed as (
       update public.staff_members set display_name = 'User One B', phone = '+20 100 000 0009'
       where user_id = '00000000-0000-4000-8000-0000000000b1' returning 1)
     select count(*)::int from changed $$,
  'values (1)',
  'agency user changes their own display name and phone'
);
select throws_ok(
  $$ update public.staff_members set role = 'admin' where user_id = '00000000-0000-4000-8000-0000000000b1' $$,
  'P0001', 'immutable_column', 'agency user cannot make themself an admin'
);
select throws_ok(
  $$ update public.staff_members set must_change_password = true where user_id = '00000000-0000-4000-8000-0000000000b1' $$,
  'P0001', 'forbidden_column', 'agency user cannot change their password mark'
);
select throws_ok(
  $$ update public.staff_members set disabled_at = now(), disabled_reason = 'x' where user_id = '00000000-0000-4000-8000-0000000000b1' $$,
  'P0001', 'forbidden_column', 'agency user cannot change their own access state'
);
select results_eq(
  $$ with changed as (
       update public.staff_members set display_name = 'Hijacked'
       where user_id = '00000000-0000-4000-8000-0000000000b2' returning 1)
     select count(*)::int from changed $$,
  'values (0)',
  'agency user cannot change another staff row'
);
-- Spec 0014, owner 2026-12-11: the agency's own row is updatable for its logo and public profile
-- text only; the guard refuses the rest (slug, disabled state, Verified mark).
select throws_ok(
  $$ update public.agencies set slug = 'hijacked'
     where id = 'a0000000-0000-4000-8000-000000000001' $$,
  '42501', null,
  'agency user cannot change their agency slug'
);
select throws_ok(
  $$ insert into public.agencies (slug, name) values ('rogue', 'Rogue') $$,
  '42501', null, 'agency user cannot create agencies'
);
select throws_ok(
  $$ insert into public.staff_members (user_id, role, email, display_name)
     values ('00000000-0000-4000-8000-0000000000c1', 'admin', 'nobody@test.local', 'Rogue') $$,
  '42501', null, 'agency user cannot create staff accounts'
);
select throws_ok(
  $$ delete from public.staff_members where user_id = '00000000-0000-4000-8000-0000000000b1' $$,
  '42501', null, 'nobody deletes staff rows through the API'
);

-- ---------------------------------------------------------------- user three (agency disabled)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b3","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

select is_empty('select * from public.agencies', 'user of a disabled agency reads no agencies');
select is_empty('select * from public.staff_members', 'user of a disabled agency reads no staff rows');

-- ---------------------------------------------------------------- user four (user disabled)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b4","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

select is_empty('select * from public.agencies', 'disabled user reads no agencies');
select is_empty('select * from public.staff_members', 'disabled user reads not even their own row');

-- ---------------------------------------------------------------- signed in, no staff row
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

select is_empty('select * from public.agencies', 'user without a staff row reads no agencies');
select is_empty('select * from public.staff_members', 'user without a staff row reads no staff rows');

-- ---------------------------------------------------------------- password mark set (AC-8, enforced in the database)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a3","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a3"}', true);
set local role authenticated;

select results_eq(
  'select user_id from public.staff_members',
  $$ values ('00000000-0000-4000-8000-0000000000a3'::uuid) $$,
  'an admin with a temporary password reads only their own staff row'
);
select is_empty('select * from public.agencies', 'an admin with a temporary password reads no agencies');
select is_empty('select * from public.audit_log', 'an admin with a temporary password reads no audit entries');
select throws_ok(
  $$ insert into public.agencies (slug, name) values ('sneaky', 'Sneaky') $$,
  '42501', null, 'an admin with a temporary password cannot create agencies'
);
select results_eq(
  $$ with changed as (
       update public.staff_members set display_name = 'Hijacked'
       where user_id = '00000000-0000-4000-8000-0000000000b2' returning 1)
     select count(*)::int from changed $$,
  'values (0)',
  'an admin with a temporary password cannot change staff rows'
);

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b5","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

select results_eq(
  'select user_id from public.staff_members',
  $$ values ('00000000-0000-4000-8000-0000000000b5'::uuid) $$,
  'an agency user with a temporary password reads only their own staff row'
);
select is_empty('select * from public.agencies', 'an agency user with a temporary password reads no agencies');
select results_eq(
  $$ with changed as (
       update public.staff_members set display_name = 'Early edit'
       where user_id = '00000000-0000-4000-8000-0000000000b5' returning 1)
     select count(*)::int from changed $$,
  'values (0)',
  'an agency user with a temporary password cannot edit their profile yet'
);
select ok(
  not has_function_privilege('anon', 'private.current_login()', 'execute'),
  'anon cannot execute current_login'
);

reset role;
select set_config('request.jwt.claims', '', true);
select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private' and has_function_privilege('public', p.oid, 'execute') $$,
  'no private function is executable by PUBLIC'
);

-- ---------------------------------------------------------------- disabling takes effect on the next query
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;
update public.agencies set disabled_at = now(), disabled_reason = 'Test: disabled mid session'
  where id = 'a0000000-0000-4000-8000-000000000001';

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select is_empty('select * from public.agencies', 'after their agency is disabled the user reads no agencies');
select is_empty('select * from public.staff_members', 'after their agency is disabled the user reads no staff rows');

-- ---------------------------------------------------------------- audit log is append only, for everyone
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;

select throws_ok(
  $$ insert into public.audit_log (actor_role, action, entity_type, entity_id) values ('admin', 'x.y', 'x', '1') $$,
  '42501', null, 'admin cannot insert audit entries'
);
select throws_ok('update public.audit_log set action = action', '42501', null, 'admin cannot update audit entries');
select throws_ok('delete from public.audit_log', '42501', null, 'admin cannot delete audit entries');
select throws_ok('truncate public.audit_log', '42501', null, 'admin cannot truncate the audit log');

reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;

select throws_ok(
  $$ insert into public.audit_log (actor_role, action, entity_type, entity_id) values ('system', 'x.y', 'x', '1') $$,
  '42501', null, 'service role cannot insert audit entries'
);
select throws_ok('update public.audit_log set action = action', '42501', null, 'service role cannot update audit entries');
select throws_ok('delete from public.audit_log', '42501', null, 'service role cannot delete audit entries');
select throws_ok('truncate public.audit_log', '42501', null, 'service role cannot truncate the audit log');

reset role;
select set_config('request.jwt.claims', '', true);

select throws_ok('update public.audit_log set action = action', 'P0001', 'audit_log_immutable', 'even the owner cannot update audit entries');
select throws_ok('delete from public.audit_log', 'P0001', 'audit_log_immutable', 'even the owner cannot delete audit entries');
select throws_ok('truncate public.audit_log', 'P0001', 'audit_log_immutable', 'even the owner cannot truncate the audit log');

-- ---------------------------------------------------------------- privileged functions stay private
select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private' and p.prosecdef
       and not coalesce(p.proconfig, '{}') @> array['search_path=""'] $$,
  'every security definer helper pins an empty search_path'
);
select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosecdef $$,
  'no security definer function lives in the exposed public schema'
);
select ok(not has_function_privilege('anon', 'private.is_admin()', 'execute'), 'anon cannot execute is_admin');
select ok(has_function_privilege('authenticated', 'private.is_admin()', 'execute'), 'authenticated may execute is_admin (for policies)');
select ok(not has_function_privilege('authenticated', 'private.guard_staff_members()', 'execute'), 'authenticated cannot call the guard directly');
select ok(not has_function_privilege('authenticated', 'private.audit_row_change()', 'execute'), 'authenticated cannot call the audit writer directly');

select * from finish();
rollback;
