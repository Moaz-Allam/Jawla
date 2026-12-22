-- Spec 0027 (owner 2026-12-12): the public media files move from the Supabase Storage bucket `media`
-- to Cloudflare R2 (bucket `leal-media`, the same keys, so no path in any table changes). R2 cannot
-- run the checks that the storage policies and the guards ran on storage.objects, so the database
-- now keeps its own record of every media file:
--
--   private.media_objects       one row per file: key, type, exact size. A row is RESERVED with
--                               api.reserve_media_upload in the caller's own session (the checks
--                               the storage insert policies made: folder, name, type and size per
--                               kind of file, at most 4 unused files per agency login), then
--                               CONFIRMED with api.confirm_media_upload, service role only, once
--                               the server has seen the file in R2 with that type and size. The app
--                               signs each upload for that exact type and size, so R2 refuses any
--                               other.
--   the guards and counts       read confirmed rows here instead of storage.objects (same checks).
--   api.release_media_files  removes rows the caller may delete (the storage delete policies:
--                               an agency its own folders; nobody a file still in use) and returns
--                               their keys; the server then deletes those objects from R2.
--   api.release_stale_media_uploads   unused files reserved more than 30 minutes ago: an agency
--                               login's own folders, an admin's any folder.
--   api.release_media_folder service role only: the folder of a trip that no longer exists.
--
-- Security review (2026-12-12): no release removes a row reserved less than 30 minutes ago
-- (private.media_release_hold). The upload URL signed for it lives 5 minutes, so a row could
-- otherwise go while its URL still works, and the file put after that would be in R2 with no record
-- and outside every count. A row held back keeps counting toward the 4 unused uploads and goes with
-- the next sweep. The guards lock the row they check and the releases lock before they re-check, so
-- a file cannot be released while a registration that uses it commits.
--
-- The media storage policies are dropped: nothing uploads to the Supabase bucket any more. Its files
-- stay for a week as a rollback (owner step in spec 0027). The verification bucket is unchanged.
--
-- Rebased on main 2026-12-22 (renamed from 20261212110000 so it runs after every migration already
-- live): the media guards are the live bodies with only their storage lookups moved here, so they
-- keep private.media_limit (migration media_limits) and the destination photo credit rule (migration
-- destination_image_credit, spec 0026).

-- ============================================================================ the record
create table private.media_objects (
  name text primary key,
  content_type text not null,
  byte_size bigint not null,
  reserved_by uuid references auth.users (id) on delete set null,
  reserved_at timestamptz not null default now(),
  confirmed_at timestamptz,
  constraint media_objects_name check (
    name ~ '^(trips|agencies|destinations)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
    or name ~ '^site/hero-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
  ),
  constraint media_objects_type check (content_type in ('image/jpeg', 'image/png', 'image/webp', 'video/mp4')),
  constraint media_objects_size check (byte_size between 1 and 26214400)
);

comment on table private.media_objects is
  'Spec 0027: every public media file in R2 (reserved, then confirmed by the server). Guards check confirmed rows.';

create index media_objects_reserved_by_idx on private.media_objects (reserved_by);
create index media_objects_unconfirmed_idx on private.media_objects (reserved_at) where confirmed_at is null;

alter table private.media_objects enable row level security;
revoke all on private.media_objects from public, anon, authenticated, service_role;

-- The files already in the bucket (copied to R2 with the same keys on 2026-12-12) are confirmed.
-- Only objects that pass the table's checks: anything else (a folder placeholder, an unknown type)
-- is left out with a warning rather than stopping the migration.
insert into private.media_objects (name, content_type, byte_size, reserved_by, reserved_at, confirmed_at)
select o.name, o.metadata ->> 'mimetype',
  case when (o.metadata ->> 'size') ~ '^[0-9]{1,12}$' then (o.metadata ->> 'size')::bigint end,
  (select u.id from auth.users u where u.id = o.owner), o.created_at, o.created_at
