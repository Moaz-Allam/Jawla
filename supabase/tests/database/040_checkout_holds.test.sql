-- Spec 0004 slice 04, AC-12 to AC-18, rules 1, 2, 3, 5, 7: bookings as seat holds, the hold function
-- (check order, snapshots, references), traveler details, cancel and expiry without a job, the
-- per address rate limit, the abandoned checkout purge, who may read and write what, the booking
-- guard, and the departure guards counting real holds and confirmed seats (left over from 030).
-- Races between sessions live in 041.
begin;
create extension if not exists pgtap with schema extensions;
select plan(112);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin.a@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b1', 'user.one@test.local', 'authenticated', 'authenticated');

insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000001', 'agency-one', 'Agency One'),
  ('a0000000-0000-4000-8000-000000000002', 'agency-two', 'Agency Two');

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin', null, 'admin.a@test.local', 'Admin A', false),
  ('00000000-0000-4000-8000-0000000000b1', 'agency', 'a0000000-0000-4000-8000-000000000001', 'user.one@test.local', 'User One', false);

-- c1 published with a child price and fees; c2 published, no child price; c3 draft; c4 published by
-- agency two, which is disabled below.
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area, extra_costs)
select v.id::uuid, v.agency::uuid, d.id, v.slug, v.title, 'Summary', 'Description', 150000, 8, 'Dahab center', v.costs::jsonb
from (values
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'hold-one', 'Hold one',
   '[{"label": "Park fee", "mandatory": true, "per": "person", "amount_piasters": 30000},
     {"label": "Snorkel rental", "mandatory": false, "per": "booking", "amount_piasters": 10000},
     {"label": "Boat fee", "mandatory": true, "per": "booking", "amount_piasters": 50000}]'),
  ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'hold-two', 'Hold two', '[]'),
  ('c0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'hold-draft', 'Hold draft', '[]'),
  ('c0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000002', 'hold-hidden', 'Hold hidden', '[]')
) as v(id, agency, slug, title, costs)
cross join (select id from public.destinations where slug = 'dahab') d;

update public.trips set child_price_per_person_piasters = 90000, child_max_age = 11
  where id = 'c0000000-0000-4000-8000-000000000001';

insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  select 'media', format('trips/%s/e0000000-0000-4000-8000-00000000000%s.jpg', t, n), '{"mimetype": "image/jpeg", "size": 2000}'
  from (values
    ('c0000000-0000-4000-8000-000000000001', '1'),
    ('c0000000-0000-4000-8000-000000000002', '2'),
    ('c0000000-0000-4000-8000-000000000004', '4')
  ) as v(t, n)
) as f(bucket_id, name, metadata);

insert into public.trip_media (trip_id, kind, storage_path, width, height)
select t::uuid, 'photo', format('trips/%s/e0000000-0000-4000-8000-00000000000%s.jpg', t, n), 1600, 1200
from (values
  ('c0000000-0000-4000-8000-000000000001', '1'),
  ('c0000000-0000-4000-8000-000000000002', '2'),
  ('c0000000-0000-4000-8000-000000000004', '4')
) as v(t, n);

update public.trips set status = 'published'
  where id in ('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002',
               'c0000000-0000-4000-8000-000000000004');

insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000000011', 'c0000000-0000-4000-8000-000000000001', now() + interval '5 days', 10),
  ('f0000000-0000-4000-8000-000000000012', 'c0000000-0000-4000-8000-000000000001', now() + interval '20 hours', 10),
  ('f0000000-0000-4000-8000-000000000013', 'c0000000-0000-4000-8000-000000000001', now() + interval '6 days', 10),
  ('f0000000-0000-4000-8000-000000000014', 'c0000000-0000-4000-8000-000000000002', now() + interval '5 days', 3),
  ('f0000000-0000-4000-8000-000000000015', 'c0000000-0000-4000-8000-000000000003', now() + interval '5 days', 10),
  ('f0000000-0000-4000-8000-000000000016', 'c0000000-0000-4000-8000-000000000004', now() + interval '5 days', 10),
  ('f0000000-0000-4000-8000-000000000017', 'c0000000-0000-4000-8000-000000000001', now() + interval '7 days', 10),
  ('f0000000-0000-4000-8000-000000000018', 'c0000000-0000-4000-8000-000000000001', now() + interval '8 days', 10),
  ('f0000000-0000-4000-8000-00000000001a', 'c0000000-0000-4000-8000-000000000002', now() + interval '9 days', 10),
  ('f0000000-0000-4000-8000-00000000001b', 'c0000000-0000-4000-8000-000000000002', now() + interval '10 days', 10);
