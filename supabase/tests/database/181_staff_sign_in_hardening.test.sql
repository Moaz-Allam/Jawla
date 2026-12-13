-- Spec 0023 follow up (owner, 2026-12-13): the staff login functions any signed in user can call
-- act only for the caller, with a live session; turning two step sign in off needs a fresh code.
begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

-- Fixtures, written as the database owner with no JWT (system context).
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000181a1', 'hard.agency.a@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000181b1', 'hard.agency.b@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000181d1', 'hard.admin@test.local', 'authenticated', 'authenticated');

insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-0000000181a1', 'hard-agency-a', 'Hard Agency A'),
  ('a0000000-0000-4000-8000-0000000181b1', 'hard-agency-b', 'Hard Agency B');

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000181a1', 'agency', 'a0000000-0000-4000-8000-0000000181a1', 'hard.agency.a@test.local', 'Agency A', false),
  ('00000000-0000-4000-8000-0000000181b1', 'agency', 'a0000000-0000-4000-8000-0000000181b1', 'hard.agency.b@test.local', 'Agency B', false),
  ('00000000-0000-4000-8000-0000000181d1', 'admin', null, 'hard.admin@test.local', 'Hard Admin', false);

insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret) values
  ('f0000000-0000-4000-8000-0000000181a1', '00000000-0000-4000-8000-0000000181a1', 'A', 'totp', 'verified', now(), now(), 'JBSWY3DPEHPK3PXA'),
  ('f0000000-0000-4000-8000-0000000181d1', '00000000-0000-4000-8000-0000000181d1', 'D', 'totp', 'verified', now(), now(), 'JBSWY3DPEHPK3PXD');

-- Live sessions; 'a9' expired, and 'b9' belongs to agency B.
insert into auth.sessions (id, user_id, created_at, updated_at, aal, not_after) values
  ('e0000000-0000-4000-8000-0000000181a1', '00000000-0000-4000-8000-0000000181a1', now(), now(), 'aal2', null),
  ('e0000000-0000-4000-8000-0000000181a2', '00000000-0000-4000-8000-0000000181a1', now(), now(), 'aal1', null),
  ('e0000000-0000-4000-8000-0000000181a9', '00000000-0000-4000-8000-0000000181a1', now(), now(), 'aal2', now() - interval '1 minute'),
  ('e0000000-0000-4000-8000-0000000181b1', '00000000-0000-4000-8000-0000000181b1', now(), now(), 'aal1', null),
  ('e0000000-0000-4000-8000-0000000181d1', '00000000-0000-4000-8000-0000000181d1', now(), now(), 'aal2', null);

insert into private.staff_recovery_codes (user_id, code_hash) values
  ('00000000-0000-4000-8000-0000000181a1',
   private.recovery_code_hash('00000000-0000-4000-8000-0000000181a1', 'aaaaabbbbb'));

-- A token's claims: the user, aal, session, and the authenticator code time (null: none).
create function pg_temp.claims(p_user text, p_aal text, p_session text, p_totp_age_s integer)
returns text
language sql
as $$
  select (jsonb_build_object(
    'sub', p_user,
    'role', 'authenticated',
    'aal', p_aal,
    'amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', 1764460800))
      || case when p_totp_age_s is null then '[]'::jsonb
         else jsonb_build_array(jsonb_build_object(
           'method', 'totp', 'timestamp', extract(epoch from now())::bigint - p_totp_age_s)) end
  ) || case when p_session is null then '{}'::jsonb else jsonb_build_object('session_id', p_session) end
  )::text
$$;
grant execute on function pg_temp.claims(text, text, text, integer) to authenticated;

-- ---------------------------------------------------------------- helpers stay internal
select ok(not has_function_privilege('authenticated', 'private.has_live_session(uuid)', 'execute'), 'signed in users cannot call has_live_session');
select ok(not has_function_privilege('anon', 'private.has_live_session(uuid)', 'execute'), 'visitors cannot call has_live_session');
select ok(not has_function_privilege('authenticated', 'private.fresh_two_step_code()', 'execute'), 'signed in users cannot call fresh_two_step_code');
select ok(not has_function_privilege('anon', 'private.fresh_two_step_code()', 'execute'), 'visitors cannot call fresh_two_step_code');
select ok(has_function_privilege('authenticated', 'api.turn_off_two_step()', 'execute'), 'turn_off_two_step keeps its grant');
select ok(has_function_privilege('authenticated', 'api.note_staff_device(text)', 'execute'), 'note_staff_device keeps its grant');
select ok(has_function_privilege('authenticated', 'api.use_recovery_code(text)', 'execute'), 'use_recovery_code keeps its grant');

-- ---------------------------------------------------------------- turning two step off needs a fresh code
select set_config('request.jwt.claims', pg_temp.claims('00000000-0000-4000-8000-0000000181a1', 'aal2', 'e0000000-0000-4000-8000-0000000181a1', null), true);
set local role authenticated;
select throws_ok('select api.turn_off_two_step()', '42501', 'fresh_code_required', 'aal2 without a code in this token: refused');
reset role;

