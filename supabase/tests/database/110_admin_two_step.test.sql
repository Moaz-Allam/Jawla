-- Spec 0011 AC-1, AC-7, AC-8, AC-11: admin rights need an `aal2` session (password plus authenticator
-- code); agency access does not change; the setup and reset audit functions and their grants.
begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

-- Fixtures, written as the database owner with no JWT (system context).
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000110a1', 'two.step.admin@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000110a2', 'two.step.fresh@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000110a3', 'two.step.reset@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000110b1', 'two.step.agency@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000110c1', 'two.step.nobody@test.local', 'authenticated', 'authenticated');

insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-0000000110a1', 'two-step-agency', 'Two Step Agency');

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000110a1', 'admin', null, 'two.step.admin@test.local', 'Two Step Admin', false),
  ('00000000-0000-4000-8000-0000000110a2', 'admin', null, 'two.step.fresh@test.local', 'Fresh Admin', false),
  ('00000000-0000-4000-8000-0000000110a3', 'admin', null, 'two.step.reset@test.local', 'Reset Admin', false),
  ('00000000-0000-4000-8000-0000000110b1', 'agency', 'a0000000-0000-4000-8000-0000000110a1', 'two.step.agency@test.local', 'Agency Staff', false);

-- Admin one has a verified authenticator; the fresh admin only a pending (unverified) one.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret) values
  ('f0000000-0000-4000-8000-0000000110a1', '00000000-0000-4000-8000-0000000110a1', 'Leal admin 1', 'totp', 'verified', now(), now(), 'JBSWY3DPEHPK3PXP'),
  ('f0000000-0000-4000-8000-0000000110a2', '00000000-0000-4000-8000-0000000110a2', 'Leal admin 2', 'totp', 'unverified', now(), now(), 'JBSWY3DPEHPK3PXQ'),
  ('f0000000-0000-4000-8000-0000000110a3', '00000000-0000-4000-8000-0000000110a3', 'Leal admin 3', 'totp', 'verified', now(), now(), 'JBSWY3DPEHPK3PXR');

insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('e0000000-0000-4000-8000-0000000110a1', '00000000-0000-4000-8000-0000000110a3', now(), now()),
  ('e0000000-0000-4000-8000-0000000110a2', '00000000-0000-4000-8000-0000000110a3', now(), now()),
  ('e0000000-0000-4000-8000-0000000110a3', '00000000-0000-4000-8000-0000000110a1', now(), now());

-- ---------------------------------------------------------------- grants
select ok(has_function_privilege('authenticated', 'api.record_two_step_enrolled()', 'execute'), 'signed in users may call record_two_step_enrolled');
select ok(not has_function_privilege('anon', 'api.record_two_step_enrolled()', 'execute'), 'anon cannot call record_two_step_enrolled');
select ok(not has_function_privilege('service_role', 'api.record_two_step_enrolled()', 'execute'), 'the secret key cannot record a setup');
select ok(has_function_privilege('service_role', 'api.end_user_sessions(uuid)', 'execute'), 'the secret key may end sessions');
select ok(not has_function_privilege('authenticated', 'api.end_user_sessions(uuid)', 'execute'), 'signed in users cannot end sessions');
select ok(not has_function_privilege('anon', 'api.end_user_sessions(uuid)', 'execute'), 'anon cannot end sessions');
select ok(has_function_privilege('service_role', 'api.record_two_step_reset(uuid)', 'execute'), 'the secret key may record a reset');
select ok(not has_function_privilege('authenticated', 'api.record_two_step_reset(uuid)', 'execute'), 'signed in users cannot record a reset');
select ok(not has_function_privilege('anon', 'api.record_two_step_reset(uuid)', 'execute'), 'anon cannot record a reset');
select ok(not has_function_privilege('authenticated', 'private.assert_admin_login(uuid)', 'execute'), 'signed in users cannot call the reset check');
select ok(not has_function_privilege('service_role', 'private.assert_admin_login(uuid)', 'execute'), 'the reset check is internal');

-- ---------------------------------------------------------------- admin, aal claim missing
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110a1","role":"authenticated"}', true);
set local role authenticated;

select ok(not private.is_admin(), 'missing aal claim: not an admin');
select is_empty($$ select id from public.agencies where id = 'a0000000-0000-4000-8000-0000000110a1' $$, 'missing aal claim: no agencies');
select is_empty('select id from public.audit_log', 'missing aal claim: no audit log');

-- ---------------------------------------------------------------- admin at aal1 (password only)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110a1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;

