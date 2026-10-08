-- Position 01 (spec 0002): staff sign in, roles, and the audit log.
--
-- Roles and agency membership live in public.staff_members. Small helpers in the private schema read
-- it for the current user, and every RLS policy calls them, so disabling an account or an agency
-- takes effect on the very next query (no token staleness). Guard triggers hold the invariants even
-- against direct API calls. One generic trigger writes the audit log in the same transaction
-- (rule 7); later positions reuse it for their own tables.
--
-- Errors raised for the app use SQLSTATE P0001 with the error code as the message
-- (immutable_column, forbidden_column, cannot_disable_self, last_admin, agency_disabled,
-- already_disabled, audit_log_immutable). src/lib/db/errors.ts maps them.

-- ============================================================================ private schema
-- Not listed in [api] schemas, so never exposed through the Data API.
create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- ============================================================================ tables
create table public.agencies (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    constraint agencies_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 60),
  name text not null
    constraint agencies_name_length check (btrim(name) <> '' and char_length(name) <= 120),
  name_ar text
    constraint agencies_name_ar_length check (btrim(name_ar) <> '' and char_length(name_ar) <= 120),
  disabled_at timestamptz,
  disabled_reason text
    constraint agencies_disabled_reason_length check (char_length(disabled_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(), -- no foreign key: empty for `system`, outlives users
  constraint agencies_disabled_reason_set check (
    (disabled_at is null and disabled_reason is null)
    or (disabled_at is not null and disabled_reason is not null and btrim(disabled_reason) <> '')
  )
);

comment on table public.agencies is
  'Tourism agencies (spec 0002). Disabling cuts off their login immediately. Position 02 extends this row.';

create table public.staff_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null constraint staff_members_role check (role in ('admin', 'agency')),
  agency_id uuid unique references public.agencies (id) on delete restrict,
  email text not null unique
    constraint staff_members_email_format check (email = lower(email) and email ~ '^[^\s@]+@[^\s@]+$' and char_length(email) <= 254),
  display_name text not null
    constraint staff_members_display_name_length check (btrim(display_name) <> '' and char_length(display_name) <= 80),
  phone text
    constraint staff_members_phone_format check (phone ~ '^\+?[0-9 ]+$' and char_length(phone) between 8 and 20),
  must_change_password boolean not null default true,
  password_issued_at timestamptz,
  disabled_at timestamptz,
  disabled_reason text
    constraint staff_members_disabled_reason_length check (char_length(disabled_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  constraint staff_members_role_agency check ((role = 'agency') = (agency_id is not null)),
  constraint staff_members_disabled_reason_set check (
    (disabled_at is null and disabled_reason is null)
    or (disabled_at is not null and disabled_reason is not null and btrim(disabled_reason) <> '')
  )
);

comment on table public.staff_members is
  'Admin and agency logins (spec 0002): role, agency, and access state. Email and phone are PII.';

create table public.audit_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_user_id uuid, -- empty for `system`; no foreign key, entries outlive users
  actor_role text not null constraint audit_log_actor_role check (actor_role in ('admin', 'agency', 'system')),
  action text not null constraint audit_log_action_format check (action ~ '^[a-z_]+\.[a-z_]+$'),
  entity_type text not null,
  entity_id text not null,
  old_value jsonb,
  new_value jsonb
);

comment on table public.audit_log is
  'Append only record of consequential changes (rule 7). Written only by private.audit_row_change().';

create index audit_log_occurred_at_idx on public.audit_log (occurred_at desc, id desc);
create index audit_log_entity_idx on public.audit_log (entity_type, entity_id, occurred_at desc);

alter table public.agencies enable row level security;
alter table public.staff_members enable row level security;
alter table public.audit_log enable row level security;

-- ============================================================================ grants
-- Explicit, least privilege. No deletes through the API; the audit log is select only.
revoke all on public.agencies, public.staff_members, public.audit_log from anon, authenticated, service_role;
revoke all on sequence public.audit_log_id_seq from anon, authenticated, service_role;
grant select, insert, update on public.agencies, public.staff_members to authenticated;
grant select, insert, update on public.agencies, public.staff_members to service_role;
grant select on public.audit_log to authenticated;

-- ============================================================================ helpers
-- The caller's staff row, only while the user is active and (for agency users) their agency is.
create function private.current_staff()
returns public.staff_members
language sql
stable
security definer
set search_path = ''
as $$
  select s.*
  from public.staff_members s
  left join public.agencies a on a.id = s.agency_id
  where s.user_id = (select auth.uid())
    and s.disabled_at is null
    and (s.role = 'admin' or a.disabled_at is null)
$$;

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.role = 'admin' from private.current_staff() s), false)
$$;

