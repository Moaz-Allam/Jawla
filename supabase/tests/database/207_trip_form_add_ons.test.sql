-- Spec 0034 (owner, voice call 2026-12-30): a public trip's priced activities are add-ons, priced for
-- Egyptians and for everyone else by each traveler's own nationality; both ways to join; typed activities
-- that show only once an admin approved them. Rules 2 (the database prices), 5 and 7 (audit).
begin;
create extension if not exists pgtap with schema extensions;
select plan(52);

-- ---------------------------------------------------------------- fixtures (no guards)
set local session_replication_role = replica;
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000207a1', 'addons.admin@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000207b1', 'addons.agency@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000207c1', 'addons.other@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000002071', 'addons-one', 'Add-ons One'),
  ('a0000000-0000-4000-8000-000000002072', 'addons-two', 'Add-ons Two');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000207a1', 'admin', null, 'addons.admin@test.local', 'Admin', false),
  ('00000000-0000-4000-8000-0000000207b1', 'agency', 'a0000000-0000-4000-8000-000000002071', 'addons.agency@test.local', 'Agency', false),
  ('00000000-0000-4000-8000-0000000207c1', 'agency', 'a0000000-0000-4000-8000-000000002072', 'addons.other@test.local', 'Other', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000207a1', '00000000-0000-4000-8000-0000000207a1', now(), now(), 'aal2');

create function pg_temp.answers(p_join text) returns jsonb language sql as $$
  select jsonb_build_object('join', p_join, 'stops', jsonb_build_array(jsonb_build_object(
    'place', 'blue_hole', 'minutes', 60, 'ticket', 'free',
    'doing', jsonb_build_array(
      jsonb_build_object('id', 'snorkel', 'cost', 'extra', 'egp', 350, 'foreignEgp', 700),
      jsonb_build_object('id', 'swim', 'cost', 'included')),
    'typed', jsonb_build_array(jsonb_build_object('text', 'Felucca ride', 'cost', 'extra', 'egp', 200)))))
$$;
create function pg_temp.page(p_add_ons boolean) returns jsonb language sql as $$
  select jsonb_build_object(
    'en', case when p_add_ons then jsonb_build_object('addOns', jsonb_build_array(
        jsonb_build_object('key', '1:snorkel', 'text', 'Snorkeling at Blue Hole, if you want it', 'egp', 350, 'foreignEgp', 700),
        jsonb_build_object('key', '1:typed_1', 'text', 'Felucca ride at Blue Hole, if you want it', 'egp', 200, 'foreignEgp', 200)))
      else '{}'::jsonb end,
    'ar', case when p_add_ons then jsonb_build_object('addOns', jsonb_build_array(
        jsonb_build_object('key', '1:snorkel', 'text', 'الغطس في بلو هول', 'egp', 350, 'foreignEgp', 700),
        jsonb_build_object('key', '1:typed_1', 'text', 'Felucca ride في بلو هول', 'egp', 200, 'foreignEgp', 200)))
      else '{}'::jsonb end)
$$;
-- t1: new page with add-ons and both ways to join; t2: a page from before spec 0034, meeting point only.
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area, status, first_published_at, published_at,
  standard, answers, page, group_max, group_min)
select v.id::uuid, 'a0000000-0000-4000-8000-000000002071', d.id, v.slug, v.slug, 'Summary', 'Description',
  100000, 8, 'Dahab', 'published', now(), now(), true, pg_temp.answers(v.way), pg_temp.page(v.add_ons), 20, 1
from (values
  ('c0000000-0000-4000-8000-000000002071', 'addons-new', 'both', true),
  ('c0000000-0000-4000-8000-000000002072', 'addons-old', 'meeting', false)
) as v(id, slug, way, add_ons)
cross join (select id from public.destinations where slug = 'dahab') d;
insert into public.trip_typed_activities (trip_id, agency_id, text, status, decided_at) values
  ('c0000000-0000-4000-8000-000000002071', 'a0000000-0000-4000-8000-000000002071', 'Felucca ride', 'approved', now());
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000002071', 'c0000000-0000-4000-8000-000000002071', now() + interval '10 days', 20),
  ('f0000000-0000-4000-8000-000000002072', 'c0000000-0000-4000-8000-000000002072', now() + interval '10 days', 20);
insert into public.promo_codes (id, label, code, percent, starts_at) values
  ('e0000000-0000-4000-8000-000000002071', 'Ten', 'ADDONS10', 10, now() - interval '1 day');
