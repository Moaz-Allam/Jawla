-- Position 04 (spec 0004 slice 04): checkout holds.
--
-- A hold is a booking row in CHECKOUT_HOLD with `hold_expires_at` (owner decision 2026-10-09). There
-- is no EXPIRED state (rule 5 keeps the brief's states): a hold whose time has passed simply stops
-- counting, with no job, and screens label it "Expired". Seats are always derived from booking rows
-- by private.departure_seat_counts(), replaced here with the real count (rule 1).
--
-- Who sees what (AC-18, rule 3):
--   anon, agency user   nothing on bookings, travelers, or rate limits (position 07 adds the agency's
--                       own minimal view); the public trip page keeps reading seats through
--                       api.trip_departures() only.
--   admin               reads bookings and travelers; writes none of them.
--   service role        the server, after Turnstile, the rate limits, and the checkout cookie: reads
--                       bookings, travelers, departures, trips, and destinations, and writes bookings
--                       only through the api.checkout_* functions below (no table write grants).
--
-- Locks: a hold takes a transaction advisory lock on the address hash (two tabs from one address
-- cannot race past the active holds limit), then the departure row (`for update`), the same lock a
-- seat change takes in the departures guard, so a hold and a seat change never interleave. Lock order
-- everywhere in spec 0004: booking -> payment -> departure.
--
-- Codes (P0001, the code as message, JSON detail where the page needs numbers): departure_closed,
-- invalid_travelers {max}, too_many_holds {retry_at}, seats_unavailable {available}, hold_expired,
-- invalid_state, invalid_email, invalid_phone, invalid_nationality, invalid_name, not_found,
-- invalid_snapshot, invalid_transition, immutable_column, forbidden (42501). invalid_client_hash and
-- invalid_settings mean a server bug, never a tourist mistake.

-- ============================================================================ pg_cron
-- The abandoned checkout purge (AC-17) runs daily inside the database.
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

-- ============================================================================ bookings (AC-13)
create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique
    constraint bookings_reference_format check (reference ~ '^BK-[0-9A-HJKMNP-TV-Z]{6}$'),
  trip_id uuid not null references public.trips (id) on delete restrict,
  departure_id uuid not null references public.departures (id) on delete restrict,
  agency_id uuid not null references public.agencies (id) on delete restrict,
  status text not null
    constraint bookings_status check (status in (
      'CHECKOUT_HOLD', 'PAYMENT_PENDING', 'CONFIRMED', 'COMPLETED',
      'CUSTOMER_CANCELLED', 'AGENCY_CANCELLED', 'ADMIN_CANCELLED'
    )),
  adults smallint not null constraint bookings_adults_min check (adults >= 1),
  children smallint not null constraint bookings_children_min check (children >= 0),
  seats smallint generated always as (adults + children) stored,
  adult_price_piasters integer not null constraint bookings_adult_price_positive check (adult_price_piasters > 0),
  child_price_piasters integer not null constraint bookings_child_price_positive check (child_price_piasters > 0),
  total_piasters integer not null,
  currency text not null default 'EGP' constraint bookings_currency check (currency = 'EGP'),
  commission_bps integer not null constraint bookings_commission_range check (commission_bps between 0 and 10000),
  departs_at timestamptz not null,
  mandatory_fees jsonb not null default '[]'
    constraint bookings_mandatory_fees_shape check (jsonb_typeof(mandatory_fees) = 'array'),
  free_cancellation_hours smallint not null
    constraint bookings_free_cancellation_hours_min check (free_cancellation_hours >= 0),
  hold_expires_at timestamptz not null,
  hold_extended boolean not null default false,
  locale text not null constraint bookings_locale check (locale in ('en', 'ar')),
  lead_email text
    constraint bookings_lead_email_format check (
      lead_email = lower(lead_email) and char_length(lead_email) <= 254 and lead_email ~ '^[^@[:space:]]+@[^@[:space:]]+$'
    ),
  lead_phone text constraint bookings_lead_phone_format check (lead_phone ~ '^\+[1-9][0-9]{7,14}$'),
  lead_nationality text constraint bookings_lead_nationality_format check (lead_nationality ~ '^[A-Z]{2}$'),
  token_version smallint not null default 1 constraint bookings_token_version_min check (token_version >= 1),
  client_hash text constraint bookings_client_hash_format check (client_hash ~ '^[0-9a-f]{64}$'),
  analytics_id text constraint bookings_analytics_id_length check (char_length(analytics_id) between 1 and 200),
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by text constraint bookings_cancelled_by check (cancelled_by in ('customer', 'agency', 'admin', 'system')),
  cancellation_reason text
    constraint bookings_cancellation_reason_length check (char_length(cancellation_reason) between 1 and 500),
  confirmation_email_sent_at timestamptz,
  ops_email_sent_at timestamptz,
  refund_email_sent_at timestamptz,
  details_erased_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Every person takes a seat; the database ceiling is 10, the hold function enforces the setting.
  constraint bookings_seats_range check (adults + children between 1 and 10),
  -- Rule 2: the total is exactly what the snapshotted prices say.
  constraint bookings_total_matches check (total_piasters = adults * adult_price_piasters + children * child_price_piasters),
  constraint bookings_child_price_not_above_adult check (child_price_piasters <= adult_price_piasters),
  -- A booking that went through needs a way to reach the lead traveler.
  constraint bookings_contact_complete check (
    status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING')
    or (lead_email is not null and lead_phone is not null and lead_nationality is not null)
  )
);

