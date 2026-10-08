-- Position 02 (spec 0003): destinations, trips, trip media, the public `media` bucket, agency public
-- profile columns, and private agency contacts. One migration for slices 02a and 02b.
--
-- Who sees what (AC-15, rule 3):
--   anon           destinations (id, slug, name); the public columns of active agencies; published
--                  trips of active agencies and their media rows. Column grants, so `select *`
--                  fails for anon by design. Nothing else.
--   agency user    0002 access plus read only access to their own agency's contacts. No trips yet.
--   admin          read and write everything here, through RLS and the guard triggers below.
--
-- Guard triggers (security definer, empty search_path, P0001 with the code as message like 0002):
-- slug_locked, invalid_transition, trip_incomplete, agency_disabled, trip_was_published,
-- media_limit, upload_missing, last_photo, immutable_column, forbidden (42501).
-- src/lib/db/errors.ts maps them.
--
-- The media guard reads Storage's own table storage.objects (owned by supabase_storage_admin, RLS
-- on). The guards are owned by `postgres`, which bypasses RLS, so they work when an admin session
-- calls them; pgTAP proves it as `authenticated`. Only bucket_id, name, and metadata are read, the
-- columns every Storage version has.

-- ============================================================================ audit: status verbs
-- Same as 0002 plus one rule, right after the disabled_at rules: a change to an audited column named
-- `status` is recorded as <entity>.<lower(new status)> (trip.published, trip.unpublished). Later
-- positions (bookings, payments) inherit it; lowercasing keeps uppercase states inside the action
-- format check.
create or replace function private.audit_row_change()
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
  elsif new_values ? 'status' and jsonb_typeof(new_values -> 'status') = 'string' then
    verb := lower(new_values ->> 'status');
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