select set_config('request.jwt.claims', pg_temp.claims('00000000-0000-4000-8000-0000000181a1', 'aal2', 'e0000000-0000-4000-8000-0000000181a1', 600), true);
set local role authenticated;
select throws_ok('select api.turn_off_two_step()', '42501', 'fresh_code_required', 'a code from 10 minutes ago: refused');
reset role;

select set_config('request.jwt.claims', pg_temp.claims('00000000-0000-4000-8000-0000000181a1', 'aal2', 'e0000000-0000-4000-8000-0000000181a9', 5), true);
set local role authenticated;
select throws_ok('select api.turn_off_two_step()', '42501', 'forbidden', 'a fresh code in an expired session: refused');
reset role;

select set_config('request.jwt.claims', pg_temp.claims('00000000-0000-4000-8000-0000000181d1', 'aal2', 'e0000000-0000-4000-8000-0000000181d1', 5), true);
set local role authenticated;
select throws_ok('select api.turn_off_two_step()', '42501', 'forbidden', 'an admin with a fresh code still cannot turn it off');
reset role;
select is((select count(*)::int from auth.mfa_factors where user_id = '00000000-0000-4000-8000-0000000181a1'), 1, 'agency A keeps its authenticator after the refusals');

select set_config('request.jwt.claims', pg_temp.claims('00000000-0000-4000-8000-0000000181a1', 'aal2', 'e0000000-0000-4000-8000-0000000181a1', 5), true);
set local role authenticated;
select lives_ok('select api.turn_off_two_step()', 'a code entered 5 seconds ago: turned off');
reset role;
select is((select count(*)::int from auth.mfa_factors where user_id = '00000000-0000-4000-8000-0000000181a1'), 0, 'its authenticator is gone');

-- ---------------------------------------------------------------- recording a device needs a live session
select set_config('request.jwt.claims', pg_temp.claims('00000000-0000-4000-8000-0000000181b1', 'aal1', null, null), true);
set local role authenticated;
select throws_ok($$ select api.note_staff_device(repeat('a', 32)) $$, '42501', 'forbidden', 'a token without a session records nothing');
reset role;

select set_config('request.jwt.claims', pg_temp.claims('00000000-0000-4000-8000-0000000181b1', 'aal1', 'e0000000-0000-4000-8000-0000000181bf', null), true);
set local role authenticated;
select throws_ok($$ select api.note_staff_device(repeat('a', 32)) $$, '42501', 'forbidden', 'an ended session records nothing');
reset role;

select set_config('request.jwt.claims', pg_temp.claims('00000000-0000-4000-8000-0000000181b1', 'aal1', 'e0000000-0000-4000-8000-0000000181a1', null), true);
set local role authenticated;
select throws_ok($$ select api.note_staff_device(repeat('a', 32)) $$, '42501', 'forbidden', 'another login''s session records nothing');
reset role;

select set_config('request.jwt.claims', pg_temp.claims('00000000-0000-4000-8000-0000000181b1', 'aal1', 'e0000000-0000-4000-8000-0000000181b1', null), true);
set local role authenticated;
select is(api.note_staff_device(repeat('a', 32)), false, 'its own live session records the device');
reset role;
select is((select count(*)::int from private.staff_known_devices where user_id = '00000000-0000-4000-8000-0000000181b1'), 1, 'one device kept, for agency B only');

-- ---------------------------------------------------------------- a recovery code needs a live session
-- Agency A again with an authenticator and a code (the turn off above removed both).
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret) values
  ('f0000000-0000-4000-8000-0000000181a2', '00000000-0000-4000-8000-0000000181a1', 'A2', 'totp', 'verified', now() - interval '1 minute', now(), 'JBSWY3DPEHPK3PXB');
insert into private.staff_recovery_codes (user_id, code_hash) values
  ('00000000-0000-4000-8000-0000000181a1',
   private.recovery_code_hash('00000000-0000-4000-8000-0000000181a1', 'cccccddddd'));

select set_config('request.jwt.claims', pg_temp.claims('00000000-0000-4000-8000-0000000181a1', 'aal1', 'e0000000-0000-4000-8000-0000000181af', null), true);
set local role authenticated;
select throws_ok($$ select api.use_recovery_code('ccccc-ddddd') $$, '42501', 'forbidden', 'an ended session cannot spend a code');
reset role;

select set_config('request.jwt.claims', pg_temp.claims('00000000-0000-4000-8000-0000000181a1', 'aal1', 'e0000000-0000-4000-8000-0000000181a2', null), true);
set local role authenticated;
select is(api.use_recovery_code('ccccc-ddddd'), 'ok', 'its own live session spends it');
reset role;
select is(
  (select array_agg(id::text order by id) from auth.sessions where user_id = '00000000-0000-4000-8000-0000000181a1'),
  array['e0000000-0000-4000-8000-0000000181a2'],
  'only the session that spent it is left'
);

select * from finish();
rollback;
