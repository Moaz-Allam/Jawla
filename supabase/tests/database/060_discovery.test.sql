-- Spec 0005 slice 06a, AC-3, AC-10, AC-13, AC-14: the featured flag, destination and hero images,
-- agency titles, the one row site settings table, the new storage folders, the audit entries, and
-- the next open date per trip (`api.trips_next_departures`): visibility, cutoff clamp, the 48 id
-- limit, the 60 date window, sold out versus no dates.
begin;
create extension if not exists pgtap with schema extensions;
select plan(73);

-- The audit log keeps rows that earlier local runs committed (end to end journeys set destination
-- and hero images), so the audit assertions below only look at entries written after this point.
create temp table audit_baseline on commit drop as
  select coalesce(max(id), 0) as last_id from public.audit_log;

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin.a@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b1', 'user.one@test.local', 'authenticated', 'authenticated');

insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000001', 'agency-one', 'Agency One'),
  ('a0000000-0000-4000-8000-000000000003', 'agency-three', 'Agency Three');

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin', null, 'admin.a@test.local', 'Admin A', false),
  ('00000000-0000-4000-8000-0000000000b1', 'agency', 'a0000000-0000-4000-8000-000000000001', 'user.one@test.local', 'User One', false);

-- c1 to c4 and c8 published (agency one); c5 draft; c6 unpublished; c7 published by agency three,
-- which is then disabled.
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select v.id::uuid, v.agency::uuid, d.id, v.slug, v.title, 'Summary', 'Description', 150000, 8, 'Center'
from (values
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'disc-one', 'One', 'dahab'),
  ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'disc-two', 'Two', 'siwa'),
  ('c0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'disc-three', 'Three', 'dahab'),
  ('c0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'disc-four', 'Four', 'dahab'),
  ('c0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001', 'disc-draft', 'Draft', 'dahab'),
  ('c0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000001', 'disc-unpublished', 'Unpublished', 'dahab'),
  ('c0000000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-000000000003', 'disc-hidden', 'Hidden', 'dahab'),
  ('c0000000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000001', 'disc-window', 'Window', 'luxor')
) as v(id, agency, slug, title, destination)
join public.destinations d on d.slug = v.destination;

insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  select 'media', format('trips/c0000000-0000-4000-8000-00000000000%s/e0000000-0000-4000-8000-00000000000%s.jpg', n, n),
    '{"mimetype": "image/jpeg", "size": 2000}'
  from generate_series(1, 8) n
) as f(bucket_id, name, metadata);

insert into public.trip_media (trip_id, kind, storage_path, width, height)
select format('c0000000-0000-4000-8000-00000000000%s', n)::uuid, 'photo',
  format('trips/c0000000-0000-4000-8000-00000000000%s/e0000000-0000-4000-8000-00000000000%s.jpg', n, n), 1600, 1200
from generate_series(1, 8) n;

update public.trips set status = 'published'
  where id::text like 'c0000000-%' and slug <> 'disc-draft';
update public.trips set status = 'unpublished' where slug = 'disc-unpublished';
update public.agencies set disabled_at = now(), disabled_reason = 'Test: disabled agency'
  where id = 'a0000000-0000-4000-8000-000000000003';

-- Trip one: a cancelled date first, one inside the 24 hour cutoff, the first open date (10 seats,
-- 3 confirmed, an expired hold of 2 that no longer counts), and one 8 days out with 2 seats.
-- Trip two: its only date is sold out. Trip three: no dates. Trip four: a first date with no seats
-- at all, then one with 5. Trip window: 60 dates with no seats, then a 61st with 5 seats.
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', now() + interval '4 days', 10),
  ('f0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', now() + interval '20 hours', 10),
  ('f0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', now() + interval '5 days', 10),
  ('f0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001', now() + interval '8 days', 2),
  ('f0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000002', now() + interval '5 days', 1),
  ('f0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000004', now() + interval '3 days', 1),
  ('f0000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-000000000004', now() + interval '4 days', 5),
  ('f0000000-0000-4000-8000-000000000009', 'c0000000-0000-4000-8000-000000000007', now() + interval '5 days', 10);
insert into public.departures (trip_id, departs_at, allocated_seats)
select 'c0000000-0000-4000-8000-000000000008', now() + make_interval(days => g), 1
from generate_series(2, 61) g;
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000000008', 'c0000000-0000-4000-8000-000000000008', now() + interval '62 days', 5);
-- A new departure needs at least 1 seat; an existing one may drop to 0 (sold out by allocation).
update public.departures set allocated_seats = 0
  where id = 'f0000000-0000-4000-8000-000000000006'
     or (trip_id = 'c0000000-0000-4000-8000-000000000008' and id <> 'f0000000-0000-4000-8000-000000000008');