update public.departures set status = 'cancelled' where id = 'f0000000-0000-4000-8000-000000000013';
update public.agencies set disabled_at = now(), disabled_reason = 'Test: disabled agency'
  where id = 'a0000000-0000-4000-8000-000000000002';

-- A departure that has already left (the guard refuses past times, so triggers are skipped).
set local session_replication_role = replica;
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000000019', 'c0000000-0000-4000-8000-000000000001', now() - interval '1 day', 10);
set local session_replication_role = origin;

-- A booking row written directly (callers switch to replica mode first, so the guard and the audit
-- trigger are skipped): the given status, adults only, contacts set, prices from the trip.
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

-- A hold with the pilot settings (10 minutes, 24 hour cutoff, 10 travelers, 2 active per address).
create function pg_temp.hold(p_dep uuid, p_adults integer, p_children integer, p_client text)
returns uuid language sql as $$
  select h.booking_id
  from api.checkout_create_hold(p_dep, p_adults, p_children, p_client, 'en', 10, 24, 10, 2, 0, 24, 'ph-anon-1') h
$$;

-- Seats of a departure as the public trip page reads them.
create function pg_temp.available(p_dep uuid) returns integer language sql security definer as $$
  select c.available from private.departure_seat_counts(p_dep) c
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

create temporary table ids (name text primary key, id uuid);
create temporary table returned (booking_id uuid, booking_reference text, expires_at timestamptz);
grant all on ids, returned to service_role, authenticated;

