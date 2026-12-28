-- Spec 0024 (a price per date, owner 2026-12-21), AC-1 to AC-5 and AC-11, rules 1, 2, 3, 7: a date's
-- own prices (ranges, whole pounds, the child rule), the conflict check from both sides, edits while a
-- date has holds, refusals on cancelled and departed dates, the hold and its snapshot at the date's
-- price, the public reads, and the audit trail.
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

-- ---------------------------------------------------------------- fixtures (no guards)
set local session_replication_role = replica;
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000184b1', 'dp.one@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000184b2', 'dp.two@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000001841', 'dp-one', 'DP One'),
  ('a0000000-0000-4000-8000-000000001842', 'dp-two', 'DP Two');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000184b1', 'agency', 'a0000000-0000-4000-8000-000000001841', 'dp.one@test.local', 'One', false),
  ('00000000-0000-4000-8000-0000000184b2', 'agency', 'a0000000-0000-4000-8000-000000001842', 'dp.two@test.local', 'Two', false);
-- Spec 0028: an agency login sells only once its payout details exist (sample number, nobody's).
insert into public.agency_payout_details (agency_id, method, account_name, account, created_by) values
  ('a0000000-0000-4000-8000-000000001841', 'vodafone_cash', 'Sample Agency', '01000000000', '00000000-0000-4000-8000-0000000184b1'),
  ('a0000000-0000-4000-8000-000000001842', 'vodafone_cash', 'Sample Agency', '01000000000', '00000000-0000-4000-8000-0000000184b2');
-- t1: adult 1,500, child 900 up to age 11; t2: adult 1,000, no child price.
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, child_price_per_person_piasters, child_max_age, duration_hours, pickup_area,
  status, first_published_at, published_at)
select v.id::uuid, 'a0000000-0000-4000-8000-000000001841', d.id, v.slug, v.slug, 'Summary', 'Description',
  v.adult, v.child, v.age, 4, 'Dahab', 'published', now(), now()
from (values
  ('c0000000-0000-4000-8000-000000001841', 'dp-trip-one', 150000, 90000, 11),
  ('c0000000-0000-4000-8000-000000001842', 'dp-trip-two', 100000, null, null)
) as v(id, slug, adult, child, age)
cross join (select id from public.destinations where slug = 'dahab') d;
insert into public.trip_media (trip_id, kind, storage_path, width, height) values
  ('c0000000-0000-4000-8000-000000001841', 'photo', 'trips/c0000000-0000-4000-8000-000000001841/e0000000-0000-4000-8000-000000001841.jpg', 800, 600),
  ('c0000000-0000-4000-8000-000000001842', 'photo', 'trips/c0000000-0000-4000-8000-000000001842/e0000000-0000-4000-8000-000000001842.jpg', 800, 600);
-- A date of t1 that has already left (the guard refuses past times).
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000001849', 'c0000000-0000-4000-8000-000000001841', now() - interval '1 day', 10);
set local session_replication_role = origin;

-- The date of a trip on a Cairo day this many days ahead.
create function pg_temp.dep(p_trip uuid, p_days integer) returns uuid language sql as $$
  select d.id from public.departures d
  where d.trip_id = p_trip and (d.departs_at at time zone 'Africa/Cairo')::date = current_date + p_days
$$;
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
-- A hold with the pilot settings, as the checkout calls it.
create function pg_temp.hold(p_dep uuid, p_adults integer, p_children integer, p_client text)
returns uuid language sql as $$
  select h.booking_id
  from api.checkout_create_hold(p_dep, p_adults, p_children, p_client, 'en', 10, 24, 10, 5, 0, 24, null) h
$$;
grant execute on function pg_temp.dep(uuid, integer), pg_temp.error_detail(text) to authenticated, anon;

-- ---------------------------------------------------------------- AC-1: columns
select col_type_is('public', 'departures', 'adult_price_piasters', 'integer', 'a date has its own adult price column');
select col_type_is('public', 'departures', 'child_price_piasters', 'integer', 'and its own child price column');

