-- Spec 0034 (owner, voice call 2026-12-30): changes to the standard trip form and its prices.
--   1. How travelers join may be both ways (`answers.join = 'both'`): each booking then picks the meeting
--      point or a pickup from its hotel, and names the hotel for the agency.
--   2. An agency may type an activity that is not in the lists (`answers.stops[].typed`). A trip page shows
--      it only once a Leal admin approved those words for that trip (public.trip_typed_activities); the
--      trips guard refuses answers whose typed activities are not approved.
--   3. A public trip's priced activities are add-ons: travelers tick them at checkout and pay for them
--      online with the booking, per traveler, at the price for Egyptians or for everyone else, by each
--      traveler's own nationality (a mixed group pays both). The booking keeps what it bought (rule 2
--      snapshot, with both prices and how many travelers paid each); the total, the
--      promo discount (Leal pays it, spec 0032) and the agency's settlement gross include them through
--      private.booking_subtotal.
-- Nothing already stored changes: existing trips, drafts, bookings, payments and settlements read the
-- same. Old pages have no add-ons, so they sell exactly as before until the agency publishes again.
-- Codes: typed_activity_unchecked, add_on_unknown, too_many_add_ons, pickup_choice_required,
-- invalid_hotel_name, nationality_required, add_ons_changed, too_many_typed_requests, promo_too_small.