from storage.objects o
where o.bucket_id = 'media'
  and (
    o.name ~ '^(trips|agencies|destinations)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
    or o.name ~ '^site/hero-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
  )
  and o.metadata ->> 'mimetype' in ('image/jpeg', 'image/png', 'image/webp', 'video/mp4')
  and case when (o.metadata ->> 'size') ~ '^[0-9]{1,12}$' then (o.metadata ->> 'size')::bigint end
    between 1 and 26214400;

do $$
declare
  v_skipped integer;
begin
  select count(*) into v_skipped
  from storage.objects o
  where o.bucket_id = 'media'
    and not exists (select 1 from private.media_objects m where m.name = o.name);
  if v_skipped > 0 then
    raise warning 'media_on_r2: % object(s) in the media bucket were not recorded (wrong name, type, or size).', v_skipped;
  end if;
end;
$$;

-- ============================================================================ rules per file
-- The type and the largest size each kind of file may have, from its key. Null for any other key.
create function private.media_file_rule(p_name text, out content_types text[], out max_bytes bigint)
language sql
immutable
set search_path = ''
as $$
  select
    case
      when p_name ~ '/logo-[^/]+\.jpg$' then array['image/jpeg']
      when p_name ~ '/logo-[^/]+\.png$' then array['image/png']
      when p_name ~ '/logo-[^/]+\.webp$' then array['image/webp']
      when p_name ~ '\.jpg$' then array['image/jpeg']
      when p_name ~ '\.mp4$' then array['video/mp4']
    end,
    case
      when p_name ~ '/logo-[^/]+\.(jpg|png|webp)$' then 1048576::bigint
      when p_name ~ '-poster\.jpg$' then 1048576::bigint
      when p_name ~ '\.jpg$' then 5242880::bigint
      when p_name ~ '\.mp4$' then 26214400::bigint
    end
$$;

