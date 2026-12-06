-- Spec 0016 AC-9, AC-13, AC-14, rule 7: a tourist deletes their own account through
-- `api.delete_my_account()`, from their own session. One transaction writes the audit entry (actor
-- role `tourist`, no email) and deletes the auth user and its sessions. Staff, unmarked users, and
-- anonymous callers are refused and nothing changes; so are a banned or unconfirmed tourist and a
-- token whose user no longer exists (the same test as My bookings, `private.tourist_email()`). Bookings stay, and a new account with the same
-- proved email sees them again. Supabase Auth's own log of the deleted account goes too.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at, created_at) values
  ('00000000-0000-4000-8000-0000000130a1', 'leaving.tourist@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"leaving.tourist@test.local","provider":"email"}', now(), now()),
  ('00000000-0000-4000-8000-0000000130a2', 'staying.tourist@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"staying.tourist@test.local","provider":"email"}', now(), now()),
  ('00000000-0000-4000-8000-0000000130b1', 'plain.user130@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now()),
  ('00000000-0000-4000-8000-0000000130c1', 'admin130@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now());

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000130c1', 'admin', null, 'admin130@test.local', 'Admin 130', false);

-- A tourist banned in the dashboard (their access token still works for up to an hour), and one who
-- never confirmed the email.
insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at, banned_until, created_at) values
  ('00000000-0000-4000-8000-0000000130a4', 'banned.tourist130@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"banned.tourist130@test.local","provider":"email"}', now(), now() + interval '30 days', now()),
  ('00000000-0000-4000-8000-0000000130a5', 'unconfirmed.tourist130@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"unconfirmed.tourist130@test.local","provider":"email"}', null, null, now());

-- Only a broken write could give a tourist a staff row; deleting is still refused for it.
insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at, created_at) values
  ('00000000-0000-4000-8000-0000000130a3', 'staffed.tourist130@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"staffed.tourist130@test.local","provider":"email"}', now(), now());
set local session_replication_role = replica;
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000130a3', 'admin', null, 'staffed.tourist130@test.local', 'Staffed 130', false);
set local session_replication_role = origin;

insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000130a1', '00000000-0000-4000-8000-0000000130a1', now(), now(), 'aal1');

-- Supabase Auth's log: rows the account made, the row the secret key made when it created the
-- account (named in `traits`), and another tourist's row.
insert into auth.audit_log_entries (id, payload, created_at, ip_address) values
  ('00000000-0000-4000-8000-0000000130e1', '{"action":"login","actor_id":"00000000-0000-4000-8000-0000000130a1","actor_username":"leaving.tourist@test.local"}', now(), '198.51.100.7'),
  ('00000000-0000-4000-8000-0000000130e2', '{"action":"user_signedup","actor_id":"00000000-0000-0000-0000-000000000000","actor_username":"service_role","traits":{"user_id":"00000000-0000-4000-8000-0000000130a1","user_email":"leaving.tourist@test.local"}}', now(), ''),
  ('00000000-0000-4000-8000-0000000130e3', '{"action":"login","actor_id":"00000000-0000-4000-8000-0000000130a2","actor_username":"staying.tourist@test.local"}', now(), '198.51.100.8');

insert into public.agencies (id, slug, name, name_ar) values
  ('a0000000-0000-4000-8000-000000000130', 'agency-130', 'Agency 130', 'وكالة 130');
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select 'c0000000-0000-4000-8000-000000000130', 'a0000000-0000-4000-8000-000000000130', d.id,
  'trip-130', 'Trip 130', 'Summary', 'Description', 150000, 8, 'Dahab center'
from public.destinations d where d.slug = 'dahab';

set local session_replication_role = replica;
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000000130', 'c0000000-0000-4000-8000-000000000130', now() + interval '10 days', 40);
insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children,
  adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
  free_cancellation_hours, hold_expires_at, locale, lead_email, lead_phone, lead_nationality)
values ('b0000000-0000-4000-8000-000000013001', 'BK-K30001', 'c0000000-0000-4000-8000-000000000130',
  'f0000000-0000-4000-8000-000000000130', 'a0000000-0000-4000-8000-000000000130', 'CONFIRMED', 2, 0,
  150000, 100000, 300000, 0, now() + interval '10 days', 24, now() - interval '1 day', 'en',
  'leaving.tourist@test.local', '+201001234567', 'EG');
set local session_replication_role = origin;

-- ---------------------------------------------------------------- grants and the audit role
select ok(
  has_function_privilege('authenticated', 'api.delete_my_account()', 'execute')
    and not has_function_privilege('anon', 'api.delete_my_account()', 'execute')
    and not has_function_privilege('service_role', 'api.delete_my_account()', 'execute'),
  'only signed in users may call delete_my_account'
);
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
   from pg_proc p where p.oid = 'api.delete_my_account()'::regprocedure),
  'delete_my_account is a definer function with an empty search path'
);
select is(
  (select pg_get_userbyid(p.proowner)::text from pg_proc p where p.oid = 'api.delete_my_account()'::regprocedure),
  'postgres',
  'delete_my_account is owned by the migration role, which may delete auth users'
);
select lives_ok(
  $$ insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id)
     values (null, 'tourist', 'tourist.check_role', 'tourist', 'x') $$,
  'the audit log accepts the tourist actor role'
);
select throws_ok(
  $$ insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id)
     values (null, 'visitor', 'tourist.check_role', 'tourist', 'x') $$,
  '23514', null,
  'the audit log still refuses any other actor role'
);

