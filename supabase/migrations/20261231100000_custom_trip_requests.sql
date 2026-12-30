-- Spec 0033 slice A (owner 2026-12-30): custom trips, "ask and receive". A signed in tourist describes
-- the trip they want; the agencies working in those places see the request in their portal.
--   1. The switch: `site_settings.custom_trips` (off, test, on; starts off) and the one agency a test
--      reaches. While off, nothing here is read or written.
--   2. `public.agency_destinations`: places an agency adds to its profile, beside those of its live trips.
--   3. `public.custom_requests` and its two lists (places, receiving agencies). One OPEN request per
--      tourist, 3 new ones in 24 hours, open 7 days or until 2 days before the trip, extended once.
--   4. Deleting an account, in the app or by an admin of the project, takes its unbooked requests with it.
--   5. An hourly job closes requests past their time and deletes unbooked ones 10 days after closing.
-- No table grants: reads and writes go through `api` functions only. The function an agency reads has no
-- column for who asked (rule 3). Every write is audited in the same transaction, with status and dates
-- only, never the tourist's own words (rule 7).
-- Codes: feature_off, not_allowed, request_open, too_many_requests, date_out_of_range, contact_in_text,
-- no_agency, invalid_input, not_found, already_extended, extend_not_possible.
-- Offers, private trips, and emails come with slices B to D, which also add to the hourly job.

-- ============================================================================ the switch (AC-25)
alter table public.site_settings
  add column custom_trips text not null default 'off'
    constraint site_settings_custom_trips check (custom_trips in ('off', 'test', 'on')),
  add column custom_trips_test_agency_id uuid references public.agencies (id) on delete set null;

create index site_settings_custom_trips_test_agency_idx on public.site_settings (custom_trips_test_agency_id);

-- Anyone may know whether the feature is on (pages and links depend on it); which agency tests it is
-- read by admins only, through `api.custom_trips_test_agency()`. RLS (`site_settings_update_admin`) and the guard keep writes to admins.
grant select (custom_trips) on public.site_settings to anon, authenticated;
grant update (custom_trips, custom_trips_test_agency_id) on public.site_settings to authenticated;

drop trigger site_settings_audit on public.site_settings;
create trigger site_settings_audit
  after update on public.site_settings
  for each row execute function private.audit_row_change(
    'site_settings', 'hero_image_path,reviews_enabled,custom_trips,custom_trips_test_agency_id'
  );

create function private.custom_trips_mode()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.custom_trips from public.site_settings s where s.id), 'off')
$$;

create function private.require_custom_trips()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if private.custom_trips_mode() = 'off' then
    raise exception using message = 'feature_off', detail = 'Custom trips are switched off.';
  end if;
end;
$$;

-- ============================================================================ tables
create table public.agency_destinations (
  agency_id uuid not null references public.agencies (id) on delete cascade,
  destination_id uuid not null references public.destinations (id) on delete cascade,
  primary key (agency_id, destination_id)
);

comment on table public.agency_destinations is
  'Spec 0033: places an agency says it works in, beside those of its live trips. Written only by api.save_my_agency_places().';

create index agency_destinations_destination_idx on public.agency_destinations (destination_id);

