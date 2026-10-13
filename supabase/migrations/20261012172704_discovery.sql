-- Position 06a (spec 0005): discovery pages. The featured flag on trips, destination and hero
-- images, agency titles, the one row site settings table, two more storage folders, and the next
-- open date per trip for listing cards (`api.trips_next_departures`). The display currency (06b)
-- comes in its own migration.

-- ============================================================================ columns
-- AC-10: an editorial flag. It orders and marks cards; visibility stays with the trips policy.
alter table public.trips
  add column is_featured boolean not null default false;

comment on column public.trips.is_featured is
  'Featured on the home page (spec 0005 AC-10). Changes order and the card mark only, never visibility.';

-- AC-11, AC-13: one JPEG in the destination's own folder of the `media` bucket.
alter table public.destinations
  add column image_path text
    constraint destinations_image_path_folder check (
      image_path ~ ('^destinations/' || id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$')
    );

comment on column public.destinations.image_path is
  'Destination image for tiles and banners (spec 0005 AC-11), a JPEG under destinations/<id>/.';

-- AC-12, AC-13: a short public title shown under the agency name.
alter table public.agencies
  add column tagline text
    constraint agencies_tagline_length check (btrim(tagline) <> '' and char_length(tagline) <= 80);

comment on column public.agencies.tagline is
  'Public title under the agency name (spec 0005 AC-12): plain text, at most 80 characters.';

-- ============================================================================ site settings
-- AC-9, AC-13: one row, seeded here; admins change only the hero image.
create table public.site_settings (
  id boolean primary key default true constraint site_settings_single_row check (id),
  hero_image_path text
    constraint site_settings_hero_image_path_format check (
      hero_image_path ~ '^site/hero-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
    ),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

comment on table public.site_settings is
  'Home page content set by admins (spec 0005 AC-13): exactly one row. Anyone reads the hero path only.';

alter table public.site_settings enable row level security;

-- Seeded before its guard and audit triggers exist, so the seed writes no audit entry.
insert into public.site_settings (id) values (true);

-- ============================================================================ grants
-- Supabase's defaults grant everything on a new table: start from nothing (spec 0003 pattern).
revoke all on public.site_settings from anon, authenticated, service_role;

-- anon: the public columns the discovery pages read (AC-14).
grant select (is_featured) on public.trips to anon;
grant select (image_path) on public.destinations to anon;
grant select (tagline) on public.agencies to anon;
grant select (hero_image_path) on public.site_settings to anon;

-- authenticated: RLS and the guard decide; only the hero path can ever be written. Trips,
-- destinations, and agencies already carry table level update grants for admins (0002, 0003).
grant select on public.site_settings to authenticated;
grant update (hero_image_path) on public.site_settings to authenticated;

-- ============================================================================ guards
-- 0003's destination guard plus the image rule (AC-13): a new image must be a real JPEG of at most
-- 5 MiB at that exact path in the `media` bucket (the check constraint pins the folder).
create or replace function private.guard_destinations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.caller_kind() = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change destinations.';
  end if;

  if tg_op = 'DELETE' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Destinations are never deleted.';
  end if;

  if new.image_path is not null
    and (tg_op = 'INSERT' or new.image_path is distinct from old.image_path)
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'media' and o.name = new.image_path
        and o.metadata ->> 'mimetype' = 'image/jpeg'
        and (o.metadata ->> 'size')::bigint between 1 and 5242880
    ) then
    raise exception using message = 'upload_missing', detail = 'The image file is missing or has the wrong type or size.';
  end if;

  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
    new.created_by := auth.uid();
    return new;
  end if;

  if new.id is distinct from old.id or new.slug is distinct from old.slug
    or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by then
    raise exception using message = 'immutable_column', detail = 'A destination''s slug never changes.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- AC-13: only admins (or `system`) change the one row, never add or remove it; a new hero image must
-- be a real JPEG of at most 5 MiB at that exact path in the `media` bucket.
create function private.guard_site_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.caller_kind() = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change the site settings.';
  end if;

  if tg_op <> 'UPDATE' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'The one site settings row is never added or removed.';
  end if;

  if new.hero_image_path is not null
    and new.hero_image_path is distinct from old.hero_image_path
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'media' and o.name = new.hero_image_path
        and o.metadata ->> 'mimetype' = 'image/jpeg'
        and (o.metadata ->> 'size')::bigint between 1 and 5242880
    ) then
    raise exception using message = 'upload_missing', detail = 'The hero image file is missing or has the wrong type or size.';
  end if;

  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