create function private.my_agency_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.agency_id from private.current_staff() s
$$;

create function private.my_user_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.user_id from private.current_staff() s
$$;

-- Who is making this change: 'system' (no signed in user: the secret key, the database owner, the
-- auth server), 'admin' (an active admin), or 'user' (anyone else signed in). Fails closed: a
-- request in the anon or authenticated role is never 'system'.
create function private.caller_kind()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select auth.uid()) is null
      and coalesce(nullif(current_setting('role', true), ''), 'none') not in ('anon', 'authenticated')
      then 'system'
    when private.is_admin() then 'admin'
    else 'user'
  end
$$;

-- ============================================================================ guard triggers
create function private.guard_agencies()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller text := private.caller_kind();
begin
  if caller = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change agencies.';
  end if;

  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
    new.created_by := auth.uid();
    return new;
  end if;

  if new.id is distinct from old.id or new.slug is distinct from old.slug
    or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by then
    raise exception using message = 'immutable_column', detail = 'An agency''s slug never changes.';
  end if;

  if old.disabled_at is not null and new.disabled_at is not null
    and new.disabled_at is distinct from old.disabled_at then
    raise exception using message = 'already_disabled', detail = 'This agency is already disabled.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- Serializes every check that counts active admins, so two admins acting at once cannot both pass.
create function private.lock_admin_count()
returns void
language sql
security definer
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('public.staff_members:last_admin', 0))
$$;

create function private.guard_staff_members()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller text := private.caller_kind();
begin
  if tg_op = 'INSERT' then
    if caller = 'user' then
      raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins create staff accounts.';
    end if;
    if not new.must_change_password and caller <> 'system' then
      raise exception using message = 'forbidden_column', detail = 'New accounts must change their temporary password.';
    end if;
    if new.role = 'agency' and exists (
      select 1 from public.agencies a where a.id = new.agency_id and a.disabled_at is not null
    ) then
      raise exception using message = 'agency_disabled', detail = 'The agency is disabled.';
    end if;
    new.created_at := now();
    new.updated_at := now();
    new.created_by := auth.uid();
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.role = 'admin' and old.disabled_at is null then
      perform private.lock_admin_count();
      if not exists (
        select 1 from public.staff_members s
        where s.role = 'admin' and s.disabled_at is null and s.user_id <> old.user_id
      ) then
        raise exception using message = 'last_admin', detail = 'At least one active admin must remain.';
      end if;
    end if;
    return old;
  end if;

  -- UPDATE
  if new.user_id is distinct from old.user_id or new.role is distinct from old.role
    or new.agency_id is distinct from old.agency_id or new.email is distinct from old.email
    or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by then
    raise exception using message = 'immutable_column', detail = 'Role, agency, and email never change.';
  end if;

  if caller = 'user'
    and (to_jsonb(new) - array['display_name', 'phone', 'updated_at'])
      is distinct from (to_jsonb(old) - array['display_name', 'phone', 'updated_at']) then
    raise exception using message = 'forbidden_column', detail = 'You can change only your display name and phone.';
  end if;

  if old.must_change_password and not new.must_change_password and caller <> 'system' then
    raise exception using message = 'forbidden_column', detail = 'Only setting a new password clears the mark.';
  end if;

  if old.disabled_at is null and new.disabled_at is not null then
    if new.user_id = (select auth.uid()) then
      raise exception using message = 'cannot_disable_self', detail = 'You cannot disable your own account.';
    end if;
    if old.role = 'admin' then
      perform private.lock_admin_count();
      if not exists (
        select 1 from public.staff_members s
        where s.role = 'admin' and s.disabled_at is null and s.user_id <> old.user_id
      ) then
        raise exception using message = 'last_admin', detail = 'At least one active admin must remain.';
      end if;
    end if;
  elsif old.disabled_at is not null and new.disabled_at is not null
    and new.disabled_at is distinct from old.disabled_at then
    raise exception using message = 'already_disabled', detail = 'This account is already disabled.';
  elsif old.disabled_at is not null and new.disabled_at is null and old.role = 'agency' then
    if exists (select 1 from public.agencies a where a.id = old.agency_id and a.disabled_at is not null) then
      raise exception using message = 'agency_disabled', detail = 'Enable the agency first.';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- ============================================================================ audit