update public.departures set status = 'cancelled' where id = 'f0000000-0000-4000-8000-000000000001';

-- A booking row written directly (replica mode skips the guard and the audit trigger).
create function pg_temp.fixture_booking(p_id uuid, p_ref text, p_dep uuid, p_status text, p_adults integer, p_expires timestamptz)
returns void language sql as $$
  insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children,
    adult_price_piasters, child_price_piasters, total_piasters, currency, commission_bps, departs_at,
    mandatory_fees, free_cancellation_hours, hold_expires_at, locale, lead_email, lead_phone,
    lead_nationality, client_hash, confirmed_at)
  select p_id, p_ref, d.trip_id, p_dep, t.agency_id, p_status, p_adults, 0, t.price_per_person_piasters,
    coalesce(t.child_price_per_person_piasters, t.price_per_person_piasters), p_adults * t.price_per_person_piasters,
    'EGP', 0, d.departs_at, '[]', 24, p_expires, 'en', 'lead@example.com', '+201001234567', 'EG',
    case when p_status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') then repeat('f', 64) end,
    case when p_status = 'CONFIRMED' then now() end
  from public.departures d join public.trips t on t.id = d.trip_id
  where d.id = p_dep
$$;

set local session_replication_role = replica;
select pg_temp.fixture_booking('b0000000-0000-4000-8000-000000000001', 'BK-DSC001', 'f0000000-0000-4000-8000-000000000003', 'CONFIRMED', 3, now() - interval '1 hour');
select pg_temp.fixture_booking('b0000000-0000-4000-8000-000000000002', 'BK-DSC002', 'f0000000-0000-4000-8000-000000000003', 'CHECKOUT_HOLD', 2, now() - interval '1 minute');
select pg_temp.fixture_booking('b0000000-0000-4000-8000-000000000003', 'BK-DSC003', 'f0000000-0000-4000-8000-000000000005', 'CONFIRMED', 1, now() - interval '1 hour');
set local session_replication_role = origin;

-- Files for the image guards: good JPEGs, a PNG behind a .jpg name, and one over 5 MiB. The record
-- of media files refuses badly named keys too (media_objects_name); that check is dropped inside this
-- rolled back test, so the destination and hero tables' own path checks are what refuse them below.
alter table private.media_objects drop constraint media_objects_name;
insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  select 'media', v.name, v.meta::jsonb
  from (values
    ('site/hero-11111111-1111-4111-8111-111111111111.jpg', '{"mimetype": "image/jpeg", "size": 300000}'),
    ('site/hero-22222222-2222-4222-8222-222222222222.jpg', '{"mimetype": "image/png", "size": 300000}'),
    ('site/hero-33333333-3333-4333-8333-333333333333.jpg', '{"mimetype": "image/jpeg", "size": 6000000}'),
    -- Real files at badly named paths, so the guard passes and the check constraint is what refuses.
    ('site/other.jpg', '{"mimetype": "image/jpeg", "size": 300000}'),
    ('destinations/elsewhere/44444444-4444-4444-8444-444444444444.jpg', '{"mimetype": "image/jpeg", "size": 200000}')
  ) as v(name, meta)
) as f(bucket_id, name, metadata);
insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  select 'media', format('destinations/%s/44444444-4444-4444-8444-444444444444.jpg', d.id), '{"mimetype": "image/jpeg", "size": 200000}'
  from public.destinations d where d.slug = 'dahab'
) as f(bucket_id, name, metadata);
insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  select 'media', format('destinations/%s/55555555-5555-4555-8555-555555555555.jpg', d.id), '{"mimetype": "image/png", "size": 200000}'
  from public.destinations d where d.slug = 'dahab'
) as f(bucket_id, name, metadata);

-- The DETAIL-free error message a statement raises, or null when it succeeds.
create function pg_temp.error_message(q text) returns text language plpgsql as $$
declare
  m text;
begin
  execute q;
  return null;
exception when others then
  get stacked diagnostics m = message_text;
  return m;
end;
$$;