comment on table public.bookings is
  'Bookings, starting as 10 minute seat holds (spec 0004). Prices, fees, departure time, and cancellation hours are snapshots (rule 2). "Expired" is derived from hold_expires_at, never stored. Never deleted.';
comment on column public.bookings.client_hash is
  'Keyed hash of the network address for the active holds limit (AC-12). Cleared at confirmation and by the purge.';
comment on column public.bookings.analytics_id is
  'The tourist''s anonymous PostHog id (not personal data), so server events join the browser funnel.';
comment on column public.bookings.details_erased_at is
  'Set when the purge erased the travelers and contacts of an abandoned checkout (AC-17).';

create index bookings_departure_status_idx on public.bookings (departure_id, status);
create index bookings_client_hash_idx on public.bookings (client_hash) where client_hash is not null;
create index bookings_hold_expires_idx on public.bookings (hold_expires_at) where details_erased_at is null;
create index bookings_trip_idx on public.bookings (trip_id);
create index bookings_agency_idx on public.bookings (agency_id);

-- ============================================================================ travelers (AC-15)
create table public.booking_travelers (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  position smallint not null constraint booking_travelers_position_range check (position between 1 and 10),
  full_name text not null
    constraint booking_travelers_full_name_format check (
      char_length(full_name) between 1 and 120 and full_name !~ '^[[:space:]]|[[:space:]]$' and full_name !~ '[[:cntrl:]]'
    ),
  type text not null constraint booking_travelers_type check (type in ('adult', 'child')),
  created_at timestamptz not null default now(),
  constraint booking_travelers_position_key unique (booking_id, position),
  constraint booking_travelers_lead_adult check (position <> 1 or type = 'adult')
);

comment on table public.booking_travelers is
  'Every traveler of a booking by full name, position 1 the lead (spec 0004 AC-15). Personal data: erased by the purge for abandoned checkouts.';

-- ============================================================================ rate limits (AC-12)
create table public.rate_limits (
  key text not null constraint rate_limits_key_length check (char_length(key) between 1 and 200),
  window_start timestamptz not null,
  count integer not null default 1 constraint rate_limits_count_min check (count >= 1),
  primary key (key, window_start)
);

comment on table public.rate_limits is
  'Fixed window counters keyed by a purpose and an address hash (Q23). Rows older than a day are deleted daily.';

alter table public.bookings enable row level security;
alter table public.booking_travelers enable row level security;
alter table public.rate_limits enable row level security;

revoke all on public.bookings, public.booking_travelers, public.rate_limits from anon, authenticated, service_role;
grant select on public.bookings, public.booking_travelers to authenticated;
grant select on public.bookings, public.booking_travelers to service_role;
-- The checkout page shows the trip, agency, and departure even if the trip was hidden meanwhile.
grant select on public.departures, public.trips, public.destinations to service_role;

create policy bookings_select_admin on public.bookings
  for select to authenticated
  using ((select private.is_admin()));
create policy booking_travelers_select_admin on public.booking_travelers
  for select to authenticated
  using ((select private.is_admin()));
-- rate_limits: no policy, so nobody reads it through the API.

-- ============================================================================ seat counts (rule 1, AC-6)
-- Allocated, confirmed, held, and available seats of one departure. Confirmed = CONFIRMED and
-- COMPLETED bookings; held = CHECKOUT_HOLD and PAYMENT_PENDING bookings whose hold has not ended.
-- `now()` is the transaction's start, so a caller that waited on a lock counts holds that ended
-- meanwhile as still held: it can only under count what is free, never oversell.
create or replace function private.departure_seat_counts(p_departure_id uuid)
returns table (allocated integer, confirmed integer, held integer, available integer)
language sql
stable
security definer
set search_path = ''
as $$
  select d.allocated_seats, c.confirmed, c.held, d.allocated_seats - c.confirmed - c.held
  from public.departures d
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

