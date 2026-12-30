-- Spec 0004 slice 03, AC-1 to AC-8 and AC-10, rules 1 and 7: departures, their guards, the Cairo
-- time conversion, the admin and public seat reads, the trip child price, and the audit entries.
-- Refusals caused by real held or confirmed seats need bookings and are tested with slice 04.
begin;
create extension if not exists pgtap with schema extensions;
select plan(72);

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
-- Spec 0028: an agency login sells only once its payout details exist (sample number, nobody's).
insert into public.agency_payout_details (agency_id, method, account_name, account, created_by) values
  ('a0000000-0000-4000-8000-000000000001', 'vodafone_cash', 'Sample Agency', '01000000000', '00000000-0000-4000-8000-0000000000b1');

-- c1 published (agency one), c2 draft (agency one), c4 published by agency three, then disabled.
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select v.id::uuid, v.agency::uuid, d.id, v.slug, v.title, 'Summary', 'Description', 150000, 8, 'Dahab center'
from (values
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'dep-published', 'Published'),
  ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'dep-draft', 'Draft'),
  ('c0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000003', 'dep-hidden', 'Hidden')
) as v(id, agency, slug, title)
cross join (select id from public.destinations where slug = 'dahab') d;

insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  select 'media', format('trips/%s/e0000000-0000-4000-8000-00000000000%s.jpg', t, n), '{"mimetype": "image/jpeg", "size": 2000}'
  from (values
    ('c0000000-0000-4000-8000-000000000001', '1'),
    ('c0000000-0000-4000-8000-000000000004', '4')
  ) as v(t, n)
) as f(bucket_id, name, metadata);

insert into public.trip_media (id, trip_id, kind, storage_path, width, height)
select format('d0000000-0000-4000-8000-00000000000%s', n)::uuid, t::uuid, 'photo',
  format('trips/%s/e0000000-0000-4000-8000-00000000000%s.jpg', t, n), 1600, 1200
from (values
  ('c0000000-0000-4000-8000-000000000001', '1'),
  ('c0000000-0000-4000-8000-000000000004', '4')
) as v(t, n);

update public.trips set status = 'published'
  where id in ('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004');
update public.agencies set disabled_at = now(), disabled_reason = 'Test: disabled agency'
  where id = 'a0000000-0000-4000-8000-000000000003';

-- A departure that has already left. Triggers are skipped (the guard refuses past times), so it
-- leaves no audit entry.
set local session_replication_role = replica;
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', now() - interval '2 days', 10);
set local session_replication_role = origin;

-- The id of trip c1's departure on the Cairo date current_date + n (read under the caller's RLS).
create function pg_temp.dep(n integer) returns uuid language sql stable as $$
  select id from public.departures
  where trip_id = 'c0000000-0000-4000-8000-000000000001'
    and (departs_at at time zone 'Africa/Cairo')::date = current_date + n
$$;

-- The DETAIL of the error a statement raises, or null when it succeeds.
create function pg_temp.error_detail(q text) returns text language plpgsql as $$
declare
  d text;
begin
  execute q;
  return null;
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return d;
end;
$$;

-- ---------------------------------------------------------------- privileges (AC-7, rule 3)
select ok(not has_table_privilege('anon', 'public.departures', 'select'), 'anon cannot read the departures table');
select ok(not has_table_privilege('anon', 'public.departures', 'insert'), 'anon cannot insert departures');
select ok(not has_table_privilege('authenticated', 'public.departures', 'delete'), 'nobody may delete departures');
select ok(has_function_privilege('anon', 'api.trip_departures(uuid, integer)', 'execute'), 'anon may read public departures through the function');
select ok(not has_function_privilege('anon', 'public.create_departures(uuid, date[], time, integer, integer, integer, uuid, time[])', 'execute'), 'anon cannot create departures');
select ok(not has_function_privilege('anon', 'public.update_departure(uuid, date, time, integer, integer, integer)', 'execute'), 'anon cannot update departures');
select ok(not has_function_privilege('anon', 'api.admin_trip_departures(uuid)', 'execute'), 'anon cannot read the admin seat view');
select ok(not has_function_privilege('authenticated', 'private.departure_seat_counts(uuid)', 'execute'), 'nobody calls the seat counter directly');
select ok(not has_function_privilege('authenticated', 'private.guard_departures()', 'execute'), 'nobody calls the departures guard directly');
select ok(has_column_privilege('anon', 'public.trips', 'child_price_per_person_piasters', 'select'), 'anon may read the child price');
select ok(has_column_privilege('anon', 'public.trips', 'child_max_age', 'select'), 'anon may read the child age');