-- ============================================================================ how travelers join
create or replace function private.trip_answers_missing(a jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array(
    select q.id from (values
      ('destination', true), ('city', true), ('length', true), ('start', true), ('end', true),
      ('nights', a ->> 'length' = 'overnight'), ('stay', a ->> 'length' = 'overnight'),
      ('groupMax', true), ('groupMin', true),
      ('languages', true), ('minAge', true), ('effort', true), ('audience', true), ('notSuitable', true),
      ('stops', true), ('shopping', true), ('join', true),
      -- Spec 0034: a meeting point whenever travelers may come to one.
      ('meetingPoint', a ->> 'join' in ('meeting', 'both')),
      ('vehicle', true), ('ac', a ->> 'vehicle' <> 'none'), ('driveMinutes', a ->> 'vehicle' <> 'none'),
      ('meals', true), ('drinks', true), ('photography', true),
      ('bring', true), ('notAllowed', true), ('price', true)
    ) as q(id, asked)
    where coalesce(q.asked, false)
      and (a -> q.id is null or a -> q.id in ('null'::jsonb, '""'::jsonb, '[]'::jsonb))
  )
  || case when a ->> 'length' = 'day' and (a ? 'nights' or a ? 'stay') then array['nights'] else '{}'::text[] end
  || case when a ? 'join' and a ->> 'join' not in ('meeting', 'hotel', 'both') then array['join'] else '{}'::text[] end;
$$;

-- ============================================================================ typed activities
create table public.trip_typed_activities (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  agency_id uuid not null references public.agencies (id) on delete restrict,
  text text not null constraint trip_typed_activities_text check (
    char_length(text) between 2 and 60 and text = btrim(text) and text !~ '[[:cntrl:]]' and text !~ '\s{2}'
  ),
  text_key text generated always as (lower(text)) stored,
  status text not null default 'pending'
    constraint trip_typed_activities_status check (status in ('pending', 'approved', 'declined')),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  decided_at timestamptz,
  decided_by uuid,
  constraint trip_typed_activities_decided check ((status = 'pending') = (decided_at is null)),
  constraint trip_typed_activities_trip_text_key unique (trip_id, text_key)
);

comment on table public.trip_typed_activities is
  'Spec 0034: an activity an agency typed for one of its trips. The page shows it once an admin approved these words for this trip.';

create index trip_typed_activities_agency_idx on public.trip_typed_activities (agency_id);
create index trip_typed_activities_pending_idx on public.trip_typed_activities (created_at) where status = 'pending';

alter table public.trip_typed_activities enable row level security;
revoke all on public.trip_typed_activities from anon, authenticated, service_role;
-- Agencies and admins read the decision, not who made it (security review 2026-12-30).
grant select (id, trip_id, agency_id, text, text_key, status, created_at, decided_at)
  on public.trip_typed_activities to authenticated;
grant insert (trip_id, text) on public.trip_typed_activities to authenticated;
grant update (status) on public.trip_typed_activities to authenticated;
-- The publishing path reads the approvals with the secret key (src/lib/trips/standard/publish.ts).
grant select on public.trip_typed_activities to service_role;

create policy trip_typed_activities_select on public.trip_typed_activities
  for select to authenticated
  using ((select private.is_admin()) or agency_id = (select private.my_agency_id()));
create policy trip_typed_activities_insert_own on public.trip_typed_activities
  for insert to authenticated
  with check (private.owns_trip(trip_id) or (select private.is_admin()));
create policy trip_typed_activities_update_admin on public.trip_typed_activities
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create function private.guard_trip_typed_activities()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    -- Only with the trip itself (on delete cascade).
    if exists (select 1 from public.trips t where t.id = old.trip_id) then
      raise exception using message = 'forbidden', errcode = '42501', detail = 'A typed activity is never deleted on its own.';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    new.text := btrim(regexp_replace(regexp_replace(new.text, '[[:cntrl:]]', '', 'g'), '\s+', ' ', 'g'));
    if private.contact_in_text(new.text) then
      raise exception using message = 'contact_in_text', detail = 'No phone numbers, emails or links on a trip page.';
    end if;
    select t.agency_id into new.agency_id from public.trips t where t.id = new.trip_id;
    if new.agency_id is null then
      raise exception using message = 'not_found', detail = 'No such trip.';
    end if;
    new.created_at := now();
    new.created_by := auth.uid();
    -- An admin who types an activity on a trip is the one who approves it.
    if (select private.is_admin()) then
      new.status := 'approved';
      new.decided_at := now();
      new.decided_by := auth.uid();
      return new;
    end if;
    -- One count at a time per agency, so requests sent together cannot pass the limit.
    perform pg_advisory_xact_lock(hashtextextended('trip.typed_activities:' || new.agency_id::text, 0));
    if (select count(*) from public.trip_typed_activities x where x.agency_id = new.agency_id and x.status = 'pending') >= 50 then
      raise exception using message = 'too_many_typed_requests', detail = 'Leal is still checking 50 typed activities.';
    end if;
    new.status := 'pending';
    new.decided_at := null;
    new.decided_by := null;
    return new;
  end if;
  -- UPDATE: an admin decides; nothing else on the row changes.
  -- `text_key` is generated, so a BEFORE trigger sees no value for it yet.
  if (to_jsonb(new) - array['status', 'decided_at', 'decided_by', 'text_key'])
    is distinct from (to_jsonb(old) - array['status', 'decided_at', 'decided_by', 'text_key']) then
    raise exception using message = 'immutable_column', detail = 'Only the decision on a typed activity changes.';
  end if;
  -- A decision is final: words already on a live page are never taken back behind its back (an admin
  -- hides the trip instead), and declined words are not approved later without the agency asking again.
  if new.status is distinct from old.status and old.status <> 'pending' then
    raise exception using message = 'typed_activity_decided', detail = 'This typed activity was already decided.';
  end if;
  if new.status is distinct from old.status then
    new.decided_at := case when new.status = 'pending' then null else now() end;
    new.decided_by := case when new.status = 'pending' then null else auth.uid() end;
  else
    new.decided_at := old.decided_at;
    new.decided_by := old.decided_by;
  end if;
  return new;
end;
$$;

create trigger trip_typed_activities_guard
  before insert or update or delete on public.trip_typed_activities
  for each row execute function private.guard_trip_typed_activities();
create trigger trip_typed_activities_audit
  after insert or update on public.trip_typed_activities
  for each row execute function private.audit_row_change('trip_typed_activity', 'trip_id,text,status');

-- The typed activities of a set of answers, each once by its key, as `typedKey()` builds it.
create function private.answers_typed_texts(a jsonb)
returns table (text text, text_key text)
language sql
immutable
set search_path = ''
as $$
  select distinct t ->> 'text', lower(t ->> 'text')
  from jsonb_array_elements(case when jsonb_typeof(a -> 'stops') = 'array' then a -> 'stops' else '[]' end) s,
    jsonb_array_elements(case when jsonb_typeof(s -> 'typed') = 'array' then s -> 'typed' else '[]' end) t
$$;

-- Whether these answers carry a typed activity that an admin did not approve for the trip, in these words.
create function private.typed_unchecked(p_trip_id uuid, a jsonb)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.answers_typed_texts(a) x
    where x.text is null or char_length(x.text) not between 2 and 60 or private.contact_in_text(x.text)
      or not exists (
        select 1 from public.trip_typed_activities t
        -- By key, as the app checks it (`typedKey`): the same words in other capitals are the same words.
        where t.trip_id = p_trip_id and t.text_key = lower(x.text) and t.status = 'approved'
      )
  )
