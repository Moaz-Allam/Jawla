-- Spec 0033 slice B (owner 2026-12-30): custom trips, "offer and compare". An agency that received a
-- request answers it with one full plan and a price; the traveler compares the offers they got.
--   1. `public.custom_offers`: one per agency and request. What the agency is still writing (`draft_answers`)
--      stays apart from what was sent, so a traveler never reads a draft.
--   2. `public.custom_offer_media`: 3 to 8 landscape photos, shown at once. The files sit in the offer's own
--      folder (`trips/<offer id>/`), so none can ever become the photo of a public trip.
--   3. `private.custom_media_trash`: files that left an offer wait here to be deleted from R2.
--   4. Sending (`api.apply_custom_offer`) is the server's, after it checked the answers and wrote the page in
--      both languages, as with a standard trip (spec 0031). The rules that matter are checked again here.
--   5. A request that closes takes its offers with it; the agency keeps one line for 10 days (AC-21).
-- No table grants. An agency reads its own offers and nothing about others: no offer, price, or count.
-- Audited with status, price, and date only (rule 7). Order of locks: request, then offer.
-- Codes: feature_off, not_found, request_closed, draft_changed, invalid_input, trip_form_incomplete,
-- photos_needed, payout_details_required, date_out_of_range, invalid_local_time, media_limit,
-- upload_missing, photo_not_landscape, photo_too_small.
-- Booking an offer, private trips, and `offer_in_checkout` come with slice C; emails and the admin's
-- removal with slice D.

-- ============================================================================ tables
create table public.custom_offers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.custom_requests (id) on delete cascade,
  agency_id uuid not null references public.agencies (id) on delete cascade,
  status text not null default 'DRAFT' constraint custom_offers_status check (status in ('DRAFT', 'SENT')),
  -- The form as the agency left it: its answers, the date, the price basis, and one answer for each of
  -- the traveler's own activities.
  draft_answers jsonb not null default '{}'
    constraint custom_offers_draft_shape check (jsonb_typeof(draft_answers) = 'object' and octet_length(draft_answers::text) <= 32768),
  draft_version integer not null default 1,
  -- What was sent.
  offer_date date,
  answers jsonb
    constraint custom_offers_answers_shape check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 32768),
  -- [{"n": 1, "cost": "included" | "extra" | "no", "egp": 200}], n counting the request's own activities.
  own_answers jsonb constraint custom_offers_own_shape check (jsonb_typeof(own_answers) = 'array' and jsonb_array_length(own_answers) <= 5),
  page jsonb
    constraint custom_offers_page_shape check (
      page is null or (jsonb_typeof(page) = 'object' and coalesce(jsonb_typeof(page -> 'en') = 'object', false)
      and coalesce(jsonb_typeof(page -> 'ar') = 'object', false)
      and octet_length(page::text) <= 131072)
    ),
  fields jsonb
    constraint custom_offers_fields_shape check (jsonb_typeof(fields) = 'object' and octet_length(fields::text) <= 65536),
  price_basis text constraint custom_offers_price_basis check (price_basis in ('person', 'group')),
  group_price_piasters integer constraint custom_offers_group_price check (group_price_piasters between 100 and 1000000000),
  adult_price_piasters integer constraint custom_offers_adult_price check (adult_price_piasters between 100 and 100000000),
  child_price_piasters integer constraint custom_offers_child_price check (child_price_piasters between 100 and 100000000),
  child_max_age smallint constraint custom_offers_child_max_age check (child_max_age between 1 and 17),
  -- For the people of the request, computed here and never sent by anyone.
  total_piasters integer constraint custom_offers_total check (total_piasters between 100 and 1000000000),
  -- 0 until sent; above 1 the traveler reads "Updated".
  version integer not null default 0,
  sent_at timestamptz,
  changed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint custom_offers_one_per_agency unique (request_id, agency_id),
  constraint custom_offers_sent check (
    case status
      when 'SENT' then version >= 1 and num_nulls(offer_date, answers, own_answers, page, fields, price_basis, total_piasters, sent_at) = 0
      else version = 0 and num_nonnulls(offer_date, answers, own_answers, page, fields, price_basis, total_piasters, sent_at, changed_at) = 0
    end
  ),
  constraint custom_offers_prices check (
    case price_basis
      when 'group' then group_price_piasters is not null and num_nonnulls(adult_price_piasters, child_price_piasters, child_max_age) = 0
      when 'person' then group_price_piasters is null and adult_price_piasters is not null
        and (child_price_piasters is null) = (child_max_age is null)
      else num_nonnulls(group_price_piasters, adult_price_piasters, child_price_piasters, child_max_age) = 0
    end
  )
);

comment on table public.custom_offers is
  'Spec 0033: one agency''s answer to one request. The traveler reads only what was sent, never draft_answers. Written only through the api custom offer functions.';

create index custom_offers_agency_idx on public.custom_offers (agency_id);

