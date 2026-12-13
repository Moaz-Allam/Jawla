-- Spec 0023 (staff sign in security): AC-6 password reset record, AC-7 two step login for agencies
-- (the database refuses a password only session of a login with an authenticator), AC-8 recovery
-- codes, AC-9 known devices, AC-10 sign out of all other sessions, AC-11 grants.
begin;
create extension if not exists pgtap with schema extensions;
select plan(86);

-- Fixtures, written as the database owner with no JWT (system context).
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000180a1', 'sec.agency.a@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000180b1', 'sec.agency.b@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000180c1', 'sec.agency.c@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000180d1', 'sec.admin@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000180e1', 'sec.nobody@test.local', 'authenticated', 'authenticated');

insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-0000000180a1', 'sec-agency-a', 'Sec Agency A'),
  ('a0000000-0000-4000-8000-0000000180b1', 'sec-agency-b', 'Sec Agency B'),
  ('a0000000-0000-4000-8000-0000000180c1', 'sec-agency-c', 'Sec Agency C');

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000180a1', 'agency', 'a0000000-0000-4000-8000-0000000180a1', 'sec.agency.a@test.local', 'Agency A', false),
  ('00000000-0000-4000-8000-0000000180b1', 'agency', 'a0000000-0000-4000-8000-0000000180b1', 'sec.agency.b@test.local', 'Agency B', true),
  ('00000000-0000-4000-8000-0000000180c1', 'agency', 'a0000000-0000-4000-8000-0000000180c1', 'sec.agency.c@test.local', 'Agency C', false),
  ('00000000-0000-4000-8000-0000000180d1', 'admin', null, 'sec.admin@test.local', 'Sec Admin', false);

-- Agencies A and C turned two step login on; B did not. The admin has one, as every admin.
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret) values
  ('f0000000-0000-4000-8000-0000000180a1', '00000000-0000-4000-8000-0000000180a1', 'A', 'totp', 'verified', now(), now(), 'JBSWY3DPEHPK3PXA'),
  ('f0000000-0000-4000-8000-0000000180c1', '00000000-0000-4000-8000-0000000180c1', 'C', 'totp', 'verified', now(), now(), 'JBSWY3DPEHPK3PXC'),
  ('f0000000-0000-4000-8000-0000000180d1', '00000000-0000-4000-8000-0000000180d1', 'D', 'totp', 'verified', now(), now(), 'JBSWY3DPEHPK3PXD');

insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('e0000000-0000-4000-8000-0000000180a1', '00000000-0000-4000-8000-0000000180a1', now(), now(), 'aal1'),
  ('e0000000-0000-4000-8000-0000000180a2', '00000000-0000-4000-8000-0000000180a1', now(), now(), 'aal2'),
  ('e0000000-0000-4000-8000-0000000180a3', '00000000-0000-4000-8000-0000000180a1', now(), now(), 'aal1'),
  ('e0000000-0000-4000-8000-0000000180b1', '00000000-0000-4000-8000-0000000180b1', now(), now(), 'aal1'),
  ('e0000000-0000-4000-8000-0000000180b2', '00000000-0000-4000-8000-0000000180b1', now(), now(), 'aal1'),
  ('e0000000-0000-4000-8000-0000000180c1', '00000000-0000-4000-8000-0000000180c1', now(), now(), 'aal2'),
  ('e0000000-0000-4000-8000-0000000180d1', '00000000-0000-4000-8000-0000000180d1', now(), now(), 'aal2'),
  ('e0000000-0000-4000-8000-0000000180d2', '00000000-0000-4000-8000-0000000180d1', now(), now(), 'aal1');

-- The codes a call returns, kept for later steps (written by the signed in role).
create temporary table issued (code text);
grant all on issued to authenticated;