-- ============================================================================ triggers
create trigger site_settings_guard
  before insert or update or delete on public.site_settings
  for each row execute function private.guard_site_settings();
-- site_settings.updated, with the old and new hero path (rule 7).
create trigger site_settings_audit
  after update on public.site_settings
  for each row execute function private.audit_row_change('site_settings', 'hero_image_path');

-- trip.updated now also records the featured flag (AC-13).
drop trigger trips_audit on public.trips;
create trigger trips_audit
  after insert or update or delete on public.trips
  for each row execute function private.audit_row_change(
    'trip',
    'status,title,slug,price_per_person_piasters,duration_hours,duration_days,duration_nights,destination_id,extra_costs,child_price_per_person_piasters,child_max_age,is_featured'
  );

-- destination.updated for an image change; a name change stays destination.renamed.
drop trigger destinations_audit on public.destinations;
create trigger destinations_audit
  after insert or update or delete on public.destinations
  for each row execute function private.audit_row_change('destination', 'name,slug,image_path');

-- agency.updated for a title change.
drop trigger agencies_audit on public.agencies;
create trigger agencies_audit
  after insert or update or delete on public.agencies
  for each row execute function private.audit_row_change(
    'agency', 'name,name_ar,disabled_at,disabled_reason,about,office_area,founded_year,logo_path,tagline'
  );

-- ============================================================================ policies
create policy site_settings_select_public on public.site_settings
  for select to anon, authenticated
  using (true);
create policy site_settings_update_admin on public.site_settings
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ============================================================================ storage
-- Admins also upload into destinations/<uuid>/ and exactly site/hero-<uuid>.jpg (AC-13). Still no
-- replace and no update: the guards check type and size when a path is saved.
drop policy media_admin_insert on storage.objects;
create policy media_admin_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'media'
    and (
      name ~ '^(trips|agencies|destinations)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
      or name ~ '^site/hero-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
    )
    and (select private.is_admin())
  );

-- ============================================================================ next open date (AC-3)
-- One row per visible trip among the ids (published, agency active; at most 48 ids). A date is
-- open when it is scheduled and leaves after now plus the cutoff (clamped to 0 to 168 hours, as
-- trip_departures does). Among the 60 earliest open dates, the same ones the trip page lists, the
-- earliest with a free seat is returned; none means sold out. Seats come from the checkout's own
-- counter (rule 1), so a card can never promise more than checkout will hold.
create function api.trips_next_departures(p_trip_ids uuid[], p_cutoff_hours integer)
returns table (
  trip_id uuid, has_open_dates boolean, departure_id uuid, departs_at timestamptz, available_seats integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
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
        and d.departs_at > now() + make_interval(hours => least(greatest(coalesce(p_cutoff_hours, 24), 0), 168))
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
$$;

-- ============================================================================ function privileges
-- Supabase grants new functions to PUBLIC, anon, and authenticated by default: revoke everything,
-- then grant exactly what the spec lists. Public pages read as anon, so only anon may execute.
revoke all on function
  private.guard_destinations(),
  private.guard_site_settings(),
  api.trips_next_departures(uuid[], integer)
  from public, anon, authenticated, service_role;
grant execute on function api.trips_next_departures(uuid[], integer) to anon;
