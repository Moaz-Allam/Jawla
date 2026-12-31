-- Spec 0033 slice B: custom trip offers. Who may write one (AC-11), what a finished one must hold (AC-8),
-- the total (AC-9), photos and their files (AC-10), what the traveler and the agency read (AC-7, AC-12,
-- rule 3), closing (AC-20, AC-21), extending, and the audit log (rule 7).
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ---------------------------------------------------------------- fixtures (system context)
-- f1, f2 tourists; a1 admin; b1 Offer One and b2 Offer Two (Luxor and Aswan in their profiles, payout
-- details for One only); b3 Offer Far (Siwa).
insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at) values
  ('00000000-0000-4000-8000-0000000200f1', 'offer.f1@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"offer.f1@test.local"}', now()),
  ('00000000-0000-4000-8000-0000000200f2', 'offer.f2@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"offer.f2@test.local"}', now());
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000200a1', 'offer.a1@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000200b1', 'offer.b1@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000200b2', 'offer.b2@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000200b3', 'offer.b3@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000002001', 'offer-one', 'Offer One'),
  ('a0000000-0000-4000-8000-000000002002', 'offer-two', 'Offer Two'),
  ('a0000000-0000-4000-8000-000000002003', 'offer-far', 'Offer Far');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000200a1', 'admin', null, 'offer.a1@test.local', 'Admin', false),
  ('00000000-0000-4000-8000-0000000200b1', 'agency', 'a0000000-0000-4000-8000-000000002001', 'offer.b1@test.local', 'One', false),
  ('00000000-0000-4000-8000-0000000200b2', 'agency', 'a0000000-0000-4000-8000-000000002002', 'offer.b2@test.local', 'Two', false),
  ('00000000-0000-4000-8000-0000000200b3', 'agency', 'a0000000-0000-4000-8000-000000002003', 'offer.b3@test.local', 'Far', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal)
select u.id, u.id, now(), now(), 'aal2' from auth.users u where u.email like 'offer.%@test.local';

set local session_replication_role = replica;
update public.trips set status = 'unpublished' where status = 'published';
delete from public.agency_destinations;
insert into public.agency_destinations (agency_id, destination_id)
select v.agency::uuid, d.id from (values
  ('a0000000-0000-4000-8000-000000002001', 'luxor'), ('a0000000-0000-4000-8000-000000002001', 'aswan'),
  ('a0000000-0000-4000-8000-000000002002', 'luxor'), ('a0000000-0000-4000-8000-000000002002', 'aswan'),
  ('a0000000-0000-4000-8000-000000002003', 'siwa')
) v(agency, slug) join public.destinations d on d.slug = v.slug;
insert into public.agency_payout_details (agency_id, method, account_name, account, created_by)
values ('a0000000-0000-4000-8000-000000002001', 'instapay', 'Offer One', 'offer@instapay', '00000000-0000-4000-8000-0000000200b1');
set local session_replication_role = origin;

create function pg_temp.sign_in(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-4000-8000-0000000200' || p_user, 'role', 'authenticated',
    'session_id', '00000000-0000-4000-8000-0000000200' || p_user, 'aal', 'aal2',
    'amr', json_build_array(json_build_object('method', case when p_user like 'f%' then 'otp' else 'password' end,
      'timestamp', 1764460800)))::text, true)
$$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Africa/Cairo')::date $$;
-- A family of 2 adults with children of 4 and 13, two nights from Cairo to Luxor and Aswan.
create function pg_temp.ask(p_days integer default 30, p_flexible boolean default true) returns uuid language sql as $$
  select request_id from api.create_custom_request(pg_temp.today() + p_days, p_flexible, 'cairo', 2, 'family', 2, array[4, 13],
    array['guided_visit', 'balloon'], array['Cook with a local family', 'See a wedding'], 'hotel4', null, null,
    array(select id from public.destinations where slug in ('luxor', 'aswan')), 'en')
