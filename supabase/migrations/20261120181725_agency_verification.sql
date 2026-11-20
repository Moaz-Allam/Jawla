-- Position 08b (spec 0006 slice 08b): agency verification and the "Verified Provider" mark. A private
-- record per agency (status, notes, one item per configured requirement with an optional document in
-- the private `verification` bucket), and one public fact: `agencies.verified_at`, which only the
-- status trigger below sets and clears. Suspended also disables the agency, and Enable is refused
-- while the status is Suspended.
--
-- Who sees what (AC-18, AC-20, rule 3):
--   anon           agencies.verified_at of active agencies (column grant); nothing else from here.
--   agency user    nothing: not its own record, items, or documents.
--   admin          read and write, through RLS, column grants, and the guards below.
--   secret key     nothing on the tables (no slice earned it). It bypasses RLS on storage.objects,
--                  so it could read the bucket; no code path does.
--
-- Guard codes (P0001, the code as message): verification_suspended, forbidden_column, upload_missing,
-- immutable_column, forbidden (42501). src/lib/db/errors.ts maps them.

-- ============================================================================ agencies.verified_at
alter table public.agencies add column verified_at timestamptz;

comment on column public.agencies.verified_at is
  'Spec 0006 AC-18: set while the verification status is Approved, by the status trigger only. Public, never displayed.';

grant select (verified_at) on public.agencies to anon;

