-- Spec 0011 AC-1, AC-7, AC-8, AC-11 (and the G2 review fixes C1, C2, C3): admin rights need an
-- `aal2` token whose session still exists at aal2 in auth.sessions, with at most one verified
-- authenticator; agency access does not change; an aal1 admin with an authenticator cannot edit
-- their own row; the setup and reset audit functions and their grants.
begin;
create extension if not exists pgtap with schema extensions;
select plan(60);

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

-- Sessions: admin one has an aal2 session (…110a3) and a password only one (…110a5); the fresh
-- admin an aal2 one (…110a4); the reset admin two password only ones.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('e0000000-0000-4000-8000-0000000110a1', '00000000-0000-4000-8000-0000000110a3', now(), now(), 'aal1'),
  ('e0000000-0000-4000-8000-0000000110a2', '00000000-0000-4000-8000-0000000110a3', now(), now(), 'aal1'),
  ('e0000000-0000-4000-8000-0000000110a3', '00000000-0000-4000-8000-0000000110a1', now(), now(), 'aal2'),
  ('e0000000-0000-4000-8000-0000000110a4', '00000000-0000-4000-8000-0000000110a2', now(), now(), 'aal2'),
  ('e0000000-0000-4000-8000-0000000110a5', '00000000-0000-4000-8000-0000000110a1', now(), now(), 'aal1');

-- Admin data that must stay out of reach at aal1: a trip with a departure, and a verification
-- document in the private bucket.
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select 'c0000000-0000-4000-8000-0000000110a1', 'a0000000-0000-4000-8000-0000000110a1', d.id, 'two-step-trip',
  'Two step trip', 'Summary', 'Description', 150000, 8, 'Dahab center'
from public.destinations d where d.slug = 'dahab';
set local session_replication_role = replica;
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-0000000110d1', 'c0000000-0000-4000-8000-0000000110a1', now() + interval '10 days', 10);
set local session_replication_role = origin;
insert into storage.objects (bucket_id, name, metadata) values
  ('verification', 'a0000000-0000-4000-8000-0000000110a1/d0000000-0000-4000-8000-0000000110a1.pdf', '{"mimetype": "application/pdf", "size": 5000}');

-- ---------------------------------------------------------------- grants
select ok(has_function_privilege('authenticated', 'api.record_two_step_enrolled()', 'execute'), 'signed in users may call record_two_step_enrolled');
select ok(not has_function_privilege('anon', 'api.record_two_step_enrolled()', 'execute'), 'anon cannot call record_two_step_enrolled');
select ok(not has_function_privilege('service_role', 'api.record_two_step_enrolled()', 'execute'), 'the secret key cannot record a setup');
select ok(has_function_privilege('service_role', 'api.end_user_sessions(uuid)', 'execute'), 'the secret key may end sessions');
select ok(not has_function_privilege('authenticated', 'api.end_user_sessions(uuid)', 'execute'), 'signed in users cannot end sessions');
select ok(not has_function_privilege('anon', 'api.end_user_sessions(uuid)', 'execute'), 'anon cannot end sessions');
select ok(has_function_privilege('service_role', 'api.record_two_step_reset(uuid, integer, integer)', 'execute'), 'the secret key may record a reset');
select ok(not has_function_privilege('authenticated', 'api.record_two_step_reset(uuid, integer, integer)', 'execute'), 'signed in users cannot record a reset');
select ok(not has_function_privilege('anon', 'api.record_two_step_reset(uuid, integer, integer)', 'execute'), 'anon cannot record a reset');
select ok(not has_function_privilege('authenticated', 'private.assert_admin_login(uuid)', 'execute'), 'signed in users cannot call the reset check');
select ok(not has_function_privilege('service_role', 'private.assert_admin_login(uuid)', 'execute'), 'the reset check is internal');
select ok(not has_function_privilege('authenticated', 'private.guard_staff_two_step()', 'execute'), 'signed in users cannot call the two step guard directly');

-- ---------------------------------------------------------------- admin, aal claim missing
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"session_id":"e0000000-0000-4000-8000-0000000110a3"}', true);
set local role authenticated;