-- ---------------------------------------------------------------- refusals change nothing
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select api.delete_my_account() $$, '42501', null, 'anonymous callers cannot delete accounts');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000130b1","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok($$ select api.delete_my_account() $$, '42501', 'not_allowed', 'a user without the tourist mark is refused');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000130c1","role":"authenticated","aal":"aal2","amr":[{"method":"password","timestamp":1764460800},{"method":"totp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok($$ select api.delete_my_account() $$, '42501', 'not_allowed', 'an admin cannot delete their login here');
reset role;

-- A forged claim never helps: the mark is read from auth.users, not the token.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000130b1","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}],"app_metadata":{"account":"tourist"}}', true);
set local role authenticated;
select throws_ok($$ select api.delete_my_account() $$, '42501', 'not_allowed', 'a tourist claim in the token without the stored mark is refused');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000130a3","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok($$ select api.delete_my_account() $$, '42501', 'not_allowed', 'a tourist with a staff row is refused');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000130a4","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}],"app_metadata":{"account":"tourist"}}', true);
set local role authenticated;
select throws_ok($$ select api.delete_my_account() $$, '42501', 'not_allowed', 'a banned tourist cannot delete the account and start again clean');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000130a5","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}],"app_metadata":{"account":"tourist"}}', true);
set local role authenticated;
select throws_ok($$ select api.delete_my_account() $$, '42501', 'not_allowed', 'a tourist who never confirmed the email is refused');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000130ff","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}],"app_metadata":{"account":"tourist"}}', true);
set local role authenticated;
select throws_ok($$ select api.delete_my_account() $$, '42501', 'not_allowed', 'a token whose user no longer exists is refused');
reset role;

select is(
  (select count(*)::int from auth.users where id in (
    '00000000-0000-4000-8000-0000000130b1', '00000000-0000-4000-8000-0000000130c1',
    '00000000-0000-4000-8000-0000000130a3', '00000000-0000-4000-8000-0000000130a4',
    '00000000-0000-4000-8000-0000000130a5')),
  5,
  'refused calls delete nobody'
);
select is(
  (select count(*)::int from public.audit_log where action = 'tourist.account_deleted'),
  0,
  'refused calls write no audit entry'
);

-- ---------------------------------------------------------------- a tourist deletes themselves
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000130a1","role":"authenticated","aal":"aal1","amr":[{"method":"otp","timestamp":1764460800}],"app_metadata":{"account":"tourist"}}', true);
set local role authenticated;
select is(api.delete_my_account(), true, 'a tourist deletes their own account, and its auth log is cleared');
reset role;

select is(
  (select count(*)::int from auth.users where id = '00000000-0000-4000-8000-0000000130a1'),
  0,
  'the auth user is gone'
);
select is(
  (select count(*)::int from auth.sessions where user_id = '00000000-0000-4000-8000-0000000130a1'),
  0,
  'its sessions went with it'
);
select is(
  (select count(*)::int from auth.users where id = '00000000-0000-4000-8000-0000000130a2'),
  1,
  'other tourists are untouched'
);
select is(
  (select count(*)::int from auth.audit_log_entries
   where id in ('00000000-0000-4000-8000-0000000130e1', '00000000-0000-4000-8000-0000000130e2')),
  0,
  'Supabase Auth''s log of the deleted account is gone, the secret key''s row included'
);
select is(
  (select count(*)::int from auth.audit_log_entries where id = '00000000-0000-4000-8000-0000000130e3'),
  1,
  'other accounts'' log rows stay'
);
select results_eq(
  $$ select actor_user_id, actor_role, entity_type, entity_id, old_value, new_value
     from public.audit_log where action = 'tourist.account_deleted' $$,
  $$ values ('00000000-0000-4000-8000-0000000130a1'::uuid, 'tourist', 'tourist', '00000000-0000-4000-8000-0000000130a1', null::jsonb, null::jsonb) $$,
  'one audit entry names the user by id, with no email'
);
select is(
  (select status from public.bookings where reference = 'BK-K30001'),
  'CONFIRMED',
  'the booking stays as it was'
);

-- ---------------------------------------------------------------- a new account sees the booking
insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at, created_at) values
  ('00000000-0000-4000-8000-0000000130a9', 'leaving.tourist@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"leaving.tourist@test.local","provider":"email"}', now(), now());
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000130a9","role":"authenticated","aal":"aal1","amr":[{"method":"otp","timestamp":1764460800}],"app_metadata":{"account":"tourist"}}', true);
set local role authenticated;
select is(
  (select array_agg(reference) from api.my_bookings()),
  array['BK-K30001'],
  'a new account with the same email sees the booking again'
);
reset role;

select * from finish();
rollback;