-- ---------------------------------------------------------------- grants (AC-11)
select ok(has_function_privilege('authenticated', 'api.create_recovery_codes()', 'execute'), 'signed in users may create recovery codes');
select ok(has_function_privilege('authenticated', 'api.use_recovery_code(text)', 'execute'), 'signed in users may use a recovery code');
select ok(has_function_privilege('authenticated', 'api.end_my_other_sessions()', 'execute'), 'signed in users may end their other sessions');
select ok(not has_function_privilege('anon', 'api.use_recovery_code(text)', 'execute'), 'visitors cannot use a recovery code');
select ok(not has_function_privilege('anon', 'api.note_staff_device(text)', 'execute'), 'visitors cannot record a device');
select ok(not has_function_privilege('authenticated', 'api.record_password_reset(uuid)', 'execute'), 'signed in users cannot record a password reset');
select ok(has_function_privilege('service_role', 'api.record_password_reset(uuid)', 'execute'), 'the secret key records a password reset');
select ok(not has_function_privilege('service_role', 'api.create_recovery_codes()', 'execute'), 'the secret key cannot create recovery codes');
select ok(not has_table_privilege('authenticated', 'private.staff_recovery_codes', 'select'), 'no one reads recovery code hashes');
select ok(not has_table_privilege('authenticated', 'private.staff_known_devices', 'select'), 'no one reads device hashes');
select ok(not has_function_privilege('authenticated', 'private.two_step_staff()', 'execute'), 'the helper is not callable directly');

-- ---------------------------------------------------------------- AC-7: agency with an authenticator, password only
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000180a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal1","session_id":"e0000000-0000-4000-8000-0000000180a1"}', true);
set local role authenticated;
select ok(private.my_agency_id() is null, 'aal1 with an authenticator: no agency');
select ok(private.my_login_id() = '00000000-0000-4000-8000-0000000180a1', 'aal1: still reads its own login (to reach the code page)');
select is_empty(
  $$ update public.staff_members set phone = '+20 100 000 0001' where user_id = '00000000-0000-4000-8000-0000000180a1' returning user_id $$,
  'aal1: cannot edit its own row'
);
select throws_ok('select api.record_two_step_enrolled()', '42501', 'forbidden', 'aal1: cannot record a setup');
select throws_ok('select api.create_recovery_codes()', '42501', 'forbidden', 'aal1: cannot create recovery codes');
select throws_ok('select api.turn_off_two_step()', '42501', 'forbidden', 'aal1: cannot turn two step login off');
select throws_ok('select api.end_my_other_sessions()', '42501', 'forbidden', 'aal1: cannot end other sessions');

-- Agency B (no authenticator) keeps its agency at aal1 once its password mark is cleared (below).
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000180c1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal1"}', true);
set local role authenticated;
select ok(private.my_agency_id() is null, 'another agency with an authenticator: nothing at aal1 either');

-- ---------------------------------------------------------------- AC-7, AC-8: agency A at aal2
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000180a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"e0000000-0000-4000-8000-0000000180a2"}', true);
set local role authenticated;
select ok(private.my_agency_id() = 'a0000000-0000-4000-8000-0000000180a1', 'aal2: the agency is back');
select lives_ok('select api.record_two_step_enrolled()', 'aal2: an agency records its setup');
select lives_ok('insert into issued select api.create_recovery_codes()', 'aal2: recovery codes created');
select is((select count(distinct code)::int from issued), 10, 'ten different codes');
select is((select count(*)::int from issued where code ~ '^[abcdefghjkmnpqrstuvwxyz023456789]{10}$'), 10, 'each is 10 characters without 1, i, l, or o');
select is(api.recovery_codes_left(), 10, 'ten codes left');
select lives_ok('insert into issued select api.create_recovery_codes()', 'creating again replaces them');
select is(api.recovery_codes_left(), 10, 'still ten, the older ones gone');
select ok(not private.is_admin(), 'an agency at aal2 is no admin');

-- AC-10: other sessions end; this one stays.
select is(api.end_my_other_sessions(), 2, 'two other sessions ended');

