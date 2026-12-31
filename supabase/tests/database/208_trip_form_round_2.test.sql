-- Spec 0035 (owner, "Creating a trip comments", 2026-12-31): a public trip that leaves from several
-- cities, each booking saying which one; activities every traveler has; the agency's own words with no
-- check by Leal but the contact rule; photos of any shape. Rule 2: the database prices and decides.
begin;
create extension if not exists pgtap with schema extensions;
select plan(35);

-- ---------------------------------------------------------------- fixtures (no guards)
set local session_replication_role = replica;
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000208b1', 'round2.agency@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000002081', 'round-two', 'Round Two');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000208b1', 'agency', 'a0000000-0000-4000-8000-000000002081', 'round2.agency@test.local', 'Agency', false);

-- Two cities, a ticket every traveler pays (Egyptians less), and a felucca travelers may choose.
create function pg_temp.answers(p_cities jsonb) returns jsonb language sql as $$
  select jsonb_build_object('join', 'meeting', 'cities', p_cities, 'stops', jsonb_build_array(jsonb_build_object(
    'place', 'other', 'placeName', 'Philae Temple', 'minutes', 90, 'doing', '[]'::jsonb,
    'typed', jsonb_build_array(
      jsonb_build_object('text', 'Entry ticket', 'cost', 'extra', 'optional', 'no', 'samePrice', 'no', 'egp', 100, 'foreignEgp', 450),
      jsonb_build_object('text', 'Felucca ride', 'about', 'A one hour sail at sunset.', 'cost', 'extra',
        'optional', 'yes', 'samePrice', 'yes', 'egp', 200)))))
$$;
create function pg_temp.page() returns jsonb language sql as $$
  select jsonb_build_object(
    'en', jsonb_build_object('addOns', jsonb_build_array(
      jsonb_build_object('key', '1:typed_1', 'text', 'Entry ticket at Philae Temple, for every traveler', 'egp', 100, 'foreignEgp', 450, 'required', true),
      jsonb_build_object('key', '1:typed_2', 'text', 'Felucca ride at Philae Temple, if you want it', 'egp', 200, 'foreignEgp', 200))),
    'ar', jsonb_build_object('addOns', jsonb_build_array(
      jsonb_build_object('key', '1:typed_1', 'text', 'Entry ticket في Philae Temple، لكل المسافرين', 'egp', 100, 'foreignEgp', 450, 'required', true),
      jsonb_build_object('key', '1:typed_2', 'text', 'Felucca ride في Philae Temple، إذا رغبت', 'egp', 200, 'foreignEgp', 200))))
$$;
-- t1: leaves from Cairo or Aswan; t2: from Aswan only.
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area, status, first_published_at, published_at,
  standard, answers, page, group_max, group_min)
select v.id::uuid, 'a0000000-0000-4000-8000-000000002081', d.id, v.slug, v.slug, 'Summary', 'Description',
  100000, 8, 'Aswan', 'published', now(), now(), true, pg_temp.answers(v.cities::jsonb), pg_temp.page(), 20, 1
from (values
  ('c0000000-0000-4000-8000-000000002081', 'round-two-cities', '["cairo", "aswan"]'),
  ('c0000000-0000-4000-8000-000000002082', 'round-two-one', '["aswan"]')
) as v(id, slug, cities)
cross join (select id from public.destinations where slug = 'aswan') d;
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000002081', 'c0000000-0000-4000-8000-000000002081', now() + interval '10 days', 20),
  ('f0000000-0000-4000-8000-000000002082', 'c0000000-0000-4000-8000-000000002082', now() + interval '10 days', 20);
set local session_replication_role = origin;

create temporary table ids (name text primary key, id uuid);
create function pg_temp.hold(p_dep uuid, p_adults integer, p_client text) returns uuid language sql as $$
  select h.booking_id
  from api.checkout_create_hold(p_dep, p_adults, 0, encode(sha256(convert_to(p_client, 'UTF8')), 'hex'), 'en', 10, 24, 10, 5, 0, 24, null) h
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
create function pg_temp.trip(p_slug text) returns public.trips language sql as $$
  select t.* from public.trips t where t.slug = p_slug
$$;