create table public.custom_offer_media (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.custom_offers (id) on delete cascade,
  storage_path text not null constraint custom_offer_media_storage_path_key unique,
  position smallint not null constraint custom_offer_media_position check (position >= 0),
  width integer not null,
  height integer not null,
  created_at timestamptz not null default now(),
  constraint custom_offer_media_path check (
    storage_path ~ ('^trips/' || offer_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$')
  ),
  constraint custom_offer_media_size check (width >= 1280 and height between 1 and width - 1 and width <= 20000)
);

comment on table public.custom_offer_media is
  'Spec 0033 AC-10: an offer''s photos, first one on the card. Files in the offer''s own folder; shown without a check.';

create index custom_offer_media_offer_idx on public.custom_offer_media (offer_id, position);

create table private.custom_media_trash (
  name text primary key,
  queued_at timestamptz not null default now()
);

comment on table private.custom_media_trash is
  'Spec 0033: files that left an offer, waiting to be deleted from R2 by api.release_custom_media().';

alter table public.custom_offers enable row level security;
alter table public.custom_offer_media enable row level security;
alter table private.custom_media_trash enable row level security;
revoke all on public.custom_offers, public.custom_offer_media, private.custom_media_trash
  from public, anon, authenticated, service_role;

-- However a photo leaves its offer (removed, withdrawn, the request closed, the agency deleted).
create function private.queue_custom_offer_file()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.custom_media_trash (name) values (old.storage_path) on conflict (name) do nothing;
  return null;
end;
$$;

create trigger custom_offer_media_trash
  after delete on public.custom_offer_media
  for each row execute function private.queue_custom_offer_file();

-- ============================================================================ media: folders and use
-- Trips and offers share the folders `trips/<id>/`, and a folder belongs to whoever has the row with its id.
-- So an agency never picks a trip's id: with the id of another agency's offer it would own that folder too.
create function private.assign_trip_id()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.caller_kind() = 'user' then
    new.id := gen_random_uuid();
  end if;
  return new;
end;
$$;

create trigger trips_assign_id
  before insert on public.trips
  for each row execute function private.assign_trip_id();

-- An offer's folder belongs to its agency like a trip's, and its photos are in use. Every release, count,
-- and reservation of spec 0027 asks these two.
create or replace function private.owns_trip_folder(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trips t
    where t.id::text = split_part(p_name, '/', 2) and t.agency_id = (select private.my_agency_id())
  ) or exists (
    select 1 from public.custom_offers o
    where o.id::text = split_part(p_name, '/', 2) and o.agency_id = (select private.my_agency_id())
  )
$$;

create or replace function private.trip_file_in_use(path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trip_media m where m.storage_path = path or m.poster_path = path
  ) or exists (
    select 1 from public.custom_offer_media m where m.storage_path = path
  )
$$;

create or replace function private.my_unused_trip_file_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  -- The agency's own trips' and offers' folders, and the folders of deleted ones this login reserved in
  -- (a release keeps those rows for the hold, so they count until the sweep takes them). The photos of one
  -- whole offer may wait in the trash beside them: an agency that took an offer back can start again.
  select (count(*) filter (where q.name is null) + greatest(count(q.name) - 8, 0))::integer
  from private.media_objects o
  left join private.custom_media_trash q on q.name = o.name
  left join public.trips t on t.id::text = split_part(o.name, '/', 2)
  left join public.custom_offers c on c.id::text = split_part(o.name, '/', 2)
  where o.name like 'trips/%'
    and not private.trip_file_in_use(o.name)
    and (
      t.agency_id = (select private.my_agency_id())
      or c.agency_id = (select private.my_agency_id())
      or (t.id is null and c.id is null and o.reserved_by = (select auth.uid()))
    )
$$;

create or replace function api.release_stale_media_uploads()
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin boolean := (select private.is_admin());
  v_agency uuid := (select private.my_agency_id());
  v_names text[];
begin
  if not v_admin and v_agency is null then
    return;
  end if;
  select coalesce(array_agg(l.name), '{}') into v_names
  from (
    select o.name
    from private.media_objects o
    left join public.trips t on o.name like 'trips/%' and t.id::text = split_part(o.name, '/', 2)
    left join public.custom_offers c on o.name like 'trips/%' and c.id::text = split_part(o.name, '/', 2)
    where o.reserved_at < now() - private.media_release_hold()
      and (
        v_admin
        or (o.name like ('agencies/' || v_agency::text || '/%'))
        or (o.name like 'trips/%' and (t.agency_id = v_agency or c.agency_id = v_agency))
        or (o.name like 'trips/%' and t.id is null and c.id is null and o.reserved_by = (select auth.uid()))
      )
    order by o.name
    for update of o
  ) l;
  return query
    delete from private.media_objects o
    where o.name = any (v_names)
      and not private.media_file_in_use(o.name)
    returning o.name;
end;
$$;

-- As before, and never an offer's folder: its files leave through the trash.
create or replace function api.release_media_folder(p_trip_id uuid)
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.trips t where t.id = p_trip_id)
    or exists (select 1 from public.custom_offers c where c.id = p_trip_id) then
    return;
  end if;
  return query
    delete from private.media_objects o
    where o.name like ('trips/' || p_trip_id::text || '/%')
      and o.reserved_at < now() - private.media_release_hold()
      and not private.media_file_in_use(o.name)
    returning o.name;
end;
$$;