$$;
-- A finished form for that request, with chosen answers replaced (or taken off with null).
create function pg_temp.form(p jsonb default '{}') returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'city', 'cairo', 'length', 'overnight', 'nights', 2, 'stay', 'hotel4', 'start', '07:00', 'end', '20:00',
    'groupMax', 4, 'groupMin', 4, 'languages', array['en'], 'minAge', 0, 'effort', 'easy',
    'audience', array['families'], 'notSuitable', array['everyone'],
    'stops', jsonb_build_array(
      '{"place": "karnak", "day": 1, "minutes": 120, "ticket": "extra", "ticketEgp": 600, "main": true, "doing": [{"id": "guided_visit", "cost": "included"}]}'::jsonb,
      '{"place": "philae", "day": 2, "minutes": 120, "ticket": "included", "doing": [{"id": "guided_visit", "cost": "included"}]}'::jsonb,
      '{"place": "elephantine", "day": 3, "minutes": 60, "ticket": "free", "doing": [{"id": "walk", "cost": "included"}]}'::jsonb),
    'shopping', 'no', 'join', 'hotel', 'vehicle', 'car', 'ac', 'yes', 'driveMinutes', 480,
    'meals', jsonb_build_array('{"id": "breakfast", "cost": "extra"}'::jsonb), 'drinks', 'water', 'photography', 'no',
    'bring', array['id', 'hat', 'comfy', 'sunscreen'], 'notAllowed', array['nothing'],
    'date', (pg_temp.today() + 30)::text, 'priceBasis', 'person', 'price', 5000, 'children', 'less', 'childPrice', 3000, 'childMaxAge', 11,
    'own', jsonb_build_array('{"n": 1, "cost": "extra", "egp": 400}'::jsonb, '{"n": 2, "cost": "no"}'::jsonb)
  ) || p)
$$;
create function pg_temp.fields(p jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('title', 'From Cairo', 'extra_costs', '[]'::jsonb, 'meeting_point_map_url', null,
    'price_per_person_piasters', 500000, 'child_price_per_person_piasters', 300000) || p
$$;
create function pg_temp.offer(p_user text default 'b1') returns uuid language sql security definer as $$
  select o.id from public.custom_offers o join public.staff_members s on s.agency_id = o.agency_id
  where s.user_id = ('00000000-0000-4000-8000-0000000200' || p_user)::uuid
$$;
create function pg_temp.request() returns uuid language sql security definer as $$
  select id from public.custom_requests where status = 'OPEN' and user_id = '00000000-0000-4000-8000-0000000200f1'
$$;
create function pg_temp.draft_version(p_user text default 'b1') returns integer language sql security definer as $$
  select draft_version from public.custom_offers where id = pg_temp.offer(p_user)
$$;
-- Sends as the server does, after the form was saved.
create function pg_temp.send(p_user text default 'b1', p_answers jsonb default pg_temp.form(), p_fields jsonb default pg_temp.fields(), p_page jsonb default '{"en": {"title": "A"}, "ar": {"title": "B"}}')
returns integer language sql security definer as $$
  select api.apply_custom_offer(('00000000-0000-4000-8000-0000000200' || p_user)::uuid, pg_temp.offer(p_user), p_answers, p_page, p_fields, pg_temp.draft_version(p_user))
$$;
-- A photo file in the offer's folder, as if uploaded and confirmed an hour ago.
create function pg_temp.file(p_n integer, p_offer uuid default pg_temp.offer(), p_confirmed boolean default true) returns text language sql security definer as $$
  insert into private.media_objects (name, content_type, byte_size, reserved_by, reserved_at, confirmed_at)
  values ('trips/' || p_offer || '/00000000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0') || '.jpg', 'image/jpeg', 1000,
    '00000000-0000-4000-8000-0000000200b1', now() - interval '1 hour', case when p_confirmed then now() end)
  returning name
$$;
create function pg_temp.photos() returns uuid[] language sql security definer as $$
  select array_agg(id order by position) from public.custom_offer_media where offer_id = pg_temp.offer()
$$;
create function pg_temp.trash() returns integer language sql security definer as $$ select count(*)::int from private.custom_media_trash $$;
create function pg_temp.audit(p_verb text) returns setof jsonb language sql security definer as $$
  select jsonb_build_object('role', actor_role, 'old', old_value, 'new', new_value) from public.audit_log
  where action = 'custom_offer.' || p_verb order by id
$$;
grant usage on schema extensions to authenticated;

-- ---------------------------------------------------------------- no direct way in (rule 3)
select table_privs_are('public', t, r, array[]::text[], r || ' has no grant on ' || t)
from unnest(array['custom_offers', 'custom_offer_media']) t
cross join unnest(array['anon', 'authenticated', 'service_role']) r;

-- ---------------------------------------------------------------- the draft
update public.site_settings set custom_trips = 'on';
select pg_temp.sign_in('f1');
set local role authenticated;
select isnt(pg_temp.ask(), null, 'the traveler asks');
select throws_ok($$ select * from api.save_custom_offer_draft(pg_temp.request(), '{}') $$, 'P0001', 'feature_off', 'a traveler writes no offer');
select pg_temp.sign_in('b3');
select throws_ok($$ select * from api.save_custom_offer_draft(pg_temp.request(), '{}') $$, 'P0001', 'not_found', 'an agency that did not receive it writes none');
select pg_temp.sign_in('b1');
select results_eq($$ select offer_status, draft_version from api.agency_custom_request(pg_temp.request()) $$,
  $$ values (null::text, null::integer) $$, 'no offer yet');