create function private.custom_ages_valid(p_ages smallint[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_ages is not null and array_position(p_ages, null) is null and 0 <= all (p_ages) and 17 >= all (p_ages)
$$;

-- Only rules that never change: this is a CHECK, run again on every update, so a stricter contact rule
-- here would one day stop old requests from closing. The contact rule runs once, when a request is sent.
create function private.custom_own_activities_valid(p_texts text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_texts is not null and cardinality(p_texts) <= 5 and not exists (
    select 1 from unnest(p_texts) v
    where v is null or char_length(v) not between 2 and 60 or v <> btrim(v)
      or v ~ '[[:cntrl:]]'
  )
$$;

create table public.custom_requests (
  id uuid primary key default gen_random_uuid(),
  -- Empty once the account is deleted.
  user_id uuid references auth.users (id) on delete set null,
  status text not null default 'OPEN'
    constraint custom_requests_status check (status in ('OPEN', 'BOOKED', 'CANCELLED', 'EXPIRED')),
  trip_date date not null,
  flexible boolean not null default false,
  -- The cities of the trip form (`CITIES` in src/lib/trips/standard/lists.ts; a unit test compares).
  city text not null constraint custom_requests_city check (city in (
    'cairo', 'giza', 'alexandria', 'fayoum', 'hurghada', 'marsa_alam', 'sharm_el_sheikh', 'dahab',
    'luxor', 'aswan', 'siwa'
  )),
  -- 0 is a same day trip.
  nights smallint not null constraint custom_requests_nights check (nights between 0 and 14),
  group_type text not null
    constraint custom_requests_group_type check (group_type in ('family', 'youth', 'couple', 'solo', 'friends')),
  adults smallint not null,
  -- Personal data of children: emptied when a request closes without a booking.
  child_ages smallint[] not null default '{}'
    constraint custom_requests_child_ages check (private.custom_ages_valid(child_ages)),
  activities text[] not null default '{}'
    constraint custom_requests_activities check (cardinality(activities) <= 20 and array_position(activities, null) is null),
  own_activities text[] not null default '{}'
    constraint custom_requests_own_activities check (private.custom_own_activities_valid(own_activities)),
  -- `STAYS` in the same lists file.
  stay text constraint custom_requests_stay check (stay in (
    'camp_shared', 'camp_private', 'eco_lodge', 'hotel3', 'hotel4', 'hotel5', 'boat_cabin'
  )),
  -- Per person, whole units of that currency. Only the shape is checked here: the server accepts EGP
  -- and the site's display currencies, and an agency only ever reads the figure.
  budget_amount integer constraint custom_requests_budget_amount check (budget_amount between 1 and 100000000),
  budget_currency text constraint custom_requests_budget_currency check (budget_currency ~ '^[A-Z]{3}$'),
  locale text not null constraint custom_requests_locale check (locale in ('en', 'ar')),
  closes_at timestamptz not null,
  extended_at timestamptz,
  closed_at timestamptz,
  -- Bookings are deleted only by the owner's wipe scripts, which take the request with them.
  booking_id uuid unique references public.bookings (id) on delete cascade,
  offers_emailed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint custom_requests_people check (adults between 1 and 10 and adults + cardinality(child_ages) <= 10),
  constraint custom_requests_group check (
    case group_type
      when 'couple' then adults = 2 and cardinality(child_ages) = 0
      when 'solo' then adults = 1 and cardinality(child_ages) = 0
      when 'family' then true
      else cardinality(child_ages) = 0
    end
  ),
  constraint custom_requests_wishes check (cardinality(activities) + cardinality(own_activities) >= 1),
  constraint custom_requests_stay_nights check (stay is null or nights > 0),
  constraint custom_requests_budget check ((budget_amount is null) = (budget_currency is null)),
  constraint custom_requests_closed check ((status = 'OPEN') = (closed_at is null)),
  constraint custom_requests_booked check ((status = 'BOOKED') = (booking_id is not null))
);

comment on table public.custom_requests is
  'Spec 0033: a signed in tourist''s request for a custom trip. Read and written only through the api custom trip functions; agencies never see who asked.';

create unique index custom_requests_one_open on public.custom_requests (user_id) where status = 'OPEN';
create index custom_requests_user_idx on public.custom_requests (user_id, created_at desc);

create table public.custom_request_destinations (
  request_id uuid not null references public.custom_requests (id) on delete cascade,
  destination_id uuid not null references public.destinations (id) on delete cascade,
  primary key (request_id, destination_id)
);

comment on table public.custom_request_destinations is
  'Spec 0033: the places a request names; none means anywhere.';

create index custom_request_destinations_destination_idx on public.custom_request_destinations (destination_id);

create table public.custom_request_agencies (
  request_id uuid not null references public.custom_requests (id) on delete cascade,
  agency_id uuid not null references public.agencies (id) on delete cascade,
  emailed_at timestamptz,
  outcome text constraint custom_request_agencies_outcome check (outcome in ('won', 'chosen_other', 'closed', 'removed')),
  primary key (request_id, agency_id)
);

comment on table public.custom_request_agencies is
  'Spec 0033: the agencies that received a request, fixed when it was sent (AC-6).';

create index custom_request_agencies_agency_idx on public.custom_request_agencies (agency_id);

alter table public.agency_destinations enable row level security;
alter table public.custom_requests enable row level security;
alter table public.custom_request_destinations enable row level security;
alter table public.custom_request_agencies enable row level security;
revoke all on public.agency_destinations, public.custom_requests, public.custom_request_destinations,
  public.custom_request_agencies from public, anon, authenticated, service_role;

-- The login is gone but the row was not booked: nobody could ever take it back, so it goes too, with the
-- children's ages and the customer's own words. Covers a login removed outside the app.
create function private.custom_request_owner_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'OPEN' then
    insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
    values (null, 'system', 'custom_request.cancelled', 'custom_request', new.id::text,
      jsonb_build_object('status', 'OPEN'), jsonb_build_object('status', 'CANCELLED'));
  end if;
  delete from public.custom_requests r where r.id = new.id;
  return null;
end;
$$;

create trigger custom_requests_owner_gone
  after update of user_id on public.custom_requests
  for each row when (old.user_id is not null and new.user_id is null and new.status <> 'BOOKED')
  execute function private.custom_request_owner_gone();

-- ============================================================================ helpers
-- AC-4, AC-6: which active agency serves which place: a live trip there, or added in its profile. In
-- test mode only the picked agency counts, so nobody else ever receives a request.
create function private.custom_trip_places()
returns table (agency_id uuid, destination_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.agency_id, p.destination_id
  from (
    select t.agency_id, t.destination_id from public.trips t where t.status = 'published'
    union
    select d.agency_id, d.destination_id from public.agency_destinations d
  ) p
  join public.agencies a on a.id = p.agency_id and a.disabled_at is null
  cross join public.site_settings s
  where s.id
    and (s.custom_trips = 'on' or (s.custom_trips = 'test' and p.agency_id = s.custom_trips_test_agency_id))
$$;

-- The latest a request may stay open: midnight in Egypt, 2 days before the trip.
create function private.custom_request_limit(p_trip_date date)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select (p_trip_date - 2)::timestamp at time zone 'Africa/Cairo'
$$;

-- Every function that changes a request takes this first (spec 0033, order of locks).
create function private.lock_custom_request(p_request_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('custom_request:' || p_request_id::text, 0))
$$;

create function private.audit_custom_request(
  p_request_id uuid, p_actor uuid, p_verb text, p_old jsonb, p_new jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (p_actor, case when p_actor is null then 'system' else 'tourist' end,
    'custom_request.' || p_verb, 'custom_request', p_request_id::text, p_old, p_new)
$$;

-- Ends an open request without a booking. The children's ages go at once.
create function private.close_custom_request(p_request_id uuid, p_status text, p_actor uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status is null or p_status not in ('CANCELLED', 'EXPIRED') then
    raise exception using message = 'invalid_input', detail = 'A request closes as cancelled or expired.';
  end if;
  update public.custom_requests r
    set status = p_status, closed_at = now(), child_ages = '{}'
    where r.id = p_request_id and r.status = 'OPEN';
  if not found then
    return false;
  end if;
  perform private.audit_custom_request(p_request_id, p_actor, lower(p_status),
    jsonb_build_object('status', 'OPEN'), jsonb_build_object('status', p_status));
  return true;
end;
$$;

-- The caller's open request, locked; past its closing time it no longer counts. The id is the one the
-- page showed: an old tab never acts on a newer request.
create function private.my_open_custom_request(p_request_id uuid)
returns public.custom_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.custom_requests;
begin
  if private.tourist_email() is null then
    raise exception using message = 'not_allowed', detail = 'Only a signed in tourist has a request.';
  end if;
  select r.* into v_request from public.custom_requests r
  where r.user_id = auth.uid() and r.status = 'OPEN';
  if v_request.id is not null then
    perform private.lock_custom_request(v_request.id);
    select r.* into v_request from public.custom_requests r where r.id = v_request.id for update;
  end if;
  if v_request.id is null or v_request.id is distinct from p_request_id or v_request.status <> 'OPEN' or v_request.closes_at <= now() then
    raise exception using message = 'not_found', detail = 'No open request.';
  end if;
  return v_request;
end;
$$;

-- ============================================================================ tourist: the form
-- One row: what may be picked now. `places` holds only places some agency serves (AC-4).
create function api.custom_request_options()
returns table (places jsonb, activities jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_custom_trips();
  if private.tourist_email() is null then
    raise exception using message = 'not_allowed', detail = 'Only a signed in tourist asks for a trip.';
  end if;
  return query select
    coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'name_ar', d.name_ar) order by d.name)
      from public.destinations d
      where d.id in (select p.destination_id from private.custom_trip_places() p)
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('code', o.code, 'label', o.label, 'label_ar', o.label_ar) order by o.label)
      from public.trip_options o where o.kind = 'activity' and o.is_active
    ), '[]'::jsonb);
end;
$$;

-- AC-2 to AC-6. The request, its places, and the agencies that receive it, in one transaction.
create function api.create_custom_request(
  p_trip_date date,
  p_flexible boolean,
  p_city text,
  p_nights integer,
  p_group_type text,
  p_adults integer,
  p_child_ages integer[],
  p_activities text[],
  p_own_activities text[],
  p_stay text,
  p_budget_amount integer,
  p_budget_currency text,
  p_destination_ids uuid[],
  p_locale text
)
returns table (request_id uuid, agency_count integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_places uuid[];
  v_activities text[];
  v_own text[];
  v_agencies uuid[];
  v_old public.custom_requests;
  v_id uuid;
begin
  perform private.require_custom_trips();
  if v_uid is null or private.tourist_email() is null then
    raise exception using message = 'not_allowed', detail = 'Only a signed in tourist asks for a trip.';
  end if;

  -- Sizes first: the text rules below never run over more than a form can send.
  if coalesce(cardinality(p_own_activities), 0) > 5 or coalesce(cardinality(p_activities), 0) > 20
    or coalesce(cardinality(p_child_ages), 0) > 10 or coalesce(cardinality(p_destination_ids), 0) > 50
    or exists (select 1 from unnest(p_own_activities) v where char_length(v) > 200) then
    raise exception using message = 'invalid_input', detail = 'A list or a text is too long.';
  end if;

  if p_trip_date is null or p_trip_date < v_today + 4 or p_trip_date > v_today + 365 then
    raise exception using message = 'date_out_of_range', detail = 'The trip starts 4 to 365 days from today.';
  end if;

  select coalesce(array_agg(distinct v), '{}') into v_places from unnest(p_destination_ids) v where v is not null;
  select coalesce(array_agg(distinct v), '{}') into v_activities from unnest(p_activities) v where v is not null;
  -- Spaces and line breaks become one space; the same text twice is one wish.
  select coalesce(array_agg(x.v order by x.n), '{}') into v_own
  from (
    select btrim(regexp_replace(v, '[[:space:]]+', ' ', 'g')) as v, min(n) as n
    from unnest(p_own_activities) with ordinality u(v, n)
    where btrim(coalesce(v, '')) <> ''
    group by 1
  ) x;
  -- Direction marks, and wishes made only of characters nobody can see.
  if exists (
    select 1 from unnest(v_own) v
    where private.has_hidden_characters(v)
      or regexp_replace(v, '[[:space:]\u00AD\u115F\u1160\u200B-\u200F\u2060-\u206F\u3164\uFEFF\uFFA0]', '', 'g') = ''
  ) then
    raise exception using message = 'invalid_input', detail = 'A text has hidden characters.';
  end if;
  -- One by one and read together, so a number split over two wishes is found; digits of other scripts
  -- (Indic, Thai, Lao, Khmer, Myanmar) are nothing a customer here types but a way around the rule.
  if exists (
    select 1 from unnest(v_own || array_to_string(v_own, ' ')) v
    where private.contact_in_text(v)
      or v ~ '[\u0966-\u096F\u09E6-\u09EF\u0A66-\u0A6F\u0AE6-\u0AEF\u0E50-\u0E59\u0ED0-\u0ED9\u17E0-\u17E9\u1040-\u1049]'
  ) then
    raise exception using message = 'contact_in_text', detail = 'Links, emails, and phone numbers are left out.';
  end if;
  if exists (
    select 1 from unnest(v_activities) v
    where not exists (select 1 from public.trip_options o where o.kind = 'activity' and o.code = v and o.is_active)
  ) then
    raise exception using message = 'invalid_input', detail = 'An activity is not on the list.';
  end if;

  -- One request at a time per account, so two taps never pass the checks together (AC-5).
  perform pg_advisory_xact_lock(hashtextextended('custom_requests:user:' || v_uid::text, 0));
  select r.* into v_old from public.custom_requests r where r.user_id = v_uid and r.status = 'OPEN';
  if v_old.id is not null then
    perform private.lock_custom_request(v_old.id);
    select r.* into v_old from public.custom_requests r where r.id = v_old.id for update;
    if v_old.status = 'OPEN' and v_old.closes_at > now() then
      raise exception using message = 'request_open', detail = 'This account already has an open request.';
    end if;
    if v_old.status = 'OPEN' then
      perform private.close_custom_request(v_old.id, 'EXPIRED', null);
    end if;
  end if;
  if (select count(*) from public.custom_requests r
      where r.user_id = v_uid and r.created_at > now() - interval '24 hours') >= 3
    -- Also by email, a day at a time, so a new account on the same address does not start again.
    or api.consume_rate_limit('custom_request:' || encode(sha256(convert_to(lower(private.tourist_email()), 'UTF8')), 'hex'), 3, 86400) > 0 then
    raise exception using message = 'too_many_requests', detail = 'At most 3 new requests in 24 hours.';
  end if;

  if exists (
    select 1 from unnest(v_places) v where v not in (select p.destination_id from private.custom_trip_places() p)
  ) then
    raise exception using message = 'no_agency', detail = 'No agency works in one of these places.';
  end if;
  select array_agg(distinct p.agency_id) into v_agencies from private.custom_trip_places() p
  where cardinality(v_places) = 0 or p.destination_id = any (v_places);
  if v_agencies is null then
    raise exception using message = 'no_agency', detail = 'No agency can receive this request.';
  end if;

  begin
    insert into public.custom_requests (user_id, trip_date, flexible, city, nights, group_type, adults,
      child_ages, activities, own_activities, stay, budget_amount, budget_currency, locale, closes_at)
    values (v_uid, p_trip_date, coalesce(p_flexible, false), p_city, p_nights, p_group_type, p_adults,
      coalesce(p_child_ages, '{}')::smallint[], v_activities, v_own, p_stay, p_budget_amount, p_budget_currency,
      p_locale, least(now() + interval '7 days', private.custom_request_limit(p_trip_date)))
    returning id into v_id;
  exception when check_violation or not_null_violation or numeric_value_out_of_range then
    raise exception using message = 'invalid_input', detail = 'A field is missing or outside its limits.';
  end;

  insert into public.custom_request_destinations (request_id, destination_id)
  select v_id, v from unnest(v_places) v;
  insert into public.custom_request_agencies (request_id, agency_id)
  select v_id, v from unnest(v_agencies) v;

  perform private.audit_custom_request(v_id, v_uid, 'sent', null,
    jsonb_build_object('status', 'OPEN', 'trip_date', p_trip_date));
  return query select v_id, cardinality(v_agencies);
end;
$$;

-- ============================================================================ tourist: the open request
create function private.custom_request_place_names(p_request_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'name_ar', d.name_ar) order by d.name), '[]'::jsonb)
  from public.custom_request_destinations r join public.destinations d on d.id = r.destination_id
  where r.request_id = p_request_id
$$;

create function private.custom_activity_names(p_codes text[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', o.code, 'label', o.label, 'label_ar', o.label_ar) order by o.label), '[]'::jsonb)
  from public.trip_options o where o.kind = 'activity' and o.code = any (p_codes)
$$;

-- At most one row: nothing while the feature is off or for anyone but a tourist.
create function api.my_custom_request()
returns table (
  request_id uuid, trip_date date, flexible boolean, city text, nights smallint, group_type text,
  adults smallint, child_ages smallint[], places jsonb, activities jsonb, own_activities text[], stay text,
  budget_amount integer, budget_currency text, closes_at timestamptz, can_extend boolean,
  agency_count integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.trip_date, r.flexible, r.city, r.nights, r.group_type, r.adults, r.child_ages,
    private.custom_request_place_names(r.id), private.custom_activity_names(r.activities), r.own_activities,
    r.stay, r.budget_amount, r.budget_currency, r.closes_at,
    r.extended_at is null and private.custom_request_limit(r.trip_date) > r.closes_at,
    (select count(*)::integer from public.custom_request_agencies a where a.request_id = r.id)
  from public.custom_requests r
  where r.user_id = (select auth.uid())
    and (select private.tourist_email()) is not null
    and private.custom_trips_mode() <> 'off'
    and r.status = 'OPEN' and r.closes_at > now()
$$;

-- Once, by 7 days, never past 2 days before the trip.
create function api.extend_my_custom_request(p_request_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.custom_requests;
  v_closes timestamptz;
begin
  perform private.require_custom_trips();
  v_request := private.my_open_custom_request(p_request_id);
  if v_request.extended_at is not null then
    raise exception using message = 'already_extended', detail = 'A request is extended once.';
  end if;
  v_closes := least(v_request.closes_at + interval '7 days', private.custom_request_limit(v_request.trip_date));
  if v_closes <= v_request.closes_at then
    raise exception using message = 'extend_not_possible', detail = 'The request already runs until 2 days before the trip.';
  end if;
  update public.custom_requests r set closes_at = v_closes, extended_at = now() where r.id = v_request.id;
  perform private.audit_custom_request(v_request.id, auth.uid(), 'extended',
    jsonb_build_object('closes_at', v_request.closes_at), jsonb_build_object('closes_at', v_closes));
  return v_closes;
end;
$$;

-- Works with the feature off too: a tourist can always take a request back.
create function api.cancel_my_custom_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.custom_requests := private.my_open_custom_request(p_request_id);
begin
  perform private.close_custom_request(v_request.id, 'CANCELLED', auth.uid());
end;
$$;

-- ============================================================================ agency
-- Whether the caller's agency sees Custom trips at all: always when on, only the picked one in test.
create function api.agency_custom_trips_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select s.custom_trips = 'on' or (s.custom_trips = 'test' and s.custom_trips_test_agency_id = private.my_agency_id())
    from public.site_settings s where s.id and private.my_agency_id() is not null
  ), false)
$$;

-- Which agency a test reaches, for the admin's switch only.
create function api.custom_trips_test_agency()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.custom_trips_test_agency_id from public.site_settings s where s.id and (select private.is_admin())
$$;

-- AC-7: the open requests this agency received, soonest to close first, 25 a page. No column says who
-- asked, nor when to the second.
create function api.agency_custom_requests(p_page integer default 1)
returns table (
  request_id uuid, trip_date date, flexible boolean, city text, nights smallint, group_type text,
  adults smallint, child_ages smallint[], places jsonb, activities jsonb, own_activities text[], stay text,
  budget_amount integer, budget_currency text, closes_at timestamptz,
  total_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.trip_date, r.flexible, r.city, r.nights, r.group_type, r.adults, r.child_ages,
    private.custom_request_place_names(r.id), private.custom_activity_names(r.activities), r.own_activities,
    r.stay, r.budget_amount, r.budget_currency, r.closes_at, count(*) over ()
  from public.custom_request_agencies a
  join public.custom_requests r on r.id = a.request_id
  where a.agency_id = (select private.my_agency_id())
    and (select api.agency_custom_trips_on())
    and a.outcome is null
    and r.status = 'OPEN' and r.closes_at > now()
  order by r.closes_at, r.id
  limit 25 offset (greatest(coalesce(p_page, 1), 1) - 1)::bigint * 25
$$;

-- "Places we work in": every place, whether a live trip already counts it, and whether it was added. An
-- agency reads its own; an admin names one.
create function api.agency_places(p_agency_id uuid default null)
returns table (destination_id uuid, name text, name_ar text, from_trips boolean, added boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.name, d.name_ar,
    exists (select 1 from public.trips t where t.agency_id = c.agency and t.destination_id = d.id and t.status = 'published'),
    exists (select 1 from public.agency_destinations p where p.agency_id = c.agency and p.destination_id = d.id)
  from (
    select case when private.is_admin() then p_agency_id else private.my_agency_id() end as agency
  ) c
  cross join public.destinations d
  where c.agency is not null
  order by d.name
$$;

-- The whole list at once; returns how many were added or removed.
create function api.save_my_agency_places(p_destination_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agency uuid := private.my_agency_id();
  v_places uuid[];
  v_old text[];
  v_new text[];
begin
  if v_agency is null then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'An agency changes its own places.';
  end if;
  if not api.agency_custom_trips_on() then
    raise exception using message = 'feature_off', detail = 'Custom trips are switched off.';
  end if;
  select coalesce(array_agg(distinct v), '{}') into v_places from unnest(p_destination_ids) v where v is not null;
  if exists (select 1 from unnest(v_places) v where not exists (select 1 from public.destinations d where d.id = v)) then
    raise exception using message = 'not_found', detail = 'A place does not exist.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('agency.places:' || v_agency::text, 0));
  select coalesce(array_agg(d.slug order by d.slug), '{}') into v_old
  from public.agency_destinations p join public.destinations d on d.id = p.destination_id
  where p.agency_id = v_agency;
  delete from public.agency_destinations p where p.agency_id = v_agency and p.destination_id <> all (v_places);
  insert into public.agency_destinations (agency_id, destination_id)
  select v_agency, v from unnest(v_places) v on conflict do nothing;
  select coalesce(array_agg(d.slug order by d.slug), '{}') into v_new
  from public.agency_destinations p join public.destinations d on d.id = p.destination_id
  where p.agency_id = v_agency;

  if v_old is not distinct from v_new then
    return 0;
  end if;
  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (auth.uid(), 'agency', 'agency.places_changed', 'agency', v_agency::text,
    jsonb_build_object('places', v_old), jsonb_build_object('places', v_new));
  return (
    select count(*)::integer from unnest(v_old || v_new) s where not (s = any (v_old) and s = any (v_new))
  );
end;
$$;

-- ============================================================================ account deletion
-- Spec 0016's function, plus one step: the open request closes before the login goes. The trigger above
-- then deletes every request of the account that was not booked.
create or replace function api.delete_my_account()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_request uuid;
begin
  if v_uid is null or private.tourist_email() is null then
    raise exception using message = 'not_allowed', errcode = '42501',
      detail = 'Only a tourist deletes their own account.';
  end if;

  -- The same lock as a new request, so none can start in between.
  perform pg_advisory_xact_lock(hashtextextended('custom_requests:user:' || v_uid::text, 0));
  select r.id into v_request from public.custom_requests r where r.user_id = v_uid and r.status = 'OPEN';
  if v_request is not null then
    perform private.lock_custom_request(v_request);
    perform private.close_custom_request(v_request, 'CANCELLED', v_uid);
  end if;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (v_uid, 'tourist', 'tourist.account_deleted', 'tourist', v_uid::text, null, null);

  delete from auth.users where id = v_uid;

  begin
    delete from auth.audit_log_entries a
    where a.payload ->> 'actor_id' = v_uid::text
       or a.payload -> 'traits' ->> 'user_id' = v_uid::text;
  exception when insufficient_privilege then
    return false;
  end;
  return true;
end;
$$;

-- ============================================================================ the hourly job
-- Closes requests past their time, which empties the children's ages, and deletes unbooked requests 10
-- days after closing (AC-21). Slice C adds bookings and files.
create function private.custom_trips_tick()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_closed integer := 0;
begin
  for v_id in select r.id from public.custom_requests r where r.status = 'OPEN' and r.closes_at <= now() loop
    perform private.lock_custom_request(v_id);
    -- It may have been extended or closed while this waited.
    if exists (select 1 from public.custom_requests r where r.id = v_id and r.status = 'OPEN' and r.closes_at <= now())
      and private.close_custom_request(v_id, 'EXPIRED', null) then
      v_closed := v_closed + 1;
    end if;
  end loop;
  delete from public.custom_requests r
  where r.status in ('CANCELLED', 'EXPIRED') and r.closed_at < now() - interval '10 days';
  return v_closed;
end;
$$;

select cron.schedule('custom-trips-tick', '50 * * * *', 'select private.custom_trips_tick()');

-- ============================================================================ grants
revoke all on function
  private.custom_trips_mode(), private.require_custom_trips(), private.custom_ages_valid(smallint[]),
  private.custom_own_activities_valid(text[]), private.custom_trip_places(), private.custom_request_limit(date),
  private.lock_custom_request(uuid), private.audit_custom_request(uuid, uuid, text, jsonb, jsonb),
  private.close_custom_request(uuid, text, uuid), private.my_open_custom_request(uuid),
  private.custom_request_place_names(uuid), private.custom_activity_names(text[]),
  private.custom_request_owner_gone(), private.custom_trips_tick(),
  api.custom_request_options(),
  api.create_custom_request(date, boolean, text, integer, text, integer, integer[], text[], text[], text, integer, text, uuid[], text),
  api.my_custom_request(), api.extend_my_custom_request(uuid), api.cancel_my_custom_request(uuid),
  api.custom_trips_test_agency(),
  api.agency_custom_trips_on(), api.agency_custom_requests(integer), api.agency_places(uuid),
  api.save_my_agency_places(uuid[])
  from public, anon, authenticated, service_role;
grant execute on function
  api.custom_request_options(),
  api.create_custom_request(date, boolean, text, integer, text, integer, integer[], text[], text[], text, integer, text, uuid[], text),
  api.my_custom_request(), api.extend_my_custom_request(uuid), api.cancel_my_custom_request(uuid),
  api.custom_trips_test_agency(),
  api.agency_custom_trips_on(), api.agency_custom_requests(integer), api.agency_places(uuid),
  api.save_my_agency_places(uuid[])
  to authenticated;
