-- Agency self service (owner, 2026-12-11; no separate spec by the owner's choice). An agency login
-- now runs its own listings, always limited to its own agency (private.my_agency_id(), which is
-- null for a disabled agency, so a disabled agency gains nothing):
--   agencies      name, Arabic name, about, tagline, office area, founding year (and the logo, spec
--                 0014). The contact rule and the audit log apply as for admins; the Verified mark
--                 stays (owner decision: a rename is logged, not re checked).
--   trips         create, edit, publish, unpublish, and delete a never published draft, live at once
--                 (owner decision). Never the featured flag or the agency. An admin can hide a trip:
--                 `hidden_by_admin` unpublishes it and the agency cannot publish it again until an
--                 admin does.
--   trip_media    add, caption, reorder, and delete photos and videos of its own trips, with every
--                 check the guard already makes; uploads into trips/<own trip>/ under the names the
--                 app prepares, at most 4 unused files across the agency's trip folders.
--   departures    create, move, change seats, and cancel departures of its own trips.
-- For everyone (owner decisions):
--   * Cancelling a departure that has bookings is allowed (it was refused). Holds end with it (the
--     hold and payment functions already refuse a cancelled departure and refund a late payment as
--     `departure_unavailable`); confirmed bookings stay CONFIRMED until an admin cancels them with a
--     refund (the app alerts the team). Moving a departure with bookings is still refused.
--   * `trips.unlimited_seats`: every departure of the trip sells without a seat cap. The seat counter
--     then reports UNLIMITED_AVAILABLE (100000) free seats; confirmed and held seats are still
--     counted. Switching it off is refused while any upcoming departure holds more than its
--     allocation (rule 1: allocation >= confirmed + active holds whenever the cap applies).

-- ============================================================================ columns
alter table public.trips
  add column unlimited_seats boolean not null default false,
  add column hidden_by_admin boolean not null default false,
  add constraint trips_hidden_not_published check (not (hidden_by_admin and status = 'published'));

comment on column public.trips.unlimited_seats is
  'Owner 2026-12-11: no seat cap on any departure of this trip; seats sold are still counted.';
comment on column public.trips.hidden_by_admin is
  'Owner 2026-12-11: an admin unpublished this trip; only an admin can publish it again.';

drop trigger trips_audit on public.trips;
create trigger trips_audit
  after insert or update or delete on public.trips
  for each row execute function private.audit_row_change(
    'trip',
    'status,title,slug,price_per_person_piasters,duration_hours,duration_days,duration_nights,destination_id,extra_costs,child_price_per_person_piasters,child_max_age,is_featured,title_ar,unlimited_seats,hidden_by_admin'
  );

-- ============================================================================ seat counts
-- As checkout_holds, plus the trip's unlimited switch. The hold and payment functions lock the
-- departure row before calling this, and the trips guard locks the trip's upcoming departures before
-- switching unlimited off, so the two never interleave.
create or replace function private.departure_seat_counts(p_departure_id uuid)
returns table (allocated integer, confirmed integer, held integer, available integer)
language sql
stable
security definer
set search_path = ''
as $$
  select d.allocated_seats, c.confirmed, c.held,
    case when t.unlimited_seats then 100000 else d.allocated_seats - c.confirmed - c.held end
  from public.departures d
  join public.trips t on t.id = d.trip_id
  cross join lateral (
    select
      coalesce(sum(b.seats) filter (where b.status in ('CONFIRMED', 'COMPLETED')), 0)::integer as confirmed,
      coalesce(sum(b.seats) filter (
        where b.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') and b.hold_expires_at > now()
      ), 0)::integer as held
    from public.bookings b
    where b.departure_id = d.id
  ) c
  where d.id = p_departure_id
$$;

-- ============================================================================ helpers
-- True when the caller is an active agency login that owns this trip. Security definer so storage
-- and media policies see the trip whatever the caller can read.
create function private.owns_trip(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trips t
    where t.id = p_trip_id and t.agency_id = (select private.my_agency_id())
  )
$$;

-- The same for a storage path trips/<trip id>/..., compared as text so a malformed name never errors.
create function private.owns_trip_folder(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trips t
    where t.id::text = split_part(p_name, '/', 2) and t.agency_id = (select private.my_agency_id())
  )
$$;

create function private.trip_file_in_use(path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trip_media m where m.storage_path = path or m.poster_path = path
  )
$$;

-- Files in the caller's agency's trip folders that no trip media row uses.
create function private.my_unused_trip_file_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from storage.objects o
  join public.trips t on t.id::text = split_part(o.name, '/', 2)
  where o.bucket_id = 'media'
    and o.name like 'trips/%'
    and t.agency_id = (select private.my_agency_id())
    and not private.trip_file_in_use(o.name)
$$;

comment on function private.my_unused_trip_file_count() is
  'Owner 2026-12-11: unused files across the calling agency''s trip folders (upload limit 4).';

-- ============================================================================ agencies guard
-- As agency_self_media, except an agency user may now change its own public profile text as well as
-- its logo. Everything else (slug, disabled state, Verified mark, inserts) stays admin only.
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

-- ============================================================================ trips guard
-- As trips_catalog, plus: an agency user works only on its own agency's trips, never sets the
-- featured flag or the admin's hide, and cannot publish a trip an admin hid. An admin publish clears
-- the hide. Switching unlimited seats off is refused while an upcoming departure is over its cap.
create or replace function private.guard_trips()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  publishing boolean;
  v_agency uuid;
  v_floor integer;
begin
  if private.caller_kind() = 'user' then
    v_agency := (select private.my_agency_id());
    if v_agency is null
      or (tg_op = 'INSERT' and new.agency_id is distinct from v_agency)
      or (tg_op <> 'INSERT' and old.agency_id is distinct from v_agency) then
      raise exception using message = 'forbidden', errcode = '42501', detail = 'An agency changes only its own trips.';
    end if;
    if tg_op = 'INSERT' then
      new.is_featured := false;
      new.hidden_by_admin := false;
    elsif tg_op = 'UPDATE' then
      if new.is_featured is distinct from old.is_featured or new.hidden_by_admin is distinct from old.hidden_by_admin then
        raise exception using message = 'forbidden_column', detail = 'Only admins feature or hide a trip.';
      end if;
      if old.hidden_by_admin and new.status = 'published' then
        raise exception using message = 'trip_hidden_by_admin', detail = 'Leal hid this trip; only an admin can publish it again.';
      end if;
    end if;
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

  -- An admin's publish lifts the hide (an agency never reaches here with a hidden trip).
  if publishing then
    new.hidden_by_admin := false;
  end if;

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

  -- Rule 1: with the cap back, every upcoming departure must hold what it already sold and holds.
  -- Lock them first so no hold slips in between the count and the switch.
  if old.unlimited_seats and not new.unlimited_seats then
    perform 1 from public.departures d
    where d.trip_id = new.id and d.status = 'scheduled' and d.departs_at > now()
    order by d.id
    for update;
    select max(c.confirmed + c.held) into v_floor
    from public.departures d
    cross join lateral private.departure_seat_counts(d.id) c
    where d.trip_id = new.id and d.status = 'scheduled' and d.departs_at > now()
      and c.confirmed + c.held > d.allocated_seats;
    if v_floor is not null then
      raise exception using message = 'allocation_below_floor',
        detail = json_build_object('floor', v_floor)::text;
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- ============================================================================ trip media guard
-- As trips_catalog, plus an agency user passes for its own trips' media only. A delete whose trip is
-- already gone (a draft being deleted, cascading) is allowed as before.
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
    >= (case new.kind when 'photo' then 12 else 2 end) then
    raise exception using message = 'media_limit', detail = 'A trip holds at most 12 photos and 2 videos.';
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

-- ============================================================================ departures guard
-- As agency_portal, except: an agency user may insert and update departures of any of its own trips
-- (every rule below applies as for admins), and cancelling a departure that has bookings is allowed
-- for everyone. Moving one with bookings is still refused.
create or replace function private.guard_departures()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  local_date text;
  taken integer := 0;
  moved boolean;
begin
  if tg_op = 'DELETE' then
    -- Reached only through a never published draft's delete (the trips guard refuses the rest),
    -- when the trip row is already gone.
    if exists (select 1 from public.trips t where t.id = old.trip_id) then
      raise exception using message = 'forbidden', errcode = '42501', detail = 'Departures are never deleted.';
    end if;
    return old;
  end if;

  if private.caller_kind() = 'user'
    and (not private.owns_trip(new.trip_id) or (tg_op = 'UPDATE' and not private.owns_trip(old.trip_id))) then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'An agency changes only its own trips'' departures.';
  end if;

  local_date := to_char(new.departs_at at time zone 'Africa/Cairo', 'YYYY-MM-DD');

  if tg_op = 'INSERT' then
    if new.departs_at <= now() then
      raise exception using message = 'departure_in_past', detail = json_build_object('date', local_date)::text;
    end if;
    if new.allocated_seats is null or new.allocated_seats not between 1 and 500 then
      raise exception using message = 'invalid_seats', detail = json_build_object('min', 1, 'max', 500)::text;
    end if;
    new.status := 'scheduled';
    new.cancelled_at := null;
    new.created_at := now();
    new.updated_at := now();
    new.created_by := auth.uid();
    moved := true;
  else
    if new.id is distinct from old.id or new.trip_id is distinct from old.trip_id
      or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by then
      raise exception using message = 'immutable_column', detail = 'A departure never changes trip.';
    end if;
    if old.status = 'cancelled' or (new.status is distinct from old.status and new.status <> 'cancelled') then
      raise exception using message = 'invalid_transition', detail = 'A cancelled departure is final.';
    end if;
    if old.departs_at <= clock_timestamp() then
      raise exception using message = 'departure_departed', detail = 'This departure has already left.';
    end if;

    select c.confirmed + c.held into taken from private.departure_seat_counts(old.id) c;
    moved := new.departs_at is distinct from old.departs_at;

    if moved and taken > 0 then
      raise exception using message = 'departure_has_bookings', detail = json_build_object('taken', taken)::text;
    end if;
    if moved and new.departs_at <= now() then
      raise exception using message = 'departure_in_past', detail = json_build_object('date', local_date)::text;
    end if;
    if new.allocated_seats is distinct from old.allocated_seats then
      if new.allocated_seats is null or new.allocated_seats not between 0 and 500 then
        raise exception using message = 'invalid_seats', detail = json_build_object('min', 0, 'max', 500)::text;
      end if;
      -- An unlimited trip has no cap, so its allocation has no floor either.
      if new.allocated_seats < taken
        and not exists (select 1 from public.trips t where t.id = old.trip_id and t.unlimited_seats) then
        raise exception using message = 'allocation_below_floor', detail = json_build_object('floor', taken)::text;
      end if;
    end if;

    new.cancelled_at := case when new.status = 'cancelled' then now() else old.cancelled_at end;
    new.updated_at := now();
  end if;

  if moved and new.status = 'scheduled' and exists (
    select 1 from public.departures d
    where d.trip_id = new.trip_id and d.departs_at = new.departs_at and d.status = 'scheduled' and d.id <> new.id
  ) then
    raise exception using message = 'departure_exists', detail = json_build_object('date', local_date)::text;
  end if;

  return new;
end;
$$;

-- ============================================================================ agency portal reads and seat write
-- Drafts join the agency's own lists, so a new trip can be prepared before it is published.
create or replace function api.agency_trips()
returns table (
  id uuid, title text, slug text, status text, destination_name text, price_per_person_piasters integer,
  child_price_per_person_piasters integer, child_max_age smallint, next_departs_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.title, t.slug, t.status, d.name, t.price_per_person_piasters,
    t.child_price_per_person_piasters, t.child_max_age,
    (select min(dp.departs_at) from public.departures dp
     where dp.trip_id = t.id and dp.status = 'scheduled' and dp.departs_at > now())
  from public.trips t
  join public.destinations d on d.id = t.destination_id
  where t.agency_id = (select private.my_agency_id())
  order by t.title, t.id
$$;

create or replace function api.agency_departures(
  p_trip_id uuid default null,
  p_past boolean default false,
  p_departure_id uuid default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  id uuid, trip_id uuid, trip_title text, departs_at timestamptz, status text, allocated_seats integer,
  confirmed_seats integer, held_seats integer, available_seats integer, departed boolean,
  booking_count integer, total_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with own as (
    select dp.id, dp.trip_id, t.title as trip_title, dp.departs_at, dp.status
    from public.departures dp
    join public.trips t on t.id = dp.trip_id
    where t.agency_id = (select private.my_agency_id())
      and case
        when p_departure_id is not null then dp.id = p_departure_id
        else (p_trip_id is null or dp.trip_id = p_trip_id)
          and case
            when coalesce(p_past, false) then dp.status = 'cancelled' or dp.departs_at <= now()
            else dp.status = 'scheduled' and dp.departs_at > now()
          end
      end
  ),
  newest_first as (select coalesce(p_past, false) and p_departure_id is null as yes)
  select o.id, o.trip_id, o.trip_title, o.departs_at, o.status, c.allocated, c.confirmed, c.held,
    greatest(c.available, 0), o.departs_at <= now(),
    (select count(*)::integer from public.bookings b where b.departure_id = o.id and b.confirmed_at is not null),
    count(*) over ()
  from own o
  cross join lateral private.departure_seat_counts(o.id) c
  cross join newest_first n
  order by
    case when n.yes then o.departs_at end desc,
    case when n.yes then o.trip_title end desc,
    case when n.yes then o.id end desc,
    o.departs_at, o.trip_title, o.id
  limit least(greatest(coalesce(p_limit, 25), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

create or replace function api.agency_set_departure_seats(p_departure_id uuid, p_seats integer)
returns table (allocated integer, confirmed integer, held integer, available integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_agency uuid := (select private.my_agency_id());
  v_departure public.departures;
  v_unlimited boolean;
  v_confirmed integer;
  v_held integer;
begin
  select dp.* into v_departure
  from public.departures dp
  join public.trips t on t.id = dp.trip_id
  where dp.id = p_departure_id and v_agency is not null and t.agency_id = v_agency
  for update of dp;
  if not found then
    raise exception using message = 'not_found', detail = 'No such departure.';
  end if;
  if v_departure.status = 'cancelled' then
    raise exception using message = 'departure_cancelled', detail = 'This departure was cancelled.';
  end if;
  if v_departure.departs_at <= clock_timestamp() then
    raise exception using message = 'departure_departed', detail = 'This departure has already left.';
  end if;
  if p_seats is null or p_seats not between 0 and 500 then
    raise exception using message = 'invalid_seats', detail = json_build_object('min', 0, 'max', 500)::text;
  end if;

  select t.unlimited_seats into v_unlimited from public.trips t where t.id = v_departure.trip_id;
  select c.confirmed, c.held into v_confirmed, v_held from private.departure_seat_counts(p_departure_id) c;
  if not v_unlimited and p_seats < v_confirmed + v_held then
    raise exception using message = 'allocation_below_floor',
      detail = json_build_object('floor', v_confirmed + v_held, 'confirmed', v_confirmed, 'held', v_held)::text;
  end if;

  if p_seats <> v_departure.allocated_seats then
    update public.departures set allocated_seats = p_seats where id = p_departure_id;
  end if;

  return query
  select c.allocated, c.confirmed, c.held, greatest(c.available, 0)
  from private.departure_seat_counts(p_departure_id) c;
end;
$$;

-- Every departure of a trip with its seat counts, for admins and for the trip's own agency.
create or replace function api.admin_trip_departures(p_trip_id uuid)
returns table (
  id uuid, departs_at timestamptz, status text, allocated_seats integer, confirmed_seats integer,
  held_seats integer, available_seats integer, departed boolean, cancelled_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.departs_at, d.status, d.allocated_seats, c.confirmed, c.held, c.available,
    d.departs_at <= now(), d.cancelled_at
  from public.departures d
  cross join lateral private.departure_seat_counts(d.id) c
  where d.trip_id = p_trip_id and ((select private.is_admin()) or private.owns_trip(p_trip_id))
  order by d.departs_at, d.id
$$;

-- ============================================================================ policies
create policy trips_select_own on public.trips
  for select to authenticated
  using (agency_id = (select private.my_agency_id()));
create policy trips_insert_own on public.trips
  for insert to authenticated
  with check (agency_id = (select private.my_agency_id()));
create policy trips_update_own on public.trips
  for update to authenticated
  using (agency_id = (select private.my_agency_id()))
  with check (agency_id = (select private.my_agency_id()));
create policy trips_delete_own on public.trips
  for delete to authenticated
  using (agency_id = (select private.my_agency_id()));

create policy trip_media_select_own on public.trip_media
  for select to authenticated
  using (private.owns_trip(trip_id));
create policy trip_media_insert_own on public.trip_media
  for insert to authenticated
  with check (private.owns_trip(trip_id));
create policy trip_media_update_own on public.trip_media
  for update to authenticated
  using (private.owns_trip(trip_id))
  with check (private.owns_trip(trip_id));
create policy trip_media_delete_own on public.trip_media
  for delete to authenticated
  using (private.owns_trip(trip_id));

create policy departures_select_own on public.departures
  for select to authenticated
  using (private.owns_trip(trip_id));
create policy departures_insert_own on public.departures
  for insert to authenticated
  with check (private.owns_trip(trip_id));
create policy departures_update_own on public.departures
  for update to authenticated
  using (private.owns_trip(trip_id))
  with check (private.owns_trip(trip_id));

-- Storage: new files only, under the names the app prepares, in the agency's own trip folders, at
-- most 4 unused at a time, never a name already in use (as spec 0014 for agency files).
create policy media_agency_trip_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'media'
    and name ~ '^trips/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.jpg|\.mp4|-poster\.jpg)$'
    and private.owns_trip_folder(name)
    and not private.trip_file_in_use(name)
    and private.my_unused_trip_file_count() < 4
  );
create policy media_agency_trip_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'media'
    and name like 'trips/%'
    and private.owns_trip_folder(name)
  );
create policy media_agency_trip_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'media'
    and name like 'trips/%'
    and private.owns_trip_folder(name)
    and not private.trip_file_in_use(name)
  );

-- ============================================================================ function privileges
revoke all on function
  private.owns_trip(uuid),
  private.owns_trip_folder(text),
  private.trip_file_in_use(text),
  private.my_unused_trip_file_count()
  from public, anon, authenticated, service_role;
grant execute on function
  private.owns_trip(uuid),
  private.owns_trip_folder(text),
  private.trip_file_in_use(text),
  private.my_unused_trip_file_count()
  to authenticated;