-- ---------------------------------------------------------------- admin: create (AC-1, AC-2)
-- Spec 0011: an admin session passed the authenticator (aal2) and still exists in auth.sessions.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', now(), now(), 'aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;

select results_eq(
  $$ select count(*)::int from public.create_departures('c0000000-0000-4000-8000-000000000001',
       array[current_date + 5, current_date + 6, current_date + 7], '07:00', 10) $$,
  'values (3)',
  'several dates at once create one departure each'
);
select results_eq(
  $$ select count(*)::int from public.departures
     where trip_id = 'c0000000-0000-4000-8000-000000000001'
       and (departs_at at time zone 'Africa/Cairo')::time = '07:00' and status = 'scheduled'
       and allocated_seats = 10 and created_by = '00000000-0000-4000-8000-0000000000a1' $$,
  'values (3)',
  'each is scheduled at 07:00 Cairo time with 10 seats, created by the admin'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000000001', array[current_date - 1], '07:00', 5) $$,
  'P0001', 'departure_in_past', 'a date in the past is refused'
);
select is(
  pg_temp.error_detail($$ select public.create_departures('c0000000-0000-4000-8000-000000000001', array[current_date - 1], '07:00', 5) $$)::jsonb ->> 'date',
  (current_date - 1)::text,
  'the refusal names the failing date'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000000001', array[current_date + 20, current_date + 5], '07:00', 5) $$,
  'P0001', 'departure_exists', 'a date that already has a departure at that time is refused'
);
select results_eq(
  $$ select count(*)::int from public.departures
     where trip_id = 'c0000000-0000-4000-8000-000000000001'
       and (departs_at at time zone 'Africa/Cairo')::date = current_date + 20 $$,
  'values (0)',
  'a refused batch saves nothing'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000000001', array[current_date + 21, current_date + 21], '07:00', 5) $$,
  'P0001', 'departure_exists', 'the same date twice in one batch is refused'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000000001',
       array(select current_date + g from generate_series(30, 60) g), '07:00', 5) $$,
  'P0001', 'too_many_dates', 'more than 30 dates are refused'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000000001', array[current_date + 22], '07:00', 0) $$,
  'P0001', 'invalid_seats', 'a new departure needs at least 1 seat'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000000001', array[current_date + 22], '07:00', 501) $$,
  'P0001', 'invalid_seats', 'a departure holds at most 500 seats'
);
-- Egypt's daylight saving: clocks jump from 00:00 to 01:00 on the last Friday of April and fall
-- back from 24:00 to 23:00 on the last Thursday of October.
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000000001', array['2027-04-30'::date], '00:30', 5) $$,
  'P0001', 'invalid_local_time', 'a Cairo time skipped by the spring clock change is refused'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000000001', array['2027-10-28'::date], '23:30', 5) $$,
  'P0001', 'invalid_local_time', 'a Cairo time that happens twice in autumn is refused'
);
select lives_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000000002', array[current_date + 5], '08:00', 5) $$,
  'an admin can add departures to a draft trip'
);
select lives_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000000004', array[current_date + 5], '08:00', 5) $$,
  'an admin can add departures to a trip of a disabled agency'
);
select lives_ok(
  $$ insert into public.departures (trip_id, departs_at, allocated_seats)
     values ('c0000000-0000-4000-8000-000000000001', now() + interval '20 hours', 8) $$,
  'a departure inside the sales cutoff can still be created'
);