-- ---------------------------------------------------------------- privileges (AC-18, rule 3)
select ok(not has_table_privilege('anon', 'public.bookings', 'select'), 'anon cannot read bookings');
select ok(not has_table_privilege('anon', 'public.booking_travelers', 'select'), 'anon cannot read travelers');
select ok(not has_table_privilege('anon', 'public.rate_limits', 'select'), 'anon cannot read rate limits');
select ok(
  not has_table_privilege('authenticated', 'public.bookings', 'insert')
  and not has_table_privilege('authenticated', 'public.bookings', 'update')
  and not has_table_privilege('authenticated', 'public.bookings', 'delete'),
  'no signed in user writes bookings directly'
);
select ok(
  not has_table_privilege('authenticated', 'public.booking_travelers', 'insert')
  and not has_table_privilege('authenticated', 'public.booking_travelers', 'update')
  and not has_table_privilege('authenticated', 'public.booking_travelers', 'delete'),
  'no signed in user writes travelers directly'
);
select ok(not has_table_privilege('authenticated', 'public.rate_limits', 'select'), 'admins do not read rate limits either');
select ok(
  has_table_privilege('service_role', 'public.bookings', 'select')
  and has_table_privilege('service_role', 'public.booking_travelers', 'select'),
  'the server reads bookings and travelers with the secret key'
);
select ok(
  not has_table_privilege('service_role', 'public.bookings', 'insert')
  and not has_table_privilege('service_role', 'public.bookings', 'update')
  and not has_table_privilege('service_role', 'public.bookings', 'delete')
  and not has_table_privilege('service_role', 'public.booking_travelers', 'insert')
  and not has_table_privilege('service_role', 'public.rate_limits', 'insert'),
  'even the server writes bookings, travelers, and rate limits only through the functions'
);
select ok(
  has_table_privilege('service_role', 'public.departures', 'select')
  and has_table_privilege('service_role', 'public.trips', 'select')
  and has_table_privilege('service_role', 'public.destinations', 'select')
  and not has_table_privilege('service_role', 'public.trips', 'update'),
  'the server reads departures, trips, and destinations for the checkout page, and writes none of them'
);
select ok(
  not has_function_privilege('anon', 'api.checkout_create_hold(uuid, integer, integer, text, text, integer, integer, integer, integer, integer, integer, text)', 'execute')
  and not has_function_privilege('authenticated', 'api.checkout_create_hold(uuid, integer, integer, text, text, integer, integer, integer, integer, integer, integer, text)', 'execute'),
  'nobody but the server creates holds (no hold without Turnstile and the rate limits)'
);
select ok(
  has_function_privilege('service_role', 'api.checkout_create_hold(uuid, integer, integer, text, text, integer, integer, integer, integer, integer, integer, text)', 'execute')
  and has_function_privilege('service_role', 'api.checkout_save_details(uuid, text, text, text, jsonb)', 'execute')
  and has_function_privilege('service_role', 'api.checkout_cancel_hold(uuid)', 'execute')
  and has_function_privilege('service_role', 'api.consume_rate_limit(text, integer, integer)', 'execute'),
  'the server may run every checkout function'
);
select ok(
  not has_function_privilege('anon', 'api.checkout_save_details(uuid, text, text, text, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'api.checkout_cancel_hold(uuid)', 'execute')
  and not has_function_privilege('anon', 'api.consume_rate_limit(text, integer, integer)', 'execute'),
  'tourists and staff cannot save details, cancel, or touch rate limits directly'
);
select ok(
  not has_function_privilege('service_role', 'private.purge_abandoned_checkouts(integer)', 'execute')
  and not has_function_privilege('authenticated', 'private.guard_bookings()', 'execute'),
  'the purge and the booking guard are not callable through the API'
);

-- ---------------------------------------------------------------- hold (AC-13, brief test 1)
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;

select is(pg_temp.available('f0000000-0000-4000-8000-000000000011'), 10, 'the departure starts with 10 seats');
insert into ids values ('main', pg_temp.hold('f0000000-0000-4000-8000-000000000011', 1, 1, repeat('a', 64)));
select isnt((select id from ids where name = 'main'), null, 'a hold for one adult and one child is created');
select is(pg_temp.available('f0000000-0000-4000-8000-000000000011'), 8, 'brief test 1: 10 seats, a hold of 2 leaves 8');
select results_eq(
  $$ select status, adults::int, children::int, seats::int, hold_extended, locale, analytics_id
     from public.bookings where id = (select id from ids where name = 'main') $$,
  $$ values ('CHECKOUT_HOLD', 1, 1, 2, false, 'en', 'ph-anon-1') $$,
  'the booking is a CHECKOUT_HOLD with the chosen counts'
);
select results_eq(
  $$ select adult_price_piasters, child_price_piasters, total_piasters, currency, commission_bps, free_cancellation_hours::int
     from public.bookings where id = (select id from ids where name = 'main') $$,
  $$ values (150000, 90000, 240000, 'EGP', 0, 24) $$,
  'prices, total, currency, commission, and cancellation hours are snapshotted from the trip and settings'
);
select is(
  (select mandatory_fees from public.bookings where id = (select id from ids where name = 'main')),
  '[{"label": "Park fee", "per": "person", "amount_piasters": 30000}, {"label": "Boat fee", "per": "booking", "amount_piasters": 50000}]'::jsonb,
  'only the mandatory fees paid on site are snapshotted, in the trip''s order'
);
select is(
  (select departs_at from public.bookings where id = (select id from ids where name = 'main')),
  (select departs_at from public.departures where id = 'f0000000-0000-4000-8000-000000000011'),
  'the departure time is snapshotted'
);
select is(
  (select hold_expires_at from public.bookings where id = (select id from ids where name = 'main')),
  now() + interval '10 minutes',
  'the hold lasts the given 10 minutes'
);
select matches(
  (select reference from public.bookings where id = (select id from ids where name = 'main')),
  '^BK-[0-9A-HJKMNP-TV-Z]{6}$',
  'the reference is BK- plus 6 characters without look alike letters'
);
select is(
  (select client_hash from public.bookings where id = (select id from ids where name = 'main')),
  repeat('a', 64),
  'the address hash is kept for the active holds limit'
);
insert into returned
  select * from api.checkout_create_hold('f0000000-0000-4000-8000-000000000011', 1, 0, repeat('c', 64), 'ar', 10, 24, 10, 2, 0, 24);
select results_eq(
  $$ select booking_id, booking_reference, expires_at from returned $$,
  $$ select b.id, b.reference, b.hold_expires_at from public.bookings b
     where b.departure_id = 'f0000000-0000-4000-8000-000000000011' and b.client_hash = repeat('c', 64) $$,
  'the function returns the new booking id, its reference, and when the hold ends'
);
select results_eq(
  $$ select locale, analytics_id from public.bookings
     where departure_id = 'f0000000-0000-4000-8000-000000000011' and client_hash = repeat('c', 64) $$,
  $$ values ('ar', null::text) $$,
  'the page language is stored and the analytics id is optional'
);
insert into ids values ('adult_only', pg_temp.hold('f0000000-0000-4000-8000-000000000014', 1, 1, repeat('b', 64)));
select results_eq(
  $$ select adult_price_piasters, child_price_piasters, total_piasters
     from public.bookings where id = (select id from ids where name = 'adult_only') $$,
  $$ values (150000, 150000, 300000) $$,
  'without a child price, children pay the adult price'
);

-- ---------------------------------------------------------------- refusals in order (AC-13)
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-0000000000ff', 1, 0, repeat('d', 64)) $$,
  'P0001', 'departure_closed', 'an unknown departure is closed'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000000012', 1, 0, repeat('d', 64)) $$,
  'P0001', 'departure_closed', 'a departure inside the 24 hour cutoff is closed'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000000013', 1, 0, repeat('d', 64)) $$,
  'P0001', 'departure_closed', 'a cancelled departure is closed'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000000015', 1, 0, repeat('d', 64)) $$,
  'P0001', 'departure_closed', 'a departure of a draft trip is closed'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000000016', 1, 0, repeat('d', 64)) $$,
  'P0001', 'departure_closed', 'a departure of a disabled agency''s trip is closed'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000000019', 1, 0, repeat('d', 64)) $$,
  'P0001', 'departure_closed', 'a departure that has left is closed'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000000012', 0, 0, repeat('d', 64)) $$,
  'P0001', 'departure_closed', 'the departure is checked before the travelers'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000000011', 0, 2, repeat('d', 64)) $$,
  'P0001', 'invalid_travelers', 'at least one adult is required'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000000011', 9, 2, repeat('d', 64)) $$,
  'P0001', 'invalid_travelers', 'at most 10 travelers'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000000011', 2, -1, repeat('d', 64)) $$,
  'P0001', 'invalid_travelers', 'children cannot be negative'
);
select throws_ok(
  $$ select h.booking_id from api.checkout_create_hold('f0000000-0000-4000-8000-000000000011', 4, 0, repeat('d', 64), 'en', 10, 24, 3, 2, 0, 24) h $$,
  'P0001', 'invalid_travelers', 'the configured traveler limit applies'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000000014', 3, 0, repeat('d', 64)) $$,
  'P0001', 'seats_unavailable', 'more travelers than seats left is refused'
);
select is(
  pg_temp.error_detail($$ select pg_temp.hold('f0000000-0000-4000-8000-000000000014', 3, 0, repeat('d', 64)) $$)::jsonb ->> 'available',
  '1',
  'the refusal carries the real number of seats left (3 allocated, 2 held)'
);
select lives_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000000014', 1, 0, repeat('d', 64)) $$,
  'the last seat can be held'
);
select is(
  pg_temp.error_detail($$ select pg_temp.hold('f0000000-0000-4000-8000-000000000014', 1, 0, repeat('e', 64)) $$)::jsonb ->> 'available',
  '0',
  'a sold out date says 0 seats are left'
);