-- ---------------------------------------------------------------- privileges (AC-14)
select ok(has_column_privilege('anon', 'public.trips', 'is_featured', 'select'), 'anon may read the featured flag');
select ok(has_column_privilege('anon', 'public.destinations', 'image_path', 'select'), 'anon may read a destination image path');
select ok(has_column_privilege('anon', 'public.agencies', 'tagline', 'select'), 'anon may read an agency title');
select ok(has_column_privilege('anon', 'public.site_settings', 'hero_image_path', 'select'), 'anon may read the hero image path');
select ok(not has_column_privilege('anon', 'public.site_settings', 'updated_by', 'select'), 'anon cannot read who changed the site settings');
select ok(
  not has_table_privilege('anon', 'public.site_settings', 'insert')
    and not has_table_privilege('anon', 'public.site_settings', 'update')
    and not has_table_privilege('anon', 'public.site_settings', 'delete')
    and not has_table_privilege('anon', 'public.site_settings', 'truncate'),
  'anon has no write right on the site settings'
);
select ok(
  not has_table_privilege('authenticated', 'public.site_settings', 'insert')
    and not has_table_privilege('authenticated', 'public.site_settings', 'delete')
    and not has_table_privilege('authenticated', 'public.site_settings', 'truncate'),
  'nobody adds or deletes a site settings row'
);
select ok(has_column_privilege('authenticated', 'public.site_settings', 'hero_image_path', 'update'), 'staff may try to update the hero path (RLS and the guard decide)');
select ok(not has_column_privilege('authenticated', 'public.site_settings', 'updated_by', 'update'), 'nobody sets who changed the site settings');
select ok(
  has_column_privilege('authenticated', 'public.site_settings', 'hero_image_path', 'select')
    and has_column_privilege('authenticated', 'public.site_settings', 'id', 'select'),
  'signed in users read the hero image path'
);
select ok(
  not has_column_privilege('authenticated', 'public.site_settings', 'updated_by', 'select')
    and not has_column_privilege('authenticated', 'public.site_settings', 'updated_at', 'select'),
  'signed in users cannot read who changed the site settings or when'
);
select ok(has_function_privilege('anon', 'api.trips_next_departures(uuid[], integer)', 'execute'), 'anon may read next dates through the function');
select ok(not has_function_privilege('authenticated', 'api.trips_next_departures(uuid[], integer)', 'execute'), 'signed in callers do not use the next dates function');
select ok(not has_function_privilege('anon', 'private.guard_site_settings()', 'execute'), 'nobody calls the site settings guard directly');
select results_eq(
  $$ select count(*)::int, bool_and(id), bool_and(hero_image_path is null) from public.site_settings $$,
  $$ values (1, true, true) $$,
  'the migration seeds exactly one site settings row with no hero image'
);
-- The audit trigger is `after update` only and the seed insert runs before it exists, so neither
-- the seed nor this file's setup can write a site settings entry.
select is_empty(
  $$ select 1 from public.audit_log
     where entity_type = 'site_settings' and id > (select last_id from audit_baseline) $$,
  'seeding the row writes no audit entry'
);

-- ---------------------------------------------------------------- column rules (AC-13)
select throws_ok(
  $$ update public.agencies set tagline = repeat('x', 81) where id = 'a0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'an agency title is at most 80 characters'
);
select throws_ok(
  $$ update public.agencies set tagline = '  ' where id = 'a0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'a blank agency title is refused (the action saves blank as null)'
);
select throws_ok(
  $$ update public.destinations set image_path = 'destinations/elsewhere/44444444-4444-4444-8444-444444444444.jpg' where slug = 'dahab' $$,
  '23514', null, 'a destination image must sit in that destination''s own folder'
);
select throws_ok(
  $$ update public.site_settings set hero_image_path = 'site/other.jpg' $$,
  '23514', null, 'the hero image must be named site/hero-<uuid>.jpg'
);

-- ---------------------------------------------------------------- admin writes (AC-10, AC-13)
-- Spec 0011: an admin session passed the authenticator (aal2) and still exists in auth.sessions.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', now(), now(), 'aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;