select ok(not private.is_admin(), 'aal1: not an admin');
select is_empty($$ select id from public.agencies where id = 'a0000000-0000-4000-8000-0000000110a1' $$, 'aal1: no agencies');
select is_empty('select id from public.audit_log', 'aal1: no audit log');
select results_eq(
  'select user_id from public.staff_members',
  $$ values ('00000000-0000-4000-8000-0000000110a1'::uuid) $$,
  'aal1: only their own staff row is readable (routing needs it)'
);
select throws_ok(
  $$ insert into public.agencies (slug, name) values ('aal1-agency', 'AAL1 Agency') $$,
  '42501', null, 'aal1: cannot create an agency'
);
select is_empty(
  $$ update public.staff_members set display_name = 'Taken over' where user_id = '00000000-0000-4000-8000-0000000110a2' returning user_id $$,
  'aal1: cannot change another staff row'
);
select is_empty(
  $$ select id from api.admin_trip_departures('00000000-0000-4000-8000-000000000000') $$,
  'aal1: admin api functions return nothing'
);
select throws_ok('select api.record_two_step_enrolled()', '42501', 'forbidden', 'aal1: cannot record a setup');
select throws_ok(
  $$ select api.end_user_sessions('00000000-0000-4000-8000-0000000110a1') $$,
  '42501', null, 'aal1: cannot end sessions'
);

-- ---------------------------------------------------------------- admin at aal2
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110a1","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;

select ok(private.is_admin(), 'aal2: admin');
select isnt_empty($$ select id from public.agencies where id = 'a0000000-0000-4000-8000-0000000110a1' $$, 'aal2: reads agencies');
select results_eq(
  $$ select count(*)::int from public.staff_members where user_id::text like '00000000-0000-4000-8000-0000000110%' $$,
  'values (4)', 'aal2: reads every staff row'
);

-- AC-7: one entry per factor, however often it is called.
select lives_ok('select api.record_two_step_enrolled()', 'aal2 with a verified factor: setup recorded');
select lives_ok('select api.record_two_step_enrolled()', 'calling again is harmless');
select results_eq(
  $$ select actor_user_id, actor_role, entity_type, entity_id, new_value
     from public.audit_log where action = 'staff.two_step_enrolled' and entity_id = '00000000-0000-4000-8000-0000000110a1' $$,
  $$ values ('00000000-0000-4000-8000-0000000110a1'::uuid, 'admin'::text, 'staff'::text,
             '00000000-0000-4000-8000-0000000110a1'::text, '{"factor_id": "f0000000-0000-4000-8000-0000000110a1"}'::jsonb) $$,
  'exactly one setup entry naming the factor, never the key'
);

-- ---------------------------------------------------------------- admin at aal2 without a verified factor
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110a2","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select throws_ok('select api.record_two_step_enrolled()', '42501', 'forbidden', 'only a pending factor: nothing recorded');

-- ---------------------------------------------------------------- agency user (unchanged at aal1)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110b1","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
select results_eq(
  'select id from public.agencies',
  $$ values ('a0000000-0000-4000-8000-0000000110a1'::uuid) $$,
  'agency at aal1 still reads its own agency'
);
select ok(private.my_agency_id() = 'a0000000-0000-4000-8000-0000000110a1', 'agency at aal1 keeps its agency id');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110b1","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select ok(not private.is_admin(), 'an agency user is never an admin, even at aal2');
select throws_ok('select api.record_two_step_enrolled()', '42501', 'forbidden', 'an agency user cannot record a setup');

-- ---------------------------------------------------------------- owner reset (service role)
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;

select throws_ok(
  $$ select api.end_user_sessions('00000000-0000-4000-8000-0000000110c1') $$,
  'not_found', 'a user without a staff row is refused'
);
select throws_ok(
  $$ select api.end_user_sessions('00000000-0000-4000-8000-0000000110b1') $$,
  'not_admin', 'an agency login is refused'
);
select throws_ok(
  $$ select api.record_two_step_reset('00000000-0000-4000-8000-0000000110b1') $$,
  'not_admin', 'no reset entry for an agency login'
);
select throws_ok(
  $$ select api.record_two_step_reset('00000000-0000-4000-8000-0000000110a3') $$,
  'factors_remain', 'no reset entry while a factor is left'
);

-- The script deletes factors through the Auth admin API; here, as the owner.
reset role;
delete from auth.mfa_factors where user_id = '00000000-0000-4000-8000-0000000110a3';
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;

select throws_ok(
  $$ select api.record_two_step_reset('00000000-0000-4000-8000-0000000110a3') $$,
  'sessions_remain', 'no reset entry while a session is left'
);
select is(api.end_user_sessions('00000000-0000-4000-8000-0000000110a3'), 2, 'ends both sessions of that admin');
select is(api.end_user_sessions('00000000-0000-4000-8000-0000000110a3'), 0, 'running it again ends nothing more');
select lives_ok($$ select api.record_two_step_reset('00000000-0000-4000-8000-0000000110a3') $$, 'reset recorded once nothing is left');

reset role;
select is(
  (select count(*)::int from auth.sessions where id = 'e0000000-0000-4000-8000-0000000110a3'),
  1, 'other admins keep their sessions'
);
select results_eq(
  $$ select actor_user_id, actor_role, entity_type, new_value from public.audit_log
     where action = 'staff.two_step_reset' and entity_id = '00000000-0000-4000-8000-0000000110a3' $$,
  $$ values (null::uuid, 'system'::text, 'staff'::text, '{"factors": 0, "sessions": 0}'::jsonb) $$,
  'one system reset entry'
);

select * from finish();
rollback;