-- ---------------------------------------------------------------- active holds per address (AC-12)
select lives_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-00000000001a', 1, 0, repeat('a', 64)) $$,
  'a second active hold from one address is allowed'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-00000000001a', 1, 0, repeat('a', 64)) $$,
  'P0001', 'too_many_holds', 'a third active hold from the same address is refused'
);
select is(
  (pg_temp.error_detail($$ select pg_temp.hold('f0000000-0000-4000-8000-00000000001a', 1, 0, repeat('a', 64)) $$)::jsonb ->> 'retry_at')::timestamptz,
  now() + interval '10 minutes',
  'the refusal says when the earliest active hold ends'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000000014', 1, 0, repeat('a', 64)) $$,
  'P0001', 'too_many_holds', 'the address limit is checked before the seats'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-00000000001a', 0, 1, repeat('a', 64)) $$,
  'P0001', 'invalid_travelers', 'the travelers are checked before the address limit'
);
select lives_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-00000000001a', 1, 0, repeat('9', 64)) $$,
  'another address is not affected'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-00000000001a', 1, 0, 'not-a-hash') $$,
  'P0001', null, 'a hold always needs a well formed address hash'
);

-- ---------------------------------------------------------------- expiry and cancel (AC-16, brief test 3)
insert into ids values ('three', pg_temp.hold('f0000000-0000-4000-8000-000000000017', 3, 0, repeat('7', 64)));
select is(pg_temp.available('f0000000-0000-4000-8000-000000000017'), 7, 'a hold of 3 takes 3 seats');
reset role;
set local session_replication_role = replica;
update public.bookings set hold_expires_at = now() - interval '1 second' where id = (select id from ids where name = 'three');
set local session_replication_role = origin;
set local role service_role;
select is(pg_temp.available('f0000000-0000-4000-8000-000000000017'), 10, 'brief test 3: an abandoned hold of 3 returns 3 seats with no job');
select is(
  (select status from public.bookings where id = (select id from ids where name = 'three')),
  'CHECKOUT_HOLD',
  'no new state is stored: the booking stays CHECKOUT_HOLD ("Expired" is derived)'
);
select lives_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000000017', 1, 0, repeat('7', 64)) $$,
  'after its hold expired, the same address holds again'
);
select lives_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000000017', 1, 0, repeat('7', 64)) $$,
  'and a second time: the expired hold no longer counts toward the limit of 2'
);
insert into ids values ('cancel', pg_temp.hold('f0000000-0000-4000-8000-000000000017', 2, 0, repeat('8', 64)));
select is(pg_temp.available('f0000000-0000-4000-8000-000000000017'), 6, 'two more seats are held');
select is(api.checkout_cancel_hold((select id from ids where name = 'cancel')), true, 'Cancel reservation ends the hold');
select is(pg_temp.available('f0000000-0000-4000-8000-000000000017'), 8, 'its seats return at once');
select is(api.checkout_cancel_hold((select id from ids where name = 'cancel')), false, 'cancelling again changes nothing');
select is(api.checkout_cancel_hold((select id from ids where name = 'three')), false, 'cancelling an expired hold changes nothing');
select is(api.checkout_cancel_hold('f0000000-0000-4000-8000-0000000000ff'), false, 'cancelling an unknown booking changes nothing');