-- ---------------------------------------------------------------- AC-1 to AC-3: the agency writes
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000184b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

select lives_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001841', array[current_date + 5], '07:00', 10, 100000, null) $$,
  'an agency adds a date with its own adult price'
);
select results_eq(
  $$ select adult_price_piasters, child_price_piasters from api.admin_trip_departures('c0000000-0000-4000-8000-000000001841')
     where id = pg_temp.dep('c0000000-0000-4000-8000-000000001841', 5) $$,
  $$ values (100000, null::integer) $$,
  'the agency reads the date''s own prices (an empty child price follows the trip)'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001841', array[current_date + 6], '07:00', 10, 80000, null) $$,
  'P0001', 'date_price_conflict', 'a date whose adult price falls below the child price it follows is refused'
);
select is(
  pg_temp.error_detail($$ select public.create_departures('c0000000-0000-4000-8000-000000001841', array[current_date + 6], '07:00', 10, 80000, null) $$)::jsonb ->> 'date',
  (current_date + 6)::text,
  'and the conflict names the date'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001841', array[current_date + 6], '07:00', 10, 100000, 120000) $$,
  'P0001', 'date_price_conflict', 'a date''s own child price above its own adult price is refused'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001842', array[current_date + 5], '07:00', 10, 120000, 50000) $$,
  'P0001', 'no_child_price', 'a child price on a date of a trip without one is refused'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001841', array[current_date + 8], '07:00', 10, 100050, null) $$,
  '23514', null, 'a price that is not whole pounds is refused'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001842', array[current_date + 8], '07:00', 10, 0, null) $$,
  '23514', null, 'a price below one pound is refused'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001841', array[current_date + 8], '07:00', 10, 100000100, null) $$,
  '23514', null, 'a price above one million pounds is refused'
);
select lives_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001842', array[current_date + 5, current_date + 7], '07:00', 10, 120000, null) $$,
  'several dates take one price together'
);
select lives_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001841', array[current_date + 9], '07:00', 10) $$,
  'a date without prices follows the trip (the old call still works)'
);
select lives_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001841', array[current_date + 10], '07:00', 10, 200000, 100000) $$,
  'a date with both prices'
);