select lives_ok(
  $$ update public.trips set is_featured = true where id = 'c0000000-0000-4000-8000-000000000003' $$,
  'an admin flags a trip as featured'
);
select lives_ok(
  $$ update public.trips set is_featured = true where id = 'c0000000-0000-4000-8000-000000000005' $$,
  'an admin may flag a draft too (it stays invisible until published)'
);
select lives_ok(
  $$ update public.agencies set tagline = 'Nile cruise operator' where id = 'a0000000-0000-4000-8000-000000000001' $$,
  'an admin sets an agency title'
);
select lives_ok(
  $$ update public.destinations set image_path = format('destinations/%s/44444444-4444-4444-8444-444444444444.jpg', id) where slug = 'dahab' $$,
  'an admin sets a destination image that exists in its folder'
);
select is(
  pg_temp.error_message($$ update public.destinations set image_path = format('destinations/%s/66666666-6666-4666-8666-666666666666.jpg', id) where slug = 'dahab' $$),
  'upload_missing',
  'a destination image whose file is missing is refused'
);
select is(
  pg_temp.error_message($$ update public.destinations set image_path = format('destinations/%s/55555555-5555-4555-8555-555555555555.jpg', id) where slug = 'dahab' $$),
  'upload_missing',
  'a destination image that is not a JPEG is refused'
);
select lives_ok(
  $$ update public.site_settings set hero_image_path = 'site/hero-11111111-1111-4111-8111-111111111111.jpg' $$,
  'an admin sets the hero image'
);
-- `updated_by` is not readable by signed in users (migration site_settings_read_grants): read it
-- as the system, then go back to the admin's session.
reset role;
select results_eq(
  $$ select hero_image_path, updated_by from public.site_settings $$,
  $$ values ('site/hero-11111111-1111-4111-8111-111111111111.jpg', '00000000-0000-4000-8000-0000000000a1'::uuid) $$,
  'the guard records who changed the hero image'
);
set local role authenticated;
select is(
  pg_temp.error_message($$ update public.site_settings set hero_image_path = 'site/hero-77777777-7777-4777-8777-777777777777.jpg' $$),
  'upload_missing',
  'a hero image whose file is missing is refused'
);
select is(
  pg_temp.error_message($$ update public.site_settings set hero_image_path = 'site/hero-22222222-2222-4222-8222-222222222222.jpg' $$),
  'upload_missing',
  'a hero image that is not a JPEG is refused'
);
select is(
  pg_temp.error_message($$ update public.site_settings set hero_image_path = 'site/hero-33333333-3333-4333-8333-333333333333.jpg' $$),
  'upload_missing',
  'a hero image over 5 MiB is refused'
);
select throws_ok(
  $$ update public.site_settings set id = false $$,
  '42501', null, 'nobody changes the id of the one site settings row'
);
select throws_ok(
  $$ delete from public.site_settings $$,
  '42501', null, 'an admin cannot delete the site settings row'
);
select throws_ok(
  $$ insert into public.site_settings (id) values (true) $$,
  '42501', null, 'an admin cannot add a second site settings row'
);
select lives_ok(
  $$ update public.site_settings set hero_image_path = null $$,
  'an admin removes the hero image'
);

-- Media folders (AC-13; spec 0027 reservations): destinations/<uuid>/ and site/hero-<uuid>.jpg join
-- trips and agencies.
select lives_ok(
  $$ select api.reserve_media_upload('destinations/88888888-8888-4888-8888-888888888888/99999999-9999-4999-8999-999999999999.jpg', 'image/jpeg', 1000) $$,
  'an admin uploads into a destination folder'
);
select lives_ok(
  $$ select api.reserve_media_upload('site/hero-99999999-9999-4999-8999-999999999999.jpg', 'image/jpeg', 1000) $$,
  'an admin uploads a hero image'
);
select throws_ok(
  $$ select api.reserve_media_upload('site/logo.jpg', 'image/jpeg', 1000) $$,
  '42501', null, 'nothing else goes in the site folder'
);
select throws_ok(
  $$ select api.reserve_media_upload('destinations/dahab/x.jpg', 'image/jpeg', 1000) $$,
  '42501', null, 'a destination folder is a uuid'
);
select throws_ok(
  $$ select api.reserve_media_upload('other/88888888-8888-4888-8888-888888888888/x.jpg', 'image/jpeg', 1000) $$,
  '42501', null, 'no other top level folder is allowed'
);

-- ---------------------------------------------------------------- agency user (AC-14)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

select results_eq(
  $$ with u as (update public.site_settings set hero_image_path = 'site/hero-11111111-1111-4111-8111-111111111111.jpg' returning 1)
     select count(*)::int from u $$,
  'values (0)',
  'an agency user cannot change the hero image'
);
-- Owner 2026-12-11: the agency edits its own trips, but never the featured flag.
select throws_ok(
  $$ update public.trips set is_featured = true where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'forbidden_column', 'an agency user cannot feature its own trip'
);
select throws_ok(
  $$ select api.reserve_media_upload('site/hero-12121212-1212-4121-8121-121212121212.jpg', 'image/jpeg', 1000) $$,
  '42501', null, 'an agency user cannot upload a hero image'
);