-- ---------------------------------------------------------------- traveler details (AC-15)
insert into ids values ('details', pg_temp.hold('f0000000-0000-4000-8000-00000000001b', 2, 1, repeat('6', 64)));
select lives_ok(
  $$ select api.checkout_save_details((select id from ids where name = 'details'), 'mona@example.com', '+201001234567', 'EG',
       '[{"full_name": "Mona Adel", "type": "adult"}, {"full_name": "Yusuf", "type": "child"}, {"full_name": "Karim Adel", "type": "adult"}]') $$,
  'valid details save'
);
select results_eq(
  $$ select lead_email, lead_phone, lead_nationality from public.bookings where id = (select id from ids where name = 'details') $$,
  $$ values ('mona@example.com', '+201001234567', 'EG') $$,
  'the lead contact is stored'
);
select results_eq(
  $$ select position::int, full_name, type from public.booking_travelers
     where booking_id = (select id from ids where name = 'details') order by position $$,
  $$ values (1, 'Mona Adel', 'adult'), (2, 'Karim Adel', 'adult'), (3, 'Yusuf', 'child') $$,
  'travelers are stored lead first, then adults, then children'
);
select lives_ok(
  $$ select api.checkout_save_details((select id from ids where name = 'details'), 'mona@example.com', '+201001234567', 'EG',
       '[{"full_name": "  منى عادل  ", "type": "adult"}, {"full_name": "Karim", "type": "adult"}, {"full_name": "Yusuf", "type": "child"}]') $$,
  'saving again replaces the travelers'
);
select results_eq(
  $$ select count(*)::int, min(full_name) filter (where position = 1) from public.booking_travelers
     where booking_id = (select id from ids where name = 'details') $$,
  $$ values (3, 'منى عادل') $$,
  'one row per seat, names in any script, trimmed'
);
select throws_ok(
  $$ select api.checkout_save_details((select id from ids where name = 'details'), 'Mona@Example.com', '+201001234567', 'EG',
       '[{"full_name": "Mona", "type": "adult"}, {"full_name": "Karim", "type": "adult"}, {"full_name": "Yusuf", "type": "child"}]') $$,
  'P0001', 'invalid_email', 'the email must arrive lowercased'
);
select throws_ok(
  $$ select api.checkout_save_details((select id from ids where name = 'details'), 'mona.example.com', '+201001234567', 'EG',
       '[{"full_name": "Mona", "type": "adult"}, {"full_name": "Karim", "type": "adult"}, {"full_name": "Yusuf", "type": "child"}]') $$,
  'P0001', 'invalid_email', 'an email needs an @'
);
select throws_ok(
  $$ select api.checkout_save_details((select id from ids where name = 'details'), 'mona@example.com', '01001234567', 'EG',
       '[{"full_name": "Mona", "type": "adult"}, {"full_name": "Karim", "type": "adult"}, {"full_name": "Yusuf", "type": "child"}]') $$,
  'P0001', 'invalid_phone', 'a phone needs + and the country code'
);
select throws_ok(
  $$ select api.checkout_save_details((select id from ids where name = 'details'), 'mona@example.com', '+0201001234', 'EG',
       '[{"full_name": "Mona", "type": "adult"}, {"full_name": "Karim", "type": "adult"}, {"full_name": "Yusuf", "type": "child"}]') $$,
  'P0001', 'invalid_phone', 'a country code never starts with 0'
);
select throws_ok(
  $$ select api.checkout_save_details((select id from ids where name = 'details'), 'mona@example.com', '+201001234567', 'eg',
       '[{"full_name": "Mona", "type": "adult"}, {"full_name": "Karim", "type": "adult"}, {"full_name": "Yusuf", "type": "child"}]') $$,
  'P0001', 'invalid_nationality', 'a nationality is a 2 letter uppercase code'
);
select throws_ok(
  $$ select api.checkout_save_details((select id from ids where name = 'details'), 'mona@example.com', '+201001234567', 'EG',
       '[{"full_name": "   ", "type": "adult"}, {"full_name": "Karim", "type": "adult"}, {"full_name": "Yusuf", "type": "child"}]') $$,
  'P0001', 'invalid_name', 'a blank name is refused'
);
select throws_ok(
  format($$ select api.checkout_save_details((select id from ids where name = 'details'), 'mona@example.com', '+201001234567', 'EG',
       '[{"full_name": "%s", "type": "adult"}, {"full_name": "Karim", "type": "adult"}, {"full_name": "Yusuf", "type": "child"}]') $$, repeat('x', 121)),
  'P0001', 'invalid_name', 'a name over 120 characters is refused'
);
select throws_ok(
  $$ select api.checkout_save_details((select id from ids where name = 'details'), 'mona@example.com', '+201001234567', 'EG',
       '[{"full_name": "Yusuf", "type": "child"}, {"full_name": "Mona", "type": "adult"}, {"full_name": "Karim", "type": "adult"}]') $$,
  'P0001', 'invalid_travelers', 'the lead traveler is an adult'
);
select throws_ok(
  $$ select api.checkout_save_details((select id from ids where name = 'details'), 'mona@example.com', '+201001234567', 'EG',
       '[{"full_name": "Mona", "type": "adult"}, {"full_name": "Karim", "type": "adult"}, {"full_name": "Yusuf", "type": "adult"}]') $$,
  'P0001', 'invalid_travelers', 'the adults and children match the counts chosen'
);
select throws_ok(
  $$ select api.checkout_save_details((select id from ids where name = 'details'), 'mona@example.com', '+201001234567', 'EG',
       '[{"full_name": "Mona", "type": "adult"}, {"full_name": "Yusuf", "type": "child"}]') $$,
  'P0001', 'invalid_travelers', 'every seat needs a traveler'
);
select results_eq(
  $$ select lead_email, (select count(*)::int from public.booking_travelers t where t.booking_id = b.id)
     from public.bookings b where b.id = (select id from ids where name = 'details') $$,
  $$ values ('mona@example.com', 3) $$,
  'a refused save changes nothing'
);
select throws_ok(
  $$ select api.checkout_save_details((select id from ids where name = 'three'), 'mona@example.com', '+201001234567', 'EG',
       '[{"full_name": "A", "type": "adult"}, {"full_name": "B", "type": "adult"}, {"full_name": "C", "type": "adult"}]') $$,
  'P0001', 'hold_expired', 'details save only while the hold is active'
);
select throws_ok(
  $$ select api.checkout_save_details('f0000000-0000-4000-8000-0000000000ff', 'mona@example.com', '+201001234567', 'EG', '[]') $$,
  'P0001', 'not_found', 'an unknown booking is refused'
);