set local session_replication_role = origin;

create temporary table ids (name text primary key, id uuid);
grant all on ids to authenticated;
create function pg_temp.as_admin() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000207a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000207a1"}', true);
$$;
create function pg_temp.as_agency(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"' || p_user || '","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
$$;
create function pg_temp.hold(p_dep uuid, p_adults integer, p_client text) returns uuid language sql as $$
  select h.booking_id
  from api.checkout_create_hold(p_dep, p_adults, 0, encode(sha256(convert_to(p_client, 'UTF8')), 'hex'), 'en', 10, 24, 10, 5, 0, 24, null) h
$$;
-- The other travelers take p_others (null: none given); the lead's is p_nationality.
create function pg_temp.details(p_booking uuid, p_nationality text, p_others text default '-') returns void language sql as $$
  select api.checkout_save_details(p_booking, 'lead' || left(p_booking::text, 8) || '@test.local', '+201001234567', p_nationality,
    (select jsonb_agg(jsonb_build_object('full_name', 'Traveler ' || n, 'type', 'adult',
       'nationality', case when p_others = '-' then p_nationality else p_others end) order by n)
     from generate_series(1, (select b.adults from public.bookings b where b.id = p_booking)) n))
$$;
create function pg_temp.b(p_name text) returns public.bookings language sql as $$
  select b.* from public.bookings b where b.id = (select id from ids where name = p_name)
$$;

-- ---------------------------------------------------------------- what a trip sells
select set_eq(
  $$ select key, egp_piasters, foreign_piasters from private.trip_add_ons((select t from public.trips t where t.slug = 'addons-new')) $$,
  $$ values ('1:snorkel', 35000, 70000), ('1:typed_1', 20000, 20000) $$,
  'a new page sells its priced activities, the typed one too, with both prices'
);
select is(
  (select label_ar from private.trip_add_ons((select t from public.trips t where t.slug = 'addons-new')) where key = '1:snorkel'),
  'الغطس في بلو هول', 'the words come from the live page, in both languages'
);
select is(
  (select count(*)::integer from private.trip_add_ons((select t from public.trips t where t.slug = 'addons-old'))),
  0, 'a page from before spec 0034 sells nothing beside its price'
);

-- ---------------------------------------------------------------- a hold starts with none
insert into ids values ('eg', pg_temp.hold('f0000000-0000-4000-8000-000000002071', 2, 'eg'));
select is((pg_temp.b('eg')).add_ons, '[]'::jsonb, 'a hold starts with no add-ons');
select is((pg_temp.b('eg')).total_piasters, 200000, 'and its total is the seats');

-- ---------------------------------------------------------------- Egyptian, meeting point
select pg_temp.details((select id from ids where name = 'eg'), 'EG');
select throws_ok(
  $$ select api.checkout_set_add_ons((select id from ids where name = 'eg'), array['1:snorkel'], null, null) $$,
  'P0001', 'pickup_choice_required', 'a trip with both ways to join needs the choice'
);
select throws_ok(
  $$ select api.checkout_set_add_ons((select id from ids where name = 'eg'), array['1:kayak'], 'meeting', null) $$,
  'P0001', 'add_on_unknown', 'a key the trip does not sell is refused'
);
select results_eq(
  $$ select add_ons_piasters, discount_piasters, total_piasters
     from api.checkout_set_add_ons((select id from ids where name = 'eg'), array['1:snorkel', '1:snorkel'], 'meeting', null) $$,
  $$ values (70000, 0, 270000) $$,
  'two Egyptians pay EGP 350 each for snorkeling, once however often the key is sent'
);
select results_eq(
  $$ select add_ons_egyptians::integer, add_ons_others::integer from public.bookings where id = (select id from ids where name = 'eg') $$,
  $$ values (2, 0) $$, 'the booking keeps how many paid each price'
);
select is((pg_temp.b('eg')).add_ons -> 0 ->> 'label', 'Snorkeling at Blue Hole, if you want it', 'and the words it bought');
select is((pg_temp.b('eg')).joins_by, 'meeting', 'and how they join');
select is(private.booking_subtotal(pg_temp.b('eg')), 270000, 'the subtotal holds the add-ons');

-- ---------------------------------------------------------------- the snapshot moves only inside the function
select throws_ok(
  $$ update public.bookings set add_ons_piasters = 0, add_ons = '[]', add_ons_egyptians = null, add_ons_others = null, total_piasters = 200000
     where id = (select id from ids where name = 'eg') $$,
  'P0001', 'immutable_column', 'nobody writes the add-ons around the function'
);

-- ---------------------------------------------------------------- a mixed group
insert into ids values ('mix', pg_temp.hold('f0000000-0000-4000-8000-000000002071', 2, 'mix'));
select pg_temp.details((select id from ids where name = 'mix'), 'EG', 'DE');
select is(
  (select array_agg(nationality order by position) from public.booking_travelers where booking_id = (select id from ids where name = 'mix')),
  array['EG', 'DE'], 'each traveler keeps their own nationality'
);
select results_eq(
  $$ select add_ons_piasters, total_piasters
     from api.checkout_set_add_ons((select id from ids where name = 'mix'), array['1:snorkel'], 'meeting', null) $$,
  $$ values (35000 + 70000, 200000 + 105000) $$,
  'an Egyptian pays EGP 350 and a German EGP 700 for the same snorkeling'
);
select pg_temp.details((select id from ids where name = 'mix'), 'EG', 'EG');
select throws_ok(
  $$ select api.checkout_start_payment((select id from ids where name = 'mix'), 'fake', 3, 10, 3) $$,
  'P0001', 'add_ons_changed', 'a nationality saved again after the add-ons needs them priced again'
);
select results_eq(
  $$ select add_ons_piasters
     from api.checkout_set_add_ons((select id from ids where name = 'mix'), array['1:snorkel'], 'meeting', null) $$,
  $$ values (70000) $$, 'priced again, both pay the Egyptian price'
);

-- ---------------------------------------------------------------- a traveler with no nationality
insert into ids values ('unknown', pg_temp.hold('f0000000-0000-4000-8000-000000002071', 2, 'unknown'));
select pg_temp.details((select id from ids where name = 'unknown'), 'EG', null);
select is(
  (select nationality from public.booking_travelers where booking_id = (select id from ids where name = 'unknown') and position = 1),
  'EG', 'the lead''s nationality is the booking''s'
);
select throws_ok(
  $$ select api.checkout_set_add_ons((select id from ids where name = 'unknown'), array['1:snorkel'], 'meeting', null) $$,
  'P0001', 'nationality_required', 'an add-on with two prices needs every traveler''s nationality'
);
select results_eq(
  $$ select add_ons_piasters from api.checkout_set_add_ons((select id from ids where name = 'unknown'), array['1:typed_1'], 'meeting', null) $$,
  $$ values (2 * 20000) $$, 'one that costs everyone the same does not'
);
select throws_ok(
  $$ select api.checkout_save_details((select id from ids where name = 'unknown'), 'a@test.local', '+201001234567', 'EG',
       '[{"full_name": "A", "type": "adult"}, {"full_name": "B", "type": "adult", "nationality": "egypt"}]') $$,
  'P0001', 'invalid_nationality', 'a traveler''s nationality is a 2 letter code'
);

-- ---------------------------------------------------------------- everyone else, from a hotel
insert into ids values ('de', pg_temp.hold('f0000000-0000-4000-8000-000000002071', 2, 'de'));
select pg_temp.details((select id from ids where name = 'de'), 'DE');
select throws_ok(
  $$ select api.checkout_set_add_ons((select id from ids where name = 'de'), array['1:snorkel'], 'hotel', ' ') $$,
  'P0001', 'invalid_hotel_name', 'a pickup names the hotel'
);
select results_eq(
  $$ select add_ons_piasters, total_piasters
     from api.checkout_set_add_ons((select id from ids where name = 'de'), array['1:snorkel', '1:typed_1'], 'hotel', '  Hilton   Dahab ') $$,
  $$ values (2 * (70000 + 20000), 200000 + 180000) $$,
  'non-Egyptians pay EGP 700 for snorkeling and EGP 200 for the typed activity'
);
select is((pg_temp.b('de')).hotel_name, 'Hilton Dahab', 'the hotel is kept in one line');
select results_eq(
  $$ select add_ons_piasters, total_piasters
     from api.checkout_set_add_ons((select id from ids where name = 'de'), '{}', 'meeting', 'Hilton Dahab') $$,
  $$ values (0, 200000) $$,
  'choosing again replaces the add-ons, and the meeting point forgets the hotel'
);
select ok((pg_temp.b('de')).hotel_name is null and (pg_temp.b('de')).add_ons_egyptians is null, 'nothing is left of the hotel or the counts');

-- ---------------------------------------------------------------- promo codes cover the add-ons
insert into ids values ('promo', pg_temp.hold('f0000000-0000-4000-8000-000000002071', 2, 'promo'));
select pg_temp.details((select id from ids where name = 'promo'), 'EG');
select results_eq(
  $$ select discount_piasters, total_piasters from api.checkout_apply_promo((select id from ids where name = 'promo'), 'ADDONS10') $$,
  $$ values (20000, 180000) $$,
  'the code takes 10 percent off the seats'
);
select results_eq(
  $$ select discount_piasters, total_piasters
     from api.checkout_set_add_ons((select id from ids where name = 'promo'), array['1:snorkel'], 'meeting', null) $$,
  $$ values (27000, 243000) $$,
  'and of the add-ons once they are chosen (Leal pays the discount)'
);
select lives_ok(
  $$ select api.checkout_start_payment((select id from ids where name = 'promo'), 'fake', 3, 10, 3) $$,
  'payment starts for that total: the discount is the one the code gives now'
);
select is(
  (select amount_piasters from public.payments where booking_id = (select id from ids where name = 'promo')),
  243000, 'the payment asks for the total with the add-ons'
);
select api.checkout_payment_session(
  (select id from public.payments where booking_id = (select id from ids where name = 'promo')), 's-addons', 'https://pay.example/s-addons');
select is(
  (select r.outcome from api.apply_payment_result('fake', 's-addons', null, true, null, 243000, 'EGP', 'pi-addons', 'ev-addons', 'checkout.session.completed', false) r),
  'confirmed', 'paying the total confirms the booking'
);
select results_eq(
  $$ select gross_piasters from public.settlements where booking_id = (select id from ids where name = 'promo') $$,
  $$ values (270000) $$,
  'the agency is settled the full price with the add-ons'
);

-- ---------------------------------------------------------------- a price that moved meanwhile
insert into ids values ('moved', pg_temp.hold('f0000000-0000-4000-8000-000000002071', 1, 'moved'));
select pg_temp.details((select id from ids where name = 'moved'), 'EG');
select api.checkout_set_add_ons((select id from ids where name = 'moved'), array['1:snorkel'], 'meeting', null);
set local session_replication_role = replica;
update public.trips set answers = jsonb_set(answers, '{stops,0,doing,0,egp}', '400')
where slug = 'addons-new';
set local session_replication_role = origin;
select throws_ok(
  $$ select api.checkout_start_payment((select id from ids where name = 'moved'), 'fake', 3, 10, 3) $$,
  'P0001', 'add_ons_changed', 'payment does not start at an add-on price the trip no longer asks'
);

-- ---------------------------------------------------------------- the choice is needed before payment
insert into ids values ('nochoice', pg_temp.hold('f0000000-0000-4000-8000-000000002071', 1, 'nochoice'));
select pg_temp.details((select id from ids where name = 'nochoice'), 'EG');
select throws_ok(
  $$ select api.checkout_start_payment((select id from ids where name = 'nochoice'), 'fake', 3, 10, 3) $$,
  'P0001', 'pickup_choice_required', 'a trip with both ways to join does not start payment without the choice'
);
insert into ids values ('old', pg_temp.hold('f0000000-0000-4000-8000-000000002072', 1, 'old'));
select pg_temp.details((select id from ids where name = 'old'), 'EG');
select lives_ok(
  $$ select api.checkout_start_payment((select id from ids where name = 'old'), 'fake', 3, 10, 3) $$,
  'a trip from before spec 0034 pays as before, with no add-ons and no choice'
);

-- ---------------------------------------------------------------- erasing an abandoned checkout
insert into ids values ('erase', pg_temp.hold('f0000000-0000-4000-8000-000000002071', 1, 'erase'));
select pg_temp.details((select id from ids where name = 'erase'), 'EG');
select api.checkout_set_add_ons((select id from ids where name = 'erase'), '{}', 'hotel', 'Hilton Dahab');
set local session_replication_role = replica;
update public.bookings set hold_expires_at = now() - interval '30 days' where id = (select id from ids where name = 'erase');
set local session_replication_role = origin;
select private.purge_abandoned_checkouts(7);
select ok((pg_temp.b('erase')).hotel_name is null and (pg_temp.b('erase')).details_erased_at is not null,
  'erasing the details of an abandoned checkout erases the hotel');

-- ---------------------------------------------------------------- how travelers join
select ok('meetingPoint' = any (private.trip_answers_missing('{"join": "both"}')), 'both ways need a meeting point');
select ok(not ('meetingPoint' = any (private.trip_answers_missing('{"join": "hotel"}'))), 'a pickup alone does not');

-- ---------------------------------------------------------------- typed activities
select pg_temp.as_agency('00000000-0000-4000-8000-0000000207b1');
set local role authenticated;
select lives_ok(
  $$ insert into public.trip_typed_activities (trip_id, text) values ('c0000000-0000-4000-8000-000000002071', '  Fishing   trip ') $$,
  'an agency asks Leal to check an activity it typed for its own trip'
);
select results_eq(
  $$ select text, status from public.trip_typed_activities where text_key = 'fishing trip' $$,
  $$ values ('Fishing trip'::text, 'pending'::text) $$,
  'kept in one line, waiting for Leal'
);
select throws_ok(
  $$ insert into public.trip_typed_activities (trip_id, text) values ('c0000000-0000-4000-8000-000000002071', 'Call 01001234567') $$,
  'P0001', 'contact_in_text', 'a phone number is refused'
);
update public.trip_typed_activities set status = 'approved' where text_key = 'fishing trip';
select is(
  (select status from public.trip_typed_activities where text_key = 'fishing trip'), 'pending',
  'an agency cannot approve its own words'
);
reset role;
select pg_temp.as_agency('00000000-0000-4000-8000-0000000207c1');
set local role authenticated;
select throws_ok(
  $$ insert into public.trip_typed_activities (trip_id, text) values ('c0000000-0000-4000-8000-000000002071', 'Diving') $$,
  '42501', null, 'nor ask for another agency''s trip'
);
reset role;
select ok(
  private.typed_unchecked('c0000000-0000-4000-8000-000000002071',
    jsonb_set(pg_temp.answers('both'), '{stops,0,typed,0,text}', '"Fishing trip"')),
  'live answers never carry words Leal has not approved'
);
select ok(
  not private.typed_unchecked('c0000000-0000-4000-8000-000000002071', pg_temp.answers('both')),
  'approved words pass'
);
select pg_temp.as_admin();
set local role authenticated;
update public.trip_typed_activities set status = 'approved' where text_key = 'fishing trip';
reset role;
select is(
  (select decided_by from public.trip_typed_activities where text_key = 'fishing trip'),
  '00000000-0000-4000-8000-0000000207a1'::uuid, 'an admin approves, and the row says who'
);
select ok(
  not private.typed_unchecked('c0000000-0000-4000-8000-000000002071',
    jsonb_set(pg_temp.answers('both'), '{stops,0,typed,0,text}', '"Fishing trip"')),
  'once approved, the page may carry them'
);
select ok(
  not private.typed_unchecked('c0000000-0000-4000-8000-000000002071',
    jsonb_set(pg_temp.answers('both'), '{stops,0,typed,0,text}', '"Fishing Trip"')),
  'the same words in other capitals are the same words'
);
select pg_temp.as_admin();
set local role authenticated;
select throws_ok(
  $$ update public.trip_typed_activities set status = 'declined' where text_key = 'fishing trip' $$,
  'P0001', 'typed_activity_decided', 'a decision is final'
);
select throws_ok(
  $$ select decided_by from public.trip_typed_activities $$,
  '42501', null, 'nobody reads who decided through the API'
);
insert into public.trip_typed_activities (trip_id, text) values ('c0000000-0000-4000-8000-000000002071', 'Stargazing');
select is(
  (select status from public.trip_typed_activities where text_key = 'stargazing'), 'approved',
  'an admin''s own typed words are approved as they are asked about'
);
reset role;

-- ---------------------------------------------------------------- what the agency runs
select pg_temp.as_agency('00000000-0000-4000-8000-0000000207b1');
select results_eq(
  $$ select add_ons, joins_by from api.agency_bookings() where reference = (pg_temp.b('promo')).reference $$,
  $$ values ('[{"label": "Snorkeling at Blue Hole, if you want it", "label_ar": "الغطس في بلو هول"}]'::jsonb, 'meeting'::text) $$,
  'the agency sees the add-ons bought, in words only, and how the booking joins'
);
select * from finish();
rollback;