-- ---------------------------------------------------------------- admin: change (AC-3, AC-4, AC-5)
select lives_ok(
  $$ select public.update_departure(pg_temp.dep(5), current_date + 5, '07:00', 20) $$,
  'seats can be raised'
);
select results_eq(
  $$ select allocated_seats from public.departures where id = pg_temp.dep(5) $$,
  'values (20)',
  'the new seat count is stored'
);
select throws_ok(
  $$ select public.update_departure(pg_temp.dep(5), current_date + 5, '07:00', 501) $$,
  'P0001', 'invalid_seats', 'seats never go above 500'
);
select lives_ok(
  $$ select public.update_departure(pg_temp.dep(5), current_date + 5, '07:00', 0) $$,
  'with nothing sold or held, seats can go down to 0'
);
select lives_ok(
  $$ select public.update_departure(pg_temp.dep(5), current_date + 5, '09:00', 0) $$,
  'with nothing sold or held, the time can change'
);
select results_eq(
  $$ select (departs_at at time zone 'Africa/Cairo')::time from public.departures where id = pg_temp.dep(5) $$,
  $$ values ('09:00'::time) $$,
  'the new time is stored in Cairo time'
);
select throws_ok(
  $$ select public.update_departure(pg_temp.dep(5), current_date + 6, '07:00', 0) $$,
  'P0001', 'departure_exists', 'moving onto another scheduled departure is refused'
);
select throws_ok(
  $$ select public.update_departure(pg_temp.dep(5), current_date - 1, '07:00', 0) $$,
  'P0001', 'departure_in_past', 'moving into the past is refused'
);
select lives_ok(
  $$ update public.departures set status = 'cancelled' where id = pg_temp.dep(7) $$,
  'an empty departure can be cancelled'
);
select isnt(
  (select cancelled_at from public.departures where id = pg_temp.dep(7)),
  null,
  'cancelling records the time'
);
select throws_ok(
  $$ select public.update_departure(pg_temp.dep(7), current_date + 7, '07:00', 30) $$,
  'P0001', 'invalid_transition', 'a cancelled departure is read only'
);
select throws_ok(
  $$ update public.departures set status = 'scheduled' where id = pg_temp.dep(7) $$,
  'P0001', 'invalid_transition', 'cancelling is final'
);
select lives_ok(
  $$ update public.departures set cancelled_at = now() where id = pg_temp.dep(6) $$,
  'writing cancelled_at directly is not an error'
);
select is(
  (select cancelled_at from public.departures where id = pg_temp.dep(6)),
  null,
  'but cancelled_at changes only through cancelling'
);
select throws_ok(
  $$ update public.departures set trip_id = 'c0000000-0000-4000-8000-000000000002' where id = pg_temp.dep(6) $$,
  'P0001', 'immutable_column', 'a departure never changes trip'
);
select throws_ok(
  $$ update public.departures set allocated_seats = 5 where id = 'f0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'departure_departed', 'a departure that has left cannot change'
);
select throws_ok(
  $$ delete from public.departures where id = pg_temp.dep(6) $$,
  '42501', null, 'departures are never deleted'
);

-- ---------------------------------------------------------------- admin seat view (AC-6)
select results_eq(
  $$ select count(*)::int from api.admin_trip_departures('c0000000-0000-4000-8000-000000000001') $$,
  'values (5)',
  'the admin view lists every departure: upcoming, cancelled, inside the cutoff, and departed'
);
select results_eq(
  $$ select allocated_seats, confirmed_seats, held_seats, available_seats, departed
     from api.admin_trip_departures('c0000000-0000-4000-8000-000000000001')
     where id = pg_temp.dep(6) $$,
  $$ values (10, 0, 0, 10, false) $$,
  'with no bookings, available equals allocated'
);
select results_eq(
  $$ select departed, status from api.admin_trip_departures('c0000000-0000-4000-8000-000000000001')
     where id = 'f0000000-0000-4000-8000-000000000001' $$,
  $$ values (true, 'scheduled') $$,
  'a departure that has left is flagged by the database clock'
);

-- ---------------------------------------------------------------- child price (AC-8)
select throws_ok(
  $$ update public.trips set child_price_per_person_piasters = 90000 where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'a child price needs a child age'
);
select throws_ok(
  $$ update public.trips set child_max_age = 11 where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'a child age needs a child price'
);
select throws_ok(
  $$ update public.trips set child_price_per_person_piasters = 160000, child_max_age = 11
     where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'the child price is never above the adult price'
);
select throws_ok(
  $$ update public.trips set child_price_per_person_piasters = 90000, child_max_age = 18
     where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'the child age is at most 17'
);
select lives_ok(
  $$ update public.trips set child_price_per_person_piasters = 90000, child_max_age = 11
     where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'a child price with an age saves'
);
select throws_ok(
  $$ update public.trips set price_per_person_piasters = 80000 where id = 'c0000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'the adult price cannot drop below the child price'
);

-- ---------------------------------------------------------------- agency user (rule 3)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

