-- Spec 0002 AC-12, rule 7: every audited change writes exactly one entry in the same transaction,
-- naming the actor and only the changed audited fields. Failed changes and changes to fields that
-- are not audited write nothing. Script (secret key) changes are recorded as `system`.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

-- Fixtures, written as the database owner with no JWT (system context).
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin.a@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b1', 'user.one@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b2', 'user.two@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000d1', 'new.user@test.local', 'authenticated', 'authenticated');

insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000001', 'agency-one', 'Agency One'),
  ('a0000000-0000-4000-8000-000000000002', 'agency-two', 'Agency Two');

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin', null, 'admin.a@test.local', 'Admin A', false),
  ('00000000-0000-4000-8000-0000000000b1', 'agency', 'a0000000-0000-4000-8000-000000000001', 'user.one@test.local', 'User One', false),
  ('00000000-0000-4000-8000-0000000000b2', 'agency', 'a0000000-0000-4000-8000-000000000002', 'user.two@test.local', 'User Two', false);

select results_eq(
  $$ select actor_user_id, actor_role from public.audit_log
     where action = 'agency.created' and entity_id = 'a0000000-0000-4000-8000-000000000001' $$,
  $$ values (null::uuid, 'system'::text) $$,
  'changes without a signed in user are recorded as system'
);

-- ---------------------------------------------------------------- admin A changes an agency
-- Spec 0011: an admin session passed the authenticator (aal2) and still exists in auth.sessions.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', now(), now(), 'aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;

insert into public.agencies (id, slug, name) values ('a0000000-0000-4000-8000-0000000000aa', 'audit-agency', 'Audit Agency');
update public.agencies set name = 'Audit Agency Renamed' where id = 'a0000000-0000-4000-8000-0000000000aa';
update public.agencies set name = 'Audit Agency Renamed' where id = 'a0000000-0000-4000-8000-0000000000aa';
update public.agencies set disabled_at = '2026-10-01 10:00+00', disabled_reason = 'Audit test'
  where id = 'a0000000-0000-4000-8000-0000000000aa';
update public.agencies set disabled_at = null, disabled_reason = null where id = 'a0000000-0000-4000-8000-0000000000aa';

reset role;
select set_config('request.jwt.claims', '', true);

select results_eq(
  $$ select action, actor_user_id, actor_role, old_value, new_value from public.audit_log
     where entity_type = 'agency' and entity_id = 'a0000000-0000-4000-8000-0000000000aa'
     order by id $$,
  $$ values
     ('agency.created', '00000000-0000-4000-8000-0000000000a1'::uuid, 'admin',
      null::jsonb, '{"name": "Audit Agency"}'::jsonb),
     ('agency.renamed', '00000000-0000-4000-8000-0000000000a1'::uuid, 'admin',
      '{"name": "Audit Agency"}'::jsonb, '{"name": "Audit Agency Renamed"}'::jsonb),
     ('agency.disabled', '00000000-0000-4000-8000-0000000000a1'::uuid, 'admin',
      '{"disabled_at": null, "disabled_reason": null}'::jsonb,
      '{"disabled_at": "2026-10-01T10:00:00+00:00", "disabled_reason": "Audit test"}'::jsonb),
     ('agency.enabled', '00000000-0000-4000-8000-0000000000a1'::uuid, 'admin',
      '{"disabled_at": "2026-10-01T10:00:00+00:00", "disabled_reason": "Audit test"}'::jsonb,
      '{"disabled_at": null, "disabled_reason": null}'::jsonb) $$,
  'agency create, rename, disable, enable: one entry each with only the changed fields; a no-op rename writes nothing'
);

-- ---------------------------------------------------------------- staff accounts
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;

insert into public.staff_members (user_id, role, agency_id, email, display_name, phone, password_issued_at)
  values ('00000000-0000-4000-8000-0000000000d1', 'agency', 'a0000000-0000-4000-8000-0000000000aa',
          'new.user@test.local', 'New User', '+20 100 000 0002', '2026-10-01 11:00+00');

reset role;
select set_config('request.jwt.claims', '', true);

select results_eq(
  $$ select action, actor_role, entity_id, new_value from public.audit_log
     where entity_type = 'staff' and entity_id = '00000000-0000-4000-8000-0000000000d1' $$,
  $$ values ('staff.created', 'admin', '00000000-0000-4000-8000-0000000000d1',
             '{"display_name": "New User", "password_issued_at": "2026-10-01T11:00:00+00:00"}'::jsonb) $$,
  'staff created: entity id is the user id; email and phone are never copied into the audit log'
);

