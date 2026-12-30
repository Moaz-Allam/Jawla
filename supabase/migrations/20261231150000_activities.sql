-- Spec 0030: activities (owner 2026-12-27; database only, no UI).
--
-- An activity is a trip with kind = 'activity', sold through options the way GetYourGuide and Viator
-- (Tripadvisor's booking side) sell activities: each option is a variation with its own price, start
-- times (its dates), seats, guide languages, meeting point or pickup, booking cutoff, and cancellation
-- rule. Bookings, payments, refunds, and settlements are unchanged: a booking holds one departure and
-- snapshots its prices and free cancellation hours, so the refund rule (100% before, 0% after) applies
-- per booking. Regular trips keep the app's 24 hours for the sales cutoff and free cancellation.
--
-- Who sees what (rule 3): anon reads the new trip columns and the options of a trip it can read (as
-- trip_media); admins read and write every option; an agency login its own trips' options (RLS and the
-- guard). anon reads an option's own fields (titles, prices, languages, cutoff, rule) as it reads a
-- trip's, never who created it; seats and a date's selling price reach anon only through the api functions.
--
-- Rebased 2026-12-30 (was 20261227150000 on claude/activities-db): every replaced function starts from
-- main's current body (none of them changed on main since 20261221120000_date_prices); the trips and
-- departures audit triggers keep the custom trip flag of 20261231120000_custom_trip_bookings, and the
-- options take the private trip guard (spec 0033) like every other table that hangs on a trip.
--
-- New guard codes (P0001): kind_locked, activity_needs_option, not_an_activity, option_required,
-- option_not_found, option_has_dates, too_many_options {max}, too_many_times {max}, duplicate_time
-- {time}; reused: no_child_price, date_price_conflict {date}, contact_in_text, departure_exists {date}.

-- ============================================================================ trips (AC-1, AC-2)
alter table public.trips
  add column kind text not null default 'trip'
    constraint trips_kind check (kind in ('trip', 'activity')),
  add column activity_type text
    constraint trips_activity_type check (activity_type in (
      'hiking', 'kayaking', 'snorkeling', 'diving', 'desert_safari', 'horse_camel_riding', 'cycling',
      'boat_trip', 'workshop_class', 'other'
    )),
  add column difficulty text
    constraint trips_difficulty check (difficulty in ('easy', 'moderate', 'hard')),
  add constraint trips_activity_fields check (kind = 'activity' or (activity_type is null and difficulty is null)),
  add constraint trips_activity_in_hours check (kind = 'trip' or duration_days is null),
  -- Checked after the trips guard (constraints run after every BEFORE trigger), so an insert, which
  -- the guard always makes a draft, passes.
  add constraint trips_activity_complete check (
    kind = 'trip' or status = 'draft' or (activity_type is not null and duration_hours is not null)
  );

comment on column public.trips.kind is
  'Spec 0030: trip (default) or activity. Fixed once the trip was published or has dates or options.';
comment on column public.trips.activity_type is 'Spec 0030: what kind of activity; only on activities.';
comment on column public.trips.difficulty is 'Spec 0030: easy, moderate, or hard; only on activities, optional.';

grant select (kind, activity_type, difficulty) on public.trips to anon;

