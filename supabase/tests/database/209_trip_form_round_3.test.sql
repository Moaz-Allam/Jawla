-- Spec 0039 (owner, "Comments upload", 2026-12-31): an activity price in EGP, USD or EUR. Cards are
-- charged in pounds at the stored rate when the traveler chooses it on the hold; the booking keeps
-- those pounds whatever the rate does before it is paid. Rule 2: the database prices and decides.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

-- ---------------------------------------------------------------- fixtures (no guards)
set local session_replication_role = replica;
-- 1 USD is EGP 50; 1 EUR is EGP 55.56 (0.018 EUR to the pound).
delete from public.fx_rates where currency in ('USD', 'EUR');
insert into public.fx_rates (currency, per_egp_e10, source_updated_at, source_next_update_at) values
  ('USD', 200000000, now() - interval '1 hour', now() + interval '1 day'),
  ('EUR', 180000000, now() - interval '1 hour', now() + interval '1 day');
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000209b1', 'round3.agency@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000002091', 'round-three', 'Round Three');
-- A balloon: EGP 3,000 for Egyptians and USD 60 for everyone else, which travelers choose; a camel
-- ride at USD 20 for everyone, which every traveler has.
create function pg_temp.answers() returns jsonb language sql as $$
  select jsonb_build_object('join', 'meeting', 'cities', '["luxor"]'::jsonb, 'stops', jsonb_build_array(jsonb_build_object(
    'place', 'other', 'placeName', 'West Bank', 'doing', '[]'::jsonb,
    'typed', jsonb_build_array(
      jsonb_build_object('text', 'Hot air balloon', 'cost', 'extra', 'optional', 'yes', 'samePrice', 'no',
        'egp', 3000, 'foreignEgp', 60, 'foreignCurrency', 'USD'),
      jsonb_build_object('text', 'Camel ride', 'cost', 'extra', 'optional', 'no', 'samePrice', 'yes',
        'egp', 20, 'currency', 'USD')))))
$$;
create function pg_temp.page() returns jsonb language sql as $$
  select jsonb_build_object(
    'en', jsonb_build_object('addOns', jsonb_build_array(
      jsonb_build_object('key', '1:typed_1', 'text', 'Hot air balloon at West Bank, if you want it', 'egp', 3000, 'foreignEgp', 60, 'foreignCurrency', 'USD'),
      jsonb_build_object('key', '1:typed_2', 'text', 'Camel ride at West Bank, for every traveler', 'egp', 20, 'foreignEgp', 20,
        'currency', 'USD', 'foreignCurrency', 'USD', 'required', true))),
    'ar', jsonb_build_object('addOns', jsonb_build_array(
      jsonb_build_object('key', '1:typed_1', 'text', 'Hot air balloon في West Bank، إذا رغبت', 'egp', 3000, 'foreignEgp', 60, 'foreignCurrency', 'USD'),
      jsonb_build_object('key', '1:typed_2', 'text', 'Camel ride في West Bank، لكل المسافرين', 'egp', 20, 'foreignEgp', 20,
        'currency', 'USD', 'foreignCurrency', 'USD', 'required', true))))
$$;
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area, status, first_published_at, published_at,
  standard, answers, page, group_max, group_min)
select 'c0000000-0000-4000-8000-000000002091', 'a0000000-0000-4000-8000-000000002091', d.id, 'round-three',
  'Round three', 'Summary', 'Description', 100000, 8, 'Luxor', 'published', now(), now(), true,
  pg_temp.answers(), pg_temp.page(), 20, 1
from (select id from public.destinations order by slug limit 1) d;
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000002091', 'c0000000-0000-4000-8000-000000002091', now() + interval '10 days', 20);
set local session_replication_role = origin;

create temporary table ids (name text primary key, id uuid);
create function pg_temp.hold(p_adults integer, p_client text) returns uuid language sql as $$
  select h.booking_id
  from api.checkout_create_hold('f0000000-0000-4000-8000-000000002091', p_adults, 0,
    encode(sha256(convert_to(p_client, 'UTF8')), 'hex'), 'en', 10, 24, 10, 5, 0, 24, null) h
$$;
create function pg_temp.details(p_booking uuid, p_lead text, p_other text) returns void language sql as $$
  select api.checkout_save_details(p_booking, 'lead' || left(p_booking::text, 8) || '@test.local', '+201001234567', p_lead,
    (select jsonb_agg(jsonb_build_object('full_name', 'Traveler ' || n, 'type', 'adult',
       'nationality', case when n = 1 then p_lead else p_other end) order by n)
     from generate_series(1, (select b.adults from public.bookings b where b.id = p_booking)) n))
$$;
create function pg_temp.b(p_name text) returns public.bookings language sql as $$
  select b.* from public.bookings b where b.id = (select id from ids where name = p_name)
$$;
create function pg_temp.trip() returns public.trips language sql as $$
  select t.* from public.trips t where t.slug = 'round-three'
$$;
create function pg_temp.usd_rate(p_rate bigint, p_age interval) returns void language sql as $$
  update public.fx_rates set per_egp_e10 = p_rate, source_updated_at = now() - p_age where currency = 'USD'
