-- Position 07 (spec 0007): the agency portal. Five `api` security definer functions are the agency's
-- only door (its profile and contacts, its trips, its departures with live seats, its bookings with
-- the lead traveler's name and phone in a 168 hour window, and one seat write); the departures guard
-- lets an agency change only `allocated_seats` of its own upcoming departures; the `agency_contacts`
-- select policy becomes admin only, so our internal notes stop reaching the agency. No new table,
-- column, or table grant.
--
-- Every function scopes to `private.my_agency_id()` (empty for an admin, a login on a temporary
-- password, and a disabled agency or user) and to trips with status published or unpublished.
-- Clamps (page size 1 to 100, seats 0 to 500) and the contact window live here, never in a caller's
-- parameters.

-- ============================================================================ reads (AC-3 to AC-10)
create function api.agency_profile()
returns table (
  name text, name_ar text, tagline text, office_area text, founded_year smallint, logo_path text,
  phone text, whatsapp text, email text, contact_person text
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.name, a.name_ar, a.tagline, a.office_area, a.founded_year, a.logo_path,
    c.phone, c.whatsapp, c.email, c.contact_person
  from public.agencies a
  left join public.agency_contacts c on c.agency_id = a.id
  where a.id = (select private.my_agency_id())
$$;

create function api.agency_trips()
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
    and t.status in ('published', 'unpublished')
  order by t.title, t.id
$$;

-- Upcoming: scheduled and leaving after now, soonest first. Past: cancelled or left, newest first.
-- One departure by id ignores the other filters. Available seats never show below 0.
create function api.agency_departures(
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
      and t.status in ('published', 'unpublished')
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

-- Bookings that were ever confirmed. Upcoming (departure after now, soonest first), past (at or
-- before now, newest first), or recent (newest confirmation first, never contacts). A departure id
-- ignores the view's time and the trip. The lead's name and phone only for CONFIRMED or COMPLETED
-- bookings whose departure is later than now minus 168 hours (owner, 2026-10-14; spec 0007 AC-9).
create function api.agency_bookings(
  p_view text default 'upcoming',
  p_trip_id uuid default null,
  p_departure_id uuid default null,
  p_reference text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  reference text, trip_id uuid, trip_title text, departure_id uuid, departs_at timestamptz,
  adults smallint, children smallint, status text, confirmed_at timestamptz, cancelled_at timestamptz,
  lead_name text, lead_phone text, total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_view is null or p_view not in ('upcoming', 'past', 'recent') then
    raise exception using message = 'invalid_view', detail = 'The view is upcoming, past, or recent.';
  end if;

  return query
  select b.reference, b.trip_id, t.title, b.departure_id, dp.departs_at, b.adults, b.children, b.status,
    b.confirmed_at, b.cancelled_at,
    case when p_view <> 'recent' and b.status in ('CONFIRMED', 'COMPLETED')
           and dp.departs_at > now() - interval '168 hours'
      then (select bt.full_name from public.booking_travelers bt where bt.booking_id = b.id and bt.position = 1)
    end,
    case when p_view <> 'recent' and b.status in ('CONFIRMED', 'COMPLETED')
           and dp.departs_at > now() - interval '168 hours'
      then b.lead_phone
    end,
    count(*) over ()
  from public.bookings b
  join public.trips t on t.id = b.trip_id
  join public.departures dp on dp.id = b.departure_id
  where b.agency_id = (select private.my_agency_id())
    and t.status in ('published', 'unpublished')
    and b.confirmed_at is not null
    and (p_reference is null or b.reference = p_reference)
    and case
      when p_departure_id is not null then b.departure_id = p_departure_id
      when p_view = 'recent' then p_trip_id is null or b.trip_id = p_trip_id
      else (p_trip_id is null or b.trip_id = p_trip_id)
        and case when p_view = 'upcoming' then dp.departs_at > now() else dp.departs_at <= now() end
    end
  order by
    case when p_view = 'recent' then b.confirmed_at end desc,
    case when p_view = 'past' then dp.departs_at end desc,
    case when p_view = 'upcoming' then dp.departs_at end asc,
    b.reference
  limit least(greatest(coalesce(p_limit, 25), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

-- ============================================================================ the seat write (AC-6, AC-7)
-- Locks the departure row (checkout and payments take it after their own booking and payment locks,
-- so no new deadlock path), then refuses in the spec's order with `clock_timestamp()` (`now()` is the
-- transaction start and goes stale after a lock wait). Saving the current value writes nothing. The
-- update goes through the departures guard and its audit trigger (`departure.updated`, rule 7).
create function api.agency_set_departure_seats(p_departure_id uuid, p_seats integer)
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
  v_confirmed integer;
  v_held integer;
begin
  select dp.* into v_departure
  from public.departures dp
  join public.trips t on t.id = dp.trip_id
  where dp.id = p_departure_id and v_agency is not null and t.agency_id = v_agency
    and t.status in ('published', 'unpublished')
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

  select c.confirmed, c.held into v_confirmed, v_held from private.departure_seat_counts(p_departure_id) c;
  if p_seats < v_confirmed + v_held then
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

-- ============================================================================ guard (AC-12)
-- 0003 (departures migration) guard with one change at the top: a non admin caller passes only for an
-- UPDATE by an agency of its own published or unpublished trip's scheduled departure leaving after
-- `clock_timestamp()`, changing nothing but `allocated_seats`; the seat range and floor checks below
-- then apply as for admins. Every other non admin change still raises `forbidden`.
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
  v_agency uuid;
begin
  if private.caller_kind() = 'user' then
    v_agency := (select private.my_agency_id());
    if tg_op <> 'UPDATE'
      or v_agency is null
      or not exists (
        select 1 from public.trips t
        where t.id = old.trip_id and t.agency_id = v_agency and t.status in ('published', 'unpublished')
      )
      or old.status <> 'scheduled'
      or old.departs_at <= clock_timestamp()
      or (to_jsonb(new) - 'updated_at' - 'allocated_seats') is distinct from (to_jsonb(old) - 'updated_at' - 'allocated_seats') then
      raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change departures.';
    end if;
  end if;

  if tg_op = 'DELETE' then
    -- Reached only through a never published draft's delete (the trips guard refuses the rest),
    -- when the trip row is already gone.
    if exists (select 1 from public.trips t where t.id = old.trip_id) then
      raise exception using message = 'forbidden', errcode = '42501', detail = 'Departures are never deleted.';
    end if;
    return old;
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
    if old.departs_at <= now() then
      raise exception using message = 'departure_departed', detail = 'This departure has already left.';
    end if;

    select c.confirmed + c.held into taken from private.departure_seat_counts(old.id) c;
    moved := new.departs_at is distinct from old.departs_at;

    if (moved or new.status = 'cancelled') and taken > 0 then
      raise exception using message = 'departure_has_bookings', detail = json_build_object('taken', taken)::text;
    end if;
    if moved and new.departs_at <= now() then
      raise exception using message = 'departure_in_past', detail = json_build_object('date', local_date)::text;
    end if;
    if new.allocated_seats is distinct from old.allocated_seats then
      if new.allocated_seats is null or new.allocated_seats not between 0 and 500 then
        raise exception using message = 'invalid_seats', detail = json_build_object('min', 0, 'max', 500)::text;
      end if;
      if new.allocated_seats < taken then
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

-- ============================================================================ policy (AC-10)
-- Contacts reach the agency only through api.agency_profile(), which never returns `notes`.
drop policy agency_contacts_select on public.agency_contacts;
create policy agency_contacts_select_admin on public.agency_contacts
  for select to authenticated
  using ((select private.is_admin()));

-- ============================================================================ function privileges
revoke all on function
  api.agency_profile(),
  api.agency_trips(),
  api.agency_departures(uuid, boolean, uuid, integer, integer),
  api.agency_bookings(text, uuid, uuid, text, integer, integer),
  api.agency_set_departure_seats(uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function
  api.agency_profile(),
  api.agency_trips(),
  api.agency_departures(uuid, boolean, uuid, integer, integer),
  api.agency_bookings(text, uuid, uuid, text, integer, integer),
  api.agency_set_departure_seats(uuid, integer)
  to authenticated;
