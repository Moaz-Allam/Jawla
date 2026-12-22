-- Spec 0024: a price per date (owner 2026-12-21).
--
-- A date (departure) may carry its own adult price and child price. Without one it follows the trip's
-- price, including later changes to it. Bookings keep the prices they were held at (rule 2 snapshot).
--
-- The rule lives once, in private.date_prices(trip, departure):
--   adult = the date's adult price, else the trip's;
--   child = the adult price when the trip has no child price (no child age), else the date's child
--           price, else the trip's child price.
-- Every scheduled date that has not left keeps child <= adult: the departures guard checks a date's own
-- prices, and private.check_trip_date_prices checks every date when the trip's prices or child age
-- change (date_price_conflict {date}). Each side reads the other's row FOR SHARE, so the two checks
-- cannot interleave; the bookings constraint child <= adult stays the backstop.
--
-- Who sees what (rule 3): no table grant changes. anon reads a date's prices only through
-- api.trip_departures and the lowest and highest open adult price per trip through
-- api.trip_price_ranges; admins and the trip's own agency read a date's own prices through
-- api.admin_trip_departures and write them through create_departures and update_departure (RLS and
-- the guard decide, as for seats). Price changes are allowed while a date has holds or bookings
-- (owner decision 3) and are audited (departure.updated).
--
-- New guard codes (P0001): no_child_price, date_price_conflict {date}.

-- ============================================================================ columns (AC-1)
alter table public.departures
  add column adult_price_piasters integer
    constraint departures_adult_price_range check (
      adult_price_piasters between 100 and 100000000 and adult_price_piasters % 100 = 0
    ),
  add column child_price_piasters integer
    constraint departures_child_price_range check (
      child_price_piasters between 100 and 100000000 and child_price_piasters % 100 = 0
    );

comment on column public.departures.adult_price_piasters is
  'Spec 0024: this date''s own adult price (whole pounds, in piasters); empty means the trip''s price.';
comment on column public.departures.child_price_piasters is
  'Spec 0024: this date''s own child price, only for a trip with a child price; empty means the trip''s child price.';

-- ============================================================================ the rule (one place)
create function private.date_prices(p_trip public.trips, p_departure public.departures)
returns table (adult integer, child integer)
language sql
immutable
set search_path = ''
as $$
  select
    coalesce(p_departure.adult_price_piasters, p_trip.price_per_person_piasters),
    case
      when p_trip.child_max_age is null
        then coalesce(p_departure.adult_price_piasters, p_trip.price_per_person_piasters)
      else coalesce(p_departure.child_price_piasters, p_trip.child_price_per_person_piasters)
    end
$$;

comment on function private.date_prices(public.trips, public.departures) is
  'Spec 0024: the adult and child price a date sells at. The only place the rule lives.';

-- ============================================================================ departures guard (AC-1, AC-2)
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
  v_trip public.trips;
  v_adult integer;
  v_child integer;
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

  -- Spec 0024 AC-1, AC-2: a date's own prices. A child price needs a trip with a child price, and a
  -- scheduled date never asks more for a child than for an adult. The trip row is read FOR SHARE so a
  -- trip price change (checked by private.check_trip_date_prices) and this write cannot interleave.
  if new.status = 'scheduled' and (tg_op = 'INSERT'
    or new.adult_price_piasters is distinct from old.adult_price_piasters
    or new.child_price_piasters is distinct from old.child_price_piasters) then
    select t.* into v_trip from public.trips t where t.id = new.trip_id for share;
    if new.child_price_piasters is not null and v_trip.child_max_age is null then
      raise exception using message = 'no_child_price', detail = 'A date has a child price only when its trip has one.';
    end if;
    select p.adult, p.child into v_adult, v_child from private.date_prices(v_trip, new) p;
    if v_child > v_adult then
      raise exception using message = 'date_price_conflict', detail = json_build_object('date', local_date)::text;
    end if;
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

