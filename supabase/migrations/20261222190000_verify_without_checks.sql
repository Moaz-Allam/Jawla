-- Owner 2026-12-22 (voice call): an admin may verify an agency without its five requirement checks.
-- The checks route stays as it is. The approval is recorded truthfully: the record carries
-- `approved_without_checks`, no item is marked checked, and the audit action is
-- `agency_verification.approved_without_checks`. Only the definer function sets the flag (no column
-- grant), and the guard clears it whenever the status leaves Approved.

alter table public.agency_verifications
  add column approved_without_checks boolean not null default false;

comment on column public.agency_verifications.approved_without_checks is
  'Owner 2026-12-22: true while the record is Approved through api.admin_approve_agency_without_checks; cleared when the status leaves Approved.';

-- ============================================================================ record guard
-- `verification_approval_requires_checks`'s guard plus the flag: an approval without checks passes
-- the checks rule, the flag is false on insert and outside Approved, and it never changes while the
-- record stays Approved.
create or replace function private.guard_agency_verifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.caller_kind() = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change verification records.';
  end if;

  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.approved_without_checks := false;
  elsif new.status <> 'approved' then
    new.approved_without_checks := false;
  elsif old.status = 'approved' then
    new.approved_without_checks := old.approved_without_checks;
  end if;

  if new.status = 'approved' and tg_op = 'UPDATE' and old.status is distinct from 'approved'
    and not new.approved_without_checks
    and exists (
      select 1 from unnest(private.verification_requirements()) as r(requirement)
      where not exists (
        select 1 from public.agency_verification_items i
        where i.agency_id = new.agency_id and i.requirement = r.requirement and i.checked_at is not null
      )
    ) then
    raise exception using message = 'unchecked_items', detail = 'Every requirement must be checked before approving.';
  end if;

  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := auth.uid();
    new.updated_at := now();
    new.updated_by := auth.uid();
    return new;
  end if;

  if new.agency_id is distinct from old.agency_id or new.created_at is distinct from old.created_at
    or new.created_by is distinct from old.created_by then
    raise exception using message = 'immutable_column', detail = 'A verification record belongs to one agency.';
  end if;

  if new.status is not distinct from old.status and new.notes is not distinct from old.notes then
    new.updated_at := old.updated_at;
    new.updated_by := old.updated_by;
  else
    new.updated_at := now();
    new.updated_by := auth.uid();
  end if;
  return new;
end;
$$;

-- ============================================================================ audit
-- `agency_verification`'s audit plus one action: an approval without checks is
-- `agency_verification.approved_without_checks` with `without_checks` in the new value.
create or replace function private.audit_agency_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  actor_role text;
  entity text;
  verb text;
  entity_id text;
  old_value jsonb;
  new_value jsonb;
begin
  if tg_table_name = 'agency_verifications' then
    entity := 'agency_verification';
    entity_id := new.agency_id::text;
    if tg_op = 'INSERT' then
      verb := 'created';
      new_value := jsonb_build_object('status', new.status);
    elsif new.status is distinct from old.status then
      verb := new.status;
      old_value := jsonb_build_object('status', old.status);
      new_value := jsonb_build_object('status', new.status);
      if new.status = 'approved' and new.approved_without_checks then
        verb := 'approved_without_checks';
        new_value := new_value || jsonb_build_object('without_checks', true);
      end if;
    elsif new.notes is distinct from old.notes then
      verb := 'updated';
    else
      return null;
    end if;
  else
    entity := 'agency_verification_item';
    entity_id := new.id::text;
    verb := 'updated';
    if tg_op = 'UPDATE' then
      if new.value is not distinct from old.value and new.document_path is not distinct from old.document_path
        and new.checked_at is not distinct from old.checked_at then
        return null;
      end if;
      old_value := jsonb_build_object('checked', old.checked_at is not null);
    end if;
    new_value := jsonb_build_object('checked', new.checked_at is not null);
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
  values (actor, actor_role, entity || '.' || verb, entity, entity_id, old_value, new_value);
  return null;
end;
$$;

-- ============================================================================ the action
-- Admins only (aal2 through private.require_admin). Locks the record, refuses an agency that is
-- already Approved, and moves it into Approved with the flag; the status trigger sets verified_at
-- and the audit trigger records who did it.
create function api.admin_approve_agency_without_checks(p_agency_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  current_status text;
begin
  perform private.require_admin();
  select v.status into current_status
  from public.agency_verifications v
  where v.agency_id = p_agency_id
  for update;
  if not found then
    raise exception using message = 'not_found', detail = 'No verification record for this agency.';
  end if;
  if current_status = 'approved' then
    raise exception using message = 'already_approved', detail = 'This agency is already approved.';
  end if;
  update public.agency_verifications
  set status = 'approved', approved_without_checks = true
  where agency_id = p_agency_id;
end;
$$;

revoke all on function api.admin_approve_agency_without_checks(uuid) from public, anon, authenticated, service_role;
grant execute on function api.admin_approve_agency_without_checks(uuid) to authenticated;
