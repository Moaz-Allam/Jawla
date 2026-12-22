-- SEO and GEO plan §10 (owner 2026-12-22): api.trip_last_changes gives each visible trip the newest of
-- its own edit, its dates' changes, and its newest photo, for the sitemap's last changed date.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

-- ---------------------------------------------------------------- fixtures (no guards)
set local session_replication_role = replica;
insert into public.agencies (id, slug, name, disabled_at, disabled_reason) values
  ('a0000000-0000-4000-8000-000000001871', 'lc-one', 'LC One', null, null),
  ('a0000000-0000-4000-8000-000000001872', 'lc-off', 'LC Off', now(), 'Test');
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area, status, first_published_at, published_at, updated_at)
select v.id::uuid, v.agency::uuid, d.id, v.slug, v.slug, 'Summary', 'Description', 100000, 4, 'Dahab',
  v.status, case when v.status = 'draft' then null else now() end,
  case when v.status = 'draft' then null else now() end, timestamptz '2026-01-01 00:00:00+00'
from (values
  ('c0000000-0000-4000-8000-000000001871', 'a0000000-0000-4000-8000-000000001871', 'lc-dates', 'published'),
  ('c0000000-0000-4000-8000-000000001872', 'a0000000-0000-4000-8000-000000001871', 'lc-photo', 'published'),
  ('c0000000-0000-4000-8000-000000001873', 'a0000000-0000-4000-8000-000000001871', 'lc-plain', 'published'),
  ('c0000000-0000-4000-8000-000000001874', 'a0000000-0000-4000-8000-000000001871', 'lc-draft', 'draft'),
  ('c0000000-0000-4000-8000-000000001875', 'a0000000-0000-4000-8000-000000001872', 'lc-hidden', 'published')
) as v(id, agency, slug, status)
cross join (select id from public.destinations where slug = 'dahab') d;
insert into public.departures (trip_id, departs_at, allocated_seats, created_at, updated_at) values
  ('c0000000-0000-4000-8000-000000001871', now() + interval '10 days', 10,
   timestamptz '2026-02-01 00:00:00+00', timestamptz '2026-03-01 00:00:00+00');
insert into public.trip_media (trip_id, kind, storage_path, width, height, created_at) values
  ('c0000000-0000-4000-8000-000000001872', 'photo',
   'trips/c0000000-0000-4000-8000-000000001872/e0000000-0000-4000-8000-000000001872.jpg', 800, 600,
   timestamptz '2026-04-01 00:00:00+00');
set local session_replication_role = origin;

create temp table lc on commit drop as
  select trip_id, changed_at from api.trip_last_changes()
  where trip_id::text like 'c0000000-0000-4000-8000-00000000187%';
grant select on lc to anon;

select is((select changed_at from lc where trip_id = 'c0000000-0000-4000-8000-000000001871'),
  timestamptz '2026-03-01 00:00:00+00', 'a changed date moves the trip''s last changed time');
select is((select changed_at from lc where trip_id = 'c0000000-0000-4000-8000-000000001872'),
  timestamptz '2026-04-01 00:00:00+00', 'a new photo moves it');
select is((select changed_at from lc where trip_id = 'c0000000-0000-4000-8000-000000001873'),
  timestamptz '2026-01-01 00:00:00+00', 'with neither, it is the trip''s own edit');
select is((select count(*)::int from lc where trip_id in
  ('c0000000-0000-4000-8000-000000001874', 'c0000000-0000-4000-8000-000000001875')), 0,
  'a draft and a disabled agency''s trip are left out');

set local role anon;
select lives_ok($$ select * from api.trip_last_changes() $$, 'the anonymous sitemap read may call it');
reset role;
set local role authenticated;
select throws_ok($$ select * from api.trip_last_changes() $$, '42501', null, 'a signed in session may not (anon only, like trip_price_ranges)');
reset role;

select * from finish();
rollback;