-- ============================================================================ booking guard (rule 5)
-- Only `system` writes (the checkout functions run for the server; admins have no write grant at
-- all). A new booking is a CHECKOUT_HOLD whose snapshot matches its trip and departure. Afterwards
-- the snapshot, counts, and identity never change; slice 04 has no status change (slice 05 adds the
-- payment moves); the hold time changes only while the booking is a hold; the address hash can only
-- be cleared; bookings are never deleted.
create function private.guard_bookings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_departure public.departures;
begin
  if private.caller_kind() <> 'system' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Bookings change only through the checkout functions.';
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
    if v_departure.id is null or v_trip.id is null
      or v_departure.trip_id <> v_trip.id
      or v_trip.agency_id <> new.agency_id
      or new.departs_at is distinct from v_departure.departs_at
      or new.adult_price_piasters is distinct from v_trip.price_per_person_piasters
      or new.child_price_piasters is distinct from coalesce(v_trip.child_price_per_person_piasters, v_trip.price_per_person_piasters) then
      raise exception using message = 'invalid_snapshot', detail = 'A booking carries its trip''s prices and its departure''s time.';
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
    or (new.client_hash is distinct from old.client_hash and new.client_hash is not null) then
    raise exception using message = 'immutable_column', detail = 'A booking''s snapshot and identity never change.';
  end if;

  if new.status is distinct from old.status then
    raise exception using message = 'invalid_transition', detail = 'That booking status change is not allowed.';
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

