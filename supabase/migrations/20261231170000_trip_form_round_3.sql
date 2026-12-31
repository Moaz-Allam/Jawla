-- Spec 0039 (owner 2026-12-31, "Comments upload"): the trip form's third round.
--   1. An overnight trip's plan is its days, each with its places in order. The answers keep each
--      stop's `day`, so nothing here changes for it.
--   2. A public trip no longer asks how long it stays at each place; the page and the form drop it.
--      Nothing here reads it.
--   3. Each activity price is in EGP, USD or EUR (`currency`, `foreignCurrency` beside `egp` and
--      `foreignEgp`). Cards are still charged in pounds: a price in dollars or euros is bought at the
--      exchange rate when the traveler chooses it on the hold, whole pounds rounded half up, from the
--      stored rates (`fx_rates`, until now display only) while they are at most 3 days old. The booking
--      keeps those pounds; a later rate changes nothing on it.
--   4. Whether travelers choose an activity comes right after its name. Nothing here changes for it.

-- ============================================================================ a price in pounds
-- Whole units of EGP, USD or EUR in piasters, as `pricePiasters` computes them (`unitsToEgp`): EGP
-- as it is, the others at the stored rate (units per 1 EGP times 10^10), whole pounds rounded half up.
-- Null without a rate updated in the last 3 days (platform.ratesMaxAgeDays), or past 1,000,000 pounds.
create function private.price_piasters(p_amount integer, p_currency text)
returns integer
language sql
stable
set search_path = ''
as $$
  select case
    when p_amount is null or p_amount < 1 then null
    when p_currency = 'EGP' then p_amount * 100
    when p_currency in ('USD', 'EUR') then (
      select case when egp between 1 and 1000000 then (egp * 100)::integer end
      from (
        select (p_amount::bigint * 10000000000 + r.per_egp_e10 / 2) / r.per_egp_e10 as egp
        from public.fx_rates r
        where r.currency = p_currency and r.source_updated_at >= now() - interval '3 days'
      ) x
    )
  end
$$;

comment on function private.price_piasters(integer, text) is
  'Spec 0039: an activity price in EGP, USD or EUR, in piasters at the stored rate (whole pounds, half up); null without a rate at most 3 days old.';

-- ============================================================================ what a trip sells
-- As in trip_form_round_2, and each price in its own currency: `amount` and `currency` for Egyptians
-- (or everyone), `foreign_amount` and `foreign_currency` for everyone else; one price for everyone is
-- in one currency. The piasters are today's and null without a current rate.
drop function private.trip_add_ons(public.trips);
create function private.trip_add_ons(p_trip public.trips)
returns table (
  key text, label text, label_ar text, egp_piasters integer, foreign_piasters integer, required boolean,
  amount integer, currency text, foreign_amount integer, foreign_currency text
)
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
  ), priced as (
    select i.key, i.item,
      (i.item ->> 'egp')::integer as amount,
      coalesce(i.item ->> 'currency', 'EGP') as currency,
      coalesce((i.item ->> 'foreignEgp')::integer, (i.item ->> 'egp')::integer) as foreign_amount,
      case when i.item ? 'foreignEgp' then coalesce(i.item ->> 'foreignCurrency', 'EGP')
        else coalesce(i.item ->> 'currency', 'EGP') end as foreign_currency
    from items i
    where i.item ->> 'cost' = 'extra'
      and jsonb_typeof(i.item -> 'egp') = 'number'
      and (i.item ->> 'egp')::integer between 1 and 1000000
      and (not (i.item ? 'foreignEgp') or (
        jsonb_typeof(i.item -> 'foreignEgp') = 'number' and (i.item ->> 'foreignEgp')::integer between 1 and 1000000))
      and coalesce(i.item ->> 'currency', 'EGP') in ('EGP', 'USD', 'EUR')
      and coalesce(i.item ->> 'foreignCurrency', 'EGP') in ('EGP', 'USD', 'EUR')
  )
  select p.key, en.text, ar.text,
    private.price_piasters(p.amount, p.currency),
    private.price_piasters(p.foreign_amount, p.foreign_currency),
    coalesce(p.item ->> 'optional' = 'no', false),
    p.amount, p.currency, p.foreign_amount, p.foreign_currency
  from priced p
  cross join lateral (
    select e ->> 'text' as text from jsonb_array_elements(p_trip.page -> 'en' -> 'addOns') e where e ->> 'key' = p.key limit 1
  ) en
  cross join lateral (
    select e ->> 'text' as text from jsonb_array_elements(p_trip.page -> 'ar' -> 'addOns') e where e ->> 'key' = p.key limit 1
  ) ar
  where p_trip.standard and p_trip.status = 'published'
    and jsonb_typeof(p_trip.page -> 'en' -> 'addOns') = 'array'
$$;

comment on function private.trip_add_ons(public.trips) is
  'Spec 0034, 0035 and 0039: what a live public trip sells beside its price, per traveler, for Egyptians and for everyone else, in the currency the agency wrote and in piasters at today''s rate, and whether every booking has it.';

