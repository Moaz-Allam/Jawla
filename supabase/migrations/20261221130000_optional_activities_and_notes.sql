-- Spec 0025: optional activities in the itinerary and highlighted trip notes (owner 2026-12-21).
--
-- Itinerary: a step may hold `optional: true` and, only then, `amount_piasters` (whole EGP, 1 to
-- 1,000,000 pounds), the price per person paid to the agency on the day. It is never sold online and
-- never counted in a total (rule 2): no booking, price, or availability function reads it.
--
-- Notes: up to 5 short notes (1 to 200 characters each) shown in a highlighted box on the trip page.
-- Writers as for every trip field (admins and the trip's own agency, through the existing policies
-- and `guard_trips`); `anon` reads the new column. The contact rule covers every note.
--
-- Additive and backward compatible: existing steps have neither key; existing trips get no notes.

-- ============================================================================ itinerary (AC-1)
alter table public.trips
  add constraint trips_itinerary_optional check (
    not jsonb_path_exists(itinerary, '$[*] ? (exists(@.optional) && !(@.optional.type() == "boolean"))')
    and not jsonb_path_exists(itinerary, '$[*] ? (exists(@.amount_piasters) && !(@.optional == true && @.amount_piasters.type() == "number" && @.amount_piasters >= 100 && @.amount_piasters <= 100000000 && @.amount_piasters % 100 == 0))')
  );

-- ============================================================================ notes (AC-1)
-- Every item has 1 to p_max characters after trimming (a check constraint cannot hold the subquery).
create function private.text_items_fit(p_values text[], p_max integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select not exists (
    select 1 from unnest(p_values) v
    where v is null or v ~ '^[[:space:]\u00a0\u200b-\u200d\u2060\ufeff]*$' or char_length(v) > p_max
  );
$$;

-- The check runs as the writer (an admin or agency login, or the service role in scripts).
revoke all on function private.text_items_fit(text[], integer) from public, anon;
grant execute on function private.text_items_fit(text[], integer) to authenticated, service_role;

alter table public.trips
  add column notes text[] not null default '{}'
    constraint trips_notes_items check (cardinality(notes) <= 5 and private.text_items_fit(notes, 200));

comment on column public.trips.notes is
  'Spec 0025: up to 5 short highlighted notes for the trip page (1 to 200 characters each).';

grant select (notes) on public.trips to anon;

-- The contact rule covers every note and every step price stays a number (as
-- trip_transport_and_audience, plus the notes).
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
    ] || t.included_other || t.not_included_other || t.notes
      || array(select e->>'title' from jsonb_array_elements(t.itinerary) e)
      || array(select e->>'details' from jsonb_array_elements(t.itinerary) e)
      || array(select e->>'label' from jsonb_array_elements(t.extra_costs) e)) v
    where v is not null
  );
$$;

-- ============================================================================ audit (rule 7)
-- An optional step's price and the notes are public prices and terms, so a trip's itinerary and
-- notes join its audited columns (security review 2026-12-21); the rest as agency_self_service.
drop trigger trips_audit on public.trips;
create trigger trips_audit
  after insert or update or delete on public.trips
  for each row execute function private.audit_row_change(
    'trip',
    'status,title,slug,price_per_person_piasters,duration_hours,duration_days,duration_nights,destination_id,extra_costs,child_price_per_person_piasters,child_max_age,is_featured,title_ar,unlimited_seats,hidden_by_admin,itinerary,notes'
  );