-- ============================================================================ checkout functions
-- AC-12, AC-13: one hold. Settings come from src/config/platform.ts through the server. Checks, in
-- this order: the departure is on sale (published trip, active agency, scheduled, beyond the cutoff),
-- the travelers are valid, the address has fewer active holds than allowed, the seats fit. Then a
-- CHECKOUT_HOLD with a snapshot of everything the tourist agreed to (rule 2) and a fresh reference.
create function api.checkout_create_hold(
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
        v_trip.price_per_person_piasters,
        coalesce(v_trip.child_price_per_person_piasters, v_trip.price_per_person_piasters),
        p_adults * v_trip.price_per_person_piasters
          + p_children * coalesce(v_trip.child_price_per_person_piasters, v_trip.price_per_person_piasters),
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

-- AC-15: the lead traveler's contact and every traveler's name, while the hold lasts. The lead is
-- the first element and an adult; the stored order is lead, other adults, children. Saving again
-- replaces the travelers.
create function api.checkout_save_details(
  p_booking_id uuid,
  p_email text,
  p_phone text,
  p_nationality text,
  p_travelers jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  select b.* into v_booking from public.bookings b where b.id = p_booking_id for update;
  if v_booking.id is null then
    raise exception using message = 'not_found', detail = 'No such booking.';
  end if;
  if v_booking.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') and v_booking.hold_expires_at <= now() then
    raise exception using message = 'hold_expired', detail = 'The seat reservation has ended.';
  end if;
  if v_booking.status <> 'CHECKOUT_HOLD' then
    raise exception using message = 'invalid_state', detail = 'Details change only during the hold.';
  end if;

  if p_email is null or p_email <> lower(p_email) or char_length(p_email) > 254
    or p_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' then
    raise exception using message = 'invalid_email', detail = 'The email is not valid.';
  end if;
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception using message = 'invalid_phone', detail = 'The phone needs + and the country code.';
  end if;
  if p_nationality is null or p_nationality !~ '^[A-Z]{2}$' then
    raise exception using message = 'invalid_nationality', detail = 'The nationality is a 2 letter code.';
  end if;

  if p_travelers is null or jsonb_typeof(p_travelers) <> 'array'
    or jsonb_array_length(p_travelers) <> v_booking.adults + v_booking.children
    or exists (
      select 1 from jsonb_array_elements(p_travelers) e (item)
      where jsonb_typeof(e.item) <> 'object' or jsonb_typeof(e.item -> 'full_name') is distinct from 'string'
        or coalesce(e.item ->> 'type', '') not in ('adult', 'child')
    ) then
    raise exception using message = 'invalid_travelers', detail = 'One traveler per seat, each named and typed.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_travelers) e (item)
    where char_length(btrim(e.item ->> 'full_name', E' \t\r\n')) not between 1 and 120
      or (e.item ->> 'full_name') ~ '[[:cntrl:]]'
  ) then
    raise exception using message = 'invalid_name', detail = 'Every traveler needs a full name of 1 to 120 characters.';
  end if;
  if p_travelers -> 0 ->> 'type' <> 'adult'
    or (select count(*) from jsonb_array_elements(p_travelers) e (item) where e.item ->> 'type' = 'adult') <> v_booking.adults then
    raise exception using message = 'invalid_travelers', detail = 'The lead is an adult; the adults and children match the counts.';
  end if;

  update public.bookings b
    set lead_email = p_email, lead_phone = p_phone, lead_nationality = p_nationality
    where b.id = p_booking_id;

  delete from public.booking_travelers t where t.booking_id = p_booking_id;
  insert into public.booking_travelers (booking_id, position, full_name, type)
  select p_booking_id,
    row_number() over (
      order by case when e.ordinality = 1 then 0 when e.item ->> 'type' = 'adult' then 1 else 2 end, e.ordinality
    )::smallint,
    btrim(e.item ->> 'full_name', E' \t\r\n'),
    e.item ->> 'type'
  from jsonb_array_elements(p_travelers) with ordinality as e (item, ordinality);
end;
$$;

-- AC-16: Cancel reservation ends an active hold at once (its seats return immediately). Anything
-- else (unknown, already ended, not a hold) changes nothing and returns false. Slice 05 settles an
-- open payment first.
create function api.checkout_cancel_hold(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  select b.* into v_booking from public.bookings b where b.id = p_booking_id for update;
  if v_booking.id is null or v_booking.status <> 'CHECKOUT_HOLD' or v_booking.hold_expires_at <= now() then
    return false;
  end if;
  update public.bookings b set hold_expires_at = now() where b.id = p_booking_id;
  return true;
end;
$$;

-- AC-12: a fixed window counter. Returns 0 when this attempt is allowed, else the seconds left in the
-- window (at least 1).
create function api.consume_rate_limit(p_key text, p_max integer, p_window_seconds integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window_start timestamptz;
  v_count integer;
begin
  if p_key is null or char_length(p_key) not between 1 and 200
    or p_max is null or p_max < 1
    or p_window_seconds is null or p_window_seconds not between 1 and 86400 then
    raise exception using message = 'invalid_settings', detail = 'Rate limit settings out of range.';
  end if;

  v_window_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.rate_limits as r (key, window_start, count)
    values (p_key, v_window_start, 1)
    on conflict (key, window_start) do update set count = r.count + 1
    returning r.count into v_count;

  if v_count <= p_max then
    return 0;
  end if;
  return greatest(1, ceil(extract(epoch from (v_window_start + make_interval(secs => p_window_seconds) - now())))::integer);
end;
$$;

-- AC-17: erase the travelers, contacts, and address hash of abandoned checkouts whose hold ended more
-- than the retention ago; keep the booking row (reference, trip, departure, counts, prices, times) to
-- learn from (brief §39). Also drop rate limit rows older than a day. Slice 05 replaces this to skip
-- any booking with a payment that is not FAILED.
create function private.purge_abandoned_checkouts(p_retention_days integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_erased integer;
begin
  if p_retention_days is null or p_retention_days < 1 then
    raise exception using message = 'invalid_settings', detail = 'The retention is at least one day.';
  end if;

  with erased as (
    update public.bookings b
      set lead_email = null, lead_phone = null, lead_nationality = null, client_hash = null, details_erased_at = now()
      where b.details_erased_at is null
        and b.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING')
        and b.hold_expires_at < now() - make_interval(days => p_retention_days)
      returning b.id
  ), removed as (
    delete from public.booking_travelers t using erased where t.booking_id = erased.id
  )
  select count(*)::integer into v_erased from erased;

  delete from public.rate_limits r where r.window_start < now() - interval '1 day';
  return v_erased;
end;
$$;

-- ============================================================================ triggers
create trigger bookings_guard
  before insert or update or delete on public.bookings
  for each row execute function private.guard_bookings();
-- booking.<status> on each status change (slice 05 adds them; holds themselves are not audited:
-- high volume, nothing consequential yet). No personal data is audited.
create trigger bookings_audit
  after update on public.bookings
  for each row execute function private.audit_row_change('booking', 'status,cancellation_reason');

-- ============================================================================ function privileges
-- Supabase grants new functions to PUBLIC, anon, and authenticated by default: revoke everything,
-- then grant exactly what the spec lists (pgTAP 005 keeps the api list).
revoke all on function
  private.departure_seat_counts(uuid),
  private.guard_bookings(),
  private.purge_abandoned_checkouts(integer),
  api.checkout_create_hold(uuid, integer, integer, text, text, integer, integer, integer, integer, integer, integer, text),
  api.checkout_save_details(uuid, text, text, text, jsonb),
  api.checkout_cancel_hold(uuid),
  api.consume_rate_limit(text, integer, integer)
  from public, anon, authenticated, service_role;

grant execute on function
  api.checkout_create_hold(uuid, integer, integer, text, text, integer, integer, integer, integer, integer, integer, text),
  api.checkout_save_details(uuid, text, text, text, jsonb),
  api.checkout_cancel_hold(uuid),
  api.consume_rate_limit(text, integer, integer)
  to service_role;

-- ============================================================================ schedule
-- Daily at 00:17 UTC. The 7 day retention is written here, the only database owned setting
-- (src/lib/bookings/timing.test.ts keeps it equal to the spec).
select cron.schedule('purge-abandoned-checkouts', '17 0 * * *', 'select private.purge_abandoned_checkouts(7)');
