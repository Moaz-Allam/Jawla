-- Spec 0002 AC-10: two admins disabling each other at the same time cannot both pass the last active
-- admin check, because the check takes one advisory lock first. A second session (dblink) holds that
-- lock; this session's disable must wait for it (and, with a short lock_timeout, fail).
-- Its own file: advisory xact locks taken earlier in a test transaction would be held until rollback.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(3);

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin.a@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000a2', 'admin.b@test.local', 'authenticated', 'authenticated');
insert into public.staff_members (user_id, role, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin', 'admin.a@test.local', 'Admin A', false),
  ('00000000-0000-4000-8000-0000000000a2', 'admin', 'admin.b@test.local', 'Admin B', false);

-- Loopback connections are trusted (no password), which dblink refuses for non superusers, so
-- connect back over the address this session came in on, where a password is required.
select extensions.dblink_connect('locker', format(
  'dbname=postgres user=postgres password=postgres host=%s port=%s',
  coalesce(host(inet_server_addr()), '127.0.0.1'), inet_server_port()
));
select is(
  (select locked from extensions.dblink(
     'locker', $$ select pg_try_advisory_lock(hashtextextended('public.staff_members:last_admin', 0)) $$
   ) as t(locked boolean)),
  true,
  'a second session holds the last admin lock'
);

-- Spec 0011: an admin session passed the authenticator (aal2) and still exists in auth.sessions.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', now(), now(), 'aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;
set local lock_timeout = '300ms';

select throws_ok(
  $$ update public.staff_members set disabled_at = now(), disabled_reason = 'Race'
     where user_id = '00000000-0000-4000-8000-0000000000a2' $$,
  '55P03', null, 'disabling an admin waits for the last admin lock'
);
select lives_ok(
  $$ update public.staff_members set display_name = 'Admin B Renamed'
     where user_id = '00000000-0000-4000-8000-0000000000a2' $$,
  'edits that do not touch admin access do not wait for the lock'
);

reset role;
reset lock_timeout;
select extensions.dblink_disconnect('locker');

select * from finish();
rollback;