select results_eq($$ select draft_version from api.save_custom_offer_draft(pg_temp.request(), '{"stay": "hotel4"}') $$, $$ values (1) $$, 'the first save starts it');
select results_eq($$ select draft_version from api.save_custom_offer_draft(pg_temp.request(), '{"stay": "hotel5"}', 1) $$, $$ values (2) $$, 'the next one counts up');
select throws_ok($$ select * from api.save_custom_offer_draft(pg_temp.request(), '{"stay": "hotel3"}', 1) $$, 'P0001', 'draft_changed', 'an older window overwrites nothing');
select results_eq($$ select draft_version from api.save_custom_offer_draft(pg_temp.request(), '{"stay": "hotel5"}', 1) $$, $$ values (2) $$, 'unless it holds the same');
select throws_ok($$ select * from api.save_custom_offer_draft(pg_temp.request(), '[]', 2) $$, 'P0001', 'invalid_input', 'a list is no form');
select results_eq(
  $$ select offer_status, draft_answers, sent_answers, offer_places, named_places, offer_dates from api.agency_custom_request(pg_temp.request()) $$,
  $$ values ('DRAFT', '{"stay": "hotel5"}'::jsonb, null::jsonb, array['aswan', 'luxor'], array['aswan', 'luxor'],
    array(select pg_temp.today() + 30 + g from generate_series(-3, 3) g)) $$,
  'the form reads its draft, the places, and 3 days either side');
select results_eq($$ select offer_status from api.agency_custom_requests() $$, $$ values ('DRAFT') $$, 'the list shows the draft');
select is((select count(*)::int from api.agency_custom_requests(1, true)), 1, 'and "My offers" has it');
select throws_ok($$ select api.apply_custom_offer(auth.uid(), pg_temp.offer(), '{}', '{}', '{}', 2) $$, '42501', null, 'an agency cannot send around the server');

-- Another agency sees nothing of it.
select pg_temp.sign_in('b2');
select results_eq($$ select offer_id, offer_status from api.agency_custom_request(pg_temp.request()) $$, $$ values (null::uuid, null::text) $$, 'another agency reads only its own offer');
select is((select count(*)::int from api.agency_custom_requests(1, true)), 0, 'and has none');
select throws_ok($$ select api.withdraw_custom_offer(pg_temp.offer('b1')) $$, 'P0001', 'not_found', 'nor can it withdraw it');
select throws_ok($$ select api.add_custom_offer_photo(pg_temp.offer('b1'), 'x', 1600, 900) $$, 'P0001', 'not_found', 'nor add a photo');
select is_empty(
  $$ select 1 from unnest((select array_agg(n) from pg_proc, unnest(proargnames) n where proname in ('agency_custom_request', 'agency_custom_requests', 'agency_custom_outcomes'))) n
     where n ~ '(user|email|phone|customer|locale|agency|count)' and n not in ('total_count') $$,
  'no column names the traveler or other agencies');

-- The traveler reads no draft.
select pg_temp.sign_in('f1');
select is((select offers from api.my_custom_request()), '[]'::jsonb, 'a draft is not an offer');