-- Generic row audit trigger (rule 7), reused by every later position:
--   execute function private.audit_row_change('<entity_type>', '<col>,<col>,...' [, '<id column>'])
-- INSERT → <entity>.created, DELETE → <entity>.deleted. UPDATE, first match wins: disabled_at
-- empty → set: .disabled; set → empty: .enabled; password_issued_at changed: .password_issued;
-- name or name_ar changed: .renamed; any other audited change: .updated; none: no entry.
-- Only the audited columns are copied (never PII columns that aren't listed).
create function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  entity text := tg_argv[0];
  audited text[] := string_to_array(tg_argv[1], ',');
  id_column text := coalesce(tg_argv[2], 'id');
  old_row jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  new_row jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  old_values jsonb := '{}';
  new_values jsonb := '{}';
  col text;
  verb text;
  actor uuid := (select auth.uid());
  actor_role text;
begin
  foreach col in array audited loop
    if tg_op = 'INSERT' then
      if new_row -> col <> 'null'::jsonb then
        new_values := new_values || jsonb_build_object(col, new_row -> col);
      end if;
    elsif tg_op = 'DELETE' then
      if old_row -> col <> 'null'::jsonb then
        old_values := old_values || jsonb_build_object(col, old_row -> col);
      end if;
    elsif (old_row -> col) is distinct from (new_row -> col) then
      old_values := old_values || jsonb_build_object(col, old_row -> col);
      new_values := new_values || jsonb_build_object(col, new_row -> col);
    end if;
  end loop;

  if tg_op = 'INSERT' then
    verb := 'created';
  elsif tg_op = 'DELETE' then
    verb := 'deleted';
  elsif new_values = '{}'::jsonb then
    return null;
  elsif new_values ? 'disabled_at' and old_values -> 'disabled_at' = 'null'::jsonb then
    verb := 'disabled';
  elsif new_values ? 'disabled_at' and new_values -> 'disabled_at' = 'null'::jsonb then
    verb := 'enabled';
  elsif new_values ? 'password_issued_at' then
    verb := 'password_issued';
  elsif new_values ?| array['name', 'name_ar'] then
    verb := 'renamed';
  else
    verb := 'updated';
  end if;

  if actor is null then
    actor_role := 'system';
  else
    select s.role into actor_role from public.staff_members s where s.user_id = actor;
    if actor_role is null then
      raise exception using message = 'audit_actor_unknown', detail = 'A signed in user without a staff account changed audited data.';
    end if;
  end if;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (
    actor,
    actor_role,
    entity || '.' || verb,
    entity,
    coalesce(new_row, old_row) ->> id_column,
    nullif(old_values, '{}'::jsonb),
    nullif(new_values, '{}'::jsonb)
  );
  return null;
end;
$$;

create function private.reject_audit_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception using message = 'audit_log_immutable', detail = 'Audit entries can never be changed or removed.';
end;
$$;

-- ============================================================================ triggers
create trigger agencies_guard
  before insert or update on public.agencies
  for each row execute function private.guard_agencies();
create trigger agencies_audit
  after insert or update or delete on public.agencies
  for each row execute function private.audit_row_change('agency', 'name,name_ar,disabled_at,disabled_reason');

create trigger staff_members_guard
  before insert or update or delete on public.staff_members
  for each row execute function private.guard_staff_members();
create trigger staff_members_audit
  after insert or update or delete on public.staff_members
  for each row execute function private.audit_row_change('staff', 'display_name,disabled_at,disabled_reason,password_issued_at', 'user_id');

create trigger audit_log_immutable
  before update or delete on public.audit_log
  for each row execute function private.reject_audit_change();
create trigger audit_log_no_truncate
  before truncate on public.audit_log
  for each statement execute function private.reject_audit_change();

-- ============================================================================ policies
-- Every policy is `to authenticated`; helpers are wrapped in (select ...) so Postgres evaluates
-- them once per statement.
create policy agencies_select on public.agencies
  for select to authenticated
  using ((select private.is_admin()) or id = (select private.my_agency_id()));
create policy agencies_insert_admin on public.agencies
  for insert to authenticated
  with check ((select private.is_admin()));
create policy agencies_update_admin on public.agencies
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy staff_members_select on public.staff_members
  for select to authenticated
  using ((select private.is_admin()) or user_id = (select private.my_user_id()));
create policy staff_members_insert_admin on public.staff_members
  for insert to authenticated
  with check ((select private.is_admin()));
-- Agency users may update their own row; the guard trigger limits them to display_name and phone.
create policy staff_members_update on public.staff_members
  for update to authenticated
  using ((select private.is_admin()) or user_id = (select private.my_user_id()))
  with check ((select private.is_admin()) or user_id = (select private.my_user_id()));

create policy audit_log_select_admin on public.audit_log
  for select to authenticated
  using ((select private.is_admin()));

-- ============================================================================ function privileges
revoke all on all functions in schema private from public, anon, authenticated, service_role;
-- Policies run as the caller, so the read helpers must be executable by signed in users.
grant execute on function
  private.current_staff(), private.is_admin(), private.my_agency_id(), private.my_user_id()
  to authenticated;
