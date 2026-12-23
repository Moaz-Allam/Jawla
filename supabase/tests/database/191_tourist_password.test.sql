-- Spec 0029 AC-B5, AC-B6: a tourist's password session counts only while our server's mark
-- (`app_metadata.password_set`) is on the account; code sessions are unaffected. The audit entry is
-- written by the service role only, for tourists only, and only for a change the mark shows.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at, created_at) values
  ('00000000-0000-4000-8000-0000000191a1', 'with.password191@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"with.password191@test.local","password_set":true}', now(), now()),
  ('00000000-0000-4000-8000-0000000191a2', 'code.only191@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"code.only191@test.local"}', now(), now()),
  ('00000000-0000-4000-8000-0000000191b1', 'plain.user191@test.local', 'authenticated', 'authenticated', '{"password_set":true}', now(), now()),
  ('00000000-0000-4000-8000-0000000191c1', 'admin191@test.local', 'authenticated', 'authenticated', '{"password_set":true}', now(), now());
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000191c1', 'admin', null, 'admin191@test.local', 'Admin 191', false);

-- ---------------------------------------------------------------- grants
select ok(
  has_function_privilege('service_role', 'api.record_tourist_password(uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'api.record_tourist_password(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'api.record_tourist_password(uuid, text)', 'execute'),
  'only the service role records a password change'
);
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
   from pg_proc p where p.oid = 'api.record_tourist_password(uuid, text)'::regprocedure),
  'record_tourist_password is a definer function with an empty search path'
);
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
   from pg_proc p where p.oid = 'private.tourist_email()'::regprocedure),
  'tourist_email stays a definer function with an empty search path'
);
select ok(
  not has_function_privilege('anon', 'private.tourist_email()', 'execute'),
  'anon still cannot call tourist_email'
);

-- ---------------------------------------------------------------- sessions
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000191a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select is(api.my_tourist_email(), 'with.password191@test.local', 'a password session counts when the account has our mark');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000191a1","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select is(api.my_tourist_email(), 'with.password191@test.local', 'a code session of the same account still counts');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000191a2","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select is(api.my_tourist_email(), 'code.only191@test.local', 'a code session needs no mark');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000191a2","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select is(api.my_tourist_email(), null, 'a password set behind our back opens nothing');
select is((select count(*)::integer from api.my_bookings()), 0, 'and shows no bookings');
select throws_ok($$ select api.delete_my_account() $$, '42501', 'not_allowed', 'and cannot delete the account');
reset role;

-- A mark in the token is not enough: it is read from auth.users.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000191a2","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"app_metadata":{"account":"tourist","password_set":true}}', true);
set local role authenticated;
select is(api.my_tourist_email(), null, 'a mark in the token without the stored one is refused');
reset role;

-- ---------------------------------------------------------------- the audit entry
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select lives_ok($$ select api.record_tourist_password('00000000-0000-4000-8000-0000000191a1', 'added') $$, 'a password added is recorded');
select lives_ok($$ select api.record_tourist_password('00000000-0000-4000-8000-0000000191a2', 'removed') $$, 'a password removed is recorded');
select throws_ok($$ select api.record_tourist_password('00000000-0000-4000-8000-0000000191a2', 'added') $$, 'P0001', 'invalid_input', 'a change the account does not show is refused');
select throws_ok($$ select api.record_tourist_password('00000000-0000-4000-8000-0000000191a1', 'typed') $$, 'P0001', 'invalid_input', 'an unknown change is refused');
select throws_ok($$ select api.record_tourist_password('00000000-0000-4000-8000-0000000191b1', 'added') $$, 'P0001', 'not_found', 'a user without the tourist mark is refused');
select throws_ok($$ select api.record_tourist_password('00000000-0000-4000-8000-0000000191c1', 'added') $$, 'P0001', 'not_found', 'a staff login is refused');
reset role;

select results_eq(
  $$ select action, actor_role, actor_user_id::text, old_value is null and new_value is null
     from public.audit_log where entity_type = 'tourist' and entity_id like '00000000-0000-4000-8000-0000000191%'
     order by action $$,
  $$ values ('tourist.password_added', 'tourist', '00000000-0000-4000-8000-0000000191a1', true),
            ('tourist.password_removed', 'tourist', '00000000-0000-4000-8000-0000000191a2', true) $$,
  'one entry per change, by the tourist, holding no email and no password'
);

select * from finish();
rollback;