-- ---------------------------------------------------------------- photos (AC-10)
select pg_temp.sign_in('b1');
select lives_ok($$ select api.reserve_media_upload('trips/' || pg_temp.offer() || '/00000000-0000-4000-8000-000000000099.jpg', 'image/jpeg', 1000) $$, 'the agency uploads to its offer''s folder');
select throws_ok($$ select api.add_custom_offer_photo(pg_temp.offer(), 'trips/' || pg_temp.offer() || '/00000000-0000-4000-8000-000000000099.jpg', 1600, 900) $$, 'P0001', 'upload_missing', 'a file that never arrived is refused');
select pg_temp.sign_in('b2');
select throws_ok($$ select api.reserve_media_upload('trips/' || pg_temp.offer('b1') || '/00000000-0000-4000-8000-000000000098.jpg', 'image/jpeg', 1000) $$, '42501', null, 'another agency does not');
select pg_temp.sign_in('b1');
-- Spec 0035: any shape, at least 1280 pixels wide.
select throws_ok($$ select api.add_custom_offer_photo(pg_temp.offer(), pg_temp.file(1), 900, 1600) $$, 'P0001', 'photo_too_small', 'a tall photo is refused only when it is under 1280 pixels wide');
select throws_ok($$ select api.add_custom_offer_photo(pg_temp.offer(), pg_temp.file(1), 1200, 900) $$, 'P0001', 'photo_too_small', 'a small photo is refused');
select throws_ok($$ select api.add_custom_offer_photo(pg_temp.offer(), pg_temp.file(1, 'c0000000-0000-4000-8000-000000002009'), 1600, 900) $$, 'P0001', 'upload_missing', 'a file of another folder is refused');
select is(jsonb_array_length(api.add_custom_offer_photo(pg_temp.offer(), pg_temp.file(1), 1600, 900)), 1, 'the first photo');
select is(jsonb_array_length(api.add_custom_offer_photo(pg_temp.offer(), pg_temp.file(2), 1600, 900)), 2, 'the second');
select results_eq($$ select count(*)::int from api.release_media_files(array(select 'trips/' || pg_temp.offer() || '/00000000-0000-4000-8000-0000000000' || n from unnest(array['01', '02']) n)) $$, $$ values (0) $$, 'photos in use are never released');

-- ---------------------------------------------------------------- sending (AC-8, AC-11)
reset role;
select throws_ok($$ select pg_temp.send() $$, 'P0001', 'photos_needed', 'two photos are not enough');
set local role authenticated;
select is(jsonb_array_length(api.add_custom_offer_photo(pg_temp.offer(), pg_temp.file(3), 1600, 900)), 3, 'the third');
reset role;

-- The same cases as src/lib/custom-trips/offer-rules.test.ts.
create function pg_temp.missing(p jsonb) returns text[] language sql as $$
  select private.custom_offer_missing(pg_temp.form(p), (select r from public.custom_requests r where r.id = pg_temp.request()), 'a0000000-0000-4000-8000-000000002001')
$$;
select is(pg_temp.missing('{}'), '{}'::text[], 'the whole form is complete');
select is(pg_temp.missing('{"priceBasis": null}'), array['priceBasis'], 'how the price counts is asked');
select is(pg_temp.missing('{"price": null}'), array['price'], 'a price per person');
select is(pg_temp.missing('{"priceBasis": "group", "price": null, "children": null, "childPrice": null, "childMaxAge": null}'), array['groupPrice'], 'or one for the group');
select is(pg_temp.missing('{"priceBasis": "group", "groupPrice": 15000, "price": null}'), '{}'::text[], 'which needs no price per person');
select is(pg_temp.missing('{"city": "luxor", "nights": 3, "groupMax": 5, "groupMin": 1, "audience": ["adults"]}'), array['city', 'nights', 'groupMax', 'groupMin', 'audience'], 'what the traveler fixed cannot change');
select is(pg_temp.missing('{"length": "day"}'), array['nights', 'length'], 'nor the length');
select is(pg_temp.missing('{"minAge": 5}'), array['minAge'], 'the youngest child must be welcome');
select is(pg_temp.missing('{"date": null}'), array['date'], 'a date');
select is(pg_temp.missing('{"stops": [{"place": "karnak"}]}'), array['stops'], 'every named place has a stop');
select is(pg_temp.missing('{"stops": [{"place": "karnak"}, {"place": "philae"}, {"place": "blue_hole"}]}'), array['stops'], 'and none is anywhere else');
select is(pg_temp.missing('{"own": null}'), array['own'], 'each own activity gets an answer');
select is(pg_temp.missing('{"own": [{"n": 1, "cost": "no"}, {"n": 1, "cost": "no"}]}'), array['own'], 'each its own');
select is(pg_temp.missing('{"own": [{"n": 1, "cost": "extra"}, {"n": 2, "cost": "no"}]}'), array['own'], 'an extra has a price');
select is(pg_temp.missing('{"own": [{"n": 1, "cost": "no", "egp": 5}, {"n": 2, "cost": "no"}]}'), array['own'], 'and only an extra');
select is(pg_temp.missing('{"own": [{"n": 1, "cost": "no"}, {"n": 3, "cost": "no"}]}'), array['own'], 'a third one was never asked');