-- ============================================================================ tables
create table public.destinations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    constraint destinations_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 60),
  name text not null
    constraint destinations_name_length check (btrim(name) <> '' and char_length(name) <= 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

comment on table public.destinations is
  'Trip destinations (spec 0003 AC-1). Public. Slug fixed after creation; never deleted.';

create unique index destinations_name_lower_key on public.destinations (lower(name));

alter table public.agencies
  add column logo_path text
    constraint agencies_logo_path_folder check (
      logo_path ~ ('^agencies/' || id::text || '/logo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$')
    ),
  add column about text
    constraint agencies_about_length check (btrim(about) <> '' and char_length(about) <= 2000),
  add column office_area text
    constraint agencies_office_area_length check (btrim(office_area) <> '' and char_length(office_area) <= 120),
  add column founded_year smallint
    constraint agencies_founded_year_range check (founded_year between 1900 and 2100);

create table public.agency_contacts (
  agency_id uuid primary key references public.agencies (id) on delete restrict,
  phone text
    constraint agency_contacts_phone_format check (phone ~ '^\+?[0-9 ]+$' and char_length(phone) between 8 and 20),
  whatsapp text
    constraint agency_contacts_whatsapp_format check (whatsapp ~ '^\+?[0-9 ]+$' and char_length(whatsapp) between 8 and 20),
  email text
    constraint agency_contacts_email_format check (email = lower(email) and email ~ '^[^\s@]+@[^\s@]+$' and char_length(email) <= 254),
  contact_person text
    constraint agency_contacts_contact_person_length check (btrim(contact_person) <> '' and char_length(contact_person) <= 120),
  notes text
    constraint agency_contacts_notes_length check (btrim(notes) <> '' and char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

comment on table public.agency_contacts is
  'Private agency contacts (spec 0003 AC-19): admins and the agency''s own login only. Never public, logged, or audited by value.';

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies (id) on delete restrict,
  destination_id uuid not null references public.destinations (id) on delete restrict,
  slug text not null unique
    constraint trips_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 60),
  title text not null
    constraint trips_title_length check (btrim(title) <> '' and char_length(title) <= 120),
  summary text
    constraint trips_summary_length check (btrim(summary) <> '' and char_length(summary) <= 160),
  description text
    constraint trips_description_length check (btrim(description) <> '' and char_length(description) <= 5000),
  price_per_person_piasters integer
    constraint trips_price_range check (
      price_per_person_piasters between 100 and 100000000 and price_per_person_piasters % 100 = 0
    ),
  duration_hours numeric(3, 1)
    constraint trips_duration_hours_range check (duration_hours between 0.5 and 24 and duration_hours % 0.5 = 0),
  duration_days smallint
    constraint trips_duration_days_range check (duration_days between 1 and 30),
  duration_nights smallint,
  incl_transport text constraint trips_incl_transport check (incl_transport in ('included', 'not_included')),
  incl_guide text constraint trips_incl_guide check (incl_guide in ('included', 'not_included')),
  incl_meals text constraint trips_incl_meals check (incl_meals in ('included', 'not_included')),
  incl_accommodation text constraint trips_incl_accommodation check (incl_accommodation in ('included', 'not_included')),
  incl_equipment text constraint trips_incl_equipment check (incl_equipment in ('included', 'not_included')),
  incl_entry_tickets text constraint trips_incl_entry_tickets check (incl_entry_tickets in ('included', 'not_included')),
  included_other text[] not null default '{}'
    constraint trips_included_other_items check (cardinality(included_other) <= 10 and array_position(included_other, null) is null),
  not_included_other text[] not null default '{}'
    constraint trips_not_included_other_items check (cardinality(not_included_other) <= 10 and array_position(not_included_other, null) is null),
  itinerary jsonb not null default '[]'
    constraint trips_itinerary_shape check (jsonb_typeof(itinerary) = 'array' and jsonb_array_length(itinerary) <= 30),
  extra_costs jsonb not null default '[]'
    constraint trips_extra_costs_shape check (jsonb_typeof(extra_costs) = 'array' and jsonb_array_length(extra_costs) <= 15),
  pickup_area text
    constraint trips_pickup_area_length check (btrim(pickup_area) <> '' and char_length(pickup_area) <= 120),
  pickup_instructions text
    constraint trips_pickup_instructions_length check (btrim(pickup_instructions) <> '' and char_length(pickup_instructions) <= 1000),
  status text not null default 'draft'
    constraint trips_status check (status in ('draft', 'published', 'unpublished')),
  first_published_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  -- Either hours alone, or days and nights together, or nothing yet (draft).
  constraint trips_duration_shape check (
    (duration_hours is null and duration_days is null and duration_nights is null)
    or (duration_hours is not null and duration_days is null and duration_nights is null)
    or (
      duration_hours is null and duration_days is not null and duration_nights is not null
      and duration_nights in (duration_days, duration_days - 1)
      and not (duration_days = 1 and duration_nights = 0)
    )
  ),
  -- Element shapes, so a write that skips the app cannot break the page or rule 2.
  constraint trips_extra_costs_elements check (
    not jsonb_path_exists(extra_costs, '$[*] ? (!(@.type() == "object") || !(@.label.type() == "string") || !(@.mandatory.type() == "boolean") || !(@.per == "person" || @.per == "booking"))')
  ),
  constraint trips_itinerary_elements check (
    not jsonb_path_exists(itinerary, '$[*] ? (!(@.type() == "object") || !(@.title.type() == "string") || (exists(@.day) && !(@.day.type() == "number")) || (exists(@.time) && !(@.time.type() == "string")) || (exists(@.details) && !(@.details.type() == "string")))')
  ),
  -- Rule 2: every mandatory extra cost has an amount; every amount is whole EGP in piasters.
  constraint trips_extra_costs_amounts check (
    not jsonb_path_exists(extra_costs, '$[*] ? (@.mandatory == true && !(@.amount_piasters.type() == "number"))')
    and not jsonb_path_exists(extra_costs, '$[*] ? (exists(@.amount_piasters) && !(@.amount_piasters.type() == "number" && @.amount_piasters >= 100 && @.amount_piasters <= 100000000 && @.amount_piasters % 100 == 0))')
  ),
  -- A draft was never published; anything else was, and keeps both publish times.
  constraint trips_publish_times check (
    (status = 'draft') = (first_published_at is null)
    and (first_published_at is null) = (published_at is null)
  )
);

comment on table public.trips is
  'Trip listings (spec 0003). Public while published and the agency is active. Prices in piasters (EGP).';

create index trips_status_agency_idx on public.trips (status, agency_id);
create index trips_agency_idx on public.trips (agency_id);
create index trips_destination_idx on public.trips (destination_id);
create index trips_updated_idx on public.trips (updated_at desc, id desc);

create table public.trip_media (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  kind text not null constraint trip_media_kind check (kind in ('photo', 'video')),
  storage_path text not null unique,
  poster_path text unique,
  position smallint not null default 0 constraint trip_media_position check (position between 0 and 1000),
  width integer not null constraint trip_media_width check (width between 1 and 10000),
  height integer not null constraint trip_media_height check (height between 1 and 10000),
  caption text
    constraint trip_media_caption_length check (btrim(caption) <> '' and char_length(caption) <= 160),
  byte_size integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  -- Server generated paths in the trip's own folder: <uuid>.jpg for photos; <uuid>.mp4 plus a
  -- <uuid>-poster.jpg poster for videos. Captions are for photos only.
  constraint trip_media_paths check (
    case kind
      when 'photo' then
        storage_path ~ ('^trips/' || trip_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$')
        and poster_path is null
      when 'video' then
        storage_path ~ ('^trips/' || trip_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.mp4$')
        and poster_path is not null
        and poster_path ~ ('^trips/' || trip_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-poster\.jpg$')
      else false
    end
  ),
  constraint trip_media_caption_photo check (kind = 'photo' or caption is null)
);

comment on table public.trip_media is
  'Trip photos and videos (spec 0003 AC-5). Files live in the public `media` bucket; only position and caption change after upload.';

create index trip_media_trip_position_idx on public.trip_media (trip_id, position);

alter table public.destinations enable row level security;
alter table public.agency_contacts enable row level security;
alter table public.trips enable row level security;
alter table public.trip_media enable row level security;

-- ============================================================================ grants
-- Supabase's defaults grant everything to anon, authenticated, and service_role, which would make
-- column grants meaningless: start from nothing, then grant exactly the spec's list.
revoke all on public.destinations, public.agency_contacts, public.trips, public.trip_media
  from anon, authenticated, service_role;

-- anon: public columns only (AC-15). Never created_by, contacts, or disabled_reason.
grant select (id, slug, name) on public.destinations to anon;
grant select (id, slug, name, name_ar, logo_path, about, office_area, founded_year, disabled_at)
  on public.agencies to anon;
grant select (
  id, agency_id, destination_id, slug, title, summary, description, price_per_person_piasters,
  duration_hours, duration_days, duration_nights,
  incl_transport, incl_guide, incl_meals, incl_accommodation, incl_equipment, incl_entry_tickets,
  included_other, not_included_other, itinerary, extra_costs, pickup_area, pickup_instructions,
  status, first_published_at, published_at, created_at, updated_at
) on public.trips to anon;
grant select (
  id, trip_id, kind, storage_path, poster_path, position, width, height, caption, byte_size, created_at
) on public.trip_media to anon;

-- authenticated: RLS and the guards decide what each staff member may do.
grant select, insert, update on public.destinations to authenticated;
grant select, insert, update on public.agency_contacts to authenticated;
grant select, insert, update, delete on public.trips to authenticated;
grant select, insert, delete on public.trip_media to authenticated;
grant update (position, caption) on public.trip_media to authenticated;

-- ============================================================================ guard triggers
create function private.guard_destinations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.caller_kind() = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change destinations.';
  end if;

  if tg_op = 'DELETE' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Destinations are never deleted.';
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
$$;

-- 0002's agency guard plus the logo rule (AC-18): a new logo must be a real file in the agency's
-- folder of the `media` bucket, JPEG, PNG, or WebP, at most 1 MiB.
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

create function private.guard_agency_contacts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.caller_kind() = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change agency contacts.';
  end if;

  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
    new.created_by := auth.uid();
    return new;
  end if;

  if new.agency_id is distinct from old.agency_id
    or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by then
    raise exception using message = 'immutable_column', detail = 'Contacts belong to one agency for good.';
  end if;

  -- A save without changes keeps updated_at, so it writes no audit entry.
  if (new.phone, new.whatsapp, new.email, new.contact_person, new.notes)
    is not distinct from (old.phone, old.whatsapp, old.email, old.contact_person, old.notes) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- Trips (AC-2 to AC-7). The publish checks run on every update whose new status is `published`, so
-- an edit cannot empty a live trip. Photos are counted under this row's lock, which media inserts
-- and deletes also take, so publishing and media changes never interleave.
create function private.guard_trips()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  publishing boolean;
begin
  if private.caller_kind() = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change trips.';
  end if;

  if tg_op = 'DELETE' then
    if old.first_published_at is not null then
      raise exception using message = 'trip_was_published', detail = 'A trip that was ever published is never deleted.';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if exists (select 1 from public.agencies a where a.id = new.agency_id and a.disabled_at is not null) then
      raise exception using message = 'agency_disabled', detail = 'The agency is disabled.';
    end if;
    new.status := 'draft';
    new.first_published_at := null;
    new.published_at := null;
    new.created_at := now();
    new.updated_at := now();
    new.created_by := auth.uid();
    return new;
  end if;

  -- UPDATE
  if new.id is distinct from old.id or new.agency_id is distinct from old.agency_id
    or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by then
    raise exception using message = 'immutable_column', detail = 'A trip''s agency never changes.';
  end if;

  if old.first_published_at is not null and new.slug is distinct from old.slug then
    raise exception using message = 'slug_locked', detail = 'The slug is fixed once the trip was published.';
  end if;

  if new.status is distinct from old.status
    and (old.status, new.status) not in (('draft', 'published'), ('published', 'unpublished'), ('unpublished', 'published')) then
    raise exception using message = 'invalid_transition', detail = 'That status change is not allowed.';
  end if;

  publishing := new.status = 'published' and old.status is distinct from 'published';

  -- Publish times change only through a publish transition.
  new.first_published_at := old.first_published_at;
  new.published_at := old.published_at;
  if publishing then
    new.published_at := now();
    new.first_published_at := coalesce(old.first_published_at, now());
  end if;

  if new.status = 'published' then
    if publishing and exists (
      select 1 from public.agencies a where a.id = new.agency_id and a.disabled_at is not null
    ) then
      raise exception using message = 'agency_disabled', detail = 'The agency is disabled.';
    end if;
    if new.summary is null or new.description is null or new.price_per_person_piasters is null
      or new.pickup_area is null or (new.duration_hours is null and new.duration_days is null)
      or not exists (select 1 from public.trip_media m where m.trip_id = new.id and m.kind = 'photo') then
      raise exception using message = 'trip_incomplete', detail = 'A published trip needs every required field and a photo.';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- Trip media (AC-5). Insert and delete lock the parent trip row first, which serializes uploads with
-- each other and with publishing (two uploads racing for the last slot: one waits, then sees the
-- limit). The file must already be in the bucket, in the trip's folder, with the type and size for
-- its kind; byte_size is copied from it.
create function private.guard_trip_media()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trip_status text;
  file_size bigint;
begin
  if private.caller_kind() = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change trip media.';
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
    return new;
  end if;

  -- INSERT
  perform 1 from public.trips t where t.id = new.trip_id for update;
  if not found then
    raise exception using message = 'not_found', detail = 'The trip does not exist.';
  end if;

  if (select count(*) from public.trip_media m where m.trip_id = new.trip_id and m.kind = new.kind)
    >= (case new.kind when 'photo' then 12 else 2 end) then
    raise exception using message = 'media_limit', detail = 'A trip holds at most 12 photos and 2 videos.';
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

-- ============================================================================ triggers
create trigger destinations_guard
  before insert or update or delete on public.destinations
  for each row execute function private.guard_destinations();
create trigger destinations_audit
  after insert or update or delete on public.destinations
  for each row execute function private.audit_row_change('destination', 'name,slug');

drop trigger agencies_audit on public.agencies;
create trigger agencies_audit
  after insert or update or delete on public.agencies
  for each row execute function private.audit_row_change(
    'agency', 'name,name_ar,disabled_at,disabled_reason,about,office_area,founded_year,logo_path'
  );

create trigger agency_contacts_guard
  before insert or update on public.agency_contacts
  for each row execute function private.guard_agency_contacts();
-- Records only that the contacts changed and when, never their values (rule 3).
create trigger agency_contacts_audit
  after insert or update or delete on public.agency_contacts
  for each row execute function private.audit_row_change('agency_contact', 'updated_at', 'agency_id');

create trigger trips_guard
  before insert or update or delete on public.trips
  for each row execute function private.guard_trips();
create trigger trips_audit
  after insert or update or delete on public.trips
  for each row execute function private.audit_row_change(
    'trip', 'status,title,slug,price_per_person_piasters,duration_hours,duration_days,duration_nights,destination_id,extra_costs'
  );

create trigger trip_media_guard
  before insert or update or delete on public.trip_media
  for each row execute function private.guard_trip_media();
-- Moves and caption edits are not logged.
create trigger trip_media_audit
  after insert or update or delete on public.trip_media
  for each row execute function private.audit_row_change('trip_media', 'trip_id,kind,storage_path');

-- ============================================================================ policies
-- Anonymous reads (AC-15). The trips policy reads agencies under anon's own RLS (active agencies
-- only), and the media policy reads trips the same way.
create policy destinations_select_public on public.destinations
  for select to anon, authenticated
  using (true);
create policy destinations_insert_admin on public.destinations
  for insert to authenticated
  with check ((select private.is_admin()));
create policy destinations_update_admin on public.destinations
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy agencies_select_public on public.agencies
  for select to anon
  using (disabled_at is null);

create policy agency_contacts_select on public.agency_contacts
  for select to authenticated
  using ((select private.is_admin()) or agency_id = (select private.my_agency_id()));
create policy agency_contacts_insert_admin on public.agency_contacts
  for insert to authenticated
  with check ((select private.is_admin()));
create policy agency_contacts_update_admin on public.agency_contacts
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy trips_select_public on public.trips
  for select to anon
  using (
    status = 'published'
    and exists (select 1 from public.agencies a where a.id = agency_id and a.disabled_at is null)
  );
create policy trips_select_admin on public.trips
  for select to authenticated
  using ((select private.is_admin()));
create policy trips_insert_admin on public.trips
  for insert to authenticated
  with check ((select private.is_admin()));
create policy trips_update_admin on public.trips
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy trips_delete_admin on public.trips
  for delete to authenticated
  using ((select private.is_admin()));

create policy trip_media_select_public on public.trip_media
  for select to anon
  using (exists (select 1 from public.trips t where t.id = trip_id));
create policy trip_media_select_admin on public.trip_media
  for select to authenticated
  using ((select private.is_admin()));
create policy trip_media_insert_admin on public.trip_media
  for insert to authenticated
  with check ((select private.is_admin()));
create policy trip_media_update_admin on public.trip_media
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy trip_media_delete_admin on public.trip_media
  for delete to authenticated
  using ((select private.is_admin()));

-- ============================================================================ storage
-- Public bucket: anyone can fetch a file by its public URL; only admins upload (into a trips/<id>/ or
-- agencies/<id>/ folder), list, or delete (AC-15). Files are never replaced: the guards check type
-- and size when a row is registered, so overwriting a file afterwards would skip those checks (owner
-- decision 2026-10-09, security review). Nothing private ever goes here.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 26214400, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4'])
on conflict (id) do nothing;

create policy media_admin_select on storage.objects
  for select to authenticated
  using (bucket_id = 'media' and (select private.is_admin()));
create policy media_admin_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'media'
    and name ~ '^(trips|agencies)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
    and (select private.is_admin())
  );
create policy media_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'media' and (select private.is_admin()));

-- ============================================================================ function privileges
-- PUBLIC gets execute on every new function by a global default, which a per schema default
-- (0002 follow-up) cannot take away, so revoke it from each new function explicitly.
revoke all on function
  private.guard_destinations(), private.guard_agency_contacts(), private.guard_trips(), private.guard_trip_media()
  from public, anon, authenticated, service_role;

-- ============================================================================ seed destinations
-- Inserted after the triggers, so each is audited as created by `system`.
insert into public.destinations (slug, name) values
  ('dahab', 'Dahab'),
  ('siwa', 'Siwa'),
  ('marsa-alam', 'Marsa Alam'),
  ('hurghada', 'Hurghada'),
  ('luxor', 'Luxor'),
  ('aswan', 'Aswan');