-- ============================================================================ a booking's add-ons
-- As in trip_form_add_ons, comparing each add-on by the prices the agency wrote (spec 0039), so a rate
-- that moves between the hold and the payment changes nothing; a booking made before keeps its pounds
-- and needs the trip's prices to be those pounds. A traveler with no nationality may only buy add-ons
-- that cost everyone the same.
create or replace function private.add_ons_match(p_booking public.bookings)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_booking.add_ons = '[]'::jsonb then p_booking.add_ons_piasters = 0
      and p_booking.add_ons_egyptians is null and p_booking.add_ons_others is null
    else not exists (
        select 1 from jsonb_array_elements(p_booking.add_ons) b (item)
        where not exists (
          select 1 from public.trips t, private.trip_add_ons(t) a
          where t.id = p_booking.trip_id and a.key = b.item ->> 'key'
            and a.label = b.item ->> 'label' and a.label_ar = b.item ->> 'label_ar'
            and case when b.item ? 'currency' then
                a.amount = (b.item ->> 'amount')::integer and a.currency = b.item ->> 'currency'
                and a.foreign_amount = (b.item ->> 'foreign_amount')::integer
                and a.foreign_currency = b.item ->> 'foreign_currency'
                -- A price in pounds is its own piasters; one in dollars or euros is whole pounds in range.
                and case when a.currency = 'EGP' then a.amount * 100 = (b.item ->> 'egp_piasters')::integer
                  else (b.item ->> 'egp_piasters')::integer between 100 and 100000000
                    and (b.item ->> 'egp_piasters')::integer % 100 = 0 end
                and case when a.foreign_currency = 'EGP' then a.foreign_amount * 100 = (b.item ->> 'foreign_piasters')::integer
                  else (b.item ->> 'foreign_piasters')::integer between 100 and 100000000
                    and (b.item ->> 'foreign_piasters')::integer % 100 = 0 end
              else
                a.currency = 'EGP' and a.foreign_currency = 'EGP'
                and a.amount * 100 = (b.item ->> 'egp_piasters')::integer
                and a.foreign_amount * 100 = (b.item ->> 'foreign_piasters')::integer
              end
        )
      )
      and (select count(distinct b.item ->> 'key') from jsonb_array_elements(p_booking.add_ons) b (item))
        = jsonb_array_length(p_booking.add_ons)
      and exists (
        select 1 from private.booking_nationalities(p_booking.id) n
        where n.egyptians = p_booking.add_ons_egyptians
          and n.others + n.unknown = p_booking.add_ons_others
          and (n.unknown = 0 or not exists (
            select 1 from jsonb_array_elements(p_booking.add_ons) b (item)
            where b.item -> 'egp_piasters' <> b.item -> 'foreign_piasters'
              or (b.item ? 'currency' and (b.item -> 'amount' <> b.item -> 'foreign_amount'
                or b.item -> 'currency' <> b.item -> 'foreign_currency'))))
      )
      and p_booking.add_ons_piasters =
        (select p_booking.add_ons_egyptians * sum((b.item ->> 'egp_piasters')::integer)
           + p_booking.add_ons_others * sum((b.item ->> 'foreign_piasters')::integer)
         from jsonb_array_elements(p_booking.add_ons) b (item))
  end
$$;

-- ============================================================================ choosing add-ons
-- As in trip_form_round_2, with the prices in pounds at today's rate kept on the booking beside the
-- prices the agency wrote; a price with no current rate cannot be bought until it has one.
create or replace function api.checkout_set_add_ons(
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
    -- Spec 0039: a price in dollars or euros is bought at today's rate; with no current rate it waits.
    if exists (
      select 1 from private.trip_add_ons(v_trip) a
      where a.key = any (v_keys) and (a.egp_piasters is null or a.foreign_piasters is null)
    ) then
      raise exception using message = 'rate_unavailable', detail = 'A price in dollars or euros has no current exchange rate.';
    end if;
    if v_unknown > 0 and exists (
      select 1 from private.trip_add_ons(v_trip) a
      where a.key = any (v_keys)
        and (a.amount <> a.foreign_amount or a.currency <> a.foreign_currency)
    ) then
      raise exception using message = 'nationality_required', detail = 'Each traveler''s nationality prices these add-ons.';
    end if;
    v_others := v_others + v_unknown;
    -- Spec 0039: the prices as the agency wrote them, beside what they are in pounds today, so the
    -- booking keeps today's pounds whatever the rate does before it is paid.
    select jsonb_agg(jsonb_build_object(
        'key', a.key, 'label', a.label, 'label_ar', a.label_ar,
        'egp_piasters', a.egp_piasters, 'foreign_piasters', a.foreign_piasters,
        'amount', a.amount, 'currency', a.currency,
        'foreign_amount', a.foreign_amount, 'foreign_currency', a.foreign_currency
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


-- ============================================================================ grants
revoke all on function
  private.price_piasters(integer, text), private.trip_add_ons(public.trips),
  private.add_ons_match(public.bookings), api.checkout_set_add_ons(uuid, text[], text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function api.checkout_set_add_ons(uuid, text[], text, text, text) to service_role;