reset role;
select results_eq(
  $$ select id from auth.sessions where user_id = '00000000-0000-4000-8000-0000000180a1' $$,
  $$ values ('e0000000-0000-4000-8000-0000000180a2'::uuid) $$,
  'only the current session is left'
);
select is(
  (select count(*)::int from private.staff_recovery_codes where code_hash in (select code from issued)),
  0, 'no code is stored as itself'
);
select results_eq(
  $$ select action, actor_role from public.audit_log
     where entity_id = '00000000-0000-4000-8000-0000000180a1' and action <> 'staff.created' order by action $$,
  $$ values ('staff.other_sessions_ended'::text, 'agency'::text),
            ('staff.recovery_codes_created', 'agency'),
            ('staff.recovery_codes_created', 'agency'),
            ('staff.two_step_enrolled', 'agency') $$,
  'setup, codes, and sign out are audited as the agency'
);

-- ---------------------------------------------------------------- AC-8: using a recovery code at aal1
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('e0000000-0000-4000-8000-0000000180a4', '00000000-0000-4000-8000-0000000180a1', now(), now(), 'aal1');
-- Only the second batch is valid.
delete from issued where code not in (
  select i.code from issued i join private.staff_recovery_codes c
    on c.user_id = '00000000-0000-4000-8000-0000000180a1'
   and c.code_hash = private.recovery_code_hash(c.user_id, i.code)
);
select is((select count(*)::int from issued), 10, 'the second batch is the one stored');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000180a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal1","session_id":"e0000000-0000-4000-8000-0000000180a4"}', true);
set local role authenticated;
select is(api.use_recovery_code('aaaaa-aaaaa'), 'wrong', 'a wrong code is refused');
select is(api.use_recovery_code(null), 'wrong', 'no code is refused');
select is(
  api.use_recovery_code((select upper(substr(code, 1, 5)) || '-' || substr(code, 6) from issued order by code limit 1)),
  'ok', 'a right code works, written in capitals with a dash'
);
select ok(private.my_agency_id() = 'a0000000-0000-4000-8000-0000000180a1', 'two step login is now off: the agency is back at aal1');

reset role;
select is((select count(*)::int from auth.mfa_factors where user_id = '00000000-0000-4000-8000-0000000180a1'), 0, 'the authenticator is gone');
select is((select count(*)::int from private.staff_recovery_codes where user_id = '00000000-0000-4000-8000-0000000180a1'), 0, 'every code is gone');
select results_eq(
  $$ select id from auth.sessions where user_id = '00000000-0000-4000-8000-0000000180a1' $$,
  $$ values ('e0000000-0000-4000-8000-0000000180a4'::uuid) $$,
  'every other session ended'
);
select results_eq(
  $$ select old_value, new_value from public.audit_log
     where action = 'staff.recovery_code_used' and entity_id = '00000000-0000-4000-8000-0000000180a1' $$,
  $$ values ('{"factors": 1}'::jsonb, '{"factors": 0, "other_sessions_ended": 1}'::jsonb) $$,
  'the code use is audited, never the code'
);

set local role authenticated;
select throws_ok($$ select api.use_recovery_code('aaaaaaaaaa') $$, '42501', 'forbidden', 'no authenticator left: recovery codes do not apply');

-- ---------------------------------------------------------------- AC-8: the limit (admin at aal1)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000180d1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"e0000000-0000-4000-8000-0000000180d1"}', true);
set local role authenticated;
truncate issued;
select lives_ok('insert into issued select api.create_recovery_codes()', 'an admin at aal2 creates codes');
select throws_ok('select api.turn_off_two_step()', '42501', 'forbidden', 'an admin cannot turn two step login off');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000180d1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal1","session_id":"e0000000-0000-4000-8000-0000000180d2"}', true);
set local role authenticated;
select is(api.use_recovery_code('bbbbbbbbbb'), 'wrong', 'admin: wrong 1');
select is(api.use_recovery_code('bbbbbbbbbb'), 'wrong', 'admin: wrong 2');
select is(api.use_recovery_code('bbbbbbbbbb'), 'wrong', 'admin: wrong 3');
select is(api.use_recovery_code('bbbbbbbbbb'), 'wrong', 'admin: wrong 4');
select is(api.use_recovery_code('bbbbbbbbbb'), 'wrong', 'admin: wrong 5');
select is(api.use_recovery_code((select code from issued limit 1)), 'rate_limited', 'the sixth try is refused, even with a right code');
reset role;
select is((select count(*)::int from auth.mfa_factors where user_id = '00000000-0000-4000-8000-0000000180d1'), 1, 'the admin keeps the authenticator');