-- ---------------------------------------------------------------- audit (rule 7, AC-13)
reset role;
select set_config('request.jwt.claims', '', true);

select results_eq(
  $$ select action, old_value ->> 'is_featured', new_value ->> 'is_featured', actor_role from public.audit_log
     where entity_type = 'trip' and entity_id = 'c0000000-0000-4000-8000-000000000003'
       and action = 'trip.updated' and new_value ? 'is_featured' $$,
  $$ values ('trip.updated', 'false', 'true', 'admin') $$,
  'featuring a trip writes one trip.updated entry with the old and new flag'
);
select results_eq(
  $$ select action, new_value ->> 'tagline' from public.audit_log
     where entity_type = 'agency' and entity_id = 'a0000000-0000-4000-8000-000000000001' and new_value ? 'tagline' $$,
  $$ values ('agency.updated', 'Nile cruise operator') $$,
  'setting an agency title writes one agency.updated entry'
);
select results_eq(
  $$ select l.action, l.new_value ->> 'image_path' like 'destinations/%' from public.audit_log l
     join public.destinations d on d.id::text = l.entity_id
     where l.entity_type = 'destination' and d.slug = 'dahab' and l.new_value ? 'image_path'
       and l.id > (select last_id from audit_baseline) $$,
  $$ values ('destination.updated', true) $$,
  'setting a destination image writes one destination.updated entry (refused attempts write none)'
);
select results_eq(
  $$ select action, entity_id, old_value ->> 'hero_image_path', new_value ->> 'hero_image_path' from public.audit_log
     where entity_type = 'site_settings' and id > (select last_id from audit_baseline) order by id $$,
  $$ values
       ('site_settings.updated', 'true', null, 'site/hero-11111111-1111-4111-8111-111111111111.jpg'),
       ('site_settings.updated', 'true', 'site/hero-11111111-1111-4111-8111-111111111111.jpg', null) $$,
  'setting and removing the hero image each write one site_settings.updated entry'
);
select ok(
  (select count(*) from public.audit_log where entity_type = 'agency' and new_value ? 'tagline')
    = (select count(*) from public.audit_log where entity_type = 'agency' and old_value ? 'tagline'),
  'agency title entries carry both the old and the new value'
);

-- ---------------------------------------------------------------- anonymous reads (AC-14)
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

select throws_ok('select * from public.site_settings', '42501', null, 'anon cannot select * from the site settings');
select results_eq(
  $$ select hero_image_path from public.site_settings $$,
  $$ values (null::text) $$,
  'anon reads the hero image path'
);
select results_eq(
  $$ select image_path like 'destinations/%' from public.destinations where slug = 'dahab' $$,
  'values (true)',
  'anon reads a destination image path'
);
select results_eq(
  $$ select tagline from public.agencies where id = 'a0000000-0000-4000-8000-000000000001' $$,
  $$ values ('Nile cruise operator') $$,
  'anon reads an active agency''s title'
);
select results_eq(
  $$ select id, is_featured from public.trips where id::text like 'c0000000-%' order by id $$,
  $$ values
       ('c0000000-0000-4000-8000-000000000001'::uuid, false),
       ('c0000000-0000-4000-8000-000000000002'::uuid, false),
       ('c0000000-0000-4000-8000-000000000003'::uuid, true),
       ('c0000000-0000-4000-8000-000000000004'::uuid, false),
       ('c0000000-0000-4000-8000-000000000008'::uuid, false) $$,
  'anon sees the flag on visible trips only; the flagged draft stays invisible'
);
select throws_ok('select * from public.trips', '42501', null, 'anon still cannot select * from trips');
select throws_ok('select * from public.agencies', '42501', null, 'anon still cannot select * from agencies');