-- AC-2, the trip side: a trip change that would leave a date asking more for a child is refused.
-- (Without a login: an agency changes prices through the form, spec 0031.)
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok(
  $$ update public.trips set child_price_per_person_piasters = 120000 where id = 'c0000000-0000-4000-8000-000000001841' $$,
  'P0001', 'date_price_conflict', 'raising the trip''s child price above a date''s own adult price is refused'
);
select is(
  pg_temp.error_detail($$ update public.trips set child_price_per_person_piasters = 120000 where id = 'c0000000-0000-4000-8000-000000001841' $$)::jsonb ->> 'date',
  (current_date + 5)::text,
  'and it names the earliest such date'
);
select lives_ok(
  $$ update public.trips set price_per_person_piasters = 160000 where id = 'c0000000-0000-4000-8000-000000001841' $$,
  'a trip price change that leaves every date valid passes'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000184b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

-- Another agency never changes these dates.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000184b2","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
select throws_ok(
  $$ select public.update_departure(pg_temp.dep('c0000000-0000-4000-8000-000000001841', 5), current_date + 5, '07:00', 10, 50000, null) $$,
  'P0001', 'not_found', 'another agency cannot price this agency''s date'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001841', array[current_date + 30], '07:00', 10, 50000, null) $$,
  '42501', null, 'nor add a priced date to its trip'
);

-- ---------------------------------------------------------------- AC-4: holds and snapshots
reset role;
select set_config('request.jwt.claims', '', true);

do $$ begin
  perform pg_temp.hold(pg_temp.dep('c0000000-0000-4000-8000-000000001841', 5), 2, 1, repeat('a', 64));
  perform pg_temp.hold(pg_temp.dep('c0000000-0000-4000-8000-000000001841', 9), 1, 1, repeat('b', 64));
  perform pg_temp.hold(pg_temp.dep('c0000000-0000-4000-8000-000000001842', 5), 2, 0, repeat('c', 64));
end $$;
select results_eq(
  $$ select b.adult_price_piasters, b.child_price_piasters, b.total_piasters from public.bookings b where b.client_hash = repeat('a', 64) $$,
  $$ values (100000, 90000, 290000) $$,
  'a hold takes the date''s own adult price and the trip''s child price it follows'
);
select results_eq(
  $$ select b.adult_price_piasters, b.child_price_piasters from public.bookings b where b.client_hash = repeat('b', 64) $$,
  $$ values (160000, 90000) $$,
  'a date without prices sells at the trip''s current price (it followed the change)'
);
select results_eq(
  $$ select b.adult_price_piasters, b.child_price_piasters, b.total_piasters from public.bookings b where b.client_hash = repeat('c', 64) $$,
  $$ values (120000, 120000, 240000) $$,
  'on a trip without a child price the child price is the date''s adult price'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000184b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select lives_ok(
  $$ select public.update_departure(pg_temp.dep('c0000000-0000-4000-8000-000000001841', 5), current_date + 5, '07:00', 10, 110000, 95000) $$,
  'a date''s prices change while it has a hold (owner decision 3)'
);
select lives_ok(
  $$ update public.departures set status = 'cancelled' where id = pg_temp.dep('c0000000-0000-4000-8000-000000001842', 7) $$,
  'the agency cancels a date'
);
select throws_ok(
  $$ select public.update_departure(pg_temp.dep('c0000000-0000-4000-8000-000000001842', 7), current_date + 7, '07:00', 10, 90000, null) $$,
  'P0001', 'invalid_transition', 'a cancelled date''s prices never change'
);
select throws_ok(
  $$ select public.update_departure('f0000000-0000-4000-8000-000000001849', current_date - 1, '07:00', 10, 90000, null) $$,
  'P0001', 'departure_departed', 'a departed date''s prices never change'
);
reset role;
select set_config('request.jwt.claims', '', true);

select results_eq(
  $$ select b.adult_price_piasters, b.total_piasters from public.bookings b where b.client_hash = repeat('a', 64) $$,
  $$ values (100000, 290000) $$,
  'the earlier hold keeps the prices it was held at'
);
do $$ begin perform pg_temp.hold(pg_temp.dep('c0000000-0000-4000-8000-000000001841', 5), 1, 1, repeat('d', 64)); end $$;
select results_eq(
  $$ select b.adult_price_piasters, b.child_price_piasters from public.bookings b where b.client_hash = repeat('d', 64) $$,
  $$ values (110000, 95000) $$,
  'a new hold takes the new prices'
);
select throws_ok(
  $$ insert into public.bookings (reference, trip_id, departure_id, agency_id, status, adults, children,
       adult_price_piasters, child_price_piasters, total_piasters, currency, commission_bps, departs_at,
       mandatory_fees, free_cancellation_hours, hold_expires_at, locale, client_hash)
     select 'BK-DP0000001', d.trip_id, d.id, 'a0000000-0000-4000-8000-000000001841', 'CHECKOUT_HOLD', 1, 0,
       160000, 90000, 160000, 'EGP', 0, d.departs_at, '[]', 24, now() + interval '10 minutes', 'en', repeat('e', 64)
     from public.departures d where d.id = pg_temp.dep('c0000000-0000-4000-8000-000000001841', 5) $$,
  'P0001', 'invalid_snapshot', 'a booking at the trip price on a date with its own price is refused'
);

-- ---------------------------------------------------------------- AC-5: public reads
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select results_eq(
  $$ select adult_price_piasters, child_price_piasters from api.trip_departures('c0000000-0000-4000-8000-000000001841', 24) order by departs_at $$,
  $$ values (110000, 95000), (160000, 90000), (200000, 100000) $$,
  'anon reads each open date''s selling prices'
);
select results_eq(
  $$ select min_adult_piasters, max_adult_piasters from api.trip_price_ranges(24)
     where trip_id = 'c0000000-0000-4000-8000-000000001841' $$,
  $$ values (110000, 200000) $$,
  'anon reads the lowest and highest open adult price of a trip'
);
select results_eq(
  $$ select min_adult_piasters, max_adult_piasters from api.trip_price_ranges(24)
     where trip_id = 'c0000000-0000-4000-8000-000000001842' $$,
  $$ values (120000, 120000) $$,
  'a cancelled date is left out of the range'
);
reset role;
select set_config('request.jwt.claims', '', true);

-- A sold out date is left out of the range.
update public.departures set allocated_seats = 0 where id = pg_temp.dep('c0000000-0000-4000-8000-000000001841', 10);
set local role anon;
select results_eq(
  $$ select max_adult_piasters from api.trip_price_ranges(24) where trip_id = 'c0000000-0000-4000-8000-000000001841' $$,
  $$ values (160000) $$,
  'a sold out date is left out of the range'
);
reset role;

-- ---------------------------------------------------------------- audit (rule 7)
select results_eq(
  $$ select count(*)::int from public.audit_log
     where action = 'departure.created' and entity_id = pg_temp.dep('c0000000-0000-4000-8000-000000001841', 5)::text
       and new_value ->> 'adult_price_piasters' = '100000' $$,
  'values (1)',
  'a date''s own price is in its created entry'
);
select results_eq(
  $$ select count(*)::int from public.audit_log
     where action = 'departure.updated' and entity_id = pg_temp.dep('c0000000-0000-4000-8000-000000001841', 5)::text
       and old_value ->> 'adult_price_piasters' = '100000' and new_value ->> 'adult_price_piasters' = '110000'
       and new_value ->> 'child_price_piasters' = '95000' $$,
  'values (1)',
  'a price change records the old and new prices'
);
select results_eq(
  $$ select count(*)::int from public.audit_log
     where action = 'departure.updated' and entity_id = pg_temp.dep('c0000000-0000-4000-8000-000000001841', 5)::text $$,
  'values (1)',
  'refused changes write no entry'
);

-- ---------------------------------------------------------------- review fixes (2026-12-21)
-- A trip that stops pricing children drops its upcoming dates' own child prices, audited. (Without a
-- login: an agency changes prices through the form, spec 0031.)
select set_config('request.jwt.claims', '', true);
select lives_ok(
  $$ update public.trips set child_max_age = null, child_price_per_person_piasters = null
     where id = 'c0000000-0000-4000-8000-000000001841' $$,
  'the trip''s child price is removed'
);
reset role;
select results_eq(
  $$ select count(*)::int from public.departures
     where trip_id = 'c0000000-0000-4000-8000-000000001841' and child_price_piasters is not null
       and status = 'scheduled' and departs_at > now() $$,
  'values (0)',
  'its upcoming dates lose their own child prices too'
);
select results_eq(
  $$ select count(*)::int from public.audit_log
     where action = 'departure.updated' and entity_id = pg_temp.dep('c0000000-0000-4000-8000-000000001841', 5)::text
       and old_value ->> 'child_price_piasters' = '95000' and new_value ->> 'child_price_piasters' is null $$,
  'values (1)',
  'and each cleared date is audited'
);

-- A trip that is not published has no public range.
set local session_replication_role = replica;
update public.trips set status = 'draft', published_at = null, first_published_at = null where id = 'c0000000-0000-4000-8000-000000001842';
set local session_replication_role = origin;
set local role anon;
select is_empty(
  $$ select 1 from api.trip_price_ranges(24) where trip_id = 'c0000000-0000-4000-8000-000000001842' $$,
  'a trip that is not published has no range'
);
reset role;

select * from finish();
rollback;