select throws_ok($$ select pg_temp.send('b1', pg_temp.form('{"minAge": 5}')) $$, 'P0001', 'trip_form_incomplete', 'an unfinished form is not sent');
select throws_ok($$ select pg_temp.send('b1', pg_temp.form(jsonb_build_object('date', pg_temp.today() + 34))) $$, 'P0001', 'date_out_of_range', 'nor one on another date');
select throws_ok($$ select pg_temp.send('b1', pg_temp.form('{"date": "soon"}')) $$, 'P0001', 'invalid_input', 'nor one without a real date');
select throws_ok($$ select pg_temp.send('b1', pg_temp.form(), pg_temp.fields('{"price_per_person_piasters": 1}')) $$, 'P0001', 'invalid_input', 'the page and the price agree (rule 2)');
select throws_ok($$ select pg_temp.send('b1', pg_temp.form(), pg_temp.fields(), '{"en": {}}') $$, 'P0001', 'invalid_input', 'the page is in both languages');
select throws_ok($$ select api.apply_custom_offer('00000000-0000-4000-8000-0000000200b1', pg_temp.offer(), pg_temp.form(), '{"en": {}, "ar": {}}', pg_temp.fields(), 1) $$, 'P0001', 'draft_changed', 'nor an older draft');
select throws_ok($$ select api.apply_custom_offer('00000000-0000-4000-8000-0000000200b2', pg_temp.offer(), pg_temp.form(), '{"en": {}, "ar": {}}', pg_temp.fields(), 2) $$, 'P0001', 'not_found', 'nor another agency''s');
select is(pg_temp.send(), 1, 'the offer is sent');
select is(pg_temp.send(), 1, 'sending the same again changes nothing');
select results_eq($$ select pg_temp.audit('sent') $$,
  $$ select jsonb_build_object('role', 'agency', 'old', null, 'new', jsonb_build_object('status', 'SENT', 'version', 1, 'total_piasters', 1800000, 'date', pg_temp.today() + 30)) $$,
  'the audit log has the status, the price, and the date, nothing else');

-- ---------------------------------------------------------------- what the traveler reads (AC-9, AC-12)
select pg_temp.sign_in('f1');
set local role authenticated;
create function pg_temp.mine() returns jsonb language sql as $$ select offers -> 0 from api.my_custom_request() $$;
select is((select jsonb_array_length(offers) from api.my_custom_request()), 1, 'one offer');
select results_eq(
  $$ select (o ->> 'total_piasters')::int, (o ->> 'adults')::int, (o ->> 'children')::int, (o ->> 'version')::int, o ->> 'changed_at', jsonb_array_length(o -> 'photos') from pg_temp.mine() o $$,
  $$ values (1800000, 3, 1, 1, null::text, 3) $$, '3 at 5,000 (the 13 year old counts as an adult) and one child at 3,000');
select is(pg_temp.mine() -> 'agency' ->> 'name', 'Offer One', 'with the agency');
select is_empty($$ select k from jsonb_object_keys(pg_temp.mine()) k where k ~ 'draft|request' $$, 'and nothing of the draft');
select is((pg_temp.mine() ->> 'departs_at')::timestamptz, private_time.at, 'it leaves at 07:00 in Egypt')
from (select ((pg_temp.today() + 30) + time '07:00') at time zone 'Africa/Cairo' as at) private_time;

-- ---------------------------------------------------------------- changing (AC-11)
select pg_temp.sign_in('b1');
select lives_ok($$ select * from api.save_custom_offer_draft(pg_temp.request(), pg_temp.form('{"price": 4000}'), 2) $$, 'the agency writes on');
select pg_temp.sign_in('f1');
select is(pg_temp.mine() ->> 'total_piasters', '1800000', 'the traveler still reads what was sent');
reset role;
select is(pg_temp.send('b1', pg_temp.form('{"priceBasis": "group", "groupPrice": 15000, "price": null, "children": null, "childPrice": null, "childMaxAge": null}'),
  pg_temp.fields('{"price_per_person_piasters": null, "child_price_per_person_piasters": null}')), 2, 'a changed offer is version 2');
set local role authenticated;
select results_eq(
  $$ select (o ->> 'total_piasters')::int, (o ->> 'adults')::int, (o ->> 'children')::int, o ->> 'changed_at' is not null from pg_temp.mine() o $$,
  $$ values (1500000, 2, 2, true) $$, 'one price for the group, and the traveler reads "Updated"');
select is((select count(*)::int from pg_temp.audit('changed')), 1, 'audited');

