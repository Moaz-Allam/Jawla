-- SEO and GEO plan §10 (owner 2026-12-22): the sitemap's "last changed" date of a trip moves when
-- anything its public page shows changes, not only the trip row: a date, a date's price or seats
-- (departures.updated_at), or a new photo or video (trip_media.created_at). Google trusts lastmod
-- only when it is consistently accurate.
--
-- api.trip_last_changes(): for every visible trip (published, agency active, the same rule as
-- api.trip_price_ranges), the newest of those times. Read only, security definer so the anonymous
-- sitemap read sees departures (anon has no grant on them); it returns a trip id and a time only.
-- A removed photo is not seen (its row is gone); the trip row's own time still covers every edit.

create function api.trip_last_changes()
returns table (trip_id uuid, changed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id,
    greatest(
      t.updated_at,
      (select max(d.updated_at) from public.departures d where d.trip_id = t.id),
      (select max(m.created_at) from public.trip_media m where m.trip_id = t.id)
    )
  from public.trips t
  join public.agencies a on a.id = t.agency_id
  where t.status = 'published' and a.disabled_at is null
$$;

revoke all on function api.trip_last_changes() from public, anon, authenticated, service_role;
grant execute on function api.trip_last_changes() to anon;