-- ============================================================================ trip side (AC-2)
-- A change to the trip's adult price, child price, or child age may not leave a scheduled date that
-- has not left asking more for a child than for an adult. The earliest such date is named.
create function private.check_trip_date_prices()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_date text;
begin
  -- A trip that stops pricing children drops its dates' own child prices too (audited per date), so
  -- an old date child price never comes back on its own if a child price is set again later.
  -- Cancelled and departed dates never sell again and the departures guard refuses to touch them.
  if new.child_max_age is null and old.child_max_age is not null then
    update public.departures d set child_price_piasters = null
    where d.trip_id = new.id and d.child_price_piasters is not null
      and d.status = 'scheduled' and d.departs_at > clock_timestamp();
  end if;

  select to_char(d.departs_at at time zone 'Africa/Cairo', 'YYYY-MM-DD') into v_date
  from public.departures d
  cross join lateral private.date_prices(new, d) p
  where d.trip_id = new.id and d.status = 'scheduled' and d.departs_at > now() and p.child > p.adult
  order by d.departs_at, d.id
  limit 1
  for share of d;
  if v_date is not null then
    raise exception using message = 'date_price_conflict', detail = json_build_object('date', v_date)::text;
  end if;
  return null;
end;
$$;

create trigger trips_date_prices
  after update of price_per_person_piasters, child_price_per_person_piasters, child_max_age on public.trips
  for each row
  when (
    new.price_per_person_piasters is distinct from old.price_per_person_piasters
    or new.child_price_per_person_piasters is distinct from old.child_price_per_person_piasters
    or new.child_max_age is distinct from old.child_max_age
  )
  execute function private.check_trip_date_prices();

-- ============================================================================ audit (AC-1)
drop trigger departures_audit on public.departures;
create trigger departures_audit
  after insert or update or delete on public.departures
  for each row execute function private.audit_row_change(
    'departure', 'departs_at,allocated_seats,status,adult_price_piasters,child_price_piasters'
  );

-- ============================================================================ writes (AC-3)
-- As before, plus the date's prices: one adult and one child price for every date added together,
-- or none (null) to follow the trip. Run as the caller, so RLS and the guard decide.
drop function public.create_departures(uuid, date[], time, integer);
create function public.create_departures(
  p_trip_id uuid,
  p_dates date[],
  p_local_time time,
  p_seats integer,
  p_adult_price integer default null,
  p_child_price integer default null
)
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
    insert into public.departures (trip_id, departs_at, allocated_seats, adult_price_piasters, child_price_piasters)
    select p_trip_id, i, p_seats, p_adult_price, p_child_price from unnest(instants) i
    returning *;
end;
$$;

-- New Cairo date, time, seats, and prices for one date (null prices follow the trip). Both prices are
-- always written: a caller that leaves them out clears the date's own prices (the app always sends both).
drop function public.update_departure(uuid, date, time, integer);
create function public.update_departure(
  p_id uuid,
  p_local_date date,
  p_local_time time,
  p_seats integer,
  p_adult_price integer default null,
  p_child_price integer default null
)
returns public.departures
language plpgsql
security invoker
set search_path = ''
as $$
declare
  result public.departures;
begin
  update public.departures
    set departs_at = private.cairo_instant(p_local_date, p_local_time), allocated_seats = p_seats,
      adult_price_piasters = p_adult_price, child_price_piasters = p_child_price
    where id = p_id
    returning * into result;
  if not found then
    raise exception using message = 'not_found', detail = 'No such departure.';
  end if;
  return result;
end;
$$;