-- ---------------------------------------------------------------- photos of a sent offer
select pg_temp.sign_in('b1');
select throws_ok($$ select api.remove_custom_offer_photo(pg_temp.offer(), (pg_temp.photos())[1]) $$, 'P0001', 'photos_needed', 'a sent offer keeps 3 photos');
select lives_ok($$ select api.add_custom_offer_photo(pg_temp.offer(), pg_temp.file(4), 1600, 900) $$, 'a fourth');
select is((select offer_version from api.agency_custom_request(pg_temp.request())), 3, 'is a new version');
select throws_ok($$ select api.order_custom_offer_photos(pg_temp.offer(), (pg_temp.photos())[1:3]) $$, 'P0001', 'not_found', 'an order names every photo');
select is(api.order_custom_offer_photos(pg_temp.offer(), array[(pg_temp.photos())[4], (pg_temp.photos())[1], (pg_temp.photos())[2], (pg_temp.photos())[3]]) -> 0 ->> 'path' like '%04.jpg', true, 'the last photo comes first');
select is((select offer_version from api.agency_custom_request(pg_temp.request())), 4, 'which the traveler sees as a change');
select lives_ok($$ select api.order_custom_offer_photos(pg_temp.offer(), pg_temp.photos()) $$, 'the same order');
select is((select offer_version from api.agency_custom_request(pg_temp.request())), 4, 'is no change');
select lives_ok($$ select api.order_custom_offer_photos(pg_temp.offer(), array[(pg_temp.photos())[1:2], (pg_temp.photos())[3:4]]) $$, 'nor the same order in another shape');
select is((select offer_version from api.agency_custom_request(pg_temp.request())), 4, 'is one');
select throws_ok($$ select api.add_custom_offer_photo(pg_temp.offer(), pg_temp.file(4), 1600, 900) $$, '23505', null, 'the same photo twice is refused');
select lives_ok($$ select api.remove_custom_offer_photo(pg_temp.offer(), (pg_temp.photos())[1]) $$, 'one can go again');
select is(pg_temp.trash(), 1, 'and its file waits to be deleted');

-- ---------------------------------------------------------------- nobody takes an offer's folder (security review)
select pg_temp.sign_in('b2');
set local role authenticated;
select lives_ok($$ insert into public.trips (id, agency_id, destination_id, slug, title)
  values (pg_temp.offer(), 'a0000000-0000-4000-8000-000000002002', (select id from public.destinations where slug = 'luxor'), 'offer-grab', 'Grab') $$, 'an agency names an id for its new trip');
select is((select id = pg_temp.offer() from public.trips where slug = 'offer-grab'), false, 'and gets another one');
select throws_ok($$ select api.reserve_media_upload('trips/' || pg_temp.offer() || '/00000000-0000-4000-8000-000000000077.jpg', 'image/jpeg', 1000) $$, null, 'forbidden', 'so the offer''s folder stays closed to it');
delete from public.trips where slug = 'offer-grab';
reset role;
select results_eq($$ select right(f, 6) from api.release_custom_media() f $$, $$ values ('04.jpg') $$, 'the server releases it');
select is(pg_temp.trash(), 0, 'once');
do $$ begin
  for n in 5..9 loop
    perform pg_temp.file(n);
  end loop;
end $$;
select pg_temp.sign_in('b1');
set local role authenticated;
select lives_ok(format($$ select api.add_custom_offer_photo(pg_temp.offer(), 'trips/' || pg_temp.offer() || '/00000000-0000-4000-8000-0000000000%s.jpg', 1600, 900) $$, n), 'photo ' || n)
from unnest(array['05', '06', '07', '08', '09']) n;
select throws_ok($$ select api.add_custom_offer_photo(pg_temp.offer(), pg_temp.file(10), 1600, 900) $$, 'P0001', 'media_limit', '8 photos at most');

-- ---------------------------------------------------------------- a second agency; payout details; price for one age
select pg_temp.sign_in('b2');
select lives_ok($$ select * from api.save_custom_offer_draft(pg_temp.request(), pg_temp.form()) $$, 'the second agency answers too');
select api.add_custom_offer_photo(pg_temp.offer('b2'), pg_temp.file(n, pg_temp.offer('b2')), 1600, 900) from generate_series(1, 3) n;
reset role;
select throws_ok($$ select pg_temp.send('b2') $$, 'P0001', 'payout_details_required', 'no offer before Leal knows how to pay the agency');
set local session_replication_role = replica;
insert into public.agency_payout_details (agency_id, method, account_name, account, created_by)
values ('a0000000-0000-4000-8000-000000002002', 'instapay', 'Offer Two', 'two@instapay', '00000000-0000-4000-8000-0000000200b2');
set local session_replication_role = origin;
select is(pg_temp.send('b2', pg_temp.form(jsonb_build_object('children', 'same', 'childPrice', null, 'childMaxAge', null, 'date', pg_temp.today() + 28)),
  pg_temp.fields('{"child_price_per_person_piasters": null}')), 1, 'then it is sent');
