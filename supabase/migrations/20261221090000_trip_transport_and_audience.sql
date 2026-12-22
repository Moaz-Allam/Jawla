-- Trip transport details and audience (owner, 2026-12-21; no separate spec by the owner's choice).
--
-- Transport: where the trip starts (departure_location, "Cairo"), how travelers get to the
-- destination (transport_to_destination, "Air conditioned minibus from Cairo"), how they move around
-- there (transport_at_destination, "4x4 cars inside Siwa"), and a Google Maps link for the meeting
-- point (meeting_point_map_url). The meeting point itself stays `pickup_area` and its details
-- `pickup_instructions`; the departure time stays on each departure.
--
-- Audience: who the trip suits (audience: adults, families, solo, couples, groups) and the youngest
-- age allowed (min_age, 1 to 99). The app refuses children on a trip whose minimum age leaves no
-- child age (`childrenAllowed` in src/lib/trips/audience.ts).
--
-- Additive and backward compatible: existing rows get nulls and an empty audience. Writers: admins
-- and the trip's own agency, through the existing policies and guards (`guard_trips`), as for every
-- other trip field; `authenticated` already holds table level grants. Readers: `anon` gets exactly
-- the new columns. The contact rule (`guard_trip_text`) covers the three new texts. The map link is
-- not free text: only a Google Maps address passes its check.

-- Each audience value at most once (a check constraint cannot hold the subquery itself).
create function private.text_array_is_distinct(p_values text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select cardinality(p_values) = (select count(distinct v) from unnest(p_values) v);
$$;

-- The check runs as the writer (an admin or agency login, or the service role in scripts).
revoke all on function private.text_array_is_distinct(text[]) from public, anon;
grant execute on function private.text_array_is_distinct(text[]) to authenticated, service_role;

alter table public.trips
  add column departure_location text
    constraint trips_departure_location_length check (btrim(departure_location) <> '' and char_length(departure_location) <= 120),
  add column transport_to_destination text
    constraint trips_transport_to_destination_length check (btrim(transport_to_destination) <> '' and char_length(transport_to_destination) <= 500),
  add column transport_at_destination text
    constraint trips_transport_at_destination_length check (btrim(transport_at_destination) <> '' and char_length(transport_at_destination) <= 500),
  add column meeting_point_map_url text
    constraint trips_meeting_point_map_url_format check (
      char_length(meeting_point_map_url) <= 500
      and meeting_point_map_url ~ '^https://((www\.)?google\.com(\.eg)?/maps|maps\.google\.com(\.eg)?|maps\.app\.goo\.gl|goo\.gl/maps)([/?#][A-Za-z0-9._~:/?#@!$&''()*+,;=%-]*)?$'
    ),
  add column audience text[] not null default '{}'
    constraint trips_audience_values check (
      cardinality(audience) <= 5
      and audience <@ array['adults', 'families', 'solo', 'couples', 'groups']::text[]
      and private.text_array_is_distinct(audience)
    ),
  add column min_age smallint
    constraint trips_min_age_range check (min_age between 1 and 99);

comment on column public.trips.departure_location is
  'Owner 2026-12-21: where the trip starts (a city or area), shown in the transport section.';
comment on column public.trips.transport_to_destination is
  'Owner 2026-12-21: how travelers get from the departure location to the destination.';
comment on column public.trips.transport_at_destination is
  'Owner 2026-12-21: how travelers move around at the destination.';
comment on column public.trips.meeting_point_map_url is
  'Owner 2026-12-21: a Google Maps link for the meeting point (pickup_area); Google Maps addresses only.';
comment on column public.trips.audience is
  'Owner 2026-12-21: who the trip suits: adults, families, solo, couples, groups (each at most once).';
comment on column public.trips.min_age is
  'Owner 2026-12-21: the youngest traveler age allowed, 1 to 99; null means no minimum.';

grant select (
  departure_location, transport_to_destination, transport_at_destination, meeting_point_map_url,
  audience, min_age
) on public.trips to anon;

-- The contact rule now covers the new texts (as agency_self_service_fixes, plus three fields).
create or replace function private.trip_text_fields(t public.trips)
returns text[]
language sql
immutable
set search_path = ''
as $$
  -- Each public string on its own (joined lists would read numbered items as a phone number).
  select array(
    select v from unnest(array[
      t.title, t.title_ar, t.summary, t.summary_ar, t.description, t.description_ar,
      t.pickup_area, t.pickup_instructions,
      t.departure_location, t.transport_to_destination, t.transport_at_destination
    ] || t.included_other || t.not_included_other
      || array(select e->>'title' from jsonb_array_elements(t.itinerary) e)
      || array(select e->>'details' from jsonb_array_elements(t.itinerary) e)
      || array(select e->>'label' from jsonb_array_elements(t.extra_costs) e)) v
    where v is not null
  );
$$;
