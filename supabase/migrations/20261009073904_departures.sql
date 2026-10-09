-- Position 03 (spec 0004 slice 03): departures and live seats, plus the trip child price.
--
-- Who sees what (AC-6, AC-7, rule 3):
--   anon           nothing on the departures table; api.trip_departures() returns the scheduled
--                  departures of a visible trip beyond the sales cutoff, with available seats only.
--                  The two child price columns of trips join anon's column grants.
--   agency user    nothing new (position 07 adds the agency's own departures).
--   admin          read, create, and change departures through RLS and the guard below;
--                  api.admin_trip_departures() adds the seat counts for every departure of a trip.
--
-- The `api` schema (owner decision 2026-10-09, spec 0004): security definer functions the API may
-- call live here, exposed through PostgREST next to `public`, so `public` keeps no definer function
-- (pgTAP 010) and `private` stays unexposed. Functions only, never tables; each one's execute grant
-- is listed in pgTAP 005, which fails on any function or grant not on its list.
--
-- Seats (rule 1): available = allocated - confirmed - active holds, always computed by
-- private.departure_seat_counts() and never stored. Bookings arrive with slice 04, so this migration
-- ships the counter returning zero confirmed and zero held seats; the checkout_holds migration
-- replaces it with the real count. Seat changes are UPDATEs, which hold the departure's row lock
-- while the guard checks the floor; slice 04's hold function takes the same lock (`for update`), so
-- the floor check and hold creation never interleave.
--
-- Times (Q16): departures are always Africa/Cairo. Admins enter a Cairo date and time; Postgres turns
-- them into an instant, refusing a local time that a daylight saving change skips or repeats.
--
-- Guard codes (P0001, the code as message; JSON detail where the UI needs numbers):
-- departure_in_past {date}, departure_exists {date}, invalid_seats {min, max}, too_many_dates {max},
-- invalid_local_time {date}, departure_has_bookings {taken}, allocation_below_floor {floor},
-- departure_departed, invalid_transition, immutable_column, not_found, forbidden (42501).

-- ============================================================================ api schema
create schema api;
comment on schema api is
  'Security definer functions callable through the API (spec 0004). Functions only; every grant is listed in pgTAP 005.';
grant usage on schema api to anon, authenticated, service_role;

-- ============================================================================ trips: child price (AC-8)
alter table public.trips
  add column child_price_per_person_piasters integer
    constraint trips_child_price_range check (
      child_price_per_person_piasters between 100 and 100000000 and child_price_per_person_piasters % 100 = 0
    ),
  add column child_max_age smallint
    constraint trips_child_max_age_range check (child_max_age between 1 and 17),
  add constraint trips_child_price_pair check ((child_price_per_person_piasters is null) = (child_max_age is null)),
  add constraint trips_child_price_not_above_adult check (
    child_price_per_person_piasters is null or price_per_person_piasters is null
    or child_price_per_person_piasters <= price_per_person_piasters
  );

comment on column public.trips.child_price_per_person_piasters is
  'Optional child price (spec 0004 AC-8, Q15); when empty, children pay the adult price.';
comment on column public.trips.child_max_age is
  'Oldest age that counts as a child; set exactly when the child price is set.';

grant select (child_price_per_person_piasters, child_max_age) on public.trips to anon;

drop trigger trips_audit on public.trips;
create trigger trips_audit
  after insert or update or delete on public.trips
  for each row execute function private.audit_row_change(
    'trip',
    'status,title,slug,price_per_person_piasters,duration_hours,duration_days,duration_nights,destination_id,extra_costs,child_price_per_person_piasters,child_max_age'
  );

-- ============================================================================ departures (AC-1)
create table public.departures (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  departs_at timestamptz not null,
  allocated_seats integer not null
    constraint departures_allocated_range check (allocated_seats between 0 and 500),
  status text not null default 'scheduled'
    constraint departures_status check (status in ('scheduled', 'cancelled')),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  constraint departures_cancelled_at check ((status = 'cancelled') = (cancelled_at is not null))
);

comment on table public.departures is
  'Dated departures of a trip with a seat allocation (spec 0004). Seats taken are computed from bookings, never stored. Never deleted (except with a never published draft trip).';

-- Two scheduled departures of one trip never share a time (the guard says which date; this is the
-- backstop for two admins saving at once).
create unique index departures_trip_scheduled_key on public.departures (trip_id, departs_at)
  where status = 'scheduled';
create index departures_trip_departs_idx on public.departures (trip_id, departs_at);

alter table public.departures enable row level security;

revoke all on public.departures from anon, authenticated, service_role;
grant select, insert, update on public.departures to authenticated;

-- ============================================================================ functions
-- A Cairo wall clock date and time as an instant. Refuses a time the spring change skips (it would
-- come back as a different local time) and a time the autumn change repeats (an hour earlier or
-- later also reads as the same local time), so a departure is never an hour off.
create function private.cairo_instant(p_date date, p_time time)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  local_ts timestamp := p_date + p_time;
  instant timestamptz := (p_date + p_time) at time zone 'Africa/Cairo';
begin
  if (instant at time zone 'Africa/Cairo') <> local_ts
    or ((instant + interval '1 hour') at time zone 'Africa/Cairo') = local_ts
    or ((instant - interval '1 hour') at time zone 'Africa/Cairo') = local_ts then
    raise exception using message = 'invalid_local_time', detail = json_build_object('date', p_date::text)::text;
  end if;
  return instant;
end;
$$;

-- Allocated, confirmed, held, and available seats of one departure (rule 1). Slice 03: no bookings
-- table yet, so nothing is confirmed or held. Replaced by the checkout_holds migration.
create function private.departure_seat_counts(p_departure_id uuid)
returns table (allocated integer, confirmed integer, held integer, available integer)
language sql
stable
security definer
set search_path = ''
as $$
  select d.allocated_seats, 0, 0, d.allocated_seats
  from public.departures d
  where d.id = p_departure_id
$$;

-- AC-1 to AC-5. Only admins (or `system`) write. Inserts start scheduled, in the future, with 1 to
-- 500 seats. Updates keep the trip and creation fields, refuse anything once cancelled or departed,
-- allow only scheduled -> cancelled, move or cancel only with no confirmed and no held seats, and
-- never let seats drop below confirmed + held (rule 1). cancelled_at changes only by cancelling.
create function private.guard_departures()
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
  if private.caller_kind() = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change departures.';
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

-- AC-2: several Cairo dates at one time and seat count, all or nothing. Runs as the caller, so RLS
-- and the guard decide; the refusal's detail names the failing date.
create function public.create_departures(p_trip_id uuid, p_dates date[], p_local_time time, p_seats integer)
returns setof public.departures
language plpgsql
security invoker
set search_path = ''
as $$
declare
  d date;
  duplicate date;
  instants timestamptz[] := '{}';
begin
  if coalesce(cardinality(p_dates), 0) > 30 then
    raise exception using message = 'too_many_dates', detail = json_build_object('max', 30)::text;
  end if;

  select x into duplicate from unnest(p_dates) x group by x having count(*) > 1 order by x limit 1;
  if duplicate is not null then
    raise exception using message = 'departure_exists', detail = json_build_object('date', duplicate::text)::text;
  end if;

  foreach d in array coalesce(p_dates, '{}') loop
    instants := instants || private.cairo_instant(d, p_local_time);
  end loop;

  return query
    insert into public.departures (trip_id, departs_at, allocated_seats)
    select p_trip_id, i, p_seats from unnest(instants) i
    returning *;
end;
$$;

-- AC-3, AC-4: new Cairo date, time, and seats for one departure (the guard decides what may change).
create function public.update_departure(p_id uuid, p_local_date date, p_local_time time, p_seats integer)
returns public.departures
language plpgsql
security invoker
set search_path = ''
as $$
declare
  result public.departures;
begin
  update public.departures
    set departs_at = private.cairo_instant(p_local_date, p_local_time), allocated_seats = p_seats
    where id = p_id
    returning * into result;
  if not found then
    raise exception using message = 'not_found', detail = 'No such departure.';
  end if;
  return result;
end;
$$;

-- AC-6: every departure of a trip with its seat counts, for admins only (anyone else gets no rows).
-- `departed` uses the database clock, never the browser's.
create function api.admin_trip_departures(p_trip_id uuid)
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
  where d.trip_id = p_trip_id and (select private.is_admin())
  order by d.departs_at, d.id
$$;

-- AC-7: what the public trip page shows. Only a published trip of an active agency, only scheduled
-- departures leaving after now + the sales cutoff (clamped to 0 to 168 hours; the hold function
-- enforces the real cutoff), at most 60, with available seats and nothing else.
create function api.trip_departures(p_trip_id uuid, p_cutoff_hours integer)
returns table (id uuid, departs_at timestamptz, available_seats integer)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.departs_at, c.available
  from public.departures d
  join public.trips t on t.id = d.trip_id
  join public.agencies a on a.id = t.agency_id
  cross join lateral private.departure_seat_counts(d.id) c
  where d.trip_id = p_trip_id
    and t.status = 'published' and a.disabled_at is null
    and d.status = 'scheduled'
    and d.departs_at > now() + make_interval(hours => least(greatest(coalesce(p_cutoff_hours, 24), 0), 168))
  order by d.departs_at, d.id
  limit 60
$$;

-- ============================================================================ triggers
create trigger departures_guard
  before insert or update or delete on public.departures
  for each row execute function private.guard_departures();
-- departure.created, departure.updated (the brief's "inventory changed"), departure.cancelled.
create trigger departures_audit
  after insert or update or delete on public.departures
  for each row execute function private.audit_row_change('departure', 'departs_at,allocated_seats,status');

-- ============================================================================ policies
create policy departures_select_admin on public.departures
  for select to authenticated
  using ((select private.is_admin()));
create policy departures_insert_admin on public.departures
  for insert to authenticated
  with check ((select private.is_admin()));
create policy departures_update_admin on public.departures
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ============================================================================ function privileges
-- Supabase grants new functions to PUBLIC, anon, and authenticated by default: revoke everything,
-- then grant exactly what the spec lists.
revoke all on function
  private.cairo_instant(date, time),
  private.departure_seat_counts(uuid),
  private.guard_departures(),
  public.create_departures(uuid, date[], time, integer),
  public.update_departure(uuid, date, time, integer),
  api.admin_trip_departures(uuid),
  api.trip_departures(uuid, integer)
  from public, anon, authenticated, service_role;

grant execute on function
  private.cairo_instant(date, time),
  public.create_departures(uuid, date[], time, integer),
  public.update_departure(uuid, date, time, integer),
  api.admin_trip_departures(uuid)
  to authenticated;
grant execute on function api.trip_departures(uuid, integer) to anon, authenticated;