select pg_temp.sign_in('f1');
set local role authenticated;
select results_eq(
  $$ select o -> 'agency' ->> 'name', (o ->> 'total_piasters')::int, (o ->> 'adults')::int, (o ->> 'children')::int from api.my_custom_request(), jsonb_array_elements(offers) o order by 1 $$,
  $$ values ('Offer One', 1500000, 2, 2), ('Offer Two', 2000000, 2, 2) $$, 'one price for every age counts both children as children');
select pg_temp.sign_in('f2');
select is_empty($$ select 1 from api.my_custom_request() $$, 'another traveler reads none of it');
reset role;
select set_config('request.jwt.claims', '', true);
update public.agencies set disabled_at = now(), disabled_reason = 'test' where id = 'a0000000-0000-4000-8000-000000002002';
select throws_ok($$ select pg_temp.send('b2') $$, 'P0001', 'not_found', 'an agency Leal switched off sends nothing');
select pg_temp.sign_in('f1');
set local role authenticated;
select is((select jsonb_array_length(offers) from api.my_custom_request()), 1, 'and its offer is not shown');
reset role;
select set_config('request.jwt.claims', '', true);
update public.agencies set disabled_at = null, disabled_reason = null where id = 'a0000000-0000-4000-8000-000000002002';

-- ---------------------------------------------------------------- extending (never past 2 days before the first day)
update public.custom_requests set trip_date = pg_temp.today() + 14, closes_at = now() + interval '7 days' where id = pg_temp.request();
set local session_replication_role = replica;
update public.custom_offers set offer_date = pg_temp.today() + 11 where id = pg_temp.offer('b2');
set local session_replication_role = origin;
select pg_temp.sign_in('f1');
set local role authenticated;
select is(api.extend_my_custom_request(pg_temp.request()), ((pg_temp.today() + 9)::timestamp at time zone 'Africa/Cairo'), 'open until 2 days before the earliest day the request allows');
select is((select can_extend from api.my_custom_request()), false, 'and that was the one time');
-- Security review: agencies read the closing time, so it must not tell what another one offered.
reset role;
select set_config('request.jwt.claims', '', true);
create temp table last_close on commit drop as
  select private.custom_request_last_close(r) as at from public.custom_requests r where r.id = pg_temp.request();
set local session_replication_role = replica;
update public.custom_offers set offer_date = pg_temp.today() + 17 where id = pg_temp.offer('b2');
set local session_replication_role = origin;
select is((select private.custom_request_last_close(r) from public.custom_requests r where r.id = pg_temp.request()),
  (select at from last_close), 'whatever day is offered, the request closes at the same time');
select pg_temp.sign_in('b1');
select is((select offer_dates from api.agency_custom_request(pg_temp.request())), array(select pg_temp.today() + g from generate_series(11, 17) g), 'days that are now too early are not offered');

-- ---------------------------------------------------------------- withdrawing (AC-11)
select pg_temp.sign_in('b2');
select lives_ok($$ select api.withdraw_custom_offer(pg_temp.offer('b2')) $$, 'the second agency takes its offer back');
select is((select offer_status from api.agency_custom_request(pg_temp.request())), null, 'it is gone');
select is(pg_temp.trash(), 3, 'with its photos');
select is((select count(*)::int from pg_temp.audit('withdrawn')), 1, 'audited');
select is_empty($$ select 1 from api.agency_custom_outcomes() $$, 'and leaves no line');
select lives_ok($$ select * from api.save_custom_offer_draft(pg_temp.request(), '{}') $$, 'it may start again');

-- ---------------------------------------------------------------- switched off: words can still be taken back
reset role;
select set_config('request.jwt.claims', '', true);
update public.site_settings set custom_trips = 'off';
select pg_temp.sign_in('b2');
set local role authenticated;
select throws_ok($$ select * from api.save_custom_offer_draft(pg_temp.request(), '{"stay": "hotel4"}', 1) $$, 'P0001', 'feature_off', 'off: no draft is saved');
select lives_ok($$ select api.withdraw_custom_offer(pg_temp.offer('b2')) $$, 'but an offer is taken back');
reset role;
select set_config('request.jwt.claims', '', true);
update public.site_settings set custom_trips = 'on';
select pg_temp.sign_in('b2');
set local role authenticated;
select lives_ok($$ select * from api.save_custom_offer_draft(pg_temp.request(), '{}') $$, 'and started again when it is on');