-- The agency user edits their own profile
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
update public.staff_members set phone = '+20 100 000 0003' where user_id = '00000000-0000-4000-8000-0000000000b1';
update public.staff_members set display_name = 'User One Renamed' where user_id = '00000000-0000-4000-8000-0000000000b1';

-- A refused change (self disable) must leave no entry
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;
select throws_ok(
  $$ update public.staff_members set disabled_at = now(), disabled_reason = 'x'
     where user_id = '00000000-0000-4000-8000-0000000000a1' $$,
  'P0001', 'cannot_disable_self', 'self disable is refused'
);

-- An admin issues a temporary password
update public.staff_members set password_issued_at = '2026-10-02 09:00+00', must_change_password = true
  where user_id = '00000000-0000-4000-8000-0000000000b2';

-- The service role clears the mark (not audited)
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
update public.staff_members set must_change_password = false where user_id = '00000000-0000-4000-8000-0000000000b2';
update public.staff_members set display_name = 'User Two Script' where user_id = '00000000-0000-4000-8000-0000000000b2';

reset role;
select set_config('request.jwt.claims', '', true);

select is_empty(
  $$ select 1 from public.audit_log
     where entity_id = '00000000-0000-4000-8000-0000000000b1' and action <> 'staff.created'
       and new_value ? 'phone' $$,
  'a phone change alone writes no entry'
);
select results_eq(
  $$ select action, actor_user_id, actor_role, old_value, new_value from public.audit_log
     where entity_id = '00000000-0000-4000-8000-0000000000b1' and action <> 'staff.created' $$,
  $$ values ('staff.updated', '00000000-0000-4000-8000-0000000000b1'::uuid, 'agency',
             '{"display_name": "User One"}'::jsonb, '{"display_name": "User One Renamed"}'::jsonb) $$,
  'an agency user editing their display name is recorded with actor role agency'
);
select is_empty(
  $$ select 1 from public.audit_log
     where entity_id = '00000000-0000-4000-8000-0000000000a1' and action <> 'staff.created' $$,
  'a refused change writes no entry'
);
select results_eq(
  $$ select action, actor_role, old_value, new_value from public.audit_log
     where entity_id = '00000000-0000-4000-8000-0000000000b2' and action <> 'staff.created'
     order by id $$,
  $$ values
     ('staff.password_issued', 'admin', '{"password_issued_at": null}'::jsonb,
      '{"password_issued_at": "2026-10-02T09:00:00+00:00"}'::jsonb),
     ('staff.updated', 'system', '{"display_name": "User Two"}'::jsonb,
      '{"display_name": "User Two Script"}'::jsonb) $$,
  'password issued is recorded without any password; clearing the mark writes nothing; script edits are system'
);
select is_empty(
  $$ select 1 from public.audit_log
     where (coalesce(old_value, '{}') || coalesce(new_value, '{}')) ?| array['password', 'email', 'phone', 'must_change_password'] $$,
  'no audit entry ever stores a password, email, phone, or the password mark'
);

-- Deleting an auth user (orphan cleanup) cascades to the staff row and is recorded as system
delete from auth.users where id = '00000000-0000-4000-8000-0000000000d1';
select results_eq(
  $$ select action, actor_role, old_value from public.audit_log
     where entity_id = '00000000-0000-4000-8000-0000000000d1' and action = 'staff.deleted' $$,
  $$ values ('staff.deleted', 'system',
             '{"display_name": "New User", "password_issued_at": "2026-10-01T11:00:00+00:00"}'::jsonb) $$,
  'deleting the auth user deletes the staff row and records staff.deleted as system'
);

-- Shape of the generic trigger, reused by later positions
select has_index('public', 'audit_log', 'audit_log_occurred_at_idx', 'audit log has its newest first index');
select has_index('public', 'audit_log', 'audit_log_entity_idx', 'audit log has its per entity index');
select col_is_pk('public', 'audit_log', 'id', 'audit log id is the primary key');
select ok(
  (select count(*) from pg_trigger where tgname in ('agencies_audit', 'staff_members_audit') and not tgisinternal) = 2,
  'agencies and staff_members are audited by the generic trigger'
);
select ok(
  (select count(*) from public.audit_log where actor_role not in ('admin', 'agency', 'system')) = 0,
  'actor role is always admin, agency, or system'
);
select ok(
  (select count(*) from public.audit_log where action !~ '^[a-z_]+\.[a-z_]+$') = 0,
  'actions follow entity.verb'
);

select * from finish();
rollback;
