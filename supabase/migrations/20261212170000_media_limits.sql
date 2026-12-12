-- Media limits (owner 2026-12-12): an agency holds at most 25 photos and 5 videos (was 12 and 2), a
-- trip at most 15 photos and 3 videos (was 12 and 2), whichever storage holds the files (Supabase
-- Storage or Cloudflare R2): the limit is on the media rows, not the bucket.
--
-- One place for the numbers: `private.media_limit(owner, kind)`. Both guards call it instead of
-- holding literals, and pgTAP 178 fails if a guard holds its own numbers again, so a later migration
-- that replaces a guard (R2's `media_on_r2` does) must call it too. Merge order: this migration
-- first; R2's migration (now `20261212110000_media_on_r2`, which sorts earlier) must then be renamed
-- to a timestamp after this one, so its guards replace these and not the other way round. The app has the same numbers in
-- `src/config/platform.ts` (unit test `src/lib/media/limits.test.ts`).
--
-- Both guards are replaced whole, unchanged except for the limit check and its detail text; the
-- latest bodies come from migrations `agency_self_media` (guard_agency_media) and
-- `agency_self_service` (guard_trip_media). Raising a limit leaves every existing row valid.

-- ============================================================================ the numbers
create function private.media_limit(p_owner text, p_kind text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_owner
    when 'agency' then case p_kind when 'photo' then 25 when 'video' then 5 end
    when 'trip' then case p_kind when 'photo' then 15 when 'video' then 3 end
  end
$$;

revoke all on function private.media_limit(text, text) from public, anon, authenticated, service_role;

-- ============================================================================ agency media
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
    >= private.media_limit('agency', new.kind) then
    raise exception using message = 'media_limit', detail = format('An agency holds at most %s photos and %s videos.',
      private.media_limit('agency', 'photo'), private.media_limit('agency', 'video'));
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

-- ============================================================================ trip media
create or replace function private.guard_trip_media()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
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

  select (o.metadata ->> 'size')::bigint into file_size
  from storage.objects o
  where o.bucket_id = 'media' and o.name = new.storage_path
    and o.metadata ->> 'mimetype' = case new.kind when 'photo' then 'image/jpeg' else 'video/mp4' end
    and (o.metadata ->> 'size')::bigint between 1
      and case new.kind when 'photo' then 5242880 else 26214400 end;
  if file_size is null then
    raise exception using message = 'upload_missing', detail = 'The file is missing or has the wrong type or size.';
  end if;

  -- A video without a poster path fails the trip_media_paths check right after this trigger.
  if new.kind = 'video' and new.poster_path is not null and not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'media' and o.name = new.poster_path
      and o.metadata ->> 'mimetype' = 'image/jpeg'
      and (o.metadata ->> 'size')::bigint between 1 and 1048576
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
$$;