$$;

-- The trips guard's second line: live answers carry only typed activities an admin approved for the
-- trip, in the words that were approved. The server checks the same before it publishes.
create function private.guard_trip_typed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.answers is null or (tg_op = 'UPDATE' and new.answers is not distinct from old.answers) then
    return new;
  end if;
  if private.typed_unchecked(new.id, new.answers) then
    raise exception using message = 'typed_activity_unchecked', detail = 'Leal checks every typed activity before the page shows it.';
  end if;
  return new;
end;
$$;

create trigger trips_typed_checked
  before insert or update of answers on public.trips
  for each row execute function private.guard_trip_typed();

-- ============================================================================ add-ons
-- What a live public trip sells beside its price: each priced activity of its live answers, by key
-- (`<stop number>:<activity code>`, or `<stop number>:typed_<n>`), with its words from the live page and
-- its two prices in piasters. A page written before spec 0034 has no add-ons, nor does an offer's.
create function private.trip_add_ons(p_trip public.trips)
returns table (key text, label text, label_ar text, egp_piasters integer, foreign_piasters integer)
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
    coalesce((i.item ->> 'foreignEgp')::integer, (i.item ->> 'egp')::integer) * 100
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
  'Spec 0034: what a live public trip sells beside its price, per traveler, for Egyptians and for everyone else.';

-- Each traveler's own nationality (owner 2026-12-30): Egyptians pay the Egyptian price, everyone else the
-- other one. The lead's is the booking's lead_nationality; the others give theirs at checkout when the
-- add-ons they chose cost Egyptians and everyone else differently. Erased with the travelers (spec 0004).
alter table public.booking_travelers
  add column nationality text
    constraint booking_travelers_nationality_format check (nationality ~ '^[A-Z]{2}$');

comment on column public.booking_travelers.nationality is
  'Spec 0034: the traveler''s nationality, which prices their add-ons. Position 1 is the lead_nationality.';

alter table public.bookings
  add column add_ons jsonb not null default '[]'::jsonb
    constraint bookings_add_ons_shape check (jsonb_typeof(add_ons) = 'array' and octet_length(add_ons::text) <= 16384),
  add column add_ons_piasters integer not null default 0
    constraint bookings_add_ons_piasters_range check (add_ons_piasters between 0 and 1000000000),
  add column add_ons_egyptians smallint
    constraint bookings_add_ons_egyptians_range check (add_ons_egyptians between 0 and 10),
  add column add_ons_others smallint
    constraint bookings_add_ons_others_range check (add_ons_others between 0 and 10),
  add column joins_by text
    constraint bookings_joins_by check (joins_by in ('meeting', 'hotel')),
  add column hotel_name text
    constraint bookings_hotel_name check (
      char_length(hotel_name) between 2 and 80 and hotel_name = btrim(hotel_name) and hotel_name !~ '[[:cntrl:]]'
    ),
  add constraint bookings_add_ons_snapshot check (
    (add_ons = '[]'::jsonb) = (add_ons_piasters = 0)
    and (add_ons = '[]'::jsonb) = (add_ons_egyptians is null)
    and (add_ons = '[]'::jsonb) = (add_ons_others is null)
    and (add_ons_egyptians is null or add_ons_egyptians + add_ons_others = adults + children)
  ),
  add constraint bookings_hotel_needs_pickup check (hotel_name is null or joins_by = 'hotel'),
  drop constraint bookings_total_matches,
  add constraint bookings_total_matches check (
    total_piasters = coalesce(group_price_piasters, adults * adult_price_piasters + children * child_price_piasters)
      + add_ons_piasters - discount_piasters
  );