-- ---------------------------------------------------------------- AC-7: turning it off (agency C)
-- With an authenticator code just entered (spec 0023 follow up; 181 covers the refusals).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000180c1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800},{"method":"totp","timestamp":' || extract(epoch from now())::bigint || '}],"aal":"aal2","session_id":"e0000000-0000-4000-8000-0000000180c1"}', true);
set local role authenticated;
select lives_ok('select api.turn_off_two_step()', 'an agency at aal2 turns two step login off');
reset role;
select is((select count(*)::int from auth.mfa_factors where user_id = '00000000-0000-4000-8000-0000000180c1'), 0, 'its authenticator is gone');
select is((select count(*)::int from public.audit_log where action = 'staff.two_step_disabled' and entity_id = '00000000-0000-4000-8000-0000000180c1'), 1, 'turning it off is audited');

-- ---------------------------------------------------------------- AC-9: known devices (agency C, any aal)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000180c1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal1","session_id":"e0000000-0000-4000-8000-0000000180c1"}', true);
set local role authenticated;
select is(api.note_staff_device(repeat('a', 32)), false, 'the first device of a login is not news');
select is(api.note_staff_device(repeat('a', 32)), false, 'a known device is not news');
select is(api.note_staff_device(repeat('b', 32)), true, 'a new device after the first is news');
select throws_ok($$ select api.note_staff_device('not a device') $$, 'invalid_device', 'a malformed id is refused');
select lives_ok(
  $$ select api.note_staff_device(lpad(to_hex(n), 32, '0')) from generate_series(1, 25) n $$,
  'many devices'
);
reset role;
select is((select count(*)::int from private.staff_known_devices where user_id = '00000000-0000-4000-8000-0000000180c1'), 20, 'twenty devices are kept per login');
select is(
  (select count(*)::int from private.staff_known_devices where device_hash = repeat('b', 32)),
  0, 'device ids are stored hashed'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000180e1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal1"}', true);
set local role authenticated;
select throws_ok($$ select api.note_staff_device(repeat('c', 32)) $$, '42501', 'forbidden', 'a user without a staff login records nothing');

-- ---------------------------------------------------------------- AC-6: password reset record (service role)
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is(api.record_password_reset('00000000-0000-4000-8000-0000000180b1'), 2, 'every session of the login ends');
select throws_ok(
  $$ select api.record_password_reset('00000000-0000-4000-8000-0000000180e1') $$,
  'not_found', 'a user without a staff login is refused'
);
reset role;
select is(
  (select must_change_password from public.staff_members where user_id = '00000000-0000-4000-8000-0000000180b1'),
  false, 'the password mark is cleared'
);
select results_eq(
  $$ select actor_role, new_value from public.audit_log
     where action = 'staff.password_reset' and entity_id = '00000000-0000-4000-8000-0000000180b1' $$,
  $$ values ('system'::text, '{"sessions_ended": 2}'::jsonb) $$,
  'the reset is audited'
);

-- ---------------------------------------------------------------- review fixes
select ok(has_function_privilege('service_role', 'api.clear_staff_sign_in_lock(text)', 'execute'), 'the secret key clears a sign in lock');
select ok(not has_function_privilege('authenticated', 'api.clear_staff_sign_in_lock(text)', 'execute'), 'signed in users cannot clear a lock');
select ok(not has_function_privilege('anon', 'api.clear_staff_sign_in_lock(text)', 'execute'), 'visitors cannot clear a lock');
select ok(not has_function_privilege('authenticated', 'private.current_factor_since(uuid)', 'execute'), 'the factor helper is internal');

insert into public.rate_limits (key, window_start, count) values
  ('ssign:fail:' || repeat('1', 64) || ':addr1', now(), 5),
  ('ssign:fail:' || repeat('1', 64) || ':addr2', now(), 2),
  ('ssign:failall:' || repeat('1', 64), now(), 7),
  ('ssign:fail:' || repeat('2', 64) || ':addr1', now(), 5),
  ('ssign:ip:addr1', now(), 9);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is(api.clear_staff_sign_in_lock(repeat('1', 64)), 3, 'a reset clears that email''s lock on every address');
select throws_ok($$ select api.clear_staff_sign_in_lock('ssign:%') $$, 'invalid_key', 'only an email hash is accepted');
reset role;
select is(
  (select count(*)::int from public.rate_limits where key in ('ssign:fail:' || repeat('2', 64) || ':addr1', 'ssign:ip:addr1')),
  2, 'other emails and the address limit are kept'
);

-- Codes made before the current authenticator never work: agency C turned two step off above, an
-- old code is still stored, then C sets up a new authenticator.
insert into private.staff_recovery_codes (user_id, code_hash, created_at) values
  ('00000000-0000-4000-8000-0000000180c1',
   private.recovery_code_hash('00000000-0000-4000-8000-0000000180c1', 'cccccccccc'),
   now() - interval '1 hour');
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret) values
  ('f0000000-0000-4000-8000-0000000180c2', '00000000-0000-4000-8000-0000000180c1', 'C2', 'totp', 'verified', now(), now(), 'JBSWY3DPEHPK3PXE');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000180c1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal1","session_id":"e0000000-0000-4000-8000-0000000180c1"}', true);