-- ---------------------------------------------------------------- several cities
select ok(not ('city' = any (private.trip_answers_missing('{"cities": ["cairo"]}'))), 'a list of cities answers the city');
select ok(not ('cities' = any (private.trip_answers_missing('{"city": "cairo"}'))), 'and one city still does (an offer, an older draft)');
select ok('cities' = any (private.trip_answers_missing('{}')), 'without either, the cities are missing');
select ok('meetingPoints' = any (private.trip_answers_missing('{"join": "both"}')), 'a meeting needs its points');
select ok(not ('meetingPoint' = any (private.trip_answers_missing('{"join": "meeting", "meetingPoints": ["x"]}'))),
  'a list of points answers the meeting point');
select ok('stayOther' = any (private.trip_answers_missing('{"length": "overnight", "stay": "other"}')),
  'a stay of the agency''s own needs its name');
select is(private.trip_cities(pg_temp.trip('round-two-cities')), array['cairo', 'aswan'], 'a trip''s cities, in order');

-- ---------------------------------------------------------------- activities every traveler has
select results_eq(
  $$ select key, required from private.trip_add_ons(pg_temp.trip('round-two-cities')) order by key $$,
  $$ values ('1:typed_1', true), ('1:typed_2', false) $$,
  'the ticket is for every traveler, the felucca is a choice'
);

insert into ids values ('mix', pg_temp.hold('f0000000-0000-4000-8000-000000002081', 2, 'r2-mix'));
select pg_temp.details((select id from ids where name = 'mix'), 'EG', 'DE');
select throws_ok(
  $$ select api.checkout_set_add_ons((select id from ids where name = 'mix'), '{}', null, null, null) $$,
  'P0001', 'city_choice_required', 'a trip from two cities needs the traveler''s city'
);
select throws_ok(
  $$ select api.checkout_set_add_ons((select id from ids where name = 'mix'), '{}', null, null, 'luxor') $$,
  'P0001', 'city_choice_required', 'and only one of its own'
);
select results_eq(
  $$ select add_ons_piasters, total_piasters
     from api.checkout_set_add_ons((select id from ids where name = 'mix'), '{}', null, null, 'aswan') $$,
  $$ values (10000 + 45000, 200000 + 55000) $$,
  'nothing ticked: the ticket is bought anyway, EGP 100 for the Egyptian and EGP 450 for the German'
);
select is((pg_temp.b('mix')).departure_city, 'aswan', 'the booking keeps the city');
select results_eq(
  $$ select add_ons_piasters
     from api.checkout_set_add_ons((select id from ids where name = 'mix'), array['1:typed_2'], null, null, 'cairo') $$,
  $$ values (10000 + 45000 + 2 * 20000) $$,
  'the felucca adds EGP 200 for each traveler, and the city may still change on the hold'
);
select is((pg_temp.b('mix')).departure_city, 'cairo', 'to the new city');
select throws_ok(
  $$ update public.bookings set departure_city = 'aswan' where id = (select id from ids where name = 'mix') $$,
  'P0001', 'immutable_column', 'nobody writes the city around the function'
);

-- ---------------------------------------------------------------- payment needs both
insert into ids values ('bare', pg_temp.hold('f0000000-0000-4000-8000-000000002081', 1, 'r2-bare'));
select pg_temp.details((select id from ids where name = 'bare'), 'EG', 'EG');
select throws_ok(
  $$ select api.checkout_start_payment((select id from ids where name = 'bare'), 'fake', 3, 10, 3) $$,
  'P0001', 'city_choice_required', 'payment does not start without the city'
);
insert into ids values ('one', pg_temp.hold('f0000000-0000-4000-8000-000000002082', 1, 'r2-one'));
select pg_temp.details((select id from ids where name = 'one'), 'EG', 'EG');
select throws_ok(
  $$ select api.checkout_start_payment((select id from ids where name = 'one'), 'fake', 3, 10, 3) $$,
  'P0001', 'required_add_ons_missing', 'nor without the activities every traveler has'
);
select results_eq(
  $$ select add_ons_piasters from api.checkout_set_add_ons((select id from ids where name = 'one'), '{}', null, null, null) $$,
  $$ values (10000) $$, 'a trip from one city asks no city'
);
select is((pg_temp.b('one')).departure_city, null, 'and keeps none');
select lives_ok(
  $$ select api.checkout_start_payment((select id from ids where name = 'one'), 'fake', 3, 10, 3) $$,
  'with the ticket bought, payment starts'
);
select is(
  (select amount_piasters from public.payments where booking_id = (select id from ids where name = 'one')),
  110000, 'for the seat and the ticket'
);
select throws_ok(
  $$ insert into public.bookings (trip_id, departure_id, agency_id, reference, status, adults, children,
       adult_price_piasters, total_piasters, departs_at, departure_city)
     values ('c0000000-0000-4000-8000-000000002081', 'f0000000-0000-4000-8000-000000002081',
       'a0000000-0000-4000-8000-000000002081', 'LEAL-R2X', 'CHECKOUT_HOLD', 1, 0, 100000, 100000, now(), 'cairo') $$,
  'P0001', 'immutable_column', 'a new booking starts with no city'
);