-- ============================================================================ tables
create table public.agency_verifications (
  agency_id uuid primary key references public.agencies (id) on delete restrict,
  status text not null default 'pending'
    constraint agency_verifications_status check (
      status in ('pending', 'under_review', 'approved', 'more_info_required', 'rejected', 'suspended')
    ),
  notes text
    constraint agency_verifications_notes_length check (btrim(notes) <> '' and char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

comment on table public.agency_verifications is
  'Spec 0006 AC-15: one verification record per agency (admins only). Notes never reach the audit log.';

create table public.agency_verification_items (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies (id) on delete restrict,
  -- The app checks it against platform.verificationRequirements; the list is configuration.
  requirement text not null
    constraint agency_verification_items_requirement_format check (requirement ~ '^[a-z][a-z0-9]*(_[a-z0-9]+)*$' and char_length(requirement) <= 60),
  value text
    constraint agency_verification_items_value_length check (btrim(value) <> '' and char_length(value) <= 300),
  -- Server generated: <agency id>/<uuid>.<ext> in the private bucket.
  document_path text unique
    constraint agency_verification_items_document_path check (
      document_path ~ ('^' || agency_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$')
    ),
  checked_at timestamptz,
  checked_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The unique index's agency_id lead also serves the foreign key and the per agency read.
  constraint agency_verification_items_agency_id_requirement_key unique (agency_id, requirement),
  constraint agency_verification_items_checked_pair check ((checked_at is null) = (checked_by is null))
);

comment on table public.agency_verification_items is
  'Spec 0006 AC-15: one item per agency and requirement (admins only). Never deleted; values never reach the audit log.';

alter table public.agency_verifications enable row level security;
alter table public.agency_verification_items enable row level security;

-- ============================================================================ grants
-- Supabase's defaults grant everything on a new table: start from nothing (spec 0003 pattern).
revoke all on public.agency_verifications, public.agency_verification_items from anon, authenticated, service_role;

-- authenticated: RLS (admins only) and the guards decide. Records are created by the database.
grant select on public.agency_verifications to authenticated;
grant update (status, notes) on public.agency_verifications to authenticated;
grant select, insert on public.agency_verification_items to authenticated;
grant update (value, document_path, checked_at) on public.agency_verification_items to authenticated;

-- ============================================================================ agency guard
-- `agency_contact_rule_names`'s guard_agencies (0002's rules, 0003's logo rule, 08a's contact rule)
-- plus two: verified_at changes only inside the status trigger (depth 2: this guard fires from the
-- trigger's own update) and is null on insert; Enable is refused while the status is Suspended.
-- WARNING: the depth rule trusts every trigger that updates agencies. Today only
-- private.sync_agency_verification does; a new trigger that writes agencies must never copy a
-- caller's value into verified_at (security review 08b).
create or replace function private.guard_agencies()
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

  if new.logo_path is not null
    and (tg_op = 'INSERT' or new.logo_path is distinct from old.logo_path)
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'media' and o.name = new.logo_path
        and o.metadata ->> 'mimetype' in ('image/jpeg', 'image/png', 'image/webp')
        and (o.metadata ->> 'size')::bigint between 1 and 1048576
    ) then
    raise exception using message = 'upload_missing', detail = 'The logo file is missing or has the wrong type or size.';
  end if;

  -- Only a changed value is checked, so text saved before the rule never blocks a disable.
  if ((tg_op = 'INSERT' or new.about is distinct from old.about) and private.contact_in_text(new.about))
    or ((tg_op = 'INSERT' or new.tagline is distinct from old.tagline) and private.contact_in_text(new.tagline))
    or ((tg_op = 'INSERT' or new.office_area is distinct from old.office_area) and private.contact_in_text(new.office_area))
    or ((tg_op = 'INSERT' or new.name is distinct from old.name) and private.contact_in_text(new.name))
    or ((tg_op = 'INSERT' or new.name_ar is distinct from old.name_ar) and private.contact_in_text(new.name_ar)) then
    raise exception using message = 'contact_in_text', detail = 'Public agency text cannot hold an email address, a web address, or a phone number.';
  end if;

  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
    new.created_by := auth.uid();
    new.verified_at := null;
    return new;
  end if;

  if new.id is distinct from old.id or new.slug is distinct from old.slug
    or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by then
    raise exception using message = 'immutable_column', detail = 'An agency''s slug never changes.';
  end if;

  if new.verified_at is distinct from old.verified_at and pg_trigger_depth() < 2 then
    raise exception using message = 'forbidden_column', detail = 'Only the verification status sets the Verified mark.';
  end if;

  if old.disabled_at is not null and new.disabled_at is not null
    and new.disabled_at is distinct from old.disabled_at then
    raise exception using message = 'already_disabled', detail = 'This agency is already disabled.';
  end if;

  if old.disabled_at is not null and new.disabled_at is null and exists (
    select 1 from public.agency_verifications v where v.agency_id = new.id and v.status = 'suspended'
  ) then
    raise exception using message = 'verification_suspended', detail = 'Change the verification status before enabling this agency.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- ============================================================================ verification guards
-- Records: only admins (or the system) write; the agency is fixed; updated_at and updated_by move
-- only when the status or notes actually change, so a re save of the same values leaves no trace.
create function private.guard_agency_verifications()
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

-- Items: the agency and requirement are fixed; a document must be stored in the private bucket, in
-- the agency's folder (the check constraint pins the name), with a type that matches its extension
-- and at most 10 MiB. The mark: a non null checked_at sets it (the guard writes the time and the
-- admin), a kept mark keeps its original time, and a changed value or document clears it, so a mark
-- always refers to what the item holds now (AC-15).
create function private.guard_agency_verification_items()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.caller_kind() = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change verification items.';
  end if;

  if tg_op = 'UPDATE' and (
    new.id is distinct from old.id or new.agency_id is distinct from old.agency_id
    or new.requirement is distinct from old.requirement or new.created_at is distinct from old.created_at
  ) then
    raise exception using message = 'immutable_column', detail = 'An item''s agency and requirement never change.';
  end if;

  if new.document_path is not null
    and (tg_op = 'INSERT' or new.document_path is distinct from old.document_path)
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'verification' and o.name = new.document_path
        and o.metadata ->> 'mimetype' = case substring(new.document_path from '\.([a-z]+)$')
          when 'pdf' then 'application/pdf'
          when 'jpg' then 'image/jpeg'
          when 'png' then 'image/png'
          when 'webp' then 'image/webp'
        end
        and (o.metadata ->> 'size')::bigint between 1 and 10485760
    ) then
    raise exception using message = 'upload_missing', detail = 'The document is missing or has the wrong type or size.';
  end if;

  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
    if new.checked_at is null then
      new.checked_by := null;
    else
      new.checked_at := now();
      new.checked_by := auth.uid();
    end if;
    return new;
  end if;

  if new.value is distinct from old.value or new.document_path is distinct from old.document_path
    or new.checked_at is null then
    new.checked_at := null;
    new.checked_by := null;
  elsif old.checked_at is null then
    new.checked_at := now();
    new.checked_by := auth.uid();
  else
    new.checked_at := old.checked_at;
    new.checked_by := old.checked_by;
  end if;

  if new.value is distinct from old.value or new.document_path is distinct from old.document_path
    or new.checked_at is distinct from old.checked_at then
    new.updated_at := now();
  else
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;

-- ============================================================================ audit (AC-16)
-- private.audit_row_change() records the values of the columns it audits, and notes, item values,
-- and document paths must never reach the log. This writer keeps the same actor rules and records
-- only what AC-16 names:
--   agency_verifications       insert → .created {status}; a status change → .<status> {status};
--                              a notes only change → .updated with no values; no change → nothing.
--   agency_verification_items  a change of value, document, or mark → agency_verification_item.updated
--                              with {checked} only (old empty on insert); no change → nothing.
create function private.audit_agency_verification()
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

-- ============================================================================ status trigger
-- AC-18, AC-19: after a record is created or its status changes. Into Approved sets verified_at, out
-- of Approved clears it, and into Suspended disables the agency unless it is already disabled (the
-- reason is fixed text). One update, so the agency guard sees it at trigger depth 2, and the
-- agency.disabled audit entry names the admin who saved the status (the session is unchanged).
create function private.sync_agency_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return null;
  end if;
  if new.status <> 'approved' and new.status <> 'suspended'
    and (tg_op = 'INSERT' or old.status <> 'approved') then
    return null;
  end if;

  update public.agencies a set
    verified_at = case when new.status = 'approved' then coalesce(a.verified_at, now()) end,
    disabled_at = case when new.status = 'suspended' and a.disabled_at is null then now() else a.disabled_at end,
    disabled_reason = case
      when new.status = 'suspended' and a.disabled_at is null then 'Verification suspended'
      else a.disabled_reason
    end
  where a.id = new.agency_id;
  return null;
end;
$$;

-- Every agency has a record (AC-15): new agencies get a Pending one here, existing ones below.
create function private.create_agency_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.agency_verifications (agency_id) values (new.id);
  return null;
end;
$$;

-- ============================================================================ triggers
create trigger agency_verifications_guard
  before insert or update on public.agency_verifications
  for each row execute function private.guard_agency_verifications();
-- After triggers run in name order: the status entry is written before the agency.disabled entry.
create trigger agency_verifications_audit
  after insert or update on public.agency_verifications
  for each row execute function private.audit_agency_verification();
create trigger agency_verifications_sync
  after insert or update of status on public.agency_verifications
  for each row execute function private.sync_agency_verification();

create trigger agency_verification_items_guard
  before insert or update on public.agency_verification_items
  for each row execute function private.guard_agency_verification_items();
create trigger agency_verification_items_audit
  after insert or update on public.agency_verification_items
  for each row execute function private.audit_agency_verification();

create trigger agencies_create_verification
  after insert on public.agencies
  for each row execute function private.create_agency_verification();

-- ============================================================================ policies
-- Admins only (AC-20). No delete policy and no delete grant: records and items are never deleted.
create policy agency_verifications_select_admin on public.agency_verifications
  for select to authenticated
  using ((select private.is_admin()));
create policy agency_verifications_update_admin on public.agency_verifications
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy agency_verification_items_select_admin on public.agency_verification_items
  for select to authenticated
  using ((select private.is_admin()));
create policy agency_verification_items_insert_admin on public.agency_verification_items
  for insert to authenticated
  with check ((select private.is_admin()));
create policy agency_verification_items_update_admin on public.agency_verification_items
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ============================================================================ storage (AC-17)
-- Private bucket: no public URL; admins upload server generated names into an agency folder, read
-- (to sign a 60 second link), and delete. No update policy: a file is never replaced in place, since
-- the item guard checks type and size only when a path is saved.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('verification', 'verification', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy verification_admin_select on storage.objects
  for select to authenticated
  using (bucket_id = 'verification' and (select private.is_admin()));
create policy verification_admin_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'verification'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$'
    and (select private.is_admin())
  );
-- A file an item still points at cannot be deleted: deleting and re uploading under the same name
-- would swap a checked document without the guard or the audit log seeing it (security review 08b).
-- The actions clear or replace the path first, then delete the old file.
create policy verification_admin_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'verification'
    and (select private.is_admin())
    and not exists (select 1 from public.agency_verification_items i where i.document_path = name)
  );

-- The audit log now has a second writer.
comment on table public.audit_log is
  'Append only record of consequential changes (rule 7). Written only by private.audit_row_change() and private.audit_agency_verification() (no values for verification notes or items).';

-- ============================================================================ function privileges
-- PUBLIC gets execute on every new function by a global default: revoke it from each new one.
revoke all on function
  private.guard_agency_verifications(),
  private.guard_agency_verification_items(),
  private.audit_agency_verification(),
  private.sync_agency_verification(),
  private.create_agency_verification()
  from public, anon, authenticated, service_role;

-- ============================================================================ seed records
-- A Pending record for every existing agency, after the triggers: each is audited as created by
-- `system`.
insert into public.agency_verifications (agency_id)
select a.id from public.agencies a
where not exists (select 1 from public.agency_verifications v where v.agency_id = a.id);