-- Used by a media row, a logo, a destination, or the hero image: never deleted.
create function private.media_file_in_use(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.trip_file_in_use(p_name)
    or private.agency_file_in_use(p_name)
    or exists (select 1 from public.destinations d where d.image_path = p_name)
    or exists (select 1 from public.site_settings s where s.hero_image_path = p_name)
$$;

-- How long a reserved row is kept before any release may remove it: longer than the 5 minutes an
-- upload URL lives (UPLOAD_URL_SECONDS in src/lib/storage/r2.ts) plus a slow upload of the largest
-- file, so no row goes while an upload signed for it can still land.
create function private.media_release_hold()
returns interval
language sql
immutable
set search_path = ''
as $$
  select interval '30 minutes'
$$;

revoke all on function private.media_file_rule(text), private.media_file_in_use(text),
  private.media_release_hold()
  from public, anon, authenticated, service_role;

-- ============================================================================ counts (same rules)
create or replace function private.agency_unused_file_count(p_agency_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from private.media_objects o
  where o.name like ('agencies/' || p_agency_id::text || '/%')
    and not private.agency_file_in_use(o.name)
$$;

create or replace function private.my_unused_trip_file_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  -- The agency's own trips' folders, and the folders of deleted trips this login reserved in (a
  -- release keeps those rows for the hold, so they count until the sweep takes them).
  select count(*)::integer
  from private.media_objects o
  left join public.trips t on t.id::text = split_part(o.name, '/', 2)
  where o.name like 'trips/%'
    and not private.trip_file_in_use(o.name)
    and (
      t.agency_id = (select private.my_agency_id())
      or (t.id is null and o.reserved_by = (select auth.uid()))
    )
$$;

-- ============================================================================ reserve (caller's session)
create function api.reserve_media_upload(p_name text, p_content_type text, p_byte_size bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rule record;
  v_agency uuid;
  v_folder text;
begin
  if (select auth.uid()) is null then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Sign in to upload.';
  end if;

  select r.content_types, r.max_bytes into v_rule from private.media_file_rule(p_name) r;
  if v_rule.content_types is null or p_content_type is null
    or not (p_content_type = any (v_rule.content_types))
    or p_byte_size is null or p_byte_size < 1 or p_byte_size > v_rule.max_bytes then
    raise exception using message = 'upload_refused', detail = 'The file has the wrong name, type, or size.';
  end if;

  if (select private.is_admin()) then
    -- media_admin_insert: any trip, agency, or destination folder, or a hero image.
    if not (
      p_name ~ '^(trips|agencies|destinations)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
      or p_name ~ '^site/hero-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
    ) then
      raise exception using message = 'forbidden', errcode = '42501', detail = 'Not a media folder.';
    end if;
  else
    v_agency := (select private.my_agency_id());
    if v_agency is null then
      raise exception using message = 'forbidden', errcode = '42501', detail = 'Only staff upload media.';
    end if;
    -- One reservation at a time per agency, so two at once cannot both pass the count below.
    perform pg_advisory_xact_lock(hashtextextended('media_upload:' || v_agency::text, 0));

    if p_name ~ '^agencies/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.jpg|\.mp4|-poster\.jpg)|logo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp))$' then
      -- media_agency_insert
      if split_part(p_name, '/', 2) <> v_agency::text then
        raise exception using message = 'forbidden', errcode = '42501', detail = 'An agency uploads only to its own folder.';
      end if;
      v_folder := 'agency';
    elsif p_name ~ '^trips/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.jpg|\.mp4|-poster\.jpg)$' then
      -- media_agency_trip_insert
      if not private.owns_trip_folder(p_name) then
        raise exception using message = 'forbidden', errcode = '42501', detail = 'An agency uploads only to its own trips.';
      end if;
      v_folder := 'trip';
    else
      raise exception using message = 'forbidden', errcode = '42501', detail = 'Not a folder this login uploads to.';
    end if;
  end if;

  -- Keys are never reused: a name in use (even if its file is gone) or an existing one (reserved or
  -- confirmed) is refused, never replaced, so other content can never take a name a guard checked.
  if private.media_file_in_use(p_name)
    or exists (select 1 from private.media_objects o where o.name = p_name) then
    raise exception using message = 'upload_refused', detail = 'This file name is taken.';
  end if;

  -- Spec 0014 security review: at most 4 unused files per agency login.
  if v_folder = 'agency' and private.agency_unused_file_count(v_agency) >= 4 then
    raise exception using message = 'upload_limit', detail = 'An agency login holds at most 4 unused uploads.';
  elsif v_folder = 'trip' and private.my_unused_trip_file_count() >= 4 then
    raise exception using message = 'upload_limit', detail = 'An agency login holds at most 4 unused trip uploads.';
  end if;

  insert into private.media_objects (name, content_type, byte_size, reserved_by)
  values (p_name, p_content_type, p_byte_size, (select auth.uid()))
  on conflict (name) do nothing;
  if not found then
    raise exception using message = 'upload_refused', detail = 'This file name is taken.';
  end if;
end;
$$;

revoke all on function api.reserve_media_upload(text, text, bigint) from public, anon, authenticated, service_role;
grant execute on function api.reserve_media_upload(text, text, bigint) to authenticated;

-- ============================================================================ confirm (server only)
create function api.confirm_media_upload(p_name text, p_content_type text, p_byte_size bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.media_objects o
  set confirmed_at = coalesce(o.confirmed_at, now())
  where o.name = p_name and o.content_type = p_content_type and o.byte_size = p_byte_size;
  if not found then
    raise exception using message = 'upload_missing', detail = 'No reserved upload has this name, type, and size.';
  end if;
end;
$$;

revoke all on function api.confirm_media_upload(text, text, bigint) from public, anon, authenticated, service_role;
grant execute on function api.confirm_media_upload(text, text, bigint) to service_role;

-- ============================================================================ release
-- Each release locks the rows it may remove, then re-checks "in use" in a new statement: a guard
-- registering one of them holds it for share until its insert commits, so the re-check sees that
-- row, and a guard that comes second finds the file gone. Rows reserved within the hold stay.
create function api.release_media_files(p_names text[])
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_any boolean := private.caller_kind() in ('admin', 'system');
  v_agency uuid := (select private.my_agency_id());
  v_names text[];
begin
  if not v_any and v_agency is null then
    return;
  end if;
  select coalesce(array_agg(l.name), '{}') into v_names
  from (
    select o.name
    from private.media_objects o
    where o.name = any (p_names)
      and o.reserved_at < now() - private.media_release_hold()
      and (
        v_any
        or (o.name like ('agencies/' || v_agency::text || '/%'))
        or (o.name like 'trips/%' and private.owns_trip_folder(o.name))
      )
    order by o.name
    for update
  ) l;
  return query
    delete from private.media_objects o
    where o.name = any (v_names)
      and not private.media_file_in_use(o.name)
    returning o.name;
end;
$$;

revoke all on function api.release_media_files(text[]) from public, anon, authenticated, service_role;
grant execute on function api.release_media_files(text[]) to authenticated;

-- Spec 0014 security review: an upload abandoned halfway must not keep its place for long. An agency
-- login sweeps its agency's folders, its trips' folders, and the folders of deleted trips it reserved
-- in; an admin sweeps every folder (destinations, the hero image, and their own uploads included).
create function api.release_stale_media_uploads()
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin boolean := (select private.is_admin());
  v_agency uuid := (select private.my_agency_id());
  v_names text[];
begin
  if not v_admin and v_agency is null then
    return;
  end if;
  select coalesce(array_agg(l.name), '{}') into v_names
  from (
    select o.name
    from private.media_objects o
    left join public.trips t on o.name like 'trips/%' and t.id::text = split_part(o.name, '/', 2)
    where o.reserved_at < now() - private.media_release_hold()
      and (
        v_admin
        or (o.name like ('agencies/' || v_agency::text || '/%'))
        or (o.name like 'trips/%' and t.agency_id = v_agency)
        or (o.name like 'trips/%' and t.id is null and o.reserved_by = (select auth.uid()))
      )
    order by o.name
    for update of o
  ) l;
  return query
    delete from private.media_objects o
    where o.name = any (v_names)
      and not private.media_file_in_use(o.name)
    returning o.name;
end;
$$;

revoke all on function api.release_stale_media_uploads() from public, anon, authenticated, service_role;
grant execute on function api.release_stale_media_uploads() to authenticated;

-- A deleted trip's folder (its media rows went with it). Service role: the caller's own delete
-- proved the trip was theirs, and an agency can no longer prove it once the row is gone. Rows
-- reserved within the hold stay: they count for the login that reserved them until a sweep.
create function api.release_media_folder(p_trip_id uuid)
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.trips t where t.id = p_trip_id) then
    return;
  end if;
  return query
    delete from private.media_objects o
    where o.name like ('trips/' || p_trip_id::text || '/%')
      and o.reserved_at < now() - private.media_release_hold()
    returning o.name;
end;
$$;

revoke all on function api.release_media_folder(uuid) from public, anon, authenticated, service_role;
grant execute on function api.release_media_folder(uuid) to service_role;

-- ============================================================================ guards
-- Unchanged but for where they look: a confirmed row of private.media_objects with the same type and
-- size limits that storage.objects had to show, locked for share so no release removes it before the
-- registration commits (security review 2026-12-12).

-- private.guard_trip_media(): 2 lookup(s) moved from storage.objects to private.media_objects.
CREATE OR REPLACE FUNCTION private.guard_trip_media()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  trip_status text;
  file_size bigint;
  v_trip uuid := case when tg_op = 'INSERT' then new.trip_id else old.trip_id end;
begin
  if private.caller_kind() = 'user' then
    if (tg_op = 'UPDATE' and new.trip_id is distinct from old.trip_id)
      or (exists (select 1 from public.trips t where t.id = v_trip) and not private.owns_trip(v_trip))
      or (tg_op = 'INSERT' and not private.owns_trip(v_trip)) then
      raise exception using message = 'forbidden', errcode = '42501', detail = 'An agency changes only its own trips'' media.';
    end if;
  end if;

  if tg_op = 'DELETE' then
    select t.status into trip_status from public.trips t where t.id = old.trip_id for update;
    -- No parent row: the trip itself is being deleted (a draft, cascading), so allow it.
    if found and trip_status = 'published' and old.kind = 'photo' and not exists (
      select 1 from public.trip_media m where m.trip_id = old.trip_id and m.kind = 'photo' and m.id <> old.id
    ) then
      raise exception using message = 'last_photo', detail = 'A published trip keeps at least one photo.';
    end if;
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
  perform 1 from public.trips t where t.id = new.trip_id for update;
  if not found then
    raise exception using message = 'not_found', detail = 'The trip does not exist.';
  end if;

  if (select count(*) from public.trip_media m where m.trip_id = new.trip_id and m.kind = new.kind)
    >= private.media_limit('trip', new.kind) then
    raise exception using message = 'media_limit', detail = format('A trip holds at most %s photos and %s videos.',
      private.media_limit('trip', 'photo'), private.media_limit('trip', 'video'));
  end if;

  if private.contact_in_text(new.caption) then
    raise exception using message = 'contact_in_text', detail = 'A caption cannot hold an email address, a web address, or a phone number.';
  end if;

  select o.byte_size into file_size
  from private.media_objects o
  where o.confirmed_at is not null and o.name = new.storage_path
    and o.content_type = case new.kind when 'photo' then 'image/jpeg' else 'video/mp4' end
    and o.byte_size between 1
      and case new.kind when 'photo' then 5242880 else 26214400 end
  for share;
  if file_size is null then
    raise exception using message = 'upload_missing', detail = 'The file is missing or has the wrong type or size.';
  end if;

  -- A video without a poster path fails the trip_media_paths check right after this trigger.
  if new.kind = 'video' and new.poster_path is not null and not exists (
    select 1 from private.media_objects o
    where o.confirmed_at is not null and o.name = new.poster_path
      and o.content_type = 'image/jpeg'
      and o.byte_size between 1 and 1048576
    for share
  ) then
    raise exception using message = 'upload_missing', detail = 'The video poster is missing or has the wrong type or size.';
  end if;

  new.position := coalesce(
    (select max(m.position) + 1 from public.trip_media m where m.trip_id = new.trip_id), 0
  );
  new.byte_size := file_size;
  new.created_at := now();
  new.created_by := auth.uid();
  return new;
end;
$function$;

-- private.guard_destinations(): 1 lookup(s) moved from storage.objects to private.media_objects.
CREATE OR REPLACE FUNCTION private.guard_destinations()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.caller_kind() = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change destinations.';
  end if;

  if tg_op = 'DELETE' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Destinations are never deleted.';
  end if;

  if new.image_path is not null
    and (tg_op = 'INSERT' or new.image_path is distinct from old.image_path)
    and not exists (
      select 1 from private.media_objects o
      where o.confirmed_at is not null and o.name = new.image_path
        and o.content_type = 'image/jpeg'
        and o.byte_size between 1 and 5242880
      for share
    ) then
    raise exception using message = 'upload_missing', detail = 'The image file is missing or has the wrong type or size.';
  end if;

  -- Spec 0026: no image, no credit; a new image drops the old credit unless this write sets one.
  if new.image_path is null then
    new.image_credit := null;
    new.image_credit_url := null;
  elsif tg_op = 'UPDATE' and new.image_path is distinct from old.image_path
    and new.image_credit is not distinct from old.image_credit
    and new.image_credit_url is not distinct from old.image_credit_url then
    new.image_credit := null;
    new.image_credit_url := null;
  end if;

  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
    new.created_by := auth.uid();
    return new;
  end if;

  if new.id is distinct from old.id or new.slug is distinct from old.slug
    or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by then
    raise exception using message = 'immutable_column', detail = 'A destination''s slug never changes.';
  end if;

  new.updated_at := now();
  return new;
end;
$function$;

-- private.guard_site_settings(): 1 lookup(s) moved from storage.objects to private.media_objects.
CREATE OR REPLACE FUNCTION private.guard_site_settings()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.caller_kind() = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change the site settings.';
  end if;

  if tg_op <> 'UPDATE' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'The one site settings row is never added or removed.';
  end if;

  if new.hero_image_path is not null
    and new.hero_image_path is distinct from old.hero_image_path
    and not exists (
      select 1 from private.media_objects o
      where o.confirmed_at is not null and o.name = new.hero_image_path
        and o.content_type = 'image/jpeg'
        and o.byte_size between 1 and 5242880
      for share
    ) then
    raise exception using message = 'upload_missing', detail = 'The hero image file is missing or has the wrong type or size.';
  end if;

  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$function$;

-- private.guard_agency_media(): 2 lookup(s) moved from storage.objects to private.media_objects.
CREATE OR REPLACE FUNCTION private.guard_agency_media()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    >= private.media_limit('agency', new.kind) then
    raise exception using message = 'media_limit', detail = format('An agency holds at most %s photos and %s videos.',
      private.media_limit('agency', 'photo'), private.media_limit('agency', 'video'));
  end if;

  if private.contact_in_text(new.caption) then
    raise exception using message = 'contact_in_text', detail = 'A caption cannot hold an email address, a web address, or a phone number.';
  end if;

  select o.byte_size into file_size
  from private.media_objects o
  where o.confirmed_at is not null and o.name = new.storage_path
    and o.content_type = case new.kind when 'photo' then 'image/jpeg' else 'video/mp4' end
    and o.byte_size between 1
      and case new.kind when 'photo' then 5242880 else 26214400 end
  for share;
  if file_size is null then
    raise exception using message = 'upload_missing', detail = 'The file is missing or has the wrong type or size.';
  end if;

  -- A video without a poster path fails the agency_media_paths check right after this trigger.
  if new.kind = 'video' and new.poster_path is not null and not exists (
    select 1 from private.media_objects o
    where o.confirmed_at is not null and o.name = new.poster_path
      and o.content_type = 'image/jpeg'
      and o.byte_size between 1 and 1048576
    for share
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
$function$;

-- private.guard_agencies(): 1 lookup(s) moved from storage.objects to private.media_objects.
CREATE OR REPLACE FUNCTION private.guard_agencies()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  caller text := private.caller_kind();
begin
  if caller = 'user' then
    if tg_op <> 'UPDATE' or old.id is distinct from private.my_agency_id()
      or (to_jsonb(new) - array['logo_path', 'name', 'name_ar', 'about', 'tagline', 'office_area', 'founded_year', 'updated_at'])
        is distinct from (to_jsonb(old) - array['logo_path', 'name', 'name_ar', 'about', 'tagline', 'office_area', 'founded_year', 'updated_at']) then
      raise exception using message = 'forbidden', errcode = '42501', detail = 'An agency changes only its own public profile.';
    end if;
    if new.logo_path is distinct from old.logo_path and new.logo_path is not null and new.logo_path !~ (
      '^agencies/' || old.id::text || '/logo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    ) then
      raise exception using message = 'upload_missing', detail = 'The logo must be a file uploaded to the agency''s own folder.';
    end if;
  end if;

  if new.logo_path is not null
    and (tg_op = 'INSERT' or new.logo_path is distinct from old.logo_path)
    and not exists (
      select 1 from private.media_objects o
      where o.confirmed_at is not null and o.name = new.logo_path
        and o.content_type in ('image/jpeg', 'image/png', 'image/webp')
        and o.byte_size between 1 and 1048576
      for share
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
$function$;


-- ============================================================================ storage policies
-- Nothing reads, uploads to, or deletes from the Supabase `media` bucket any more. The bucket and its
-- files stay until the owner removes them (spec 0027), so a rollback can serve them again.
drop policy media_admin_select on storage.objects;
drop policy media_admin_insert on storage.objects;
drop policy media_admin_delete on storage.objects;
drop policy media_agency_select on storage.objects;
drop policy media_agency_insert on storage.objects;
drop policy media_agency_delete on storage.objects;
drop policy media_agency_trip_select on storage.objects;
drop policy media_agency_trip_insert on storage.objects;
drop policy media_agency_trip_delete on storage.objects;