-- ---------------------------------------------------------------- a place without stops (review)
reset role;
select set_config('request.jwt.claims', '', true);
update public.trip_options set is_active = false where kind = 'place' and destination_id = (select id from public.destinations where slug = 'aswan');
select is((select count(*)::int from private.custom_trip_places() p join public.destinations d on d.id = p.destination_id where d.slug = 'aswan'), 0, 'a place counts only while Leal lists stops there');
select pg_temp.sign_in('b3');
select is((select count(*)::int from api.agency_places() where name = 'Aswan'), 0, 'and is not offered to an agency');
select pg_temp.sign_in('b1');
select is((select added from api.agency_places() where name = 'Aswan'), true, 'but stays with one that has it');
select set_config('request.jwt.claims', '', true);
update public.trip_options set is_active = true where kind = 'place' and destination_id = (select id from public.destinations where slug = 'aswan');

-- ---------------------------------------------------------------- in test mode only the picked agency
reset role;
select set_config('request.jwt.claims', '', true);
update public.site_settings set custom_trips = 'test', custom_trips_test_agency_id = 'a0000000-0000-4000-8000-000000002002';
select throws_ok($$ select pg_temp.send() $$, 'P0001', 'feature_off', 'switched to a test, another agency sends nothing');
select pg_temp.sign_in('b1');
set local role authenticated;
select is_empty($$ select 1 from api.agency_custom_request(pg_temp.request()) $$, 'nor reads the request');
reset role;
select set_config('request.jwt.claims', '', true);
update public.site_settings set custom_trips = 'on', custom_trips_test_agency_id = null;

-- ---------------------------------------------------------------- closing (AC-20, AC-21)
select pg_temp.sign_in('f1');
set local role authenticated;
select lives_ok($$ select api.cancel_my_custom_request(pg_temp.request()) $$, 'the traveler cancels');
reset role;
select is((select count(*)::int from public.custom_offers), 0, 'every offer goes with it');
select is(pg_temp.trash(), 11, 'and every photo waits to be deleted');
select pg_temp.sign_in('b1');
set local role authenticated;
select results_eq($$ select outcome, trip_date from api.agency_custom_outcomes() $$, $$ values ('closed', pg_temp.today() + 14) $$, 'the agency that sent one keeps a line');
select is_empty($$ select 1 from api.agency_custom_requests() $$, 'and nothing to answer');
select pg_temp.sign_in('b2');
select is_empty($$ select 1 from api.agency_custom_outcomes() $$, 'a draft that was never sent leaves none');
select throws_ok($$ select * from api.save_custom_offer_draft((select request_id from api.agency_custom_outcomes()), '{}') $$, 'P0001', 'not_found', 'nothing to write to');
reset role;
select throws_ok(format($$ select private.agency_open_custom_request(%L, 'a0000000-0000-4000-8000-000000002002') $$,
  (select id from public.custom_requests where user_id = '00000000-0000-4000-8000-0000000200f1')), 'P0001', 'request_closed', 'a closed request takes no offer');
update public.custom_requests set closed_at = now() - interval '11 days';
select pg_temp.sign_in('b1');
set local role authenticated;
select is_empty($$ select 1 from api.agency_custom_outcomes() $$, 'the line goes after 10 days');
reset role;

-- ---------------------------------------------------------------- the account is deleted, offers and all
select set_config('request.jwt.claims', '', true);
delete from private.custom_media_trash;
delete from public.custom_requests;
select pg_temp.sign_in('f1');
set local role authenticated;
select isnt(pg_temp.ask(20, false), null, 'a new request, on one day only');
select pg_temp.sign_in('b1');
select is((select offer_dates from api.agency_custom_request(pg_temp.request())), array[pg_temp.today() + 20], 'offers leave on that day');
select lives_ok($$ select * from api.save_custom_offer_draft(pg_temp.request(), '{}') $$, 'a draft');
select lives_ok($$ select api.add_custom_offer_photo(pg_temp.offer(), pg_temp.file(20), 1600, 900) $$, 'with a photo');
reset role;
select set_config('request.jwt.claims', '', true);
delete from auth.users where id = '00000000-0000-4000-8000-0000000200f1';
select is((select count(*)::int from public.custom_offers), 0, 'a login removed outside the app takes the offers too');
select is(pg_temp.trash(), 1, 'and queues their files');

-- ---------------------------------------------------------------- the numbers also in src/config/platform.ts
select is(private.custom_offer_audience(g), a, g || ' is good for ' || a)
from (values ('family', 'families'), ('youth', 'adults'), ('couple', 'couples'), ('solo', 'solo'), ('friends', 'groups')) v(g, a);

select * from finish();
rollback;
