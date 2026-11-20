-- Spec 0006 slice 08b amendment (owner, 2026-11-20): Approved needs every requirement checked, so
-- the public "Verified Provider" mark always means every check was done (rule 2; both 08b reviews
-- flagged that a confirmation tick alone could put it up). Two rules, both enforced here:
--   1. moving a record into Approved is refused unless each listed requirement has a checked item
--      (`unchecked_items`);
--   2. while a record is Approved, no item's mark can be cleared: not by unticking, a new value, or a
--      replaced or removed document (`verification_approved`). Move the status first.
-- The requirement list therefore lives in the database too (`private.verification_requirements`)
-- and must equal `platform.verificationRequirements` (pgTAP 090 and a unit test pin both to the same
-- literal); changing it is now a migration. A migration that ADDS a requirement must also demote
-- every Approved record to Under review, as the last statement here does: rule 1 checks only a move
-- into Approved, so records approved before the new requirement would keep the mark without it.
--
-- Race: every item write locks its record row first, and a status change holds that row while its
-- guard counts the marks, so an approval and an untick can never both succeed.

-- ============================================================================ requirement list
create function private.verification_requirements()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'tourism_license',
    'commercial_registration',
    'company_identity',
    'office_contact',
    'authorized_representative'
  ]
$$;

comment on function private.verification_requirements() is
  'Spec 0006 AC-15 (amended 2026-11-20): the requirements Approved needs checked. Must equal platform.verificationRequirements.';

-- ============================================================================ record guard
-- `agency_verification`'s guard plus rule 1.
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

  -- Records are created Pending (by the agency insert trigger). Forcing it also keeps an insert out
  -- of the race below: the item guard can only lock a record that already exists (security review).
  if tg_op = 'INSERT' then
    new.status := 'pending';
  end if;

  if new.status = 'approved' and tg_op = 'UPDATE' and old.status is distinct from 'approved'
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

-- ============================================================================ item guard
-- `agency_verification`'s guard plus the record lock and rule 2.
create or replace function private.guard_agency_verification_items()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  record_status text;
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

  -- Serializes with status changes (see the header).
  select v.status into record_status
  from public.agency_verifications v
  where v.agency_id = new.agency_id
  for update;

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

  if record_status = 'approved' and old.checked_at is not null and new.checked_at is null then
    raise exception using message = 'verification_approved', detail = 'Change the status from Approved before changing a checked item.';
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

revoke all on function private.verification_requirements() from public, anon, authenticated, service_role;

-- ============================================================================ existing records
-- An agency approved before this rule without every check moves to Under review (audited as
-- `system`; the status trigger removes its mark). Pilot data is test data (pre G3).
update public.agency_verifications v
set status = 'under_review'
where v.status = 'approved'
  and exists (
    select 1 from unnest(private.verification_requirements()) as r(requirement)
    where not exists (
      select 1 from public.agency_verification_items i
      where i.agency_id = v.agency_id and i.requirement = r.requirement and i.checked_at is not null
    )
  );