-- ============================================================================ the hold and its snapshot (AC-4)
create or replace function api.checkout_create_hold(
  p_departure_id uuid,
  p_adults integer,
  p_children integer,
  p_client_hash text,
  p_locale text,
  p_hold_minutes integer,
  p_cutoff_hours integer,
  p_max_travelers integer,
  p_max_active_holds integer,
  p_commission_bps integer,
  p_free_cancellation_hours integer,
  p_analytics_id text default null
)
returns table (booking_id uuid, booking_reference text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Crockford's alphabet: no I, L, O, or U, so a reference read aloud or copied by hand survives.
  alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_departure public.departures;
  v_trip public.trips;
  v_agency_disabled_at timestamptz;
  v_seats integer := coalesce(p_adults, 0) + coalesce(p_children, 0);
  v_active integer;
  v_retry_at timestamptz;
  v_available integer;
  v_fees jsonb;
  v_bytes bytea;
  v_reference text;
  v_id uuid;
  v_expires timestamptz := now() + make_interval(mins => p_hold_minutes);
  v_attempts integer := 0;
  v_constraint text;
  v_adult integer;
  v_child integer;
begin
  if p_client_hash is null or p_client_hash !~ '^[0-9a-f]{64}$' then
    raise exception using message = 'invalid_client_hash', detail = 'A hold needs the keyed hash of the network address.';
  end if;
  if p_locale is null or p_locale not in ('en', 'ar')
    or p_hold_minutes is null or p_hold_minutes not between 1 and 60
    or p_cutoff_hours is null or p_cutoff_hours not between 0 and 168
    or p_max_travelers is null or p_max_travelers not between 1 and 10
    or p_max_active_holds is null or p_max_active_holds < 1
    or p_commission_bps is null or p_commission_bps not between 0 and 10000
    or p_free_cancellation_hours is null or p_free_cancellation_hours not between 0 and 720
    or (p_analytics_id is not null and char_length(p_analytics_id) not between 1 and 200) then
    raise exception using message = 'invalid_settings', detail = 'Checkout settings out of range.';
  end if;

  -- Two tabs from one address wait for each other here, so the active holds count cannot be raced.
  perform pg_advisory_xact_lock(hashtextextended('checkout-hold:' || p_client_hash, 0));

  select d.* into v_departure from public.departures d where d.id = p_departure_id for update;
  if v_departure.id is null then
    raise exception using message = 'departure_closed', detail = 'No such departure.';
  end if;
  select t.* into v_trip from public.trips t where t.id = v_departure.trip_id;
  select a.disabled_at into v_agency_disabled_at from public.agencies a where a.id = v_trip.agency_id;
  if v_trip.status <> 'published' or v_agency_disabled_at is not null
    or v_departure.status <> 'scheduled'
    or v_departure.departs_at <= now() + make_interval(hours => p_cutoff_hours) then
    raise exception using message = 'departure_closed', detail = 'This departure is not on sale.';
  end if;

  if p_adults is null or p_children is null or p_adults < 1 or p_children < 0 or v_seats > p_max_travelers then
    raise exception using message = 'invalid_travelers', detail = json_build_object('max', p_max_travelers)::text;
  end if;

  select count(*)::integer, min(b.hold_expires_at) into v_active, v_retry_at
  from public.bookings b
  where b.client_hash = p_client_hash
    and b.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING')
    and b.hold_expires_at > now();
  if v_active >= p_max_active_holds then
    raise exception using message = 'too_many_holds', detail = json_build_object('retry_at', v_retry_at)::text;
  end if;

  select c.available into v_available from private.departure_seat_counts(v_departure.id) c;
  if v_available < v_seats then
    raise exception using message = 'seats_unavailable', detail = json_build_object('available', greatest(v_available, 0))::text;
  end if;

  -- Spec 0024: the date's own prices, else the trip's (one rule, private.date_prices).
  select p.adult, p.child into v_adult, v_child from private.date_prices(v_trip, v_departure) p;

  -- The mandatory fees paid on site, in the trip's order, as the tourist saw them.
  select coalesce(
    jsonb_agg(
      jsonb_build_object('label', e.item ->> 'label', 'per', e.item ->> 'per', 'amount_piasters', e.item -> 'amount_piasters')
      order by e.ordinality
    ),
    '[]'::jsonb
  )
  into v_fees
  from jsonb_array_elements(v_trip.extra_costs) with ordinality as e (item, ordinality)
  where (e.item ->> 'mandatory')::boolean;

  loop
    v_bytes := extensions.gen_random_bytes(6);
    v_reference := 'BK-';
    for i in 0..5 loop
      v_reference := v_reference || substr(alphabet, get_byte(v_bytes, i) % 32 + 1, 1);
    end loop;
    begin
      insert into public.bookings (
        reference, trip_id, departure_id, agency_id, status, adults, children,
        adult_price_piasters, child_price_piasters, total_piasters, currency, commission_bps,
        departs_at, mandatory_fees, free_cancellation_hours, hold_expires_at, locale, client_hash, analytics_id
      ) values (
        v_reference, v_trip.id, v_departure.id, v_trip.agency_id, 'CHECKOUT_HOLD', p_adults, p_children,
        v_adult,
        v_child,
        p_adults * v_adult + p_children * v_child,
        'EGP', p_commission_bps, v_departure.departs_at, v_fees, p_free_cancellation_hours, v_expires,
        p_locale, p_client_hash, p_analytics_id
      )
      returning id into v_id;
      exit;
    exception when unique_violation then
      -- A reference already taken (1 in a billion per booking): draw again, a few times at most.
      get stacked diagnostics v_constraint = constraint_name;
      v_attempts := v_attempts + 1;
      if v_constraint is distinct from 'bookings_reference_key' or v_attempts >= 5 then
        raise;
      end if;
    end;
  end loop;

  return query select v_id, v_reference, v_expires;
end;
$$;

create or replace function private.guard_bookings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_departure public.departures;
  v_adult integer;
  v_child integer;
  v_caller text := private.caller_kind();
  -- `seats` is generated (not yet computed in a BEFORE trigger) and can never be written anyway.
  v_fixed text[] := array['status', 'cancelled_by', 'cancelled_at', 'cancellation_reason', 'updated_at', 'seats'];
begin
  if v_caller = 'user' or (v_caller = 'admin' and tg_op <> 'UPDATE') then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Bookings change only through the checkout and admin functions.';
  end if;

  -- Admin cancel (spec 0009 AC-12): reachable only through api.admin_cancel_booking, since admins hold
  -- no write grant on bookings. A confirmed booking whose departure + 24 hours has not passed moves to
  -- the cancelled state of its initiator; nothing else on the row changes; confirmed_at stays.
  if v_caller = 'admin' then
    if old.status <> 'CONFIRMED'
      or (new.status, new.cancelled_by) not in (
        ('CUSTOMER_CANCELLED', 'customer'), ('AGENCY_CANCELLED', 'agency'), ('ADMIN_CANCELLED', 'admin'))
      or new.cancelled_by is null
      or new.cancellation_reason is null
      or (old.departs_at + interval '24 hours' <= clock_timestamp()
        and not private.departure_cancelled(old.departure_id))
      -- Set only by api.admin_cancel_booking for this booking (security review 11): a future write
      -- grant on bookings could never reach this branch.
      or current_setting('leal.admin_cancel', true) is distinct from new.id::text then
      raise exception using message = 'invalid_transition', detail = 'An admin only cancels a confirmed booking before departure + 24 hours, or any time once its departure was cancelled.';
    end if;
    if (to_jsonb(new) - v_fixed) is distinct from (to_jsonb(old) - v_fixed) then
      raise exception using message = 'immutable_column', detail = 'An admin cancel changes only the status and the cancellation.';
    end if;
    new.cancelled_at := now();
    new.confirmed_at := old.confirmed_at;
    new.updated_at := now();
    return new;
  end if;

  if tg_op = 'DELETE' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Bookings are never deleted.';
  end if;

  if tg_op = 'INSERT' then
    if new.status is distinct from 'CHECKOUT_HOLD' then
      raise exception using message = 'invalid_transition', detail = 'A booking starts as a checkout hold.';
    end if;
    select d.* into v_departure from public.departures d where d.id = new.departure_id;
    select t.* into v_trip from public.trips t where t.id = new.trip_id;
    select p.adult, p.child into v_adult, v_child from private.date_prices(v_trip, v_departure) p;
    if v_departure.id is null or v_trip.id is null
      or v_departure.trip_id <> v_trip.id
      or v_trip.agency_id <> new.agency_id
      or new.departs_at is distinct from v_departure.departs_at
      or new.adult_price_piasters is distinct from v_adult
      or new.child_price_piasters is distinct from v_child then
      raise exception using message = 'invalid_snapshot', detail = 'A booking carries its date''s prices and its departure''s time.';
    end if;
    new.hold_extended := false;
    new.token_version := 1;
    new.confirmed_at := null;
    new.cancelled_at := null;
    new.cancelled_by := null;
    new.cancellation_reason := null;
    new.confirmation_email_sent_at := null;
    new.ops_email_sent_at := null;
    new.refund_email_sent_at := null;
    new.cancellation_email_sent_at := null;
    new.details_erased_at := null;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE
  if new.id is distinct from old.id or new.reference is distinct from old.reference
    or new.trip_id is distinct from old.trip_id or new.departure_id is distinct from old.departure_id
    or new.agency_id is distinct from old.agency_id
    or new.adults is distinct from old.adults or new.children is distinct from old.children
    or new.adult_price_piasters is distinct from old.adult_price_piasters
    or new.child_price_piasters is distinct from old.child_price_piasters
    or new.total_piasters is distinct from old.total_piasters or new.currency is distinct from old.currency
    or new.commission_bps is distinct from old.commission_bps or new.departs_at is distinct from old.departs_at
    or new.mandatory_fees is distinct from old.mandatory_fees
    or new.free_cancellation_hours is distinct from old.free_cancellation_hours
    or new.locale is distinct from old.locale or new.analytics_id is distinct from old.analytics_id
    or new.token_version is distinct from old.token_version or new.created_at is distinct from old.created_at
    or (new.client_hash is distinct from old.client_hash and new.client_hash is not null)
    or (old.confirmation_email_sent_at is not null and new.confirmation_email_sent_at is distinct from old.confirmation_email_sent_at)
    or (old.ops_email_sent_at is not null and new.ops_email_sent_at is distinct from old.ops_email_sent_at)
    or (old.refund_email_sent_at is not null and new.refund_email_sent_at is distinct from old.refund_email_sent_at)
    or (old.cancellation_email_sent_at is not null and new.cancellation_email_sent_at is distinct from old.cancellation_email_sent_at)
    or (old.details_erased_at is not null and new.details_erased_at is distinct from old.details_erased_at) then
    raise exception using message = 'immutable_column', detail = 'A booking''s snapshot and identity never change.';
  end if;

  if new.status is distinct from old.status then
    if old.status = 'CHECKOUT_HOLD' and new.status = 'PAYMENT_PENDING' then
      if new.hold_expires_at <= now()
        or new.lead_email is null or new.lead_phone is null or new.lead_nationality is null
        or (select count(*) from public.booking_travelers t where t.booking_id = new.id) <> new.adults + new.children
        or not exists (
          select 1 from public.payments p where p.booking_id = new.id and p.status in ('CREATED', 'PENDING')
        ) then
        raise exception using message = 'invalid_transition', detail = 'Payment starts during an active hold, with details, for an open payment.';
      end if;
    elsif old.status = 'PAYMENT_PENDING' and new.status = 'CHECKOUT_HOLD' then
      if exists (select 1 from public.payments p where p.booking_id = new.id and p.status in ('CREATED', 'PENDING')) then
        raise exception using message = 'invalid_transition', detail = 'A booking with an open payment stays PAYMENT_PENDING.';
      end if;
    elsif old.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') and new.status = 'CONFIRMED' then
      if not exists (select 1 from public.payments p where p.booking_id = new.id and p.status = 'PAID') then
        raise exception using message = 'invalid_transition', detail = 'A booking is confirmed only by a verified paid payment.';
      end if;
      new.confirmed_at := now();
      new.client_hash := null;
    elsif old.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') and new.status = 'ADMIN_CANCELLED' then
      if new.cancelled_by is distinct from 'system' or new.cancellation_reason is null
        or not exists (
          select 1 from public.payments p where p.booking_id = new.id and p.status in ('PAID', 'REFUND_PENDING', 'REFUNDED')
        ) then
        raise exception using message = 'invalid_transition', detail = 'In this spec only the system cancels, for a paid booking it refunds.';
      end if;
      new.cancelled_at := now();
      new.client_hash := null;
      new.confirmed_at := old.confirmed_at;
    elsif old.status = 'CONFIRMED' and new.status = 'COMPLETED' then
      -- Spec 0009 AC-6: the operations job, once departure + 24 hours has passed.
      if old.departs_at + interval '24 hours' > now() then
        raise exception using message = 'invalid_transition', detail = 'A booking completes 24 hours after departure.';
      end if;
    else
      raise exception using message = 'invalid_transition', detail = 'That booking status change is not allowed.';
    end if;
  elsif new.confirmed_at is distinct from old.confirmed_at or new.cancelled_at is distinct from old.cancelled_at
    or new.cancelled_by is distinct from old.cancelled_by
    or new.cancellation_reason is distinct from old.cancellation_reason then
    raise exception using message = 'immutable_column', detail = 'Outcome columns change only with the status.';
  end if;

  if new.status = 'CONFIRMED' and old.status <> 'CONFIRMED'
    and (new.cancelled_at is not null or new.cancelled_by is not null or new.cancellation_reason is not null) then
    raise exception using message = 'invalid_transition', detail = 'A confirmed booking is not cancelled.';
  end if;

  if (new.hold_expires_at is distinct from old.hold_expires_at or new.hold_extended is distinct from old.hold_extended)
    and old.status not in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') then
    raise exception using message = 'invalid_transition', detail = 'Only a hold has a hold time.';
  end if;
  if old.hold_extended and not new.hold_extended then
    raise exception using message = 'invalid_transition', detail = 'A hold is extended once, for good.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- ============================================================================ reads (AC-5, AC-10)
-- Every date of a trip with its seat counts and its own prices (null: the trip's), for admins and the
-- trip's own agency.
drop function api.admin_trip_departures(uuid);
create function api.admin_trip_departures(p_trip_id uuid)
returns table (
  id uuid, departs_at timestamptz, status text, allocated_seats integer, confirmed_seats integer,
  held_seats integer, available_seats integer, departed boolean, cancelled_at timestamptz,
  adult_price_piasters integer, child_price_piasters integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.departs_at, d.status, d.allocated_seats, c.confirmed, c.held, c.available,
    d.departs_at <= now(), d.cancelled_at, d.adult_price_piasters, d.child_price_piasters
  from public.departures d
  cross join lateral private.departure_seat_counts(d.id) c
  where d.trip_id = p_trip_id and ((select private.is_admin()) or private.owns_trip(p_trip_id))
  order by d.departs_at, d.id
$$;

-- What the public trip page shows: as before, plus each date's selling prices.
drop function api.trip_departures(uuid, integer);
create function api.trip_departures(p_trip_id uuid, p_cutoff_hours integer)
returns table (
  id uuid, departs_at timestamptz, available_seats integer, adult_price_piasters integer,
  child_price_piasters integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.departs_at, c.available, p.adult, p.child
  from public.departures d
  join public.trips t on t.id = d.trip_id
  join public.agencies a on a.id = t.agency_id
  cross join lateral private.departure_seat_counts(d.id) c
  cross join lateral private.date_prices(t, d) p
  where d.trip_id = p_trip_id
    and t.status = 'published' and a.disabled_at is null
    and d.status = 'scheduled'
    and d.departs_at > now() + make_interval(hours => least(greatest(coalesce(p_cutoff_hours, 24), 0), 168))
  order by d.departs_at, d.id
  limit 60
$$;

-- AC-5: for every visible trip, the lowest and highest adult price among its open dates with a free
-- seat (the 60 earliest open dates, the ones the trip page lists). Trips without one are left out:
-- their card shows the trip price. Cards, the price filter and sort, and Compare read this.
create function api.trip_price_ranges(p_cutoff_hours integer)
returns table (trip_id uuid, min_adult_piasters integer, max_adult_piasters integer)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, min(p.adult), max(p.adult)
  from public.trips t
  join public.agencies a on a.id = t.agency_id
  cross join lateral (
    select d as dep, d.id
    from public.departures d
    where d.trip_id = t.id
      and d.status = 'scheduled'
      and d.departs_at > now() + make_interval(hours => least(greatest(coalesce(p_cutoff_hours, 24), 0), 168))
    order by d.departs_at, d.id
    limit 60
  ) w
  cross join lateral private.departure_seat_counts(w.id) c
  cross join lateral private.date_prices(t, w.dep) p
  where t.status = 'published' and a.disabled_at is null and c.available > 0 and p.adult is not null
  group by t.id
$$;

-- ============================================================================ function privileges
revoke all on function
  private.date_prices(public.trips, public.departures),
  private.check_trip_date_prices(),
  public.create_departures(uuid, date[], time, integer, integer, integer),
  public.update_departure(uuid, date, time, integer, integer, integer),
  api.admin_trip_departures(uuid),
  api.trip_departures(uuid, integer),
  api.trip_price_ranges(integer)
  from public, anon, authenticated, service_role;

grant execute on function
  public.create_departures(uuid, date[], time, integer, integer, integer),
  public.update_departure(uuid, date, time, integer, integer, integer),
  api.admin_trip_departures(uuid)
  to authenticated;
grant execute on function api.trip_departures(uuid, integer) to anon, authenticated;
grant execute on function api.trip_price_ranges(integer) to anon;