-- ---------------------------------------------------------------- rate limit (AC-12)
select results_eq(
  $$ select api.consume_rate_limit('hold:test', 5, 600) from generate_series(1, 5) $$,
  'values (0), (0), (0), (0), (0)',
  'five attempts in a window are allowed'
);
select ok(
  api.consume_rate_limit('hold:test', 5, 600) between 1 and 600,
  'the sixth is refused with the seconds left in the window'
);
select is(api.consume_rate_limit('hold:other', 5, 600), 0, 'another key has its own count');
reset role;
insert into public.rate_limits (key, window_start, count)
  values ('hold:old', to_timestamp(floor(extract(epoch from now()) / 600) * 600) - interval '600 seconds', 99);
set local role service_role;
select is(api.consume_rate_limit('hold:old', 5, 600), 0, 'attempts in an earlier window do not count');

-- ---------------------------------------------------------------- reads (AC-18, rule 3)
reset role;
-- Spec 0011: an admin session passed the authenticator (aal2) and still exists in auth.sessions.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', now(), now(), 'aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;
select isnt_empty($$ select id from public.bookings $$, 'an admin reads bookings');
select isnt_empty($$ select id from public.booking_travelers $$, 'an admin reads travelers');
select throws_ok(
  $$ update public.bookings set adults = 5 $$,
  '42501', null, 'an admin cannot change bookings'
);
select results_eq(
  $$ select confirmed_seats, held_seats, available_seats
     from api.admin_trip_departures('c0000000-0000-4000-8000-000000000001')
     where id = 'f0000000-0000-4000-8000-000000000011' $$,
  $$ values (0, 3, 7) $$,
  'the admin seat view counts the real holds'
);

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select is_empty($$ select id from public.bookings $$, 'an agency user reads no bookings yet (position 07)');
select is_empty($$ select id from public.booking_travelers $$, 'an agency user reads no travelers');

reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select id from public.bookings $$, '42501', null, 'anon cannot read bookings');
select results_eq(
  $$ select available_seats from api.trip_departures('c0000000-0000-4000-8000-000000000001', 24)
     where id = 'f0000000-0000-4000-8000-000000000011' $$,
  'values (7)',
  'the public trip page shows seats minus active holds'
);

-- ---------------------------------------------------------------- departure guards with real seats (AC-3 to AC-5)
reset role;
set local session_replication_role = replica;
select pg_temp.fixture_booking('b0000000-0000-4000-8000-000000000001', 'BK-CNF001', 'f0000000-0000-4000-8000-000000000018', 'CONFIRMED', 2, now() - interval '1 hour');
set local session_replication_role = origin;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
insert into ids values ('guard', pg_temp.hold('f0000000-0000-4000-8000-000000000018', 3, 0, repeat('5', 64)));

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;
select results_eq(
  $$ select confirmed_seats, held_seats, available_seats
     from api.admin_trip_departures('c0000000-0000-4000-8000-000000000001')
     where id = 'f0000000-0000-4000-8000-000000000018' $$,
  $$ values (2, 3, 5) $$,
  'confirmed and held seats are counted separately'
);
select throws_ok(
  $$ update public.departures set allocated_seats = 4 where id = 'f0000000-0000-4000-8000-000000000018' $$,
  'P0001', 'allocation_below_floor', 'seats cannot drop below confirmed + held'
);
select is(
  pg_temp.error_detail($$ update public.departures set allocated_seats = 4 where id = 'f0000000-0000-4000-8000-000000000018' $$)::jsonb ->> 'floor',
  '5',
  'the refusal names the floor'
);
select lives_ok(
  $$ update public.departures set allocated_seats = 5 where id = 'f0000000-0000-4000-8000-000000000018' $$,
  'seats can go down to exactly the floor'
);
select is(
  (select c.available_seats from api.admin_trip_departures('c0000000-0000-4000-8000-000000000001') c
   where c.id = 'f0000000-0000-4000-8000-000000000018'),
  0,
  'which leaves nothing available'
);
select throws_ok(
  $$ update public.departures set departs_at = departs_at + interval '1 hour' where id = 'f0000000-0000-4000-8000-000000000018' $$,
  'P0001', 'departure_has_bookings', 'a departure with booked or held seats cannot move'
);
-- Owner 2026-12-11: a departure with bookings may be cancelled (an admin then refunds). Each cancel
-- runs in a block that raises afterwards, so it rolls back and the rows stay for the tests below.
select throws_ok(
  $$ do $b$ begin
       update public.departures set status = 'cancelled' where id = 'f0000000-0000-4000-8000-000000000018';
       raise exception 'cancelled_then_rolled_back';
     end $b$ $$,
  'P0001', 'cancelled_then_rolled_back', 'a departure with booked or held seats can be cancelled'
);
select throws_ok(
  $$ do $b$ begin
       update public.departures set status = 'cancelled' where id = 'f0000000-0000-4000-8000-000000000017';
       raise exception 'cancelled_then_rolled_back';
     end $b$ $$,
  'P0001', 'cancelled_then_rolled_back', 'held seats alone no longer block a cancel'
);

-- ---------------------------------------------------------------- snapshots survive trip edits (rule 2)
select lives_ok(
  $$ update public.trips set price_per_person_piasters = 200000, child_price_per_person_piasters = 100000,
       extra_costs = '[{"label": "New fee", "mandatory": true, "per": "person", "amount_piasters": 99900}]'
     where id = 'c0000000-0000-4000-8000-000000000001' $$,
  'the admin edits the trip''s prices and fees'
);
select results_eq(
  $$ select adult_price_piasters, child_price_piasters, total_piasters, mandatory_fees ->> 0
     from public.bookings where id = (select id from ids where name = 'main') $$,
  $$ values (150000, 90000, 240000, '{"per": "person", "label": "Park fee", "amount_piasters": 30000}') $$,
  'an existing hold keeps the prices and fees the tourist saw'
);