-- Server only: the waiting files that nothing uses. Returns the keys the server now deletes from R2. A
-- file uploaded within the hold stays for a later call; one that is in use again leaves the list.
create function api.release_custom_media()
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_names text[];
begin
  select coalesce(array_agg(l.name), '{}') into v_names
  from (
    select o.name
    from private.custom_media_trash q
    join private.media_objects o on o.name = q.name
    where o.reserved_at < now() - private.media_release_hold()
    order by o.name
    limit 200
    for update of o
  ) l;
  return query
    delete from private.media_objects o
    where o.name = any (v_names)
      and not private.media_file_in_use(o.name)
    returning o.name;
  delete from private.custom_media_trash q
  where private.media_file_in_use(q.name)
    or not exists (select 1 from private.media_objects o where o.name = q.name);
end;
$$;

-- ============================================================================ the numbers of an offer
-- Children up to `p_child_max` pay the child price and older ones count as adults. With one price for
-- everyone, or one for the group, every age 0 to 17 counts as a child.
create function private.custom_offer_people(
  p_adults integer, p_child_ages smallint[], p_child_max smallint, out adults integer, out children integer
)
language sql
immutable
set search_path = ''
as $$
  select p_adults + c.older, cardinality(p_child_ages) - c.older
  from (
    select case when p_child_max is null then 0
      else (select count(*)::integer from unnest(p_child_ages) v where v > p_child_max) end as older
  ) c
$$;

-- The days an offer may leave on: the request's own, or up to 3 days around it when it is flexible, and
-- never less than 2 days after the request closes (AC-20: it takes offers until then).
create function private.custom_offer_dates(p_request public.custom_requests)
returns date[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(d.day order by d.day), '{}')
  from (
    select p_request.trip_date + g as day
    from generate_series(case when p_request.flexible then -3 else 0 end, case when p_request.flexible then 3 else 0 end) g
  ) d
  where private.custom_request_limit(d.day) >= p_request.closes_at
$$;

-- Slice A's function again: a place counts only while Leal lists stops there. An offer needs one in every
-- place the request names, so a request for a place without any could never be answered.
create function private.place_has_stops(p_destination_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trip_options o
    where o.kind = 'place' and o.destination_id = p_destination_id and o.is_active
  )
$$;

create or replace function private.custom_trip_places()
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
    and private.place_has_stops(p.destination_id)
$$;