set local role authenticated;
select is(api.use_recovery_code('ccccc-ccccc'), 'wrong', 'a code from before the new authenticator is refused');
reset role;
select is((select count(*)::int from auth.mfa_factors where user_id = '00000000-0000-4000-8000-0000000180c1'), 1, 'the new authenticator stays');

-- The owner's two step reset serves agency logins too.
select lives_ok($$ select private.assert_admin_login('00000000-0000-4000-8000-0000000180c1') $$, 'an agency login can be reset by the owner');
select throws_ok($$ select private.assert_admin_login('00000000-0000-4000-8000-0000000180e1') $$, 'not_found', 'a user without a staff login cannot');

-- Security review: an agency token whose session row is gone (ended by a reset or "sign out of all
-- other sessions") is refused by the two step functions at once, not only an admin's.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000180c1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"e0000000-0000-4000-8000-0000000180cf"}', true);
set local role authenticated;
select throws_ok('select api.create_recovery_codes()', '42501', 'forbidden', 'an agency token of an ended session is refused');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000180c1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"e0000000-0000-4000-8000-0000000180c1"}', true);
set local role authenticated;
select lives_ok('select api.create_recovery_codes()', 'the same agency with a live session creates codes');
reset role;

-- A copied token of an ended session cannot end the owner's fresh sessions in turn.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000180c1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"e0000000-0000-4000-8000-0000000180cf"}', true);
set local role authenticated;
select throws_ok('select api.end_my_other_sessions()', '42501', 'forbidden', 'an ended session cannot sign out the others');
reset role;

-- Security review: a known device is not held by the lock across every address.
select ok(has_function_privilege('service_role', 'api.is_known_staff_device(text, text)', 'execute'), 'the secret key checks a device');
select ok(not has_function_privilege('authenticated', 'api.is_known_staff_device(text, text)', 'execute'), 'signed in users cannot check devices');
-- A device of its own (the 25 above share one timestamp, so which 20 are kept is arbitrary).
insert into private.staff_known_devices (user_id, device_hash) values (
  '00000000-0000-4000-8000-0000000180c1',
  encode(sha256(convert_to('00000000-0000-4000-8000-0000000180c1:' || repeat('9', 32), 'UTF8')), 'hex'));
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is(
  api.is_known_staff_device(
    (select upper(email) from public.staff_members where user_id = '00000000-0000-4000-8000-0000000180c1'),
    repeat('9', 32)),
  true, 'a device the login used is known (email in any case)'
);
select is(
  api.is_known_staff_device(
    (select email from public.staff_members where user_id = '00000000-0000-4000-8000-0000000180c1'),
    repeat('f', 32)),
  false, 'another device is not'
);
select is(api.is_known_staff_device('nobody@test.local', repeat('9', 32)), false, 'an unknown email has no devices');
select is(api.is_known_staff_device('nobody@test.local', 'not a device'), false, 'a malformed id is never known');
reset role;

select * from finish();
rollback;
