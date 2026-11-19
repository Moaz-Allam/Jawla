-- Position 08a (spec 0006 slice 08a): agency pages. Agency photos and videos (`agency_media`, the
-- same rules as trip media), the "no contact details in public text" rule on agency About, title,
-- and photo captions, and their audit entries. The public pages read only columns anon already has
-- (spec 0003, spec 0005), so no grant on `agencies` changes here.
--
-- Who sees what (AC-10, rule 3):
--   anon           media rows of active agencies (the policy reads agencies under anon's own RLS),
--                  public columns only; never created_by. No write of any kind.
--   agency user    nothing in agency_media (admins manage agency media).
--   admin          read and write, through RLS and the guard below.
--
-- Guard codes (P0001, the code as message): contact_in_text, media_limit, upload_missing, not_found,
-- immutable_column, forbidden (42501). src/lib/db/errors.ts maps them.

-- ============================================================================ contact text rule
-- AC-7: text that looks like an email address, a web address (a scheme, `www.`, or a name ending in a
-- common web suffix), or a phone number (9 or more digits with only spaces, dots, dashes, or brackets
-- between them). The same rule lives in `src/lib/agencies/contact.ts` for the forms; the database is
-- the last line. It runs inside the guards (security definer), not as a check constraint: a check
-- would need execute rights for every role that writes agencies (the local seed uses the secret
-- key), and text saved before this rule must not block an unrelated change such as a rename.
create function private.contact_in_text(value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    value ~ '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+'
    or value ~* '(https?://|www\.)[^[:space:]]'
    or value ~* '(^|[^[:alnum:]_-])[[:alnum:]-]+\.(com|net|org|info|biz|eg|io|co|me|app|site|online|world|link|ly)($|[^[:alnum:]_-])'
    or value ~ '[0-9٠-٩۰-۹]([[:space:].()-]*[0-9٠-٩۰-۹]){8,}',
    false
  )
$$;

comment on function private.contact_in_text(text) is
  'Spec 0006 AC-7: true when public agency text looks like an email address, a web address, or a phone number.';

-- ============================================================================ table
create table public.agency_media (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies (id) on delete restrict,
  kind text not null constraint agency_media_kind check (kind in ('photo', 'video')),
  storage_path text not null unique,
  poster_path text unique,
  position smallint not null default 0 constraint agency_media_position check (position between 0 and 1000),
  width integer not null constraint agency_media_width check (width between 1 and 10000),
  height integer not null constraint agency_media_height check (height between 1 and 10000),
  caption text
    constraint agency_media_caption_length check (btrim(caption) <> '' and char_length(caption) <= 160),
  byte_size integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  -- Server generated paths in the agency's own folder: <uuid>.jpg for photos; <uuid>.mp4 plus a
  -- <uuid>-poster.jpg poster for videos. A logo is `logo-<uuid>.<ext>`, so the two never clash.
  constraint agency_media_paths check (
    case kind
      when 'photo' then
        storage_path ~ ('^agencies/' || agency_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$')
        and poster_path is null
      when 'video' then
        storage_path ~ ('^agencies/' || agency_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.mp4$')
        and poster_path is not null
        and poster_path ~ ('^agencies/' || agency_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-poster\.jpg$')
      else false
    end
  ),
  constraint agency_media_caption_photo check (kind = 'photo' or caption is null)
);

comment on table public.agency_media is
  'Agency photos and videos (spec 0006 AC-8). Files live in the public `media` bucket; only position and caption change after upload.';

-- The profile reads one agency's media in order; the agency_id lead also serves the foreign key.
create index agency_media_agency_position_idx on public.agency_media (agency_id, position);

alter table public.agency_media enable row level security;

-- ============================================================================ grants
-- Supabase's defaults grant everything on a new table: start from nothing (spec 0003 pattern).
revoke all on public.agency_media from anon, authenticated, service_role;

grant select (
  id, agency_id, kind, storage_path, poster_path, position, width, height, caption, byte_size, created_at
) on public.agency_media to anon;

-- authenticated: RLS and the guard decide what each staff member may do.
grant select, insert, delete on public.agency_media to authenticated;
grant update (position, caption) on public.agency_media to authenticated;

-- ============================================================================ guards
-- 0003's agency guard (0002's rules plus the logo rule) plus the contact text rule on About and the
-- title (AC-7). Only a changed value is checked.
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

  if ((tg_op = 'INSERT' or new.about is distinct from old.about) and private.contact_in_text(new.about))
    or ((tg_op = 'INSERT' or new.tagline is distinct from old.tagline) and private.contact_in_text(new.tagline)) then
    raise exception using message = 'contact_in_text', detail = 'Public agency text cannot hold an email address, a web address, or a phone number.';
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

-- Agency media (AC-8). Inserts lock the agency row first, which serializes uploads for one agency
-- (two racing for the last slot: one waits, then sees the limit). The file must already be in the
-- bucket, at the path the check constraint pins, with the type and size for its kind; byte_size is
-- copied from it. Media may change while the agency is disabled (AC-8); agencies are never deleted.
create function private.guard_agency_media()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  file_size bigint;
begin
  if private.caller_kind() = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change agency media.';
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

-- ============================================================================ triggers
create trigger agency_media_guard
  before insert or update or delete on public.agency_media
  for each row execute function private.guard_agency_media();
-- agency_media.created and agency_media.deleted; moves and caption edits are not logged (as trips).
create trigger agency_media_audit
  after insert or update or delete on public.agency_media
  for each row execute function private.audit_row_change('agency_media', 'agency_id,kind,storage_path');

-- ============================================================================ policies
-- Anonymous reads (AC-9, AC-10): the subquery reads agencies under anon's own RLS, so a disabled
-- agency's media rows disappear with it. The files keep their public addresses, as trip media do.
create policy agency_media_select_public on public.agency_media
  for select to anon
  using (exists (select 1 from public.agencies a where a.id = agency_id));
create policy agency_media_select_admin on public.agency_media
  for select to authenticated
  using ((select private.is_admin()));
create policy agency_media_insert_admin on public.agency_media
  for insert to authenticated
  with check ((select private.is_admin()));
create policy agency_media_update_admin on public.agency_media
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy agency_media_delete_admin on public.agency_media
  for delete to authenticated
  using ((select private.is_admin()));

-- Storage: the `media` bucket already takes admin uploads into agencies/<uuid>/ (spec 0003, 0005),
-- so agency photos, videos, posters, and logos need no new storage policy.

-- ============================================================================ function privileges
-- PUBLIC gets execute on every new function by a global default: revoke it from each new one.
revoke all on function
  private.contact_in_text(text),
  private.guard_agency_media()
  from public, anon, authenticated, service_role;