-- And "Places we work in" offers only those, beside what an agency already has.
create or replace function api.agency_places(p_agency_id uuid default null)
returns table (destination_id uuid, name text, name_ar text, from_trips boolean, added boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.name, l.name_ar, l.from_trips, l.added
  from (
    select d.id, d.name, d.name_ar,
      exists (select 1 from public.trips t where t.agency_id = c.agency and t.destination_id = d.id and t.status = 'published') as from_trips,
      exists (select 1 from public.agency_destinations p where p.agency_id = c.agency and p.destination_id = d.id) as added
    from (
      select case when private.is_admin() then p_agency_id else private.my_agency_id() end as agency
    ) c
    cross join public.destinations d
    where c.agency is not null
  ) l
  where l.from_trips or l.added or private.place_has_stops(l.id)
  order by l.name
$$;

-- The places its stops may be in, as slugs: those the request names, else all that this agency serves.
create function private.custom_offer_places(p_request_id uuid, p_agency_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(d.slug order by d.name), '{}')
  from public.destinations d
  where case
    when exists (select 1 from public.custom_request_destinations r where r.request_id = p_request_id)
      then d.id in (select r.destination_id from public.custom_request_destinations r where r.request_id = p_request_id)
    else d.id in (select p.destination_id from private.custom_trip_places() p where p.agency_id = p_agency_id)
  end
$$;

-- "Good for" comes from the group, so the form never asks it.
create function private.custom_offer_audience(p_group_type text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_group_type
    when 'family' then 'families' when 'youth' then 'adults' when 'couple' then 'couples'
    when 'solo' then 'solo' else 'groups' end
$$;

-- What a finished form must hold: a standard trip's questions (`private.trip_answers_missing`), but one
-- price for the group stands in for the price per person and the places come from the stops; then what
-- the request fixed, and one answer for each activity the traveler wrote. Mirrored by
-- src/lib/custom-trips/offer-rules.ts and tested on the same answers.
create function private.custom_offer_missing(a jsonb, p_request public.custom_requests, p_agency_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  with places as (
    select private.custom_offer_places(p_request.id, p_agency_id) as allowed
  ), stops as (
    select s ->> 'place' as code, (
      select d.slug from public.trip_options o join public.destinations d on d.id = o.destination_id
      where o.kind = 'place' and o.code = s ->> 'place'
    ) as slug
    from jsonb_array_elements(case when jsonb_typeof(a -> 'stops') = 'array' then a -> 'stops' else '[]' end) s
  )
  select array(
    select m from unnest(private.trip_answers_missing(a)) m
    where m <> 'destination' and not (m = 'price' and a ->> 'priceBasis' = 'group')
  )
  || array(select q.id from (values
      ('priceBasis', coalesce(a ->> 'priceBasis', '') in ('person', 'group')),
      ('groupPrice', a ->> 'priceBasis' is distinct from 'group' or jsonb_typeof(a -> 'groupPrice') = 'number'),
      ('date', coalesce(a ->> 'date', '') <> ''),
      ('city', a ->> 'city' = p_request.city),
      ('length', a ->> 'length' = case when p_request.nights = 0 then 'day' else 'overnight' end),
      ('nights', p_request.nights = 0 or a -> 'nights' = to_jsonb(p_request.nights)),
      ('groupMax', a -> 'groupMax' = to_jsonb(p_request.adults + cardinality(p_request.child_ages))),
      ('groupMin', a -> 'groupMin' = to_jsonb(p_request.adults + cardinality(p_request.child_ages))),
      ('audience', a -> 'audience' = jsonb_build_array(private.custom_offer_audience(p_request.group_type))),
      ('minAge', jsonb_typeof(a -> 'minAge') = 'number' and (a ->> 'minAge')::numeric <= all (p_request.child_ages)),
      -- Every stop is in a place the request allows, and every place it names has one.
      ('stops', not exists (select 1 from stops s, places p where s.slug is null or s.slug <> all (p.allowed))
        and not exists (
          select 1 from public.custom_request_destinations r join public.destinations d on d.id = r.destination_id
          where r.request_id = p_request.id and d.slug not in (select s.slug from stops s where s.slug is not null)
        )),
      ('own', jsonb_typeof(coalesce(a -> 'own', '[]')) = 'array'
        and jsonb_array_length(coalesce(a -> 'own', '[]')) = cardinality(p_request.own_activities)
        and (
          select count(distinct o ->> 'n') = cardinality(p_request.own_activities)
          from jsonb_array_elements(case when jsonb_typeof(a -> 'own') = 'array' then a -> 'own' else '[]' end) o
          where (o ->> 'n') ~ '^[1-5]$' and (o ->> 'n')::integer <= cardinality(p_request.own_activities)
            and case o ->> 'cost'
              when 'extra' then jsonb_typeof(o -> 'egp') = 'number' and (o ->> 'egp')::numeric between 1 and 1000000
              when 'included' then not o ? 'egp'
              when 'no' then not o ? 'egp'
              else false end
        ))
    ) q(id, answered)
    where not coalesce(q.answered, false)
  )
$$;

create function private.audit_custom_offer(
  p_offer_id uuid, p_actor uuid, p_role text, p_verb text, p_old jsonb, p_new jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (p_actor, p_role, 'custom_offer.' || p_verb, 'custom_offer', p_offer_id::text, p_old, p_new)
$$;

create function private.custom_offer_audit_value(p_offer public.custom_offers)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('status', p_offer.status, 'version', p_offer.version,
    'total_piasters', p_offer.total_piasters, 'date', p_offer.offer_date)
$$;

-- ============================================================================ who may write
-- The request this agency received, locked, while it still takes offers.
create function private.agency_open_custom_request(p_request_id uuid, p_agency_id uuid)
returns public.custom_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.custom_requests;
begin
  if p_agency_id is null or not exists (
    select 1 from public.site_settings s
    where s.id and (s.custom_trips = 'on' or (s.custom_trips = 'test' and s.custom_trips_test_agency_id = p_agency_id))
  ) then
    raise exception using message = 'feature_off', detail = 'Custom trips are switched off for this agency.';
  end if;
  -- An agency that Leal removed from a request (`outcome`) never offers on it again.
  if p_request_id is null or not exists (
    select 1 from public.custom_request_agencies a
    where a.request_id = p_request_id and a.agency_id = p_agency_id and a.outcome is null
  ) then
    raise exception using message = 'not_found', detail = 'This agency did not receive such a request.';
  end if;
  perform private.lock_custom_request(p_request_id);
  select r.* into v_request from public.custom_requests r where r.id = p_request_id for update;
  if v_request.id is null or v_request.status <> 'OPEN' or v_request.closes_at <= now() then
    raise exception using message = 'request_closed', detail = 'This request does not take offers any more.';
  end if;
  -- Asked again behind the lock: a removal may have finished while this waited.
  if not exists (
    select 1 from public.custom_request_agencies a
    where a.request_id = p_request_id and a.agency_id = p_agency_id and a.outcome is null
  ) then
    raise exception using message = 'not_found', detail = 'This agency did not receive such a request.';
  end if;
  return v_request;
end;
$$;

-- The caller's own offer, locked with its request, while the request is open.
create function private.my_custom_offer(p_offer_id uuid)
returns public.custom_offers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agency uuid := private.my_agency_id();
  v_offer public.custom_offers;
begin
  select o.* into v_offer from public.custom_offers o where o.id = p_offer_id and o.agency_id = v_agency;
  if v_offer.id is null then
    raise exception using message = 'not_found', detail = 'No such offer for this agency.';
  end if;
  perform private.agency_open_custom_request(v_offer.request_id, v_agency);
  select o.* into v_offer from public.custom_offers o where o.id = p_offer_id for update;
  if v_offer.id is null then
    raise exception using message = 'not_found', detail = 'The offer is gone.';
  end if;
  return v_offer;
end;
$$;

-- ============================================================================ agency: write
-- Saves the form as it is, finished or not; the first save starts the offer. Refused when another window
-- saved in between, unless it saved exactly this. `p_draft_version` is null for a new offer.
create function api.save_custom_offer_draft(p_request_id uuid, p_answers jsonb, p_draft_version integer default null)
returns table (offer_id uuid, draft_version integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agency uuid := private.my_agency_id();
  v_offer public.custom_offers;
begin
  perform private.agency_open_custom_request(p_request_id, v_agency);
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or octet_length(p_answers::text) > 32768 then
    raise exception using message = 'invalid_input', detail = 'The answers are missing or too long.';
  end if;
  select o.* into v_offer from public.custom_offers o
  where o.request_id = p_request_id and o.agency_id = v_agency for update;
  if v_offer.id is null then
    if p_draft_version is not null then
      raise exception using message = 'not_found', detail = 'The offer is gone.';
    end if;
    return query insert into public.custom_offers as o (request_id, agency_id, draft_answers)
      values (p_request_id, v_agency, p_answers) returning o.id, o.draft_version;
    return;
  end if;
  if v_offer.draft_answers = p_answers then
    return query select v_offer.id, v_offer.draft_version;
    return;
  end if;
  if p_draft_version is distinct from v_offer.draft_version then
    raise exception using message = 'draft_changed', detail = 'Another window saved this offer.';
  end if;
  return query update public.custom_offers o
    set draft_answers = p_answers, draft_version = o.draft_version + 1
    where o.id = v_offer.id returning o.id, o.draft_version;
end;
$$;

-- Sends an offer, or changes one that was sent: the only way what a traveler reads is written. Server only,
-- after `sendOffer` checked every answer against the lists and wrote the page; `p_answers` is the whole
-- form. A send that changes nothing keeps its version, so "Updated" is always true.
create function api.apply_custom_offer(
  p_user_id uuid, p_offer_id uuid, p_answers jsonb, p_page jsonb, p_fields jsonb, p_draft_version integer
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agency uuid;
  v_request public.custom_requests;
  v_old public.custom_offers;
  v public.custom_offers;
  v_missing text[];
  v_photos integer;
  v_people record;
begin
  select s.agency_id into v_agency
  from public.staff_members s join public.agencies a on a.id = s.agency_id and a.disabled_at is null
  where s.user_id = p_user_id and s.role = 'agency' and s.disabled_at is null and not s.must_change_password;
  select o.* into v_old from public.custom_offers o where o.id = p_offer_id and o.agency_id = v_agency;
  if v_old.id is null then
    raise exception using message = 'not_found', detail = 'No such offer for this login.';
  end if;
  v_request := private.agency_open_custom_request(v_old.request_id, v_agency);
  select o.* into v_old from public.custom_offers o where o.id = p_offer_id for update;
  if v_old.id is null then
    raise exception using message = 'not_found', detail = 'The offer is gone.';
  end if;
  if p_draft_version is distinct from v_old.draft_version then
    raise exception using message = 'draft_changed', detail = 'The answers changed after the server read them.';
  end if;
  if not exists (select 1 from public.agency_payout_details d where d.agency_id = v_agency) then
    raise exception using message = 'payout_details_required', detail = 'Add how Leal pays the agency before selling.';
  end if;

  v_missing := private.custom_offer_missing(p_answers, v_request, v_agency);
  if cardinality(v_missing) > 0 then
    raise exception using message = 'trip_form_incomplete', detail = array_to_string(v_missing, ', ');
  end if;
  select count(*) into v_photos from public.custom_offer_media m where m.offer_id = v_old.id;
  if v_photos not between 3 and 8 then
    raise exception using message = 'photos_needed', detail = 'An offer has 3 to 8 photos.';
  end if;

  v := v_old;
  begin
    v.offer_date := (p_answers ->> 'date')::date;
    v.price_basis := p_answers ->> 'priceBasis';
    v.group_price_piasters := case v.price_basis when 'group' then (p_answers ->> 'groupPrice')::integer * 100 end;
    v.adult_price_piasters := case v.price_basis when 'person' then (p_answers ->> 'price')::integer * 100 end;
    if v.price_basis = 'person' and p_answers ->> 'children' = 'less' then
      v.child_price_piasters := (p_answers ->> 'childPrice')::integer * 100;
      v.child_max_age := (p_answers ->> 'childMaxAge')::smallint;
    else
      v.child_price_piasters := null;
      v.child_max_age := null;
    end if;
  exception when data_exception then
    raise exception using message = 'invalid_input', detail = 'A date or a price cannot be read.';
  end;
  if v.offer_date <> all (private.custom_offer_dates(v_request)) then
    raise exception using message = 'date_out_of_range', detail = 'The request does not allow this date.';
  end if;
  -- An hour that does not exist, or exists twice, on the night the clock changes.
  perform private.cairo_instant(v.offer_date, (p_answers ->> 'start')::time);

  -- What the page says and what is charged come from the same answers (rule 2).
  if p_fields -> 'price_per_person_piasters' is distinct from coalesce(to_jsonb(v.adult_price_piasters), 'null')
    or p_fields -> 'child_price_per_person_piasters' is distinct from coalesce(to_jsonb(v.child_price_piasters), 'null') then
    raise exception using message = 'invalid_input', detail = 'The fields do not carry the price of the answers.';
  end if;
  select * into v_people from private.custom_offer_people(v_request.adults, v_request.child_ages, v.child_max_age);
  v.total_piasters := coalesce(v.group_price_piasters,
    v_people.adults * v.adult_price_piasters + v_people.children * coalesce(v.child_price_piasters, v.adult_price_piasters));

  v.answers := p_answers - 'own' - 'date';
  v.own_answers := coalesce((
    select jsonb_agg(o order by (o ->> 'n')::integer) from jsonb_array_elements(p_answers -> 'own') o
  ), '[]');
  v.page := p_page;
  v.fields := p_fields;
  if v_old.status = 'SENT' and (v.offer_date, v.answers, v.own_answers, v.page, v.fields, v.total_piasters)
    is not distinct from (v_old.offer_date, v_old.answers, v_old.own_answers, v_old.page, v_old.fields, v_old.total_piasters) then
    return v_old.version;
  end if;

  begin
    update public.custom_offers o set
      status = 'SENT', offer_date = v.offer_date, answers = v.answers, own_answers = v.own_answers, page = v.page,
      fields = v.fields, price_basis = v.price_basis, group_price_piasters = v.group_price_piasters,
      adult_price_piasters = v.adult_price_piasters, child_price_piasters = v.child_price_piasters,
      child_max_age = v.child_max_age, total_piasters = v.total_piasters, version = o.version + 1,
      sent_at = coalesce(o.sent_at, now()), changed_at = case when o.status = 'SENT' then now() end
    where o.id = v_old.id returning o.* into v;
  exception when check_violation or not_null_violation then
    raise exception using message = 'invalid_input', detail = 'A part of the offer is missing or outside its limits.';
  end;
  perform private.audit_custom_offer(v.id, p_user_id, 'agency',
    case v_old.status when 'SENT' then 'changed' else 'sent' end,
    case v_old.status when 'SENT' then private.custom_offer_audit_value(v_old) end,
    private.custom_offer_audit_value(v));
  return v.version;
end;
$$;

-- Takes the offer back, sent or not, with its text and photos. Works with the feature off and after the
-- request closed: an agency can always take its own words back.
create function api.withdraw_custom_offer(p_offer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agency uuid := private.my_agency_id();
  v_offer public.custom_offers;
begin
  select o.* into v_offer from public.custom_offers o where o.id = p_offer_id and o.agency_id = v_agency;
  if v_offer.id is null then
    raise exception using message = 'not_found', detail = 'No such offer for this agency.';
  end if;
  perform private.lock_custom_request(v_offer.request_id);
  delete from public.custom_offers o where o.id = p_offer_id returning o.* into v_offer;
  if v_offer.id is null then
    raise exception using message = 'not_found', detail = 'The offer is gone.';
  end if;
  if v_offer.status = 'SENT' then
    perform private.audit_custom_offer(v_offer.id, auth.uid(), 'agency', 'withdrawn',
      private.custom_offer_audit_value(v_offer), null);
  end if;
end;
$$;

-- ============================================================================ agency: photos
-- A sent offer whose photos change is a changed offer: a new version, "Updated", and an audit line.
create function private.touch_custom_offer(p_offer public.custom_offers)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.custom_offers;
begin
  if p_offer.status <> 'SENT' then
    return;
  end if;
  update public.custom_offers o set version = o.version + 1, changed_at = now()
  where o.id = p_offer.id returning o.* into v;
  perform private.audit_custom_offer(v.id, auth.uid(), 'agency', 'changed',
    private.custom_offer_audit_value(p_offer), private.custom_offer_audit_value(v));
end;
$$;

create function private.custom_offer_photos(p_offer_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'path', m.storage_path, 'width', m.width, 'height', m.height)
    order by m.position, m.created_at, m.id), '[]'::jsonb)
  from public.custom_offer_media m where m.offer_id = p_offer_id
$$;

create function api.add_custom_offer_photo(p_offer_id uuid, p_path text, p_width integer, p_height integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.custom_offers := private.my_custom_offer(p_offer_id);
begin
  if p_width is null or p_height is null or p_width <= p_height then
    raise exception using message = 'photo_not_landscape', detail = 'The photo must be wider than it is tall.';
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

create function api.remove_custom_offer_photo(p_offer_id uuid, p_photo_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.custom_offers := private.my_custom_offer(p_offer_id);
begin
  if v_offer.status = 'SENT' and (select count(*) from public.custom_offer_media m where m.offer_id = p_offer_id) <= 3 then
    raise exception using message = 'photos_needed', detail = 'A sent offer keeps at least 3 photos.';
  end if;
  delete from public.custom_offer_media m where m.id = p_photo_id and m.offer_id = p_offer_id;
  if not found then
    raise exception using message = 'not_found', detail = 'No such photo on this offer.';
  end if;
  perform private.touch_custom_offer(v_offer);
  return private.custom_offer_photos(p_offer_id);
end;
$$;

-- Every photo once, in the new order.
create function api.order_custom_offer_photos(p_offer_id uuid, p_photo_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.custom_offers := private.my_custom_offer(p_offer_id);
  v_old uuid[];
begin
  select coalesce(array_agg(m.id order by m.position, m.created_at, m.id), '{}') into v_old
  from public.custom_offer_media m where m.offer_id = p_offer_id;
  if array(select unnest(p_photo_ids) order by 1) is distinct from array(select unnest(v_old) order by 1) then
    raise exception using message = 'not_found', detail = 'The photos changed in another window.';
  end if;
  if array(select unnest(p_photo_ids)) is distinct from v_old then
    update public.custom_offer_media m set position = x.n - 1
    from unnest(p_photo_ids) with ordinality x(id, n) where m.id = x.id;
    perform private.touch_custom_offer(v_offer);
  end if;
  return private.custom_offer_photos(p_offer_id);
end;
$$;

-- ============================================================================ agency: read
-- As before, with the state of the agency's own offer; `p_mine` keeps only requests it answered or started
-- to answer. Nothing here says that another agency exists.
drop function api.agency_custom_requests(integer);
create function api.agency_custom_requests(p_page integer default 1, p_mine boolean default false)
returns table (
  request_id uuid, trip_date date, flexible boolean, city text, nights smallint, group_type text,
  adults smallint, child_ages smallint[], places jsonb, activities jsonb, own_activities text[], stay text,
  budget_amount integer, budget_currency text, closes_at timestamptz,
  offer_status text, offer_total_piasters integer, offer_date date,
  total_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.trip_date, r.flexible, r.city, r.nights, r.group_type, r.adults, r.child_ages,
    private.custom_request_place_names(r.id), private.custom_activity_names(r.activities), r.own_activities,
    r.stay, r.budget_amount, r.budget_currency, r.closes_at,
    o.status, o.total_piasters, o.offer_date, count(*) over ()
  from public.custom_request_agencies a
  join public.custom_requests r on r.id = a.request_id
  left join public.custom_offers o on o.request_id = r.id and o.agency_id = a.agency_id
  where a.agency_id = (select private.my_agency_id())
    and (select api.agency_custom_trips_on())
    and a.outcome is null
    and r.status = 'OPEN' and r.closes_at > now()
    and (o.id is not null or not coalesce(p_mine, false))
  order by r.closes_at, r.id
  limit 25 offset (greatest(coalesce(p_page, 1), 1) - 1)::bigint * 25
$$;

-- One open request this agency received, with its own offer and what the form needs to know. No column says
-- who asked, nor that other agencies answered.
create function api.agency_custom_request(p_request_id uuid)
returns table (
  request_id uuid, trip_date date, flexible boolean, city text, nights smallint, group_type text,
  adults smallint, child_ages smallint[], places jsonb, activities jsonb, own_activities text[], stay text,
  budget_amount integer, budget_currency text, closes_at timestamptz,
  offer_places text[], named_places text[], offer_dates date[],
  offer_id uuid, offer_status text, draft_answers jsonb, draft_version integer,
  sent_answers jsonb, offer_total_piasters integer, offer_date date, offer_version integer, photos jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.trip_date, r.flexible, r.city, r.nights, r.group_type, r.adults, r.child_ages,
    private.custom_request_place_names(r.id), private.custom_activity_names(r.activities), r.own_activities,
    r.stay, r.budget_amount, r.budget_currency, r.closes_at,
    private.custom_offer_places(r.id, a.agency_id),
    array(
      select d.slug from public.custom_request_destinations n join public.destinations d on d.id = n.destination_id
      where n.request_id = r.id order by d.name
    ),
    private.custom_offer_dates(r),
    o.id, o.status, o.draft_answers, o.draft_version,
    case when o.status = 'SENT' then o.answers || jsonb_build_object('own', o.own_answers, 'date', o.offer_date) end,
    o.total_piasters, o.offer_date, o.version, private.custom_offer_photos(o.id)
  from public.custom_request_agencies a
  join public.custom_requests r on r.id = a.request_id
  left join public.custom_offers o on o.request_id = r.id and o.agency_id = a.agency_id
  where a.agency_id = (select private.my_agency_id())
    and a.request_id = p_request_id
    and (select api.agency_custom_trips_on())
    and a.outcome is null
    and r.status = 'OPEN' and r.closes_at > now()
$$;

-- AC-21: how the agency's sent offers ended, for 10 days. The places, the date, and one word.
create function api.agency_custom_outcomes()
returns table (request_id uuid, trip_date date, nights smallint, places jsonb, outcome text)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.trip_date, r.nights, private.custom_request_place_names(r.id), a.outcome
  from public.custom_request_agencies a
  join public.custom_requests r on r.id = a.request_id
  where a.agency_id = (select private.my_agency_id())
    and (select api.agency_custom_trips_on())
    and a.outcome in ('chosen_other', 'closed', 'removed')
    and (r.closed_at is null or r.closed_at > now() - interval '10 days')
  order by r.closed_at desc nulls first, r.id
  limit 50
$$;

-- ============================================================================ tourist: read
-- The sent offers of a request, newest first (a change never moves an offer up), each with its page, prices, and photos. An offer of an agency
-- that Leal switched off is not shown.
create function private.custom_offers_sent(p_request public.custom_requests)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', o.id, 'version', o.version, 'sent_at', o.sent_at, 'changed_at', o.changed_at,
      'agency', jsonb_build_object('id', g.id, 'slug', g.slug, 'name', g.name, 'name_ar', g.name_ar,
        'logo_path', g.logo_path, 'verified', g.verified_at is not null),
      'date', o.offer_date,
      'departs_at', private.cairo_instant(o.offer_date, (o.answers ->> 'start')::time),
      'answers', o.answers, 'own', o.own_answers, 'page', o.page,
      'extra_costs', o.fields -> 'extra_costs', 'map_url', o.fields -> 'meeting_point_map_url',
      'price_basis', o.price_basis, 'group_price_piasters', o.group_price_piasters,
      'adult_price_piasters', o.adult_price_piasters, 'child_price_piasters', o.child_price_piasters,
      'child_max_age', o.child_max_age, 'total_piasters', o.total_piasters,
      'adults', p.adults, 'children', p.children,
      'photos', private.custom_offer_photos(o.id)
    ) order by o.sent_at desc, o.id), '[]'::jsonb)
  from public.custom_offers o
  join public.agencies g on g.id = o.agency_id and g.disabled_at is null
  cross join lateral private.custom_offer_people(p_request.adults, p_request.child_ages, o.child_max_age) p
  where o.request_id = p_request.id and o.status = 'SENT'
$$;

-- The latest a request may be extended to: 2 days before the earliest day it allows. It never looks at the
-- offers: every agency reads the closing time, and would learn from it that another one offered an early day.
create function private.custom_request_last_close(p_request public.custom_requests)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select private.custom_request_limit(p_request.trip_date - case when p_request.flexible then 3 else 0 end)
$$;

drop function api.my_custom_request();
create function api.my_custom_request()
returns table (
  request_id uuid, trip_date date, flexible boolean, city text, nights smallint, group_type text,
  adults smallint, child_ages smallint[], places jsonb, activities jsonb, own_activities text[], stay text,
  budget_amount integer, budget_currency text, closes_at timestamptz, can_extend boolean,
  agency_count integer, offers jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.trip_date, r.flexible, r.city, r.nights, r.group_type, r.adults, r.child_ages,
    private.custom_request_place_names(r.id), private.custom_activity_names(r.activities), r.own_activities,
    r.stay, r.budget_amount, r.budget_currency, r.closes_at,
    r.extended_at is null and private.custom_request_last_close(r) > r.closes_at,
    (select count(*)::integer from public.custom_request_agencies a where a.request_id = r.id),
    private.custom_offers_sent(r)
  from public.custom_requests r
  where r.user_id = (select auth.uid())
    and (select private.tourist_email()) is not null
    and private.custom_trips_mode() <> 'off'
    and r.status = 'OPEN' and r.closes_at > now()
$$;

-- As before, and never past 2 days before the earliest day the request allows, so no sent offer runs out.
create or replace function api.extend_my_custom_request(p_request_id uuid)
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
  v_closes := least(v_request.closes_at + interval '7 days', private.custom_request_last_close(v_request));
  if v_closes <= v_request.closes_at then
    raise exception using message = 'extend_not_possible', detail = 'The request already runs until 2 days before the trip.';
  end if;
  update public.custom_requests r set closes_at = v_closes, extended_at = now() where r.id = v_request.id;
  perform private.audit_custom_request(v_request.id, auth.uid(), 'extended',
    jsonb_build_object('closes_at', v_request.closes_at), jsonb_build_object('closes_at', v_closes));
  return v_closes;
end;
$$;

-- ============================================================================ closing
-- As before, and the offers go in the same step (AC-20): their files wait in the trash, and an agency whose
-- offer was sent keeps one line for 10 days (AC-21).
create or replace function private.close_custom_request(p_request_id uuid, p_status text, p_actor uuid)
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
  update public.custom_request_agencies a set outcome = 'closed'
  where a.request_id = p_request_id and a.outcome is null and exists (
    select 1 from public.custom_offers o
    where o.request_id = a.request_id and o.agency_id = a.agency_id and o.status = 'SENT'
  );
  delete from public.custom_offers o where o.request_id = p_request_id;
  perform private.audit_custom_request(p_request_id, p_actor, lower(p_status),
    jsonb_build_object('status', 'OPEN'), jsonb_build_object('status', p_status));
  return true;
end;
$$;

-- ============================================================================ grants
revoke all on function
  private.assign_trip_id(), private.place_has_stops(uuid), private.queue_custom_offer_file(), private.custom_offer_people(integer, smallint[], smallint),
  private.custom_offer_dates(public.custom_requests), private.custom_offer_places(uuid, uuid),
  private.custom_offer_audience(text), private.custom_offer_missing(jsonb, public.custom_requests, uuid),
  private.audit_custom_offer(uuid, uuid, text, text, jsonb, jsonb),
  private.custom_offer_audit_value(public.custom_offers), private.agency_open_custom_request(uuid, uuid),
  private.my_custom_offer(uuid), private.touch_custom_offer(public.custom_offers),
  private.custom_offer_photos(uuid), private.custom_offers_sent(public.custom_requests),
  private.custom_request_last_close(public.custom_requests),
  api.release_custom_media(), api.save_custom_offer_draft(uuid, jsonb, integer),
  api.apply_custom_offer(uuid, uuid, jsonb, jsonb, jsonb, integer), api.withdraw_custom_offer(uuid),
  api.add_custom_offer_photo(uuid, text, integer, integer), api.remove_custom_offer_photo(uuid, uuid),
  api.order_custom_offer_photos(uuid, uuid[]), api.agency_custom_requests(integer, boolean),
  api.agency_custom_request(uuid), api.agency_custom_outcomes(), api.my_custom_request()
  from public, anon, authenticated, service_role;
grant execute on function
  api.save_custom_offer_draft(uuid, jsonb, integer), api.withdraw_custom_offer(uuid),
  api.add_custom_offer_photo(uuid, text, integer, integer), api.remove_custom_offer_photo(uuid, uuid),
  api.order_custom_offer_photos(uuid, uuid[]), api.agency_custom_requests(integer, boolean),
  api.agency_custom_request(uuid), api.agency_custom_outcomes(), api.my_custom_request()
  to authenticated;
grant execute on function
  api.apply_custom_offer(uuid, uuid, jsonb, jsonb, jsonb, integer), api.release_custom_media()
  to service_role;