select ok(not private.is_admin(), 'missing aal claim: not an admin');
select is_empty($$ select id from public.agencies where id = 'a0000000-0000-4000-8000-0000000110a1' $$, 'missing aal claim: no agencies');
select is_empty('select id from public.audit_log', 'missing aal claim: no audit log');

-- ---------------------------------------------------------------- admin at aal1 (password only)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal1","session_id":"e0000000-0000-4000-8000-0000000110a5"}', true);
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
-- Spec 0023 AC-7: below aal2 a login with an authenticator has no staff row at all, so the update
-- matches nothing (the two step guard stays as a backstop).
select is_empty(
  $$ update public.staff_members set phone = '+20 100 000 0009' where user_id = '00000000-0000-4000-8000-0000000110a1' returning user_id $$,
  'aal1 with an authenticator: cannot edit their own row through the Data API (C2)'
);
select is_empty(
  $$ select id from api.admin_trip_departures('c0000000-0000-4000-8000-0000000110a1') $$,
  'aal1: the admin departures function returns nothing for a trip that has one'
);
select is_empty(
  $$ select name from storage.objects where bucket_id = 'verification' and name like 'a0000000-0000-4000-8000-0000000110a1/%' $$,
  'aal1: no verification documents'
);
select throws_ok(
  $$ select api.admin_cancel_booking('00000000-0000-4000-8000-000000000000', 'admin', 'x', false, 0) $$,
  'forbidden', 'aal1: admin cancel refused'
);
select throws_ok('select api.record_two_step_enrolled()', '42501', 'forbidden', 'aal1: cannot record a setup');
select throws_ok(
  $$ select api.end_user_sessions('00000000-0000-4000-8000-0000000110a1') $$,
  '42501', null, 'aal1: cannot end sessions'
);

-- ---------------------------------------------------------------- aal2 claim, but the session is not an aal2 one of this user (C1)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2"}', true);
set local role authenticated;
select ok(not private.is_admin(), 'aal2 claim without a session id: not an admin');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"e0000000-0000-4000-8000-0000000110ff"}', true);
set local role authenticated;
select ok(not private.is_admin(), 'aal2 claim for a session that no longer exists (reset or sign out): not an admin');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"e0000000-0000-4000-8000-0000000110a5"}', true);
set local role authenticated;
select ok(not private.is_admin(), 'aal2 claim on a session Supabase holds at aal1: not an admin');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"e0000000-0000-4000-8000-0000000110a4"}', true);
set local role authenticated;
select ok(not private.is_admin(), 'aal2 claim on another user''s session: not an admin');

-- ---------------------------------------------------------------- admin at aal2
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"e0000000-0000-4000-8000-0000000110a3"}', true);
set local role authenticated;

select ok(private.is_admin(), 'aal2 on a live aal2 session: admin');
select isnt_empty($$ select id from public.agencies where id = 'a0000000-0000-4000-8000-0000000110a1' $$, 'aal2: reads agencies');
select results_eq(
  $$ select count(*)::int from public.staff_members where user_id::text like '00000000-0000-4000-8000-0000000110%' $$,
  'values (4)', 'aal2: reads every staff row'
);
select isnt_empty(
  $$ select id from api.admin_trip_departures('c0000000-0000-4000-8000-0000000110a1') $$,
  'aal2: the admin departures function returns the departure'
);
select isnt_empty(
  $$ select name from storage.objects where bucket_id = 'verification' and name like 'a0000000-0000-4000-8000-0000000110a1/%' $$,
  'aal2: reads the verification document'
);
select lives_ok(
  $$ update public.staff_members set display_name = 'Two Step Admin' where user_id = '00000000-0000-4000-8000-0000000110a1' $$,
  'aal2: edits their own row'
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

-- C3: a second verified authenticator (only possible straight through Supabase Auth from an aal2
-- session) takes admin rights away until the owner resets.
reset role;
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret) values
  ('f0000000-0000-4000-8000-0000000110b9', '00000000-0000-4000-8000-0000000110a1', 'Second', 'totp', 'verified', now(), now(), 'JBSWY3DPEHPK3PXS');
