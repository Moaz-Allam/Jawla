-- Spec 0035 (owner, "Creating a trip comments", 2026-12-31): the second round of changes to the
-- standard trip form, its pages and its checkout.
--   1. A public trip may leave from several cities (`answers.cities`), with a meeting point in each
--      (`answers.meetingPoints`). Each booking says which city its travelers start from
--      (`bookings.departure_city`), for the same price. An offer keeps its one city.
--   2. The agency's own words (a typed activity, its description, a place or a stay that is not in the
--      lists) go on the page as typed, with no check by Leal first. The contact rule still holds.
--   3. A priced activity may be one every traveler has (`optional = 'no'`): every booking then buys it,
--      per traveler, at the price for their nationality, online, like the activities travelers choose.
--   4. A trip photo may be upright. It is still at least 1280 pixels wide.
-- Nothing already stored changes: trips, drafts, bookings and payments read the same. A public trip
-- written before keeps its one city and its add-ons, all optional, until the agency publishes again.
-- Codes: city_choice_required, required_add_ons_missing, contact_in_text.

-- ============================================================================ several cities
create or replace function private.trip_answers_missing(a jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array(
    select q.id from (values
      ('destination', true),
      -- Spec 0035: a public trip's cities, or an offer's (and an older trip's) one city.
      ('city', not (a ? 'cities')), ('cities', not (a ? 'city')),
      ('length', true), ('start', true), ('end', true),
      ('nights', a ->> 'length' = 'overnight'), ('stay', a ->> 'length' = 'overnight'),
      ('stayOther', a ->> 'length' = 'overnight' and a ->> 'stay' = 'other'),
      ('groupMax', true), ('groupMin', true),
      ('languages', true), ('minAge', true), ('effort', true), ('audience', true), ('notSuitable', true),
      ('stops', true), ('shopping', true), ('join', true),
      -- Spec 0034: a meeting point whenever travelers may come to one; spec 0035: one in each city.
      ('meetingPoint', a ->> 'join' in ('meeting', 'both') and not (a ? 'meetingPoints')),
      ('meetingPoints', a ->> 'join' in ('meeting', 'both') and not (a ? 'meetingPoint')),
      ('vehicle', true), ('ac', a ->> 'vehicle' <> 'none'), ('driveMinutes', a ->> 'vehicle' <> 'none'),
      ('meals', true), ('drinks', true), ('photography', true),
      ('bring', true), ('notAllowed', true), ('price', true)
    ) as q(id, asked)
    where coalesce(q.asked, false)
      and (a -> q.id is null or a -> q.id in ('null'::jsonb, '""'::jsonb, '[]'::jsonb))
  )
  || case when a ->> 'length' = 'day' and (a ? 'nights' or a ? 'stay') then array['nights'] else '{}'::text[] end
  || case when a ? 'join' and a ->> 'join' not in ('meeting', 'hotel', 'both') then array['join'] else '{}'::text[] end
  || case when a ? 'city' and a ? 'cities' then array['cities'] else '{}'::text[] end;
$$;

-- The cities a live public trip leaves from, when there are several and so each booking picks one.
create function private.trip_cities(p_trip public.trips)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case
    when p_trip.standard and jsonb_typeof(p_trip.answers -> 'cities') = 'array'
      then array(select c from jsonb_array_elements_text(p_trip.answers -> 'cities') c)
    else '{}'::text[]
  end
$$;

-- Each booking of a trip that leaves from several cities says which one its travelers start from.
alter table public.bookings
  add column departure_city text
    constraint bookings_departure_city_format check (departure_city ~ '^[a-z]+(_[a-z]+)*$' and char_length(departure_city) <= 40);

comment on column public.bookings.departure_city is
  'Spec 0035: the city the travelers start from, on a trip that leaves from several (answers.cities).';

-- ============================================================================ the agency's own words
-- Spec 0035 (owner 2026-12-31): "Leal does not have to check anything". The typed activities go on the
-- page as typed; the trips guard keeps only the contact rule (rule 3) and the lengths, for every text
-- the agency writes itself. Nobody was waiting for a check: the table held nothing on live.
drop trigger trips_typed_checked on public.trips;
drop function private.guard_trip_typed();
drop function private.typed_unchecked(uuid, jsonb);
drop function private.answers_typed_texts(jsonb);
drop table public.trip_typed_activities;
drop function private.guard_trip_typed_activities();

-- Every text of the answers in the agency's own words, with the most characters it may have.
create function private.answers_own_texts(a jsonb)
returns table (text text, max_length integer)
language sql
immutable
set search_path = ''
as $$
  select t ->> 'text', 60
  from jsonb_array_elements(case when jsonb_typeof(a -> 'stops') = 'array' then a -> 'stops' else '[]' end) s,
    jsonb_array_elements(case when jsonb_typeof(s -> 'typed') = 'array' then s -> 'typed' else '[]' end) t
  union all
  select t ->> 'about', 200
  from jsonb_array_elements(case when jsonb_typeof(a -> 'stops') = 'array' then a -> 'stops' else '[]' end) s,
    jsonb_array_elements(case when jsonb_typeof(s -> 'typed') = 'array' then s -> 'typed' else '[]' end) t
  where t ? 'about'
  union all
  select s ->> 'placeName', 60
  from jsonb_array_elements(case when jsonb_typeof(a -> 'stops') = 'array' then a -> 'stops' else '[]' end) s
  where s ? 'placeName'
  union all
  select a ->> 'stayOther', 60 where a ? 'stayOther'
$$;

-- The trips guard's line for the agency's own words: one line, 2 characters up to the limit, and no
-- phone number, email or link (rule 3), as the form's answers check it.
create function private.guard_trip_own_words()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.answers is null or (tg_op = 'UPDATE' and new.answers is not distinct from old.answers) then
    return new;
  end if;
  if exists (
    select 1 from private.answers_own_texts(new.answers) x
    where x.text is null or char_length(x.text) not between 2 and x.max_length
      or x.text <> btrim(x.text) or x.text ~ '[[:cntrl:]]' or x.text ~ '\s{2}'
  ) then
    raise exception using message = 'invalid_input', detail = 'The agency''s own words are one line of 2 to 60 characters (200 for a description).';
  end if;
  if exists (select 1 from private.answers_own_texts(new.answers) x where private.contact_in_text(x.text)) then
    raise exception using message = 'contact_in_text', detail = 'A trip page holds no phone number, email or link.';
  end if;
  return new;
end;
$$;

create trigger trips_own_words
  before insert or update of answers on public.trips
  for each row execute function private.guard_trip_own_words();

-- ============================================================================ activities every traveler has
-- As in trip_form_add_ons, and each add-on says whether every booking has it (spec 0035).
drop function private.trip_add_ons(public.trips);
create function private.trip_add_ons(p_trip public.trips)
returns table (key text, label text, label_ar text, egp_piasters integer, foreign_piasters integer, required boolean)
language sql
stable
set search_path = ''
as $$
  with stops as (
    select s.stop, s.n
    from jsonb_array_elements(
      case when jsonb_typeof(p_trip.answers -> 'stops') = 'array' then p_trip.answers -> 'stops' else '[]' end
    ) with ordinality s (stop, n)
  ), items as (
    select st.n::text || ':' || (d.item ->> 'id') as key, d.item
    from stops st,
      jsonb_array_elements(case when jsonb_typeof(st.stop -> 'doing') = 'array' then st.stop -> 'doing' else '[]' end) d (item)
    union all
    select st.n::text || ':typed_' || t.k::text, t.item
    from stops st,
      jsonb_array_elements(case when jsonb_typeof(st.stop -> 'typed') = 'array' then st.stop -> 'typed' else '[]' end)
        with ordinality t (item, k)
  )
  select i.key, en.text, ar.text,
    (i.item ->> 'egp')::integer * 100,
    coalesce((i.item ->> 'foreignEgp')::integer, (i.item ->> 'egp')::integer) * 100,
    coalesce(i.item ->> 'optional' = 'no', false)
  from items i
  cross join lateral (
    select e ->> 'text' as text from jsonb_array_elements(p_trip.page -> 'en' -> 'addOns') e where e ->> 'key' = i.key limit 1
  ) en
  cross join lateral (
    select e ->> 'text' as text from jsonb_array_elements(p_trip.page -> 'ar' -> 'addOns') e where e ->> 'key' = i.key limit 1
  ) ar
  where p_trip.standard and p_trip.status = 'published'
    and jsonb_typeof(p_trip.page -> 'en' -> 'addOns') = 'array'
    and i.item ->> 'cost' = 'extra'
    and jsonb_typeof(i.item -> 'egp') = 'number'
    and (i.item ->> 'egp')::integer between 1 and 1000000
    and (not (i.item ? 'foreignEgp') or (
      jsonb_typeof(i.item -> 'foreignEgp') = 'number' and (i.item ->> 'foreignEgp')::integer between 1 and 1000000))
$$;

comment on function private.trip_add_ons(public.trips) is
  'Spec 0034 and 0035: what a live public trip sells beside its price, per traveler, for Egyptians and for everyone else, and whether every booking has it.';

-- As in trip_form_add_ons, and (spec 0035) every activity every traveler has is always bought, and a
-- trip that leaves from several cities knows which one this booking starts from.
drop function api.checkout_set_add_ons(uuid, text[], text, text);
create function api.checkout_set_add_ons(
  p_booking_id uuid, p_keys text[], p_joins_by text default null, p_hotel_name text default null,
  p_city text default null
)
returns table (add_ons_piasters integer, discount_piasters integer, total_piasters integer)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_booking public.bookings;
  v_trip public.trips;
  v_promo public.promo_codes;
  v_keys text[];
  v_cities text[];
  v_city text;
  v_egyptians integer;
  v_others integer;
  v_unknown integer;
  v_items jsonb;
  v_add integer := 0;
  v_join text;
  v_joins_by text;
  v_hotel text;
  v_subtotal integer;
  v_discount integer := 0;
begin
  select b.* into v_booking from public.bookings b where b.id = p_booking_id for update;
  if v_booking.id is null then
    raise exception using message = 'not_found', detail = 'No such booking.';
  end if;
  if v_booking.status = 'CHECKOUT_HOLD' and v_booking.hold_expires_at <= clock_timestamp() then
    raise exception using message = 'hold_expired', detail = 'The seat reservation has ended.';
  end if;
  if v_booking.status <> 'CHECKOUT_HOLD' then
    raise exception using message = 'invalid_state', detail = 'Add-ons are chosen before payment starts.';
  end if;
  if cardinality(p_keys) > 40 then
    raise exception using message = 'too_many_add_ons', detail = 'At most 40 add-ons.';
  end if;
  select t.* into v_trip from public.trips t where t.id = v_booking.trip_id;

  -- What the traveler ticked, and every activity every traveler has.
  v_keys := coalesce((
    select array_agg(distinct k) from (
      select k from unnest(p_keys) k where k is not null
      union all
      select a.key from private.trip_add_ons(v_trip) a where a.required
    ) x
  ), '{}');

  if cardinality(v_keys) > 0 then
    if exists (select 1 from unnest(v_keys) k where k not in (select a.key from private.trip_add_ons(v_trip) a)) then
      raise exception using message = 'add_on_unknown', detail = 'This trip does not sell that add-on.';
    end if;
    select n.egyptians, n.others, n.unknown into v_egyptians, v_others, v_unknown
    from private.booking_nationalities(p_booking_id) n;
    if v_egyptians + v_others + v_unknown <> v_booking.adults + v_booking.children then
      raise exception using message = 'invalid_travelers', detail = 'Save the travelers before choosing add-ons.';
    end if;
    if v_unknown > 0 and exists (
      select 1 from private.trip_add_ons(v_trip) a
      where a.key = any (v_keys) and a.egp_piasters <> a.foreign_piasters
    ) then
      raise exception using message = 'nationality_required', detail = 'Each traveler''s nationality prices these add-ons.';
    end if;
    v_others := v_others + v_unknown;
    select jsonb_agg(jsonb_build_object(
        'key', a.key, 'label', a.label, 'label_ar', a.label_ar,
        'egp_piasters', a.egp_piasters, 'foreign_piasters', a.foreign_piasters
      ) order by a.key),
      v_egyptians * sum(a.egp_piasters) + v_others * sum(a.foreign_piasters)
    into v_items, v_add
    from private.trip_add_ons(v_trip) a
    where a.key = any (v_keys);
  end if;

  v_join := case when v_trip.standard then v_trip.answers ->> 'join' end;
  if v_join = 'both' then
    if p_joins_by is null or p_joins_by not in ('meeting', 'hotel') then
      raise exception using message = 'pickup_choice_required', detail = 'Choose the meeting point or a pickup from your hotel.';
    end if;
    v_joins_by := p_joins_by;
    if v_joins_by = 'hotel' then
      v_hotel := btrim(regexp_replace(regexp_replace(coalesce(p_hotel_name, ''), '[[:cntrl:]]', '', 'g'), '\s+', ' ', 'g'));
      if char_length(v_hotel) not between 2 and 80 then
        raise exception using message = 'invalid_hotel_name', detail = 'The hotel''s name is 2 to 80 characters.';
      end if;
    end if;
  end if;

  -- Spec 0035: one of the trip's cities, when it leaves from several.
  v_cities := private.trip_cities(v_trip);
  if cardinality(v_cities) > 1 then
    if p_city is null or not (p_city = any (v_cities)) then
      raise exception using message = 'city_choice_required', detail = 'Choose the city you start from.';
    end if;
    v_city := p_city;
  end if;

  v_subtotal := coalesce(v_booking.group_price_piasters,
    v_booking.adults * v_booking.adult_price_piasters + v_booking.children * v_booking.child_price_piasters) + v_add;
  if v_booking.promo_code_id is not null then
    select pc.* into v_promo from public.promo_codes pc where pc.id = v_booking.promo_code_id;
    v_discount := private.promo_discount(v_subtotal, v_booking.promo_percent, v_promo.max_discount_piasters);
    if v_discount < 100 then
      raise exception using message = 'promo_too_small', detail = 'The discount on this booking would be under one pound.';
    end if;
  end if;

  perform set_config('leal.add_on_change', p_booking_id::text, true);
  update public.bookings b
    set add_ons = coalesce(v_items, '[]'::jsonb), add_ons_piasters = v_add,
      add_ons_egyptians = case when v_add > 0 then v_egyptians end,
      add_ons_others = case when v_add > 0 then v_others end,
      joins_by = v_joins_by, hotel_name = v_hotel, departure_city = v_city,
      discount_piasters = v_discount, total_piasters = v_subtotal - v_discount
    where b.id = p_booking_id;
  perform set_config('leal.add_on_change', '', true);

  return query select v_add, v_discount, v_subtotal - v_discount;
end;
$$;

-- The bookings guard's lines for spec 0035, beside private.guard_bookings: the departure city is set
-- only by api.checkout_set_add_ons on a hold, and a payment starts only with the city chosen (when there
-- are several) and every activity every traveler has bought.
create function private.guard_booking_departure()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
begin
  if tg_op = 'INSERT' then
    if new.departure_city is not null then
      raise exception using message = 'immutable_column', detail = 'The departure city is chosen at checkout.';
    end if;
    return new;
  end if;
  if new.departure_city is distinct from old.departure_city and not (
    old.status = 'CHECKOUT_HOLD' and current_setting('leal.add_on_change', true) = new.id::text
  ) then
    raise exception using message = 'immutable_column', detail = 'The departure city is chosen at checkout.';
  end if;
  if old.status = 'CHECKOUT_HOLD' and new.status = 'PAYMENT_PENDING' then
    select t.* into v_trip from public.trips t where t.id = new.trip_id;
    -- Read as live: a trip taken off sale during the hold still has the activities every traveler
    -- has, so the hold cannot pay without them (the checkout then offers none, and payment stops here).
    v_trip.status := 'published';
    if cardinality(private.trip_cities(v_trip)) > 1
      and (new.departure_city is null or not (new.departure_city = any (private.trip_cities(v_trip)))) then
      raise exception using message = 'city_choice_required', detail = 'Choose the city you start from.';
    end if;
    if exists (
      select 1 from private.trip_add_ons(v_trip) a
      where a.required
        and not exists (select 1 from jsonb_array_elements(new.add_ons) b (item) where b.item ->> 'key' = a.key)
    ) then
      raise exception using message = 'required_add_ons_missing', detail = 'Every booking of this trip has these activities.';
    end if;
  end if;
  return new;
end;
$$;

create trigger bookings_departure_guard
  before insert or update on public.bookings
  for each row execute function private.guard_booking_departure();

-- ============================================================================ the agency's bookings
-- As in trip_form_add_ons, and each booking says the city its travelers start from (spec 0035).
drop function api.agency_bookings(text, uuid, uuid, text, integer, integer);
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
  lead_name text, lead_phone text, custom_request_id uuid,
  add_ons jsonb, joins_by text, hotel_name text, departure_city text, total_count bigint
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
    t.custom_request_id,
    -- Spec 0034: what the agency runs on the day: the add-ons bought (words only), how this booking
    -- joins, and the hotel for a pickup, in the same window as the lead's contact.
    coalesce((select jsonb_agg(jsonb_build_object('label', i.item ->> 'label', 'label_ar', i.item ->> 'label_ar')
                order by i.item ->> 'key')
              from jsonb_array_elements(b.add_ons) i (item)), '[]'::jsonb),
    -- Only what the booking chose: a trip's way of joining may change after older bookings.
    b.joins_by,
    case when p_view <> 'recent' and b.status in ('CONFIRMED', 'COMPLETED')
           and dp.departs_at > now() - interval '168 hours'
      then b.hotel_name
    end,
    -- Spec 0035: where the travelers start from. Not personal data: shown with the booking.
    b.departure_city,
    count(*) over ()
  from public.bookings b
  join public.trips t on t.id = b.trip_id
  join public.departures dp on dp.id = b.departure_id
  where b.agency_id = (select private.my_agency_id())
    and t.status in ('published', 'unpublished', 'private')
    and b.confirmed_at is not null
    and (p_reference is null or b.reference = p_reference)
    and case
      when p_departure_id is not null then b.departure_id = p_departure_id
      -- A reference is unique: found whether its departure is upcoming or past, on any trip.
      when p_reference is not null then true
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

-- ============================================================================ what a photo shows
-- As in standard_trips_review_fixes (mirrored by `photoSubject`), and a public trip's first place leads.
-- A stop's place as `placeKey` says it: a place the agency named itself is that name.
create function private.stop_place_key(s jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when s ->> 'place' = 'other' then 'other:' || lower(coalesce(s ->> 'placeName', '')) else s ->> 'place' end
$$;

-- As in standard_trips, and two places the agency named itself are two places (mirrored by `photoBoxes`).
create or replace function private.trip_photo_boxes(a jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['cover', 'place', 'activity', 'group']
    || case when jsonb_typeof(a -> 'stops') = 'array'
         and (select count(distinct private.stop_place_key(s)) from jsonb_array_elements(a -> 'stops') s) > 1
       then array['second_place'] else '{}'::text[] end
    || case when jsonb_path_exists(a, '$.meals[*] ? (@.cost == "included")') then array['food'] else '{}'::text[] end
    || case when a ->> 'vehicle' <> 'none' then array['vehicle'] else '{}'::text[] end
    || case when a ->> 'length' = 'overnight' then array['room'] else '{}'::text[] end;
$$;

create or replace function private.trip_photo_subject(a jsonb, p_slot text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  with stops as (
    -- Spec 0035: only an offer (the answers with a date) still marks the place it is mainly about; a
    -- public trip's first place leads, even where an older draft still marks another one.
    -- A place the agency named itself stands for its name (`placeKey`).
    select private.stop_place_key(s) as place, s -> 'doing' as doing, s -> 'typed' as typed,
      private.stop_place_key(s) = private.stop_place_key(coalesce(
        case when a ? 'date' then jsonb_path_query_first(a, '$.stops[*] ? (@.main == true)') end,
        a -> 'stops' -> 0)) as main
    from jsonb_array_elements(case when jsonb_typeof(a -> 'stops') = 'array' then a -> 'stops' else '[]' end) s
    where s ->> 'place' is not null
  )
  select case
    when p_slot in ('cover', 'place') then array(select distinct 'place:' || place from stops where main)
    when p_slot = 'activity' then array(
      select 'place:' || place from stops where main
      union
      -- A photo stop or free time is not what the activity photo shows.
      select 'do:' || (d ->> 'id') from stops
      cross join lateral jsonb_array_elements(case when jsonb_typeof(doing) = 'array' then doing else '[]' end) d
      where main and d ->> 'id' not in ('photo_stop', 'free_time')
      union
      -- Spec 0035: the activities the agency typed there, by their words.
      select 'typed:' || lower(t ->> 'text') from stops
      cross join lateral jsonb_array_elements(case when jsonb_typeof(typed) = 'array' then typed else '[]' end) t
      where main)
    when p_slot = 'second_place' then array(select distinct 'place:' || place from stops where not main)
    when p_slot = 'vehicle' then
      case when a ->> 'vehicle' <> 'none' then array['vehicle:' || (a ->> 'vehicle')] else '{}'::text[] end
    when p_slot = 'room' then
      case when a ->> 'length' = 'overnight' and a ->> 'stay' is not null then array['stay:' || case
        when a ->> 'stay' = 'other' then 'other:' || lower(coalesce(a ->> 'stayOther', ''))
        else a ->> 'stay' end] else '{}'::text[] end
    when p_slot = 'food' and not coalesce(jsonb_path_exists(a, '$.meals[*] ? (@.cost == "included")'), false) then '{}'::text[]
    -- The group, the food, the extra photos, and the videos.
    else array_remove(array['destination:' || (a ->> 'destination')], null)
  end;
$$;

-- ============================================================================ photos of any shape
-- As in standard_trips_review_fixes, without the rule that a photo is wider than it is tall.
create or replace function private.guard_trip_photo_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller text := private.caller_kind();
  v_trip public.trips;
  v_missing text[];
begin
  if tg_op <> 'DELETE' then
    select t.* into v_trip from public.trips t where t.id = new.trip_id;
  end if;

  if tg_op = 'INSERT' then
    if new.slot is not null then
      -- Spec 0035 (owner 2026-12-31): a photo may be upright; it is still at least 1280 pixels wide.
      if new.width < 1280 then
        raise exception using message = 'photo_too_small', detail = 'A trip photo is at least 1280 pixels wide.';
      end if;
      -- Eight named boxes and seven extra photos: 15 on a page.
      if new.slot = 'more' and (
        select count(*) from public.trip_media m where m.trip_id = new.trip_id and m.slot = 'more'
      ) >= 7 then
        raise exception using message = 'media_limit', detail = 'A trip has at most 7 extra photos.';
      end if;
      -- The gallery follows the boxes: the cover first, the vehicle after every other photo.
      new.position := case new.slot
        when 'cover' then 0 when 'place' then 1 when 'activity' then 2 when 'group' then 3
        when 'second_place' then 4 when 'food' then 5 when 'room' then 6 when 'vehicle' then 50
        else 10 + (select count(*) from public.trip_media m where m.trip_id = new.trip_id and m.slot = 'more')
      end;
    end if;
    new.reject_reason := null;
    if v_caller = 'user' then
      if new.kind = 'photo' and new.slot is null then
        raise exception using message = 'photo_box_required', detail = 'An agency adds photos to the boxes of the form.';
      end if;
      -- The photo check names a photo by its id, so an agency never chooses one: with a chosen id it
      -- could put another file behind the photo an admin is looking at.
      new.id := gen_random_uuid();
      -- The page writes its own picture descriptions; an agency never types one.
      new.caption := null;
      new.review := 'pending';
      new.reviewed_at := null;
      new.reviewed_by := null;
      new.approved_for := '{}';
    else
      new.review := 'approved';
      new.reviewed_at := now();
      new.reviewed_by := auth.uid();
      new.approved_for := private.trip_photo_subject_now(new.trip_id, new.slot);
    end if;
    new.on_page := private.trip_media_fits(v_trip.standard, v_trip.answers, new.kind, new.slot, new.approved_for);
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.slot is not null then
      new.position := old.position;
    end if;
    if v_caller = 'user' and (new.caption is distinct from old.caption
      or new.review is distinct from old.review or new.reject_reason is distinct from old.reject_reason
      or new.approved_for is distinct from old.approved_for) then
      raise exception using message = 'forbidden_column', detail = 'Only Leal checks photos and writes captions.';
    end if;
    if new.review <> 'approved' then
      new.approved_for := '{}';
    elsif old.review <> 'approved' and new.approved_for is not distinct from old.approved_for then
      -- The photo check says what the admin saw; without it, the plan as it is now.
      new.approved_for := private.trip_photo_subject_now(new.trip_id, new.slot);
    end if;
    new.on_page := private.trip_media_fits(v_trip.standard, v_trip.answers, new.kind, new.slot, new.approved_for);
    if new.review is distinct from old.review or new.reject_reason is distinct from old.reject_reason
      or new.approved_for is distinct from old.approved_for then
      new.reviewed_at := now();
      new.reviewed_by := auth.uid();
    else
      new.reviewed_at := old.reviewed_at;
      new.reviewed_by := old.reviewed_by;
      return new;
    end if;
  end if;

  -- A live page never loses a picture it needs: a delete, or an approval taken back.
  if old.kind = 'photo' and old.review = 'approved' and (tg_op = 'DELETE' or new.review <> 'approved') then
    select t.* into v_trip from public.trips t where t.id = old.trip_id for update;
    if found and v_trip.status = 'published' then
      v_missing := private.trip_photos_missing(v_trip.id, v_trip.standard, v_trip.answers, old.id);
      -- Only what this picture was holding up: a page that already lacks something can still change.
      if cardinality(v_missing) > cardinality(private.trip_photos_missing(v_trip.id, v_trip.standard, v_trip.answers)) then
        raise exception using message = 'trip_photos_needed', detail = 'This photo is needed on a live page.';
      end if;
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- As in custom_trip_offers, without the same rule (spec 0035).
alter table public.custom_offer_media
  drop constraint custom_offer_media_size,
  add constraint custom_offer_media_size check (width between 1280 and 20000 and height between 1 and 20000);

create or replace function api.add_custom_offer_photo(p_offer_id uuid, p_path text, p_width integer, p_height integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.custom_offers := private.my_custom_offer(p_offer_id);
begin
  -- Spec 0035 (owner 2026-12-31): any shape, as long as it is at least 1280 pixels wide.
  if p_width is null or p_height is null or p_height < 1 or p_height > 20000 then
    raise exception using message = 'invalid_input', detail = 'The photo has no size.';
  end if;
  if p_width < 1280 then
    raise exception using message = 'photo_too_small', detail = 'The photo must be at least 1280 pixels wide.';
  end if;
  if (select count(*) from public.custom_offer_media m where m.offer_id = p_offer_id) >= 8 then
    raise exception using message = 'media_limit', detail = 'An offer holds at most 8 photos.';
  end if;
  -- Locked for share, so no release removes the file before this commits (spec 0027).
  perform 1 from private.media_objects o
  where o.confirmed_at is not null and o.name = p_path and o.content_type = 'image/jpeg'
    and o.byte_size between 1 and 5242880
  for share;
  if not found then
    raise exception using message = 'upload_missing', detail = 'The file is missing or has the wrong type or size.';
  end if;
  begin
    insert into public.custom_offer_media (offer_id, storage_path, position, width, height)
    values (p_offer_id, p_path,
      coalesce((select max(m.position) + 1 from public.custom_offer_media m where m.offer_id = p_offer_id), 0),
      p_width, p_height);
  exception when check_violation then
    raise exception using message = 'upload_missing', detail = 'The file is not in the offer''s folder.';
  end;
  perform private.touch_custom_offer(v_offer);
  return private.custom_offer_photos(p_offer_id);
end;
$$;

-- ============================================================================ grants
revoke all on function
  private.trip_cities(public.trips), private.answers_own_texts(jsonb), private.guard_trip_own_words(),
  private.stop_place_key(jsonb),
  private.trip_add_ons(public.trips), private.guard_booking_departure(),
  api.checkout_set_add_ons(uuid, text[], text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function api.checkout_set_add_ons(uuid, text[], text, text, text) to service_role;

revoke all on function api.agency_bookings(text, uuid, uuid, text, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function api.agency_bookings(text, uuid, uuid, text, integer, integer) to authenticated;