$$;

-- ---------------------------------------------------------------- a price in pounds
select is(private.price_piasters(100, 'EGP'), 10000, 'a price in pounds is itself');
select is(private.price_piasters(60, 'USD'), 300000, 'USD 60 is EGP 3,000 at 50 to the dollar');
select is(private.price_piasters(60, 'EUR'), 333300, 'EUR 60 is EGP 3,333, in whole pounds');
select is(private.price_piasters(3, 'EUR'), 16700, 'rounded half up: EUR 3 is EGP 167, not 166.67');
select is(private.price_piasters(60, 'GBP'), null, 'no other currency');
set local session_replication_role = replica;
select pg_temp.usd_rate(200000000, interval '4 days');
set local session_replication_role = origin;
select is(private.price_piasters(60, 'USD'), null, 'a rate older than 3 days prices nothing');
set local session_replication_role = replica;
select pg_temp.usd_rate(200000000, interval '1 hour');
set local session_replication_role = origin;

-- ---------------------------------------------------------------- what the trip sells
select results_eq(
  $$ select key, amount, currency, foreign_amount, foreign_currency, egp_piasters, foreign_piasters, required
     from private.trip_add_ons(pg_temp.trip()) order by key $$,
  $$ values ('1:typed_1', 3000, 'EGP', 60, 'USD', 300000, 300000, false),
            ('1:typed_2', 20, 'USD', 20, 'USD', 100000, 100000, true) $$,
  'each price in its own currency, and in pounds today; one price for everyone is in one currency'
);

-- ---------------------------------------------------------------- choosing them on the hold
insert into ids values ('mix', pg_temp.hold(2, 'r3-mix'));
select pg_temp.details((select id from ids where name = 'mix'), 'EG', 'DE');
select results_eq(
  $$ select add_ons_piasters from api.checkout_set_add_ons((select id from ids where name = 'mix'),
       array['1:typed_1'], null, null, null) $$,
  $$ values (2 * 100000 + 300000 + 300000) $$,
  'two camel rides at EGP 1,000, the balloon at EGP 3,000 for the Egyptian and USD 60 (EGP 3,000) for the German'
);
select is(
  (select b.item from jsonb_array_elements((pg_temp.b('mix')).add_ons) b (item) where b.item ->> 'key' = '1:typed_1'),
  jsonb_build_object('key', '1:typed_1', 'label', 'Hot air balloon at West Bank, if you want it',
    'label_ar', 'Hot air balloon في West Bank، إذا رغبت', 'egp_piasters', 300000, 'foreign_piasters', 300000,
    'amount', 3000, 'currency', 'EGP', 'foreign_amount', 60, 'foreign_currency', 'USD'),
  'the booking keeps the prices as written and in pounds'
);

-- The dollar moves before the traveler pays: the booking keeps the pounds of its hold.
set local session_replication_role = replica;
select pg_temp.usd_rate(190000000, interval '1 hour');
set local session_replication_role = origin;
select ok(private.add_ons_match(pg_temp.b('mix')), 'a new rate changes nothing on a booking already priced');
select lives_ok(
  $$ select api.checkout_start_payment((select id from ids where name = 'mix'), 'fake', 3, 10, 3) $$,
  'and its payment starts'
);
select is(
  (select amount_piasters from public.payments where booking_id = (select id from ids where name = 'mix')),
  200000 + 600000 + 200000, 'for the seats, the balloons and the camel rides, in the hold''s pounds'
);

-- ---------------------------------------------------------------- no rate, no nationality
insert into ids values ('stale', pg_temp.hold(1, 'r3-stale'));
select pg_temp.details((select id from ids where name = 'stale'), 'EG', 'EG');
set local session_replication_role = replica;
select pg_temp.usd_rate(200000000, interval '5 days');
set local session_replication_role = origin;
select throws_ok(
  $$ select api.checkout_set_add_ons((select id from ids where name = 'stale'), '{}', null, null, null) $$,
  'P0001', 'rate_unavailable', 'a price in dollars with no current rate cannot be bought yet'
);
set local session_replication_role = replica;
select pg_temp.usd_rate(200000000, interval '1 hour');
set local session_replication_role = origin;
select lives_ok(
  $$ select api.checkout_set_add_ons((select id from ids where name = 'stale'), '{}', null, null, null) $$,
  'once the rate is current, it can'
);

insert into ids values ('unknown', pg_temp.hold(2, 'r3-unknown'));
select pg_temp.details((select id from ids where name = 'unknown'), 'EG', null);
select throws_ok(
  $$ select api.checkout_set_add_ons((select id from ids where name = 'unknown'), array['1:typed_1'], null, null, null) $$,
  'P0001', 'nationality_required',
  'EGP 3,000 and USD 60 are two prices, though they are the same pounds today'
);
select lives_ok(
  $$ select api.checkout_set_add_ons((select id from ids where name = 'unknown'), '{}', null, null, null) $$,
  'the camel ride costs everyone the same, so it needs no nationality'
);

select * from finish();
rollback;