-- ---------------------------------------------------------------- booking guard (rule 5)
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok(
  $$ update public.bookings set total_piasters = 1 where id = (select id from ids where name = 'main') $$,
  'P0001', 'immutable_column', 'snapshots never change, even for the database owner'
);
select throws_ok(
  $$ update public.bookings set status = 'CONFIRMED' where id = (select id from ids where name = 'main') $$,
  'P0001', 'invalid_transition', 'a hold is confirmed only through a paid payment (050)'
);
set local session_replication_role = replica;
select throws_ok(
  $$ update public.bookings set status = 'EXPIRED' where id = (select id from ids where name = 'main') $$,
  '23514', null, 'only the brief''s booking states exist, even with the guard skipped'
);
set local session_replication_role = origin;
select throws_ok(
  $$ delete from public.bookings where id = (select id from ids where name = 'main') $$,
  '42501', null, 'bookings are never deleted'
);
select throws_ok(
  $$ insert into public.bookings (reference, trip_id, departure_id, agency_id, status, adults, children,
       adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
       free_cancellation_hours, hold_expires_at, locale)
     values ('BK-ZZZZZZ', 'c0000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-00000000001b',
       'a0000000-0000-4000-8000-000000000001', 'CHECKOUT_HOLD', 1, 0, 100, 100, 100, 0,
       now() + interval '10 days', 24, now() + interval '10 minutes', 'en') $$,
  'P0001', 'invalid_snapshot', 'a booking must carry the trip''s real prices and the departure''s real time'
);

-- ---------------------------------------------------------------- purge (AC-17)
set local session_replication_role = replica;
select pg_temp.fixture_booking('b0000000-0000-4000-8000-000000000011', 'BK-PRG011', 'f0000000-0000-4000-8000-00000000001b', 'CHECKOUT_HOLD', 1, now() - interval '8 days');
select pg_temp.fixture_booking('b0000000-0000-4000-8000-000000000012', 'BK-PRG012', 'f0000000-0000-4000-8000-00000000001b', 'CHECKOUT_HOLD', 1, now() - interval '6 days');
select pg_temp.fixture_booking('b0000000-0000-4000-8000-000000000013', 'BK-PRG013', 'f0000000-0000-4000-8000-00000000001b', 'CONFIRMED', 1, now() - interval '8 days');
insert into public.booking_travelers (booking_id, position, full_name, type) values
  ('b0000000-0000-4000-8000-000000000011', 1, 'Old Lead', 'adult'),
  ('b0000000-0000-4000-8000-000000000012', 1, 'Recent Lead', 'adult'),
  ('b0000000-0000-4000-8000-000000000013', 1, 'Paid Lead', 'adult');
insert into public.rate_limits (key, window_start, count) values
  ('hold:stale', now() - interval '2 days', 3),
  ('hold:fresh', now() - interval '1 hour', 3);
set local session_replication_role = origin;

select is(private.purge_abandoned_checkouts(7), 1, 'the purge erases exactly one booking');
select results_eq(
  $$ select lead_email, lead_phone, lead_nationality, client_hash, details_erased_at is not null,
       (select count(*)::int from public.booking_travelers t where t.booking_id = b.id)
     from public.bookings b where b.id = 'b0000000-0000-4000-8000-000000000011' $$,
  $$ values (null::text, null::text, null::text, null::text, true, 0) $$,
  'an unpaid hold that ended 8 days ago loses its travelers and contacts'
);
select results_eq(
  $$ select reference, adults::int, total_piasters, status from public.bookings where id = 'b0000000-0000-4000-8000-000000000011' $$,
  $$ values ('BK-PRG011', 1, 150000, 'CHECKOUT_HOLD') $$,
  'the booking row itself stays for learning'
);
select results_eq(
  $$ select b.reference, b.lead_email is not null, (select count(*)::int from public.booking_travelers t where t.booking_id = b.id)
     from public.bookings b where b.id in ('b0000000-0000-4000-8000-000000000012', 'b0000000-0000-4000-8000-000000000013')
     order by b.reference $$,
  $$ values ('BK-PRG012', true, 1), ('BK-PRG013', true, 1) $$,
  'a 6 day old hold and a confirmed booking keep their details'
);
select results_eq(
  $$ select key from public.rate_limits where key in ('hold:stale', 'hold:fresh') $$,
  $$ values ('hold:fresh') $$,
  'rate limit rows older than a day are deleted'
);
select results_eq(
  $$ select schedule, command from cron.job where jobname = 'purge-abandoned-checkouts' $$,
  $$ values ('17 0 * * *', 'select private.purge_abandoned_checkouts(7)') $$,
  'the purge runs daily at 00:17 UTC with a 7 day retention'
);

-- ---------------------------------------------------------------- audit (AC-32 shape, rule 7)
-- Only this test's bookings (created at this transaction's time): a local database may also hold
-- committed bookings from end to end runs, whose payments did write entries.
select is(
  (select count(*)::int from public.audit_log a
   where a.entity_type = 'booking'
     and a.entity_id in (select b.id::text from public.bookings b where b.created_at = now())),
  0,
  'holds, details, cancels, and the purge write no audit entries (nothing consequential yet)'
);
select has_trigger('public', 'bookings', 'bookings_audit', 'booking status changes are audited (slice 05 adds them)');

select * from finish();
rollback;