-- ============================================================================ options (AC-3)
create table public.activity_options (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  position smallint not null default 0
    constraint activity_options_position_range check (position between 0 and 100),
  title text not null
    constraint activity_options_title_length check (btrim(title) <> '' and char_length(title) <= 120),
  title_ar text
    constraint activity_options_title_ar_length check (btrim(title_ar) <> '' and char_length(title_ar) <= 120),
  details text
    constraint activity_options_details_length check (btrim(details) <> '' and char_length(details) <= 1000),
  details_ar text
    constraint activity_options_details_ar_length check (btrim(details_ar) <> '' and char_length(details_ar) <= 1000),
  duration_minutes integer
    constraint activity_options_duration_range check (duration_minutes between 15 and 1440 and duration_minutes % 5 = 0),
  adult_price_piasters integer
    constraint activity_options_adult_price_range check (
      adult_price_piasters between 100 and 100000000 and adult_price_piasters % 100 = 0
    ),
  child_price_piasters integer
    constraint activity_options_child_price_range check (
      child_price_piasters between 100 and 100000000 and child_price_piasters % 100 = 0
    ),
  meeting text not null default 'meeting_point'
    constraint activity_options_meeting check (meeting in ('meeting_point', 'pickup')),
  guide_languages text[] not null default '{}'
    constraint activity_options_guide_languages check (
      cardinality(guide_languages) <= 10
      and array_position(guide_languages, null) is null
      and array_to_string(guide_languages, ',') ~ '^([a-z]{2}(,[a-z]{2})*)?$'
      and private.text_array_is_distinct(guide_languages)
    ),
  booking_cutoff_minutes integer
    constraint activity_options_cutoff_range check (booking_cutoff_minutes between 30 and 1440),
  cancellation_policy text not null default 'flexible'
    constraint activity_options_cancellation_policy check (cancellation_policy in ('flexible', 'moderate', 'strict')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  constraint activity_options_child_not_above_adult check (
    child_price_piasters is null or adult_price_piasters is null or child_price_piasters <= adult_price_piasters
  )
);

comment on table public.activity_options is
  'Spec 0030: the bookable variations of an activity (as GetYourGuide options), 1 to 8 per activity. Each has its own dates, prices, guide languages, meeting point or pickup, cutoff, and cancellation rule.';
comment on column public.activity_options.booking_cutoff_minutes is
  'Online sales of this option''s dates close this long before the start (30 to 1440); empty = the app''s 24 hours.';
comment on column public.activity_options.cancellation_policy is
  'Full refund up to 24 (flexible), 48 (moderate), or 168 (strict) hours before; nothing after. Snapshot on each booking.';

create index activity_options_trip_idx on public.activity_options (trip_id, position);

alter table public.activity_options enable row level security;

revoke all on public.activity_options from anon, authenticated, service_role;
-- Every column but created_by (a staff login's id; rule 3), as for trip_media.
grant select (id, trip_id, position, title, title_ar, details, details_ar, duration_minutes,
  adult_price_piasters, child_price_piasters, meeting, guide_languages, booking_cutoff_minutes,
  cancellation_policy, created_at, updated_at) on public.activity_options to anon;
grant select, insert, update, delete on public.activity_options to authenticated;

create policy activity_options_select_public on public.activity_options
  for select to anon
  using (exists (select 1 from public.trips t where t.id = trip_id));
create policy activity_options_select_admin on public.activity_options
  for select to authenticated
  using ((select private.is_admin()));
create policy activity_options_insert_admin on public.activity_options
  for insert to authenticated
  with check ((select private.is_admin()));
create policy activity_options_update_admin on public.activity_options
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy activity_options_delete_admin on public.activity_options
  for delete to authenticated
  using ((select private.is_admin()));
create policy activity_options_select_own on public.activity_options
  for select to authenticated
  using (private.owns_trip(trip_id));
create policy activity_options_insert_own on public.activity_options
  for insert to authenticated
  with check (private.owns_trip(trip_id));
create policy activity_options_update_own on public.activity_options
  for update to authenticated
  using (private.owns_trip(trip_id))
  with check (private.owns_trip(trip_id));
create policy activity_options_delete_own on public.activity_options
  for delete to authenticated
  using (private.owns_trip(trip_id));

-- The option guard (AC-3, AC-4). Admins and the trip's own agency write (RLS decides; the guard says it
-- again for an agency login). An option belongs to an activity and never moves; at most 8 per activity
-- (the activity's own lock makes two inserts wait for each other); the contact rule covers its texts.
create function private.guard_activity_options()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_text text;
begin
  if tg_op = 'DELETE' then
    select t.* into v_trip from public.trips t where t.id = old.trip_id for update;
    -- The trip itself is going (a never published draft, which the trips guard allowed): its options
    -- go with it. Checked first, since the agency no longer "owns" a trip row that is gone.
    if v_trip.id is null then
      return old;
    end if;
    if private.caller_kind() = 'user' and not private.owns_trip(old.trip_id) then
      raise exception using message = 'forbidden', errcode = '42501', detail = 'An agency changes only its own trips'' options.';
    end if;
    if exists (select 1 from public.departures d where d.option_id = old.id) then
      raise exception using message = 'option_has_dates', detail = 'An option with dates is never deleted; cancel its dates instead.';
    end if;
    if v_trip.status = 'published' and not exists (
      select 1 from public.activity_options o where o.trip_id = old.trip_id and o.id <> old.id
    ) then
      raise exception using message = 'activity_needs_option', detail = 'A published activity keeps at least one option.';
    end if;
    return old;
  end if;

  if private.caller_kind() = 'user'
    and (not private.owns_trip(new.trip_id) or (tg_op = 'UPDATE' and not private.owns_trip(old.trip_id))) then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'An agency changes only its own trips'' options.';
  end if;

  if tg_op = 'UPDATE' and (new.id is distinct from old.id or new.trip_id is distinct from old.trip_id
    or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by) then
    raise exception using message = 'immutable_column', detail = 'An option never changes activity.';
  end if;

  -- The trip row is locked, so a kind change, a child price change, or a second option insert waits.
  select t.* into v_trip from public.trips t where t.id = new.trip_id for update;
  if v_trip.kind is distinct from 'activity' then
    raise exception using message = 'not_an_activity', detail = 'Only an activity has options.';
  end if;
  if new.child_price_piasters is not null and v_trip.child_max_age is null
    and (tg_op = 'INSERT' or new.child_price_piasters is distinct from old.child_price_piasters) then
    raise exception using message = 'no_child_price', detail = 'An option has a child price only when its activity has one.';
  end if;

  if tg_op = 'INSERT' then
    if (select count(*) from public.activity_options o where o.trip_id = new.trip_id) >= 8 then
      raise exception using message = 'too_many_options', detail = json_build_object('max', 8)::text;
    end if;
    new.created_at := now();
    new.created_by := auth.uid();
  end if;
  new.updated_at := now();

  for v_text in
    select v from unnest(array[new.title, new.title_ar, new.details, new.details_ar]) v where v is not null
    except
    select v from unnest(case when tg_op = 'UPDATE' then array[old.title, old.title_ar, old.details, old.details_ar] else '{}'::text[] end) v
  loop
    if private.contact_in_text(v_text) then
      raise exception using message = 'contact_in_text',
        detail = 'Activity text never carries phone numbers, emails, or web addresses.';
    end if;
  end loop;

  return new;
end;
$$;

-- Spec 0033: the first trigger on everything that hangs on a trip (a private trip is never an activity, so
-- this only closes the door the custom trip functions' flag would otherwise leave open).
create trigger activity_options_a_private
  before insert or update or delete on public.activity_options
  for each row execute function private.guard_private_trips();

create trigger activity_options_guard
  before insert or update or delete on public.activity_options
  for each row execute function private.guard_activity_options();

create trigger activity_options_audit
  after insert or update or delete on public.activity_options
  for each row execute function private.audit_row_change(
    'activity_option',
    'trip_id,position,title,title_ar,details,details_ar,duration_minutes,adult_price_piasters,child_price_piasters,meeting,guide_languages,booking_cutoff_minutes,cancellation_policy'
  );

-- AC-6: a price change on an option may not leave one of its scheduled dates that has not left asking
-- more for a child than for an adult (runs after the row is written, so the rule reads the new price).
create function private.check_option_date_prices()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_date text;
begin
  select t.* into v_trip from public.trips t where t.id = new.trip_id;
  select to_char(d.departs_at at time zone 'Africa/Cairo', 'YYYY-MM-DD') into v_date
  from public.departures d
  cross join lateral private.date_prices(v_trip, d) p
  where d.option_id = new.id and d.status = 'scheduled' and d.departs_at > now() and p.child > p.adult
  order by d.departs_at, d.id
  limit 1
  for share of d;
  if v_date is not null then
    raise exception using message = 'date_price_conflict', detail = json_build_object('date', v_date)::text;
  end if;
  return null;
end;
$$;

create trigger activity_options_date_prices
  after update of adult_price_piasters, child_price_piasters on public.activity_options
  for each row
  when (
    new.adult_price_piasters is distinct from old.adult_price_piasters
    or new.child_price_piasters is distinct from old.child_price_piasters
  )
  execute function private.check_option_date_prices();

-- ============================================================================ trips: kind and publish (AC-1, AC-2)
create function private.guard_trip_kind()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind is distinct from old.kind and (
    old.first_published_at is not null
    or exists (select 1 from public.departures d where d.trip_id = old.id)
    or exists (select 1 from public.activity_options o where o.trip_id = old.id)
  ) then
    raise exception using message = 'kind_locked', detail = 'A trip''s kind is fixed once it was published or has dates or options.';
  end if;
  if new.kind = 'activity' and new.status = 'published' and old.status is distinct from 'published'
    and not exists (select 1 from public.activity_options o where o.trip_id = new.id) then
    raise exception using message = 'activity_needs_option', detail = 'A published activity needs at least one option.';
  end if;
  return new;
end;
$$;

create trigger trips_kind_guard
  before update on public.trips
  for each row execute function private.guard_trip_kind();

-- As in 20261231120000_custom_trip_bookings (the custom trip functions write their own audit line), plus the
-- three activity columns.
drop trigger trips_audit on public.trips;
create trigger trips_audit after insert or delete or update on public.trips
  for each row when (current_setting('leal.custom_trip', true) is distinct from 'on')
  execute function private.audit_row_change(
    'trip',
    'status,title,slug,price_per_person_piasters,duration_hours,duration_days,duration_nights,destination_id,extra_costs,child_price_per_person_piasters,child_max_age,is_featured,title_ar,unlimited_seats,hidden_by_admin,itinerary,notes,kind,activity_type,difficulty'
  );

-- ============================================================================ departures (AC-5)
alter table public.departures
  add column option_id uuid references public.activity_options (id);

comment on column public.departures.option_id is
  'Spec 0030: the activity option this date sells (one start time of it); empty for a trip''s dates. Never changes.';

create index departures_option_idx on public.departures (option_id) where option_id is not null;

-- Two scheduled dates of one option (or of a trip) never share a time; two options may.
drop index public.departures_trip_scheduled_key;
create unique index departures_trip_scheduled_key on public.departures (trip_id, option_id, departs_at)
  nulls not distinct
  where status = 'scheduled';

-- As in 20261231120000_custom_trip_bookings, plus the option.
drop trigger departures_audit on public.departures;
create trigger departures_audit after insert or delete or update on public.departures
  for each row when (current_setting('leal.custom_trip', true) is distinct from 'on')
  execute function private.audit_row_change(
    'departure', 'departs_at,allocated_seats,status,adult_price_piasters,child_price_piasters,option_id'
  );

-- ============================================================================ the rules (one place each)
-- AC-6: a date's own price, else its option's, else the trip's. Reads the option, so stable now.
create or replace function private.date_prices(p_trip public.trips, p_departure public.departures)
returns table (adult integer, child integer)
language sql
stable
set search_path = ''
as $$
  select
    coalesce(p_departure.adult_price_piasters, o.adult_price_piasters, p_trip.price_per_person_piasters),
    case
      when p_trip.child_max_age is null
        then coalesce(p_departure.adult_price_piasters, o.adult_price_piasters, p_trip.price_per_person_piasters)
      else coalesce(p_departure.child_price_piasters, o.child_price_piasters, p_trip.child_price_per_person_piasters)
    end
  from (select 1) one
  left join public.activity_options o on o.id = p_departure.option_id
$$;

comment on function private.date_prices(public.trips, public.departures) is
  'Specs 0024 and 0030: the adult and child price a date sells at (date, else option, else trip). The only place the rule lives.';

-- AC-6: a trip that stops pricing children drops its options' child prices as well as its dates'
-- (as spec 0024), so an old option child price never comes back on its own.
create or replace function private.check_trip_date_prices()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    -- Spec 0030: its activity options' child prices too, for the same reason.
    update public.activity_options o set child_price_piasters = null
    where o.trip_id = new.id and o.child_price_piasters is not null;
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
$function$;

-- AC-8: the free cancellation hours of each rule.
create function private.cancellation_policy_hours(p_policy text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_policy when 'flexible' then 24 when 'moderate' then 48 when 'strict' then 168 end
$$;

-- AC-7: when online sales of a date close: its option's cutoff, else the app's hours (clamped to 0 to
-- 168, as the api functions always did).
create function private.departure_sales_close(p_departure public.departures, p_default_hours integer)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select p_departure.departs_at - coalesce(
    make_interval(mins => o.booking_cutoff_minutes),
    make_interval(hours => least(greatest(coalesce(p_default_hours, 24), 0), 168))
  )
  from (select 1) one
  left join public.activity_options o on o.id = p_departure.option_id
$$;

-- AC-8: the free cancellation hours a hold on this date snapshots.
create function private.departure_free_cancellation_hours(p_departure public.departures, p_default_hours integer)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce(private.cancellation_policy_hours(o.cancellation_policy), p_default_hours)
  from (select 1) one
  left join public.activity_options o on o.id = p_departure.option_id
$$;

-- ============================================================================ the hold (AC-7, AC-8)
-- As before (spec 0024), except that a date's sales close at its option's cutoff and the booking
-- snapshots the option's free cancellation hours (private.departure_sales_close and
-- private.departure_free_cancellation_hours); every other date keeps the app's values.
create or replace function api.checkout_create_hold(p_departure_id uuid, p_adults integer, p_children integer, p_client_hash text, p_locale text, p_hold_minutes integer, p_cutoff_hours integer, p_max_travelers integer, p_max_active_holds integer, p_commission_bps integer, p_free_cancellation_hours integer, p_analytics_id text DEFAULT NULL::text)
 RETURNS TABLE(booking_id uuid, booking_reference text, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    or now() >= private.departure_sales_close(v_departure, p_cutoff_hours) then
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

  -- Specs 0024 and 0030: the date's own prices, else its option's, else the trip's (one rule, private.date_prices).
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
        'EGP', p_commission_bps, v_departure.departs_at, v_fees,
        private.departure_free_cancellation_hours(v_departure, p_free_cancellation_hours), v_expires,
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
$function$;

-- ============================================================================ departures guard (AC-5)
-- As before (spec 0024), plus: an activity's date belongs to one of its options and a trip's date to
-- none; the option never changes; two dates of one option never share a time (two options may).
create or replace function private.guard_departures()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  local_date text;
  taken integer := 0;
  moved boolean;
  v_trip public.trips;
  v_adult integer;
  v_child integer;
  v_kind text;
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
    -- Spec 0030 AC-5: an activity's dates belong to one of its options; a trip's dates to none.
    select t.kind into v_kind from public.trips t where t.id = new.trip_id for share;
    if v_kind = 'activity' and new.option_id is null then
      raise exception using message = 'option_required', detail = 'An activity''s date belongs to one of its options.';
    end if;
    if v_kind is distinct from 'activity' and new.option_id is not null then
      raise exception using message = 'not_an_activity', detail = 'Only an activity''s dates have an option.';
    end if;
    if new.option_id is not null and not exists (
      select 1 from public.activity_options o where o.id = new.option_id and o.trip_id = new.trip_id
    ) then
      raise exception using message = 'option_not_found', detail = 'No such option on this activity.';
    end if;
    new.status := 'scheduled';
    new.cancelled_at := null;
    new.created_at := now();
    new.updated_at := now();
    new.created_by := auth.uid();
    moved := true;
  else
    if new.id is distinct from old.id or new.trip_id is distinct from old.trip_id
      or new.option_id is distinct from old.option_id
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
      and d.option_id is not distinct from new.option_id
  ) then
    raise exception using message = 'departure_exists', detail = json_build_object('date', local_date)::text;
  end if;

  return new;
end;
$function$;

-- ============================================================================ writes (AC-5)
-- As before, plus the option (an activity's dates) and more start times for every date (up to 8 in
-- all, each once). Run as the caller, so RLS and the guard decide.
drop function public.create_departures(uuid, date[], time, integer, integer, integer);
create function public.create_departures(
  p_trip_id uuid,
  p_dates date[],
  p_local_time time,
  p_seats integer,
  p_adult_price integer default null,
  p_child_price integer default null,
  p_option_id uuid default null,
  p_more_times time[] default null
)
returns setof public.departures
language plpgsql
security invoker
set search_path = ''
as $$
declare
  d date;
  tm time;
  duplicate date;
  duplicate_time time;
  times time[] := array[p_local_time] || coalesce(p_more_times, '{}');
  instants timestamptz[] := '{}';
begin
  if coalesce(cardinality(p_dates), 0) > 30 then
    raise exception using message = 'too_many_dates', detail = json_build_object('max', 30)::text;
  end if;
  if cardinality(times) > 8 then
    raise exception using message = 'too_many_times', detail = json_build_object('max', 8)::text;
  end if;

  select x into duplicate from unnest(p_dates) x group by x having count(*) > 1 order by x limit 1;
  if duplicate is not null then
    raise exception using message = 'departure_exists', detail = json_build_object('date', duplicate::text)::text;
  end if;
  select x into duplicate_time from unnest(times) x group by x having count(*) > 1 order by x limit 1;
  if duplicate_time is not null then
    raise exception using message = 'duplicate_time', detail = json_build_object('time', to_char(duplicate_time, 'HH24:MI'))::text;
  end if;

  foreach d in array coalesce(p_dates, '{}') loop
    foreach tm in array times loop
      instants := instants || private.cairo_instant(d, tm);
    end loop;
  end loop;

  return query
    insert into public.departures (trip_id, option_id, departs_at, allocated_seats, adult_price_piasters, child_price_piasters)
    select p_trip_id, p_option_id, i, p_seats, p_adult_price, p_child_price from unnest(instants) i
    returning *;
end;
$$;

-- ============================================================================ reads (AC-5, AC-7)
-- Admins and the trip's own agency: as before, plus each date's option.
drop function api.admin_trip_departures(uuid);
create function api.admin_trip_departures(p_trip_id uuid)
returns table (
  id uuid, departs_at timestamptz, status text, allocated_seats integer, confirmed_seats integer,
  held_seats integer, available_seats integer, departed boolean, cancelled_at timestamptz,
  adult_price_piasters integer, child_price_piasters integer, option_id uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.departs_at, d.status, d.allocated_seats, c.confirmed, c.held, c.available,
    d.departs_at <= now(), d.cancelled_at, d.adult_price_piasters, d.child_price_piasters, d.option_id
  from public.departures d
  cross join lateral private.departure_seat_counts(d.id) c
  where d.trip_id = p_trip_id and ((select private.is_admin()) or private.owns_trip(p_trip_id))
  order by d.departs_at, d.id
$$;

-- The public trip page: as before, plus each date's option; a date is open until its own sales close.
-- An activity's options together hold many more dates than a trip, so an activity's page gets up to
-- 400 (a trip's keeps 60).
drop function api.trip_departures(uuid, integer);
create function api.trip_departures(p_trip_id uuid, p_cutoff_hours integer)
returns table (
  id uuid, departs_at timestamptz, available_seats integer, adult_price_piasters integer,
  child_price_piasters integer, option_id uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.departs_at, c.available, p.adult, p.child, d.option_id
  from public.departures d
  join public.trips t on t.id = d.trip_id
  join public.agencies a on a.id = t.agency_id
  cross join lateral private.departure_seat_counts(d.id) c
  cross join lateral private.date_prices(t, d) p
  where d.trip_id = p_trip_id
    and t.status = 'published' and a.disabled_at is null
    and d.status = 'scheduled'
    and d.departs_at > now()
    and private.departure_sales_close(d, p_cutoff_hours) > now()
  order by d.departs_at, d.id
  limit (select case when t.kind = 'activity' then 400 else 60 end from public.trips t where t.id = p_trip_id)
$$;

-- Cards, the price filter and sort, and Compare: as before, with each date's own sales close, and
-- the 60 earliest open dates of each option (a trip's dates are one group), so no option is left out.
create or replace function api.trip_price_ranges(p_cutoff_hours integer)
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
    select x.dep, x.id
    from (
      select d as dep, d.id,
        row_number() over (partition by d.option_id order by d.departs_at, d.id) as n
      from public.departures d
      where d.trip_id = t.id
        and d.status = 'scheduled'
        and d.departs_at > now()
        and private.departure_sales_close(d, p_cutoff_hours) > now()
    ) x
    where x.n <= 60
  ) w
  cross join lateral private.departure_seat_counts(w.id) c
  cross join lateral private.date_prices(t, w.dep) p
  where t.status = 'published' and a.disabled_at is null and c.available > 0 and p.adult is not null
  group by t.id
$$;

-- Listing and home cards: as before, with each date's own sales close.
create or replace function api.trips_next_departures(p_trip_ids uuid[], p_cutoff_hours integer)
 RETURNS TABLE(trip_id uuid, has_open_dates boolean, departure_id uuid, departs_at timestamp with time zone, available_seats integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if coalesce(cardinality(p_trip_ids), 0) > 48 then
    raise exception using message = 'too_many_ids', detail = 'At most 48 trips per call.';
  end if;

  return query
  with visible as (
    select t.id as visible_trip_id
    from public.trips t
    join public.agencies a on a.id = t.agency_id
    where t.id = any (p_trip_ids) and t.status = 'published' and a.disabled_at is null
  ),
  open_dates as (
    select vis.visible_trip_id, w.dep_id, w.dep_at, c.available as free_seats
    from visible vis
    cross join lateral (
      select d.id as dep_id, d.departs_at as dep_at
      from public.departures d
      where d.trip_id = vis.visible_trip_id
        and d.status = 'scheduled'
        and d.departs_at > now()
        and private.departure_sales_close(d, p_cutoff_hours) > now()
      order by d.departs_at, d.id
      limit 60
    ) w
    cross join lateral private.departure_seat_counts(w.dep_id) c
  )
  select vis.visible_trip_id,
    exists (select 1 from open_dates od where od.visible_trip_id = vis.visible_trip_id),
    nxt.dep_id, nxt.dep_at, nxt.free_seats
  from visible vis
  left join lateral (
    select od.dep_id, od.dep_at, od.free_seats
    from open_dates od
    where od.visible_trip_id = vis.visible_trip_id and od.free_seats > 0
    order by od.dep_at, od.dep_id
    limit 1
  ) nxt on true;
end;
$function$;

-- ============================================================================ function privileges
revoke all on function
  private.guard_activity_options(),
  private.check_option_date_prices(),
  private.guard_trip_kind(),
  private.cancellation_policy_hours(text),
  private.departure_sales_close(public.departures, integer),
  private.departure_free_cancellation_hours(public.departures, integer),
  public.create_departures(uuid, date[], time, integer, integer, integer, uuid, time[]),
  api.admin_trip_departures(uuid),
  api.trip_departures(uuid, integer)
  from public, anon, authenticated, service_role;

grant execute on function
  public.create_departures(uuid, date[], time, integer, integer, integer, uuid, time[]),
  api.admin_trip_departures(uuid)
  to authenticated;
grant execute on function api.trip_departures(uuid, integer) to anon, authenticated;