comment on column public.bookings.add_ons is
  'Spec 0034: the add-ons bought, each {key, label, label_ar, egp_piasters, foreign_piasters}, per traveler, fixed when chosen on the hold.';
comment on column public.bookings.add_ons_piasters is
  'Spec 0034: Egyptians x the Egyptian prices + others x the other prices. Part of the subtotal, the total, the promo discount and the settlement gross.';
comment on column public.bookings.add_ons_egyptians is
  'Spec 0034: how many of the travelers paid the Egyptian prices, by their nationality when the add-ons were chosen.';
comment on column public.bookings.joins_by is
  'Spec 0034: on a trip that offers both, whether this booking comes to the meeting point or is picked up from its hotel.';
comment on column public.bookings.hotel_name is
  'Spec 0034: the hotel for a pickup, for the agency. Erased with the other details of an abandoned checkout.';

-- The subtotal: the seats and the add-ons. Promo codes and settlements read it, so they need nothing else.
create or replace function private.booking_subtotal(p_booking public.bookings)
returns integer
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_booking.group_price_piasters,
    p_booking.adults * p_booking.adult_price_piasters + p_booking.children * p_booking.child_price_piasters)
    + coalesce(p_booking.add_ons_piasters, 0);
$$;

-- How many of a booking's travelers are Egyptian, are not, and gave no nationality.
create function private.booking_nationalities(p_booking_id uuid)
returns table (egyptians integer, others integer, unknown integer)
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) filter (where t.nationality = 'EG')::integer,
    count(*) filter (where t.nationality <> 'EG')::integer,
    count(*) filter (where t.nationality is null)::integer
  from public.booking_travelers t where t.booking_id = p_booking_id
$$;

-- A booking's add-ons are the trip's own today, at both its prices, each traveler paying the price for
-- their own nationality. A traveler with no nationality may only buy add-ons that cost everyone the same.
create function private.add_ons_match(p_booking public.bookings)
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
            and a.egp_piasters = (b.item ->> 'egp_piasters')::integer
            and a.foreign_piasters = (b.item ->> 'foreign_piasters')::integer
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
            where b.item -> 'egp_piasters' <> b.item -> 'foreign_piasters'))
      )
      and p_booking.add_ons_piasters =
        (select p_booking.add_ons_egyptians * sum((b.item ->> 'egp_piasters')::integer)
           + p_booking.add_ons_others * sum((b.item ->> 'foreign_piasters')::integer)
         from jsonb_array_elements(p_booking.add_ons) b (item))
  end
$$;