-- ---------------------------------------------------------------- next open date (AC-3)
select results_eq(
  $$ select trip_id, has_open_dates, departure_id, available_seats
     from api.trips_next_departures(array[
       'c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002',
       'c0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000004',
       'c0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000006',
       'c0000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-000000000008'
     ]::uuid[], 24)
     order by trip_id $$,
  $$ values
       ('c0000000-0000-4000-8000-000000000001'::uuid, true, 'f0000000-0000-4000-8000-000000000003'::uuid, 7),
       ('c0000000-0000-4000-8000-000000000002'::uuid, true, null::uuid, null::integer),
       ('c0000000-0000-4000-8000-000000000003'::uuid, false, null::uuid, null::integer),
       ('c0000000-0000-4000-8000-000000000004'::uuid, true, 'f0000000-0000-4000-8000-000000000007'::uuid, 5),
       ('c0000000-0000-4000-8000-000000000008'::uuid, true, null::uuid, null::integer) $$,
  'one row per visible trip: first open date with seats, sold out, no dates, and the 60 date window; none for draft, unpublished, or hidden trips'
);
select results_eq(
  $$ select departure_id, available_seats from api.trips_next_departures(array['c0000000-0000-4000-8000-000000000001']::uuid[], null) $$,
  $$ values ('f0000000-0000-4000-8000-000000000003'::uuid, 7) $$,
  'an empty cutoff means 24 hours'
);
select results_eq(
  $$ select departure_id, available_seats from api.trips_next_departures(array['c0000000-0000-4000-8000-000000000001']::uuid[], -100) $$,
  $$ values ('f0000000-0000-4000-8000-000000000002'::uuid, 10) $$,
  'a negative cutoff counts as 0 hours, never as the past'
);
select results_eq(
  $$ select departure_id, available_seats from api.trips_next_departures(array['c0000000-0000-4000-8000-000000000001']::uuid[], 1000) $$,
  $$ values ('f0000000-0000-4000-8000-000000000004'::uuid, 2) $$,
  'a cutoff above 168 hours counts as 168'
);
select results_eq(
  $$ select departs_at > now() + interval '24 hours' from api.trips_next_departures(array['c0000000-0000-4000-8000-000000000004']::uuid[], 24) $$,
  'values (true)',
  'the date returned is after the cutoff'
);
select is_empty(
  $$ select 1 from api.trips_next_departures(array[]::uuid[], 24) $$,
  'no ids, no rows'
);
select is_empty(
  $$ select 1 from api.trips_next_departures(null, 24) $$,
  'a missing id list returns no rows'
);
select is(
  pg_temp.error_message($$ select * from api.trips_next_departures(array(select gen_random_uuid() from generate_series(1, 49)), 24) $$),
  'too_many_ids',
  'more than 48 ids are refused'
);
select lives_ok(
  $$ select * from api.trips_next_departures(array(select gen_random_uuid() from generate_series(1, 48)), 24) $$,
  'exactly 48 ids are fine'
);
select is_empty(
  $$ select 1 from api.trips_next_departures(array['f0000000-0000-4000-8000-000000000003']::uuid[], 24) $$,
  'a departure id instead of a trip id finds nothing'
);

-- An admin's session gets no execute right: public pages read as anon.
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;
select throws_ok(
  $$ select * from api.trips_next_departures(array['c0000000-0000-4000-8000-000000000001']::uuid[], 24) $$,
  '42501', null, 'a signed in caller cannot run the next dates function'
);

-- ---------------------------------------------------------------- the seat count stays the checkout's
reset role;
select set_config('request.jwt.claims', '', true);

select results_eq(
  $$ select c.available from private.departure_seat_counts('f0000000-0000-4000-8000-000000000003') c $$,
  'values (7)',
  'the card count equals the checkout''s own seat count (rule 1)'
);
select results_eq(
  $$ select count(*)::int from public.departures where trip_id = 'c0000000-0000-4000-8000-000000000008' and status = 'scheduled' $$,
  'values (61)',
  'the window trip has 61 scheduled dates (fixture check)'
);

-- A live hold counts against the card exactly as against checkout.
set local session_replication_role = replica;
select pg_temp.fixture_booking('b0000000-0000-4000-8000-000000000004', 'BK-DSC004', 'f0000000-0000-4000-8000-000000000007', 'CHECKOUT_HOLD', 5, now() + interval '10 minutes');
set local session_replication_role = origin;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select results_eq(
  $$ select has_open_dates, departure_id from api.trips_next_departures(array['c0000000-0000-4000-8000-000000000004']::uuid[], 24) $$,
  $$ values (true, null::uuid) $$,
  'a live hold on the last seats makes the trip sold out on its card'
);
reset role;

-- ---------------------------------------------------------------- schema shape
select col_not_null('public', 'trips', 'is_featured', 'is_featured is never empty');
select col_default_is('public', 'trips', 'is_featured', 'false', 'trips are not featured by default');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.site_settings'::regclass),
  'row level security is on for the site settings'
);
select has_trigger('public', 'site_settings', 'site_settings_audit', 'the site settings are audited');

select * from finish();
rollback;