-- Owner 2026-12-11: an agency reads and writes its own trips' departures only.
select is_empty(
  $$ select id from public.departures where trip_id <> all (array['c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002']::uuid[]) $$,
  'an agency user reads no other agency''s departures'
);
select isnt_empty(
  $$ select id from api.admin_trip_departures('c0000000-0000-4000-8000-000000000001') $$,
  'the seat view returns the agency''s own trip'
);
select is_empty(
  $$ select id from api.admin_trip_departures('c0000000-0000-4000-8000-000000000004') $$,
  'the seat view returns nothing for another agency''s trip'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000000004', array[current_date + 9], '07:00', 5) $$,
  '42501', null, 'an agency user cannot create departures for another agency''s trip'
);
select lives_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000000002', array[current_date + 9], '07:00', 5) $$,
  'an agency user creates departures for its own draft trip'
);

-- ---------------------------------------------------------------- public read (AC-7)
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;

select results_eq(
  $$ select available_seats from api.trip_departures('c0000000-0000-4000-8000-000000000001', 24) $$,
  'values (0), (10)',
  'the public sees scheduled departures beyond the cutoff, soonest first, with real seats'
);
select results_eq(
  $$ select count(*)::int from api.trip_departures('c0000000-0000-4000-8000-000000000001', -5) $$,
  'values (3)',
  'a negative cutoff is treated as 0 (the departure inside 24 hours appears, cancelled and departed never do)'
);
select results_eq(
  $$ select count(*)::int from api.trip_departures('c0000000-0000-4000-8000-000000000001', 100000) $$,
  'values (0)',
  'a huge cutoff is capped at 168 hours'
);
select is_empty(
  $$ select id from api.trip_departures('c0000000-0000-4000-8000-000000000002', 24) $$,
  'a draft trip shows no departures'
);
select is_empty(
  $$ select id from api.trip_departures('c0000000-0000-4000-8000-000000000004', 24) $$,
  'a trip of a disabled agency shows no departures'
);
select throws_ok($$ select id from public.departures $$, '42501', null, 'anon cannot read the table directly');
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000000001', array[current_date + 9], '07:00', 5) $$,
  '42501', null, 'anon cannot create departures'
);
select results_eq(
  $$ select child_price_per_person_piasters, child_max_age from public.trips where slug = 'dep-published' $$,
  $$ values (90000, 11::smallint) $$,
  'anon reads the child price of a published trip'
);

-- ---------------------------------------------------------------- audit (AC-10, rule 7)
reset role;
select set_config('request.jwt.claims', '', true);

select results_eq(
  $$ select count(*)::int from public.audit_log
     where action = 'departure.created' and actor_role = 'admin'
       and entity_id in (select id::text from public.departures where trip_id = 'c0000000-0000-4000-8000-000000000001') $$,
  'values (4)',
  'each created departure of the trip is audited once (the departed fixture skipped triggers)'
);
select results_eq(
  $$ select count(*)::int from public.audit_log
     where action = 'departure.updated' and entity_id = pg_temp.dep(5)::text $$,
  'values (3)',
  'each saved change writes one departure.updated entry, refusals write none'
);
select results_eq(
  $$ select count(*)::int from public.audit_log
     where action = 'departure.updated' and entity_id = pg_temp.dep(5)::text
       and old_value ->> 'allocated_seats' = '10' and new_value ->> 'allocated_seats' = '20' $$,
  'values (1)',
  'the seat change records the old and new values'
);
select results_eq(
  $$ select count(*)::int from public.audit_log
     where action = 'departure.cancelled' and entity_id = pg_temp.dep(7)::text $$,
  'values (1)',
  'cancelling writes departure.cancelled'
);
select results_eq(
  $$ select count(*)::int from public.audit_log
     where action = 'trip.updated' and entity_id = 'c0000000-0000-4000-8000-000000000001'
       and new_value ->> 'child_price_per_person_piasters' = '90000' and new_value ->> 'child_max_age' = '11' $$,
  'values (1)',
  'the child price change is audited as trip.updated'
);

-- ---------------------------------------------------------------- draft delete cascades
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;
select lives_ok(
  $$ delete from public.trips where id = 'c0000000-0000-4000-8000-000000000002' $$,
  'a never published draft with a departure can still be deleted'
);
select is_empty(
  $$ select id from public.departures where trip_id = 'c0000000-0000-4000-8000-000000000002' $$,
  'its departures go with it'
);

select * from finish();
rollback;