set local role authenticated;
select ok(not private.is_admin(), 'two verified authenticators: not an admin (one per admin)');
reset role;
delete from auth.mfa_factors where id = 'f0000000-0000-4000-8000-0000000110b9';
set local role authenticated;
select ok(private.is_admin(), 'back to one authenticator: admin again');

-- ---------------------------------------------------------------- admin without a verified factor
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110a2","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"e0000000-0000-4000-8000-0000000110a4"}', true);
set local role authenticated;
select throws_ok('select api.record_two_step_enrolled()', '42501', 'forbidden', 'only a pending factor: nothing recorded');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110a2","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal1"}', true);
set local role authenticated;
select lives_ok(
  $$ update public.staff_members set display_name = 'Fresh Admin Renamed' where user_id = '00000000-0000-4000-8000-0000000110a2' $$,
  'aal1 with no authenticator yet: may still edit their own row (before setup)'
);

-- ---------------------------------------------------------------- agency user (unchanged at aal1)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal1"}', true);
set local role authenticated;
select results_eq(
  'select id from public.agencies',
  $$ values ('a0000000-0000-4000-8000-0000000110a1'::uuid) $$,
  'agency at aal1 still reads its own agency'
);
select ok(private.my_agency_id() = 'a0000000-0000-4000-8000-0000000110a1', 'agency at aal1 keeps its agency id');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2"}', true);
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
-- Spec 0023 AC-7: agencies can have an authenticator too, so the owner can reset an agency login.
select is(
  (select api.end_user_sessions('00000000-0000-4000-8000-0000000110b1')), 0,
  'an agency login can be reset too (spec 0023): no session to end here'
);
select lives_ok(
  $$ select api.record_two_step_reset('00000000-0000-4000-8000-0000000110b1', 1, 0) $$,
  'a reset entry for an agency login once nothing is left (spec 0023)'
);
select throws_ok(
  $$ select api.record_two_step_reset('00000000-0000-4000-8000-0000000110a3', 1, 2) $$,
  'factors_remain', 'no reset entry while a factor is left'
);

-- The script deletes factors through the Auth admin API; here, as the owner.
reset role;
delete from auth.mfa_factors where user_id = '00000000-0000-4000-8000-0000000110a3';
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;

select throws_ok(
  $$ select api.record_two_step_reset('00000000-0000-4000-8000-0000000110a3', 1, 2) $$,
  'sessions_remain', 'no reset entry while a session is left'
);
select is(api.end_user_sessions('00000000-0000-4000-8000-0000000110a3'), 2, 'ends both sessions of that admin');
select is(api.end_user_sessions('00000000-0000-4000-8000-0000000110a3'), 0, 'running it again ends nothing more');
select throws_ok(
  $$ select api.record_two_step_reset('00000000-0000-4000-8000-0000000110a3', -1, 2) $$,
  'invalid_counts', 'the counts must be real'
);
select lives_ok($$ select api.record_two_step_reset('00000000-0000-4000-8000-0000000110a3', 1, 2) $$, 'reset recorded once nothing is left');

reset role;
select is(
  (select count(*)::int from auth.sessions where id = 'e0000000-0000-4000-8000-0000000110a3'),
  1, 'other admins keep their sessions'
);
select results_eq(
  $$ select actor_user_id, actor_role, entity_type, old_value, new_value from public.audit_log
     where action = 'staff.two_step_reset' and entity_id = '00000000-0000-4000-8000-0000000110a3' $$,
  $$ values (null::uuid, 'system'::text, 'staff'::text, '{"factors": 1, "sessions": 2}'::jsonb,
             '{"factors": 0, "sessions": 0}'::jsonb) $$,
  'one system reset entry with what was removed'
);

-- C1 end to end: once its session row is gone, an aal2 token loses admin rights at once.
delete from auth.sessions where id = 'e0000000-0000-4000-8000-0000000110a3';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000110a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"e0000000-0000-4000-8000-0000000110a3"}', true);
set local role authenticated;
select ok(not private.is_admin(), 'a still unexpired aal2 token whose session was ended: not an admin');

select * from finish();
rollback;
