-- Spec 0014: agencies manage their own logo, photos, and videos from the agency portal (owner
-- 2026-12-05: "live at once"; admins keep every power they had). Until now only admins wrote agency
-- media (spec 0006 slice 08a) and the agency profile was read only (spec 0007 AC-10).
--
-- What an agency user gains, always limited to its own agency (private.my_agency_id(), which is null
-- for a disabled agency, so a disabled agency gains nothing):
--   storage.objects  upload new files into agencies/<own id>/ under the exact names the app prepares;
--                    read and delete files there that no media row or logo uses
--   agency_media     select, insert, delete its own rows; update position and caption (the existing
--                    column grant); the media guard keeps every check (limits, file type and size,
--                    contact rule on captions, immutable columns) and the audit trigger logs each add
--                    and delete with the agency user as the actor
--   agencies         update its own row's logo_path only (the guard refuses any other change); the
--                    existing audit trigger logs the change
-- Nothing else changes: anon reads, admin powers, and other agencies' rows stay as they were.

-- ============================================================================ helpers
-- True when an agency media row or an agency's logo uses this storage path. Security definer so the
-- storage delete policy sees every reference, not only the rows the caller can read.
create function private.agency_file_in_use(path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.agency_media m where m.storage_path = path or m.poster_path = path
  ) or exists (
    select 1 from public.agencies a where a.logo_path = path
  )
$$;

comment on function private.agency_file_in_use(text) is
  'Spec 0014: an agency file still used by a media row (file or poster) or a logo.';

-- ============================================================================ agency guard
-- Spec 0006/0008b rules unchanged, plus: an agency user may change only its own row's logo_path, to
-- null or to a logo name in its own folder (the name the app prepares). Every other column, and every
-- insert, stays admin only.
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
    if tg_op <> 'UPDATE' or old.id is distinct from private.my_agency_id()
      or (to_jsonb(new) - array['logo_path', 'updated_at']) is distinct from (to_jsonb(old) - array['logo_path', 'updated_at']) then
      raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change agencies; an agency changes only its own logo.';
    end if;
    if new.logo_path is not null and new.logo_path !~ (
      '^agencies/' || old.id::text || '/logo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    ) then
      raise exception using message = 'upload_missing', detail = 'The logo must be a file uploaded to the agency''s own folder.';
    end if;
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

-- ============================================================================ media guard
-- Spec 0006 rules unchanged; an agency user now passes for rows of its own agency only.
create or replace function private.guard_agency_media()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  file_size bigint;
begin
  if private.caller_kind() = 'user' then
    if (tg_op = 'INSERT' and new.agency_id is distinct from private.my_agency_id())
      or (tg_op <> 'INSERT' and old.agency_id is distinct from private.my_agency_id())
      or (tg_op = 'UPDATE' and new.agency_id is distinct from old.agency_id) then
      raise exception using message = 'forbidden', errcode = '42501', detail = 'An agency changes only its own media.';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - array['position', 'caption']) is distinct from (to_jsonb(old) - array['position', 'caption']) then
      raise exception using message = 'immutable_column', detail = 'Only position and caption change after upload.';
    end if;
    if new.caption is distinct from old.caption and private.contact_in_text(new.caption) then
      raise exception using message = 'contact_in_text', detail = 'A caption cannot hold an email address, a web address, or a phone number.';
    end if;
    return new;
  end if;

  -- INSERT
  perform 1 from public.agencies a where a.id = new.agency_id for update;
  if not found then
    raise exception using message = 'not_found', detail = 'The agency does not exist.';
  end if;

  if (select count(*) from public.agency_media m where m.agency_id = new.agency_id and m.kind = new.kind)
    >= (case new.kind when 'photo' then 12 else 2 end) then
    raise exception using message = 'media_limit', detail = 'An agency holds at most 12 photos and 2 videos.';
  end if;

  if private.contact_in_text(new.caption) then
    raise exception using message = 'contact_in_text', detail = 'A caption cannot hold an email address, a web address, or a phone number.';
  end if;

  select (o.metadata ->> 'size')::bigint into file_size
  from storage.objects o
  where o.bucket_id = 'media' and o.name = new.storage_path
    and o.metadata ->> 'mimetype' = case new.kind when 'photo' then 'image/jpeg' else 'video/mp4' end
    and (o.metadata ->> 'size')::bigint between 1
      and case new.kind when 'photo' then 5242880 else 26214400 end;
  if file_size is null then
    raise exception using message = 'upload_missing', detail = 'The file is missing or has the wrong type or size.';
  end if;

  -- A video without a poster path fails the agency_media_paths check right after this trigger.
  if new.kind = 'video' and new.poster_path is not null and not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'media' and o.name = new.poster_path
      and o.metadata ->> 'mimetype' = 'image/jpeg'
      and (o.metadata ->> 'size')::bigint between 1 and 1048576
  ) then
    raise exception using message = 'upload_missing', detail = 'The video poster is missing or has the wrong type or size.';
  end if;

  new.position := coalesce(
    (select max(m.position) + 1 from public.agency_media m where m.agency_id = new.agency_id), 0
  );
  new.byte_size := file_size;
  new.created_at := now();
  new.created_by := auth.uid();
  return new;
end;
$$;

-- ============================================================================ policies
create policy agencies_update_own_logo on public.agencies
  for update to authenticated
  using (id = (select private.my_agency_id()))
  with check (id = (select private.my_agency_id()));

create policy agency_media_select_own on public.agency_media
  for select to authenticated
  using (agency_id = (select private.my_agency_id()));
create policy agency_media_insert_own on public.agency_media
  for insert to authenticated
  with check (agency_id = (select private.my_agency_id()));
create policy agency_media_update_own on public.agency_media
  for update to authenticated
  using (agency_id = (select private.my_agency_id()))
  with check (agency_id = (select private.my_agency_id()));
create policy agency_media_delete_own on public.agency_media
  for delete to authenticated
  using (agency_id = (select private.my_agency_id()));

-- Storage: new files only (no update policy, so a stored file is never replaced and the guards'
-- type and size checks hold), under the three names the app prepares, in the agency's own folder.
create policy media_agency_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'media'
    and name ~ '^agencies/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.jpg|\.mp4|-poster\.jpg)|logo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp))$'
    and split_part(name, '/', 2) = (select private.my_agency_id())::text
  );
create policy media_agency_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'media'
    and name like 'agencies/%'
    and split_part(name, '/', 2) = (select private.my_agency_id())::text
  );
-- A file still in use (a media row or a logo) cannot be deleted by the agency: the app deletes the
-- row or replaces the logo first, then removes the file.
create policy media_agency_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'media'
    and name like 'agencies/%'
    and split_part(name, '/', 2) = (select private.my_agency_id())::text
    and not private.agency_file_in_use(name)
  );

-- ============================================================================ function privileges
-- PUBLIC gets execute on every new function by a global default: revoke it, then grant only what the
-- storage policy needs (it runs as the caller).
revoke all on function private.agency_file_in_use(text) from public, anon, authenticated, service_role;
grant execute on function private.agency_file_in_use(text) to authenticated;