-- ============================================================================ travelers' nationalities
-- As in custom_trip_bookings, and each traveler may carry a nationality (spec 0034): the lead's is the
-- booking's, the others' are optional and price their add-ons.
create or replace function api.checkout_save_details(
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

  if exists (select 1 from public.trips t where t.id = v_booking.trip_id and t.status = 'private') then
    p_email := (
      select lower(u.email) from public.trips t
      join public.custom_requests r on r.id = t.custom_request_id
      join auth.users u on u.id = r.user_id and u.email_confirmed_at is not null
      where t.id = v_booking.trip_id
    );
    if p_email is null then
      raise exception using message = 'offer_gone', detail = 'This offer is not on sale any more.';
    end if;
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
        or (e.item ? 'nationality' and jsonb_typeof(e.item -> 'nationality') not in ('string', 'null'))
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
  -- Spec 0034: each traveler may give a nationality; the lead's is p_nationality.
  if exists (
    select 1 from jsonb_array_elements(p_travelers) e (item)
    where (e.item ->> 'nationality') !~ '^[A-Z]{2}$'
  ) then
    raise exception using message = 'invalid_nationality', detail = 'The nationality is a 2 letter code.';
  end if;
  if p_travelers -> 0 ->> 'type' <> 'adult'
    or (select count(*) from jsonb_array_elements(p_travelers) e (item) where e.item ->> 'type' = 'adult') <> v_booking.adults then
    raise exception using message = 'invalid_travelers', detail = 'The lead is an adult; the adults and children match the counts.';
  end if;

  update public.bookings b
    set lead_email = p_email, lead_phone = p_phone, lead_nationality = p_nationality
    where b.id = p_booking_id;

  delete from public.booking_travelers t where t.booking_id = p_booking_id;
  insert into public.booking_travelers (booking_id, position, full_name, type, nationality)
  select p_booking_id,
    row_number() over (
      order by case when e.ordinality = 1 then 0 when e.item ->> 'type' = 'adult' then 1 else 2 end, e.ordinality
    )::smallint,
    btrim(e.item ->> 'full_name', E' \t\r\n'),
    e.item ->> 'type',
    case when e.ordinality = 1 then p_nationality else e.item ->> 'nationality' end
  from jsonb_array_elements(p_travelers) with ordinality as e (item, ordinality);
end;
$$;

-- ============================================================================ the bookings guard
-- As in custom_trip_emails (spec 0033 slice D), and: the add-on columns move only inside api.checkout_set_add_ons, priced by
-- the database; a trip with both ways to join needs the choice before payment starts.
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
  -- Spec 0032: the promo snapshot changes only on a hold, inside api.checkout_apply_promo,
  -- api.checkout_remove_promo, or api.checkout_start_payment (the customer key), which name the booking.
  v_promo_change boolean := tg_op = 'UPDATE'
    and current_setting('leal.promo_change', true) is not distinct from new.id::text
    and old.status = 'CHECKOUT_HOLD';
  -- Spec 0034: the add-ons, how the travelers join, and the total they change move only on a hold,
  -- inside api.checkout_set_add_ons, which names the booking.
  v_add_on_change boolean := tg_op = 'UPDATE'
    and current_setting('leal.add_on_change', true) is not distinct from new.id::text
    and old.status = 'CHECKOUT_HOLD';
  v_join text;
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
    if v_trip.status = 'private' then
      v_adult := v_trip.price_per_person_piasters;
      v_child := coalesce(v_trip.child_price_per_person_piasters, v_adult);
    else
      select p.adult, p.child into v_adult, v_child from private.date_prices(v_trip, v_departure) p;
    end if;
    if v_departure.id is null or v_trip.id is null
      or v_departure.trip_id <> v_trip.id
      or v_trip.agency_id <> new.agency_id
      or new.departs_at is distinct from v_departure.departs_at
      or new.group_price_piasters is distinct from v_trip.group_price_piasters
      or new.adult_price_piasters is distinct from v_adult
      or new.child_price_piasters is distinct from v_child then
      raise exception using message = 'invalid_snapshot', detail = 'A booking carries its date''s prices and its departure''s time.';
    end if;
    -- Spec 0032: a hold starts without a promo code; the total is the subtotal.
    new.promo_code_id := null;
    new.promo_code := null;
    new.promo_percent := null;
    new.discount_piasters := 0;
    new.promo_customer_key := null;
    -- Spec 0034: a hold starts with no add-ons and no choice of how to join.
    new.add_ons := '[]'::jsonb;
    new.add_ons_piasters := 0;
    new.add_ons_egyptians := null;
    new.add_ons_others := null;
    new.joins_by := null;
    new.hotel_name := null;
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
    new.agency_email_sent_at := null;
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
    or new.group_price_piasters is distinct from old.group_price_piasters
    or new.adult_price_piasters is distinct from old.adult_price_piasters
    or new.child_price_piasters is distinct from old.child_price_piasters
    or (new.total_piasters is distinct from old.total_piasters and not (v_promo_change or v_add_on_change))
    or (not v_promo_change and (
      new.promo_code_id is distinct from old.promo_code_id or new.promo_code is distinct from old.promo_code
      or new.promo_percent is distinct from old.promo_percent
      or (new.discount_piasters is distinct from old.discount_piasters and not v_add_on_change)
      or new.promo_customer_key is distinct from old.promo_customer_key))
    or (not v_add_on_change and (
      new.add_ons is distinct from old.add_ons or new.add_ons_piasters is distinct from old.add_ons_piasters
      or new.add_ons_egyptians is distinct from old.add_ons_egyptians
      or new.add_ons_others is distinct from old.add_ons_others or new.joins_by is distinct from old.joins_by
      or (new.hotel_name is distinct from old.hotel_name
        -- Erasing an abandoned checkout's details also clears the hotel (bookings_erase_hotel).
        and not (new.hotel_name is null and new.details_erased_at is not null))))
    or new.currency is distinct from old.currency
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
    or (old.agency_email_sent_at is not null and new.agency_email_sent_at is distinct from old.agency_email_sent_at)
    or (old.details_erased_at is not null and new.details_erased_at is distinct from old.details_erased_at) then
    raise exception using message = 'immutable_column', detail = 'A booking''s snapshot and identity never change.';
  end if;

  -- Spec 0034: the add-ons are the trip's own, each traveler at the price for their own nationality
  -- (rule 2: computed by the database, never sent by the browser).
  if v_add_on_change and not private.add_ons_match(new) then
    raise exception using message = 'invalid_snapshot', detail = 'Add-ons carry the trip''s prices for each traveler''s nationality.';
  end if;

  if new.status is distinct from old.status then
    if old.status = 'CHECKOUT_HOLD' and new.status = 'PAYMENT_PENDING' then
      -- Spec 0034: a trip that offers both ways to join knows which one this booking takes.
      select t.answers ->> 'join' into v_join from public.trips t where t.id = new.trip_id;
      if v_join = 'both' and new.joins_by is null then
        raise exception using message = 'pickup_choice_required', detail = 'Choose the meeting point or a pickup from your hotel.';
      end if;
      -- The travelers (and so their nationalities) may have been saved again since the add-ons were priced.
      if new.add_ons_piasters > 0 and not private.add_ons_match(new) then
        raise exception using message = 'add_ons_changed', detail = 'The trip''s add-ons changed: choose them again.';
      end if;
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


-- Spec 0034: the tourist's add-ons and way of joining, chosen at Pay right after the details (every
-- traveler's nationality is saved by then). The database prices them from the trip and keeps the promo
-- discount in step with the new subtotal. Keys the trip does not sell are refused, never dropped.
create function api.checkout_set_add_ons(
  p_booking_id uuid, p_keys text[], p_joins_by text default null, p_hotel_name text default null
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
  v_keys text[] := coalesce((select array_agg(distinct k) from unnest(p_keys) k where k is not null), '{}');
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
  if cardinality(v_keys) > 40 then
    raise exception using message = 'too_many_add_ons', detail = 'At most 40 add-ons.';
  end if;
  select t.* into v_trip from public.trips t where t.id = v_booking.trip_id;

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
      joins_by = v_joins_by, hotel_name = v_hotel,
      discount_piasters = v_discount, total_piasters = v_subtotal - v_discount
    where b.id = p_booking_id;
  perform set_config('leal.add_on_change', '', true);

  return query select v_add, v_discount, v_subtotal - v_discount;
end;
$$;

-- Erasing an abandoned checkout's details (spec 0004) erases the hotel too.
create function private.erase_booking_hotel()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.details_erased_at is not null and old.details_erased_at is null then
    new.hotel_name := null;
  end if;
  return new;
end;
$$;

create trigger bookings_erase_hotel
  before update of details_erased_at on public.bookings
  for each row execute function private.erase_booking_hotel();

-- Add-ons chosen or changed on a hold (rule 7); actor `system`, the tourist's path. No personal data:
-- the counts by nationality stay out, since for one traveler they would say whether that person is Egyptian.
create trigger bookings_audit_add_ons
  after update of add_ons, add_ons_piasters on public.bookings
  for each row execute function private.audit_row_change('booking_add_ons', 'add_ons,add_ons_piasters');

-- ============================================================================ the agency's bookings
-- As in custom_trip_bookings, and each booking says what the agency runs for it (spec 0034).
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
  add_ons jsonb, joins_by text, hotel_name text, total_count bigint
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

revoke all on function api.agency_bookings(text, uuid, uuid, text, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function api.agency_bookings(text, uuid, uuid, text, integer, integer) to authenticated;

-- ============================================================================ grants
revoke all on function
  private.guard_trip_typed_activities(), private.answers_typed_texts(jsonb), private.typed_unchecked(uuid, jsonb),
  private.guard_trip_typed(),
  private.trip_add_ons(public.trips), private.booking_nationalities(uuid), private.add_ons_match(public.bookings),
  private.erase_booking_hotel(),
  api.checkout_set_add_ons(uuid, text[], text, text)
  from public, anon, authenticated, service_role;
grant execute on function api.checkout_set_add_ons(uuid, text[], text, text) to service_role;