insert into ids values ('off', pg_temp.hold('f0000000-0000-4000-8000-000000002082', 1, 'r2-off'));
select pg_temp.details((select id from ids where name = 'off'), 'EG', 'EG');
set local session_replication_role = replica;
update public.trips set status = 'unpublished' where slug = 'round-two-one';
set local session_replication_role = origin;
select throws_ok(
  $$ select api.checkout_start_payment((select id from ids where name = 'off'), 'fake', 3, 10, 3) $$,
  'P0001', 'required_add_ons_missing', 'a trip taken off sale during the hold cannot be paid without them'
);

-- ---------------------------------------------------------------- the agency's own words
select ok(not exists (select 1 from pg_class where relname = 'trip_typed_activities'), 'Leal no longer checks typed words');
-- Off sale (above), so the rest of the publishing rules stay out of the way.
select is(
  (select count(*)::integer from private.answers_own_texts(pg_temp.answers('["aswan"]') || '{"stayOther": "Nubian house"}')), 5,
  'the guard reads every text the agency wrote: a place, two activities, a description and a stay'
);
select throws_ok(
  $$ update public.trips set answers = jsonb_set(answers, '{stops,0,typed,1,about}', '"Call 01001234567 to book"')
     where slug = 'round-two-one' $$,
  'P0001', 'contact_in_text', 'a phone number in a description is refused'
);
select throws_ok(
  $$ update public.trips set answers = jsonb_set(answers, '{stops,0,placeName}', '"www.philae-tours.com"')
     where slug = 'round-two-one' $$,
  'P0001', 'contact_in_text', 'so is a link as a place''s name'
);
select throws_ok(
  $$ update public.trips set answers = answers || '{"stayOther": "Mail me at a@b.com"}' where slug = 'round-two-one' $$,
  'P0001', 'contact_in_text', 'and an email as the place to sleep'
);
select throws_ok(
  $$ update public.trips set answers = jsonb_set(answers, '{stops,0,typed,1,text}', to_jsonb(repeat('a', 61)))
     where slug = 'round-two-one' $$,
  'P0001', 'invalid_input', 'a typed activity is at most 60 characters'
);

-- ---------------------------------------------------------------- photos of any shape
select ok(
  (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'custom_offer_media_size')
    !~ 'width - 1',
  'an offer''s photo may be taller than it is wide'
);

-- ---------------------------------------------------------------- photos of the agency's own words
select is(private.trip_photo_subject(pg_temp.answers('["aswan"]'), 'cover'), array['place:other:philae temple'],
  'a place the agency named stands for its name');
select set_eq(
  $$ select unnest(private.trip_photo_subject(pg_temp.answers('["aswan"]'), 'activity')) $$,
  array['place:other:philae temple', 'typed:entry ticket', 'typed:felucca ride'],
  'the activity photo shows the activities typed there'
);
select is(
  private.trip_photo_subject(pg_temp.answers('["aswan"]') || '{"length": "overnight", "stay": "other", "stayOther": "Nubian house"}', 'room'),
  array['stay:other:nubian house'], 'a stay the agency named stands for its name'
);
select ok(
  'second_place' = any (private.trip_photo_boxes(jsonb_build_object('stops', jsonb_build_array(
    jsonb_build_object('place', 'other', 'placeName', 'Philae Temple'),
    jsonb_build_object('place', 'other', 'placeName', 'Kalabsha Temple'))))),
  'two places the agency named are two places'
);

-- ---------------------------------------------------------------- what the agency sees
select is(
  (select pg_get_function_result('api.agency_bookings(text, uuid, uuid, text, integer, integer)'::regprocedure)) ~ 'departure_city text',
  true, 'the agency''s bookings say where the travelers start'
);

select * from finish();
rollback;
