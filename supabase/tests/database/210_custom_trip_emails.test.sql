-- Spec 0033 slice D: who is emailed, when, and how often (AC-22, AC-23), the agency's "booked and paid" email, and
-- what an admin reads and removes (AC-24).
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ---------------------------------------------------------------- fixtures (system context)
-- f1 to f9 and e1 to e4 tourists; a1 admin; b1 Tell One and b2 Tell Two serve Luxor and Aswan.
insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at)
select ('00000000-0000-4000-8000-0000000210' || v)::uuid, 'tell.' || v || '@test.local', 'authenticated', 'authenticated',
  jsonb_build_object('account', 'tourist', 'tourist_email', 'tell.' || v || '@test.local'), now()
from unnest(array['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'e1', 'e2', 'e3', 'e4']) v;
insert into auth.users (id, email, aud, role)
select ('00000000-0000-4000-8000-0000000210' || v)::uuid, 'tell.' || v || '@test.local', 'authenticated', 'authenticated'
from unnest(array['a1', 'b1', 'b2']) v;
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-0000000210b1', 'tell-one', 'Tell One'),
  ('a0000000-0000-4000-8000-0000000210b2', 'tell-two', 'Tell Two');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000210a1', 'admin', null, 'tell.a1@test.local', 'Admin', false),
  ('00000000-0000-4000-8000-0000000210b1', 'agency', 'a0000000-0000-4000-8000-0000000210b1', 'tell.b1@test.local', 'One', false),
  ('00000000-0000-4000-8000-0000000210b2', 'agency', 'a0000000-0000-4000-8000-0000000210b2', 'tell.b2@test.local', 'Two', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal)
select u.id, u.id, now(), now(), 'aal2' from auth.users u where u.email like 'tell.%@test.local';

set local session_replication_role = replica;
update public.trips set status = 'unpublished' where status = 'published';
delete from public.agency_destinations;
insert into public.agency_destinations (agency_id, destination_id)
select ('a0000000-0000-4000-8000-0000000210' || a)::uuid, d.id
from unnest(array['b1', 'b2']) a cross join public.destinations d where d.slug in ('luxor', 'aswan');
insert into public.agency_payout_details (agency_id, method, account_name, account, created_by)
select ('a0000000-0000-4000-8000-0000000210' || a)::uuid, 'instapay', 'Book', a || '@instapay', ('00000000-0000-4000-8000-0000000210' || a)::uuid
from unnest(array['b1', 'b2']) a;
set local session_replication_role = origin;
update public.site_settings set custom_trips = 'on';

create function pg_temp.sign_in(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-4000-8000-0000000210' || p_user, 'role', 'authenticated',
    'session_id', '00000000-0000-4000-8000-0000000210' || p_user, 'aal', 'aal2',
    'amr', json_build_array(json_build_object('method', case when p_user ~ '^[ef]' then 'otp' else 'password' end,
      'timestamp', 1764460800)))::text, true)
$$;
-- The server with its secret key: nobody is signed in.
create function pg_temp.server() returns void language sql as $$ select set_config('request.jwt.claims', '', true) $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Africa/Cairo')::date $$;
create function pg_temp.uid(p text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000210' || p)::uuid $$;
-- A family of 2 adults with children of 4 and 13, two nights from Cairo to Luxor and Aswan.
create function pg_temp.ask(p_user text) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.sign_in(p_user);
  select request_id into v from api.create_custom_request(pg_temp.today() + 30, true, 'cairo', 2, 'family', 2, array[4, 13],
    array['guided_visit', 'balloon'], array['Cook with a local family', 'See a wedding'], 'hotel4', null, null,
    array(select id from public.destinations where slug in ('luxor', 'aswan')), 'en');
  perform pg_temp.server();
  return v;
end $$;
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
  select jsonb_build_object('title', 'From Cairo to Luxor', 'title_ar', 'من القاهرة إلى الأقصر', 'summary', 'Two nights',
    'duration_days', 3, 'duration_nights', 2, 'pickup_area', 'Your hotel', 'meeting_point_map_url', null, 'audience', array['families'],
    'itinerary', '[{"title": "Karnak", "details": "Two hours", "day": 1}]'::jsonb,
    'extra_costs', '[{"label": "Ticket for Karnak", "label_ar": "تذكرة الكرنك", "amount_piasters": 60000, "mandatory": true, "per": "person"},
      {"label": "Cook with a local family", "label_ar": "Cook with a local family", "amount_piasters": 40000, "mandatory": false, "per": "person"}]'::jsonb,
    'price_per_person_piasters', 500000, 'child_price_per_person_piasters', 300000) || p
$$;
create function pg_temp.group_form(p jsonb default '{}') returns jsonb language sql as $$
  select pg_temp.form('{"priceBasis": "group", "groupPrice": 15000, "price": null, "children": null, "childPrice": null, "childMaxAge": null}' || p)
$$;
create function pg_temp.group_fields() returns jsonb language sql as $$
  select pg_temp.fields('{"price_per_person_piasters": null, "child_price_per_person_piasters": null}')
$$;
create function pg_temp.offer(p_agency text, p_tourist text) returns uuid language sql as $$
  select o.id from public.custom_offers o join public.custom_requests r on r.id = o.request_id
  where r.user_id = pg_temp.uid(p_tourist) and o.agency_id = ('a0000000-0000-4000-8000-0000000210' || p_agency)::uuid
$$;
create function pg_temp.version(p_offer uuid) returns integer language sql as $$ select version from public.custom_offers where id = p_offer $$;
create function pg_temp.photo(p_agency text, p_offer uuid) returns void language plpgsql as $$
declare v_name text;
begin
  insert into private.media_objects (name, content_type, byte_size, reserved_by, reserved_at, confirmed_at)
  values ('trips/' || p_offer || '/' || gen_random_uuid() || '.jpg', 'image/jpeg', 1000, pg_temp.uid(p_agency), now() - interval '1 hour', now())
  returning name into v_name;
  perform pg_temp.sign_in(p_agency);
  perform api.add_custom_offer_photo(p_offer, v_name, 1600, 900);
  perform pg_temp.server();
end $$;
-- Sends, or changes, an offer as the server does.
create function pg_temp.send(p_agency text, p_offer uuid, p_answers jsonb default pg_temp.form(), p_fields jsonb default pg_temp.fields())
returns integer language sql as $$
  select api.apply_custom_offer(pg_temp.uid(p_agency), p_offer, p_answers, '{"en": {"title": "A"}, "ar": {"title": "B"}}', p_fields,
    (select draft_version from public.custom_offers where id = p_offer))
$$;
create function pg_temp.answer(p_agency text, p_tourist text, p_answers jsonb default pg_temp.form(), p_fields jsonb default pg_temp.fields())
returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.sign_in(p_agency);
  select offer_id into v from api.save_custom_offer_draft(
    (select id from public.custom_requests where user_id = pg_temp.uid(p_tourist) and status = 'OPEN'), '{}');
  for i in 1..3 loop perform pg_temp.photo(p_agency, v); end loop;
  perform pg_temp.send(p_agency, v, p_answers, p_fields);
  return v;
end $$;
create function pg_temp.book(p_tourist text, p_offer uuid, p_version integer default null, p_client text default null) returns uuid language sql as $$
  select booking_id from api.custom_offer_checkout(pg_temp.uid(p_tourist), p_offer, coalesce(p_version, pg_temp.version(p_offer), 1),
    encode(sha256(convert_to(coalesce(p_client, p_tourist), 'UTF8')), 'hex'), 'en', 10, 24, 2, 1000, 24, null)
$$;
create function pg_temp.details(p_booking uuid, p_email text default 'someone.else@test.local') returns void language sql as $$
  select api.checkout_save_details(p_booking, p_email, '+201001234567', 'EG',
    (select jsonb_agg(jsonb_build_object('full_name', 'Traveler ' || n, 'type', case when n <= b.adults then 'adult' else 'child' end) order by n)
     from public.bookings b, generate_series(1, b.adults + b.children) n where b.id = p_booking))
$$;
create function pg_temp.start(p_booking uuid, p_tag text) returns void language plpgsql as $$
declare v_payment uuid;
begin
  select s.payment_id into v_payment from api.checkout_start_payment(p_booking, 'fake', 3, 10, 3) s;
  perform api.checkout_payment_session(v_payment, 's-' || p_tag, 'https://pay.example/s-' || p_tag);
end $$;
-- The provider says a session was paid in full, or not.
create function pg_temp.paid(p_tag text, out outcome text, out reason text, out hidden boolean) language sql as $$
  select r.outcome, r.reason, r.trip_hidden from public.payments p join public.bookings b on b.id = p.booking_id
  cross join lateral api.apply_payment_result('fake', 's-' || p_tag, null, true, null, b.total_piasters, 'EGP', 'pi-' || p_tag, 'ev-' || p_tag, 'paid', false) r
  where p.provider_session_id = 's-' || p_tag
$$;
create function pg_temp.failed(p_tag text) returns text language sql as $$
  select r.outcome from api.apply_payment_result('fake', 's-' || p_tag, null, false, 'cancelled', null, null, null, 'evf-' || p_tag, 'failed', false) r
$$;
-- The hold ran out.
create function pg_temp.expire(p_booking uuid) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  update public.bookings set hold_expires_at = now() - interval '1 minute', hold_extended = true where id = p_booking;
  set local session_replication_role = origin;
end $$;
create function pg_temp.trip(p_booking uuid) returns public.trips language sql as $$
  select t from public.trips t join public.bookings b on b.trip_id = t.id where b.id = p_booking
$$;
create function pg_temp.state(p_booking uuid) returns text language sql as $$ select status from public.bookings where id = p_booking $$;
create temp table k (name text primary key, id uuid) on commit drop;

select set_config('leal.tell.start', now()::text, true);
delete from public.rate_limits where key like 'ctmail:%';
create function pg_temp.request(p text) returns uuid language sql as $$
  select id from public.custom_requests where user_id = pg_temp.uid(p) order by created_at desc, status = 'OPEN' desc limit 1
$$;
create function pg_temp.agency(p text) returns uuid language sql as $$ select ('a0000000-0000-4000-8000-0000000210' || p)::uuid $$;
-- Moves a request, or its last email, into the past.
create function pg_temp.age(p text, p_by interval) returns void language sql as $$
  update public.custom_requests set created_at = created_at - p_by where id = pg_temp.request(p)
$$;
create function pg_temp.quiet(p text, p_by interval) returns void language sql as $$
  update public.custom_requests set offers_emailed_at = offers_emailed_at - p_by where id = pg_temp.request(p)
$$;
select results_eq($$ select private.custom_summary_time(x) from unnest(array['2027-01-10 05:59Z', '2027-01-10 06:00Z', '2027-07-10 04:59Z', '2027-07-10 05:00Z']::timestamptz[]) x $$,
  $$ values (false), (true), (false), (true) $$, 'summaries go out from 08:00 in Egypt, in winter and in summer');
create or replace function private.custom_summary_time(p_now timestamptz default now()) returns boolean language sql as $$ select coalesce(current_setting('leal.tell.morning', true), 'on') = 'on' $$;

-- ---------------------------------------------------------------- a new request (AC-22)
select pg_temp.ask('f1');
create temp table mail (n serial, agency_id uuid, email text, requests jsonb) on commit drop;
select ok(not private.custom_app_has_work(), 'a request of today asks nothing of the hourly job');
insert into mail (agency_id, email, requests) select * from api.custom_agency_email_next(pg_temp.request('f1'), 14);
select is((select count(*)::int from mail), 1, 'one agency at a time');
select is((select email from mail where n = 1), (select s.email from public.staff_members s where s.agency_id = (select agency_id from mail where n = 1)), 'without a contact email the login''s');
select is((select array_agg(x order by x) from mail, jsonb_object_keys(requests -> 0) x),
  array['activities', 'adults', 'child_ages', 'closes_at', 'flexible', 'group_type', 'id', 'nights', 'own_count', 'places', 'trip_date'],
  'the email reads what was asked and nothing that says who asked');
select is((select requests -> 0 -> 'own_count' from mail), to_jsonb(2), 'what the traveler typed is only counted');
select api.custom_agency_emailed((select agency_id from mail where n = 1), array[pg_temp.request('f1')], 'sent');
insert into mail (agency_id, email, requests) select * from api.custom_agency_email_next(pg_temp.request('f1'), 14);
select isnt((select agency_id from mail where n = 2), (select agency_id from mail where n = 1), 'then the next one');
select is((select count from public.rate_limits where key = 'ctmail:agency:day'), 2, 'each counts once toward the day');
select api.custom_agency_emailed((select agency_id from mail where n = 2), array[pg_temp.request('f1')], 'sent');
select is_empty($$ select * from api.custom_agency_email_next(pg_temp.request('f1'), 14) $$, 'and nobody twice');
select is((select count from public.rate_limits where key = 'ctmail:agency:day'), 2, 'nothing to send counts nothing');

-- The contact email first, and never a switched off login.
insert into public.agency_contacts (agency_id, phone, email) values (pg_temp.agency('b1'), '+201000000000', 'office@tell-one.example');
select is(api.custom_agency_email(pg_temp.agency('b1')), 'office@tell-one.example', 'the private contact email comes first');
set local session_replication_role = replica;
update public.staff_members set disabled_at = now(), disabled_reason = 'x' where agency_id = pg_temp.agency('b2');
set local session_replication_role = origin;
select is(api.custom_agency_email(pg_temp.agency('b2')), null, 'a switched off login is not written to');
select pg_temp.ask('f2');
select is((select count(*)::int from private.custom_requests_waiting(pg_temp.request('f2'))), 1, 'an agency without any address is left out');
set local session_replication_role = replica;
update public.staff_members set disabled_at = null, disabled_reason = null where agency_id = pg_temp.agency('b2');
set local session_replication_role = origin;

-- ---------------------------------------------------------------- the cap and the summary
select is_empty($$ select * from api.custom_agency_email_next(pg_temp.request('f2'), 2) $$, 'past the cap nobody is emailed');
select is((select count(*)::int from public.custom_request_agencies where request_id = pg_temp.request('f2') and emailed_at is null), 2, 'both agencies wait');
select is_empty($$ select * from api.custom_agency_email_next(null, 14) $$, 'not for a summary on the same day');
select pg_temp.ask('f3');
select pg_temp.age('f2', interval '1 day'), pg_temp.age('f3', interval '1 day');
select set_config('leal.tell.morning', 'off', true);
select ok(not private.custom_app_has_work(), 'before 08:00 nothing is due');
select set_config('leal.tell.morning', 'on', true);
select ok(private.custom_app_has_work(), 'from 08:00 the job has work');
-- An address the provider refuses steps aside for a day; a failure of the provider changes nothing. Neither counts.
create temp table refused on commit drop as select * from api.custom_agency_email_next(null, 14);
create temp table counted on commit drop as select count from public.rate_limits where key = 'ctmail:agency:day';
select api.custom_agency_emailed(agency_id, array(select (x ->> 'id')::uuid from jsonb_array_elements(requests) x), 'failed') from refused;
select is((select count from public.rate_limits where key = 'ctmail:agency:day'), (select count - 1 from counted), 'what was not sent does not count');
select is((select count(distinct agency_id)::int from private.custom_requests_waiting(null)), 2, 'after a failure both agencies still wait');
select api.custom_agency_emailed(agency_id, array(select (x ->> 'id')::uuid from jsonb_array_elements(requests) x), 'refused') from refused;
select is_empty($$ select 1 from private.custom_requests_waiting(null) where agency_id = (select agency_id from refused) $$, 'a refused address steps aside');
select is((select count(distinct agency_id)::int from private.custom_requests_waiting(null)), 1, 'and the other agency is next');
update public.custom_request_agencies set email_refused_at = email_refused_at - interval '21 hours' where email_refused_at is not null;
select is((select count(distinct agency_id)::int from private.custom_requests_waiting(null)), 2, 'the next day it is tried again');
select throws_ok($$ select api.custom_agency_emailed(pg_temp.agency('b1'), '{}', 'maybe') $$, 'P0001', 'invalid_settings', 'only known results');
create temp table summary on commit drop as select * from api.custom_agency_email_next(null, 14);
select is((select jsonb_array_length(requests) from summary), 2, 'one summary with everything the agency waits for');
select api.custom_agency_emailed(agency_id, array(select (x ->> 'id')::uuid from jsonb_array_elements(requests) x), 'sent') from summary;
-- The other one answered f2 meanwhile, so only f3 is news.
create temp table rest on commit drop as select w.agency_id from private.custom_requests_waiting(null) w limit 1;
select is((select count(distinct agency_id)::int from private.custom_requests_waiting(null)), 1, 'the other agency is next');
insert into public.custom_offers (request_id, agency_id) select pg_temp.request('f2'), agency_id from rest;
select is((select jsonb_array_length(requests) from api.custom_agency_email_next(null, 14)), 1, 'a request it already answers is not news');
select set_config('leal.tell.closed', pg_temp.request('f3')::text, true);
update public.custom_requests set closes_at = now() - interval '1 minute' where id = pg_temp.request('f3');
select is_empty($$ select * from private.custom_requests_waiting(null) $$, 'an agency still waiting when the request closes is not emailed');
delete from public.custom_offers where request_id = pg_temp.request('f2');
update public.site_settings set custom_trips = 'off';
select is_empty($$ select * from private.custom_requests_waiting(null) $$, 'nor while custom trips are off');
update public.site_settings set custom_trips = 'test', custom_trips_test_agency_id = (select agency_id from summary);
select is_empty($$ select * from private.custom_requests_waiting(null) $$, 'nor another agency during a test');
update public.site_settings set custom_trips = 'on', custom_trips_test_agency_id = null;
update public.agencies set disabled_at = now(), disabled_reason = 'x' where id = (select agency_id from rest);
select is_empty($$ select * from private.custom_requests_waiting(null) $$, 'nor one that Leal switched off');
update public.agencies set disabled_at = null, disabled_reason = null where id = (select agency_id from rest);
update public.custom_request_agencies set emailed_at = now() where emailed_at is null;

-- ---------------------------------------------------------------- offers (AC-23)
create temp table told (n serial, request_id uuid, email text, locale text, offers jsonb) on commit drop;
create function pg_temp.tell(p_request uuid, p_daily integer default 6) returns integer language plpgsql as $$
declare v integer;
begin
  insert into told (request_id, email, locale, offers) select * from api.custom_offers_email_next(p_request, p_daily);
  get diagnostics v = row_count;
  return v;
end $$;
create function pg_temp.accept(p_result text) returns void language sql as $$
  select api.custom_offers_emailed(request_id, offers, p_result) from told order by n desc limit 1
$$;
insert into k values ('one', pg_temp.answer('b1', 'f1'));
select is(pg_temp.tell(pg_temp.request('f1')), 1, 'the first offer is told at once');
select results_eq($$ select email, locale, jsonb_array_length(offers), offers -> 0 ->> 'id', (offers -> 0 ->> 'total_piasters')::int, offers -> 0 -> 'changed' from told $$,
  $$ select 'tell.f1@test.local', 'en', 1, id::text, 1800000, 'false'::jsonb from k where name = 'one' $$, 'to the account''s own address, with the offer and its total');
select is(pg_temp.tell(pg_temp.request('f1')), 0, 'while it is being sent nobody sends it again');
select pg_temp.accept('failed');
select is(pg_temp.tell(pg_temp.request('f1')), 0, 'one that failed waits an hour');
select pg_temp.quiet('f1', interval '59 minutes 50 seconds');
select is(pg_temp.tell(pg_temp.request('f1')), 1, 'and is sent again');
select pg_temp.accept('sent');
select pg_temp.quiet('f1', interval '4 hours');
select is(pg_temp.tell(pg_temp.request('f1')), 0, 'nothing new, no email');
select pg_temp.quiet('f1', interval '-4 hours');

insert into k values ('two', pg_temp.answer('b2', 'f1', pg_temp.group_form(), pg_temp.group_fields()));
select pg_temp.send('b1', (select id from k where name = 'one'), pg_temp.form('{"price": 4500}'), pg_temp.fields('{"price_per_person_piasters": 450000}'));
select is(pg_temp.tell(pg_temp.request('f1')), 0, 'later offers wait 3 hours after the last email');
select ok(not private.custom_app_has_work(), 'so the job has nothing to do');
select pg_temp.quiet('f1', interval '3 hours');
select ok(private.custom_app_has_work(), 'then it has');
select is(pg_temp.tell(null, 1), 0, 'past the day''s cap it waits');
select ok(private.custom_app_has_work(), 'and stays due');
select is(pg_temp.tell(null), 1, 'and one email groups both');
select results_eq($$ select (o ->> 'id')::uuid, (o -> 'changed')::boolean from told, jsonb_array_elements(offers) o where n = (select max(n) from told) order by 2 $$,
  $$ select id, name = 'one' from k where name in ('one', 'two') order by 2 $$, 'which is new and which changed');
-- A change while the email was on its way is not lost.
select pg_temp.send('b1', (select id from k where name = 'one'), pg_temp.form('{"price": 4400}'), pg_temp.fields('{"price_per_person_piasters": 440000}'));
select pg_temp.accept('sent');
select pg_temp.quiet('f1', interval '3 hours');
select is(pg_temp.tell(null), 1, 'a change made meanwhile is told next time');
select is((select jsonb_array_length(offers) from told order by n desc limit 1), 1, 'alone');
select pg_temp.accept('sent');

select pg_temp.send('b1', (select id from k where name = 'one'), pg_temp.form('{"price": 4300}'), pg_temp.fields('{"price_per_person_piasters": 430000}'));
select pg_temp.quiet('f1', interval '3 hours');
update public.site_settings set custom_trips = 'off';
select is(pg_temp.tell(null), 0, 'no email while custom trips are off');
update public.site_settings set custom_trips = 'on';
update public.agencies set disabled_at = now(), disabled_reason = 'x' where id = pg_temp.agency('b1');
select is(pg_temp.tell(null), 0, 'nor about an agency that Leal switched off');
update public.agencies set disabled_at = null, disabled_reason = null where id = pg_temp.agency('b1');
update auth.users set email_confirmed_at = null where id = pg_temp.uid('f1');
select is(pg_temp.tell(null), 0, 'nor to an address nobody confirmed');
update auth.users set email_confirmed_at = now() where id = pg_temp.uid('f1');

-- Changes alone use at most half of the day, a refused address is not asked again, and a failure gives its place back.
delete from public.rate_limits where key like 'ctmail:%';
insert into public.rate_limits (key, window_start, count)
values ('ctmail:customer:changes', date_trunc('day', now() at time zone 'UTC') at time zone 'UTC', 3);
select is(pg_temp.tell(null), 0, 'past half of the cap a change waits');
select ok(not exists (select 1 from public.rate_limits where key = 'ctmail:customer:day'), 'and takes nothing from new offers');
select pg_temp.ask('f5');
insert into k values ('new', pg_temp.answer('b1', 'f5'));
select is(pg_temp.tell(null), 1, 'a new offer still goes out');
select is((select request_id from told order by n desc limit 1), pg_temp.request('f5'), 'before the change that waited longer');
select pg_temp.accept('failed');
select ok(not exists (select 1 from public.rate_limits where key = 'ctmail:customer:day'), 'a failure gives its place back');
select pg_temp.quiet('f5', interval '1 hour');
select is(pg_temp.tell(null), 1, 'and is tried again');
select pg_temp.accept('refused');
select pg_temp.quiet('f5', interval '4 hours');
select is(pg_temp.tell(pg_temp.request('f5')), 0, 'a refused address is not asked again about the same offer');

-- ---------------------------------------------------------------- booked and paid
insert into k values ('b', pg_temp.book('f1', (select id from k where name = 'two')));
select pg_temp.details((select id from k where name = 'b'));
select pg_temp.start((select id from k where name = 'b'), 'b');
select is((pg_temp.paid('b')).outcome, 'confirmed', 'the traveler pays');
select is(pg_temp.tell(null), 0, 'no email about offers once one is booked');
select api.checkout_mark_email_sent((select id from k where name = 'b'), 'confirmation');
select api.checkout_mark_email_sent((select id from k where name = 'b'), 'ops');
create function pg_temp.due() returns boolean language sql as $$
  select private.recheck_has_work()
$$;
select ok(pg_temp.due(), 'the hourly payment check looks for an agency nobody told');
select throws_ok($$ select api.checkout_mark_email_sent((select id from k where name = 'b'), 'agent') $$, 'P0001', 'invalid_settings', 'only known kinds are marked');
select api.checkout_mark_email_sent((select id from k where name = 'b'), 'agency');
select isnt((select agency_email_sent_at from public.bookings where id = (select id from k where name = 'b')), null, 'the agency was told');
select throws_ok($$ update public.bookings set agency_email_sent_at = null where id = (select id from k where name = 'b') $$, 'P0001', 'immutable_column', 'for good');
select ok(not pg_temp.due(), 'and the check has no work left');

-- ---------------------------------------------------------------- the admin (AC-24)
select pg_temp.ask('f4');
insert into k values ('x', pg_temp.answer('b1', 'f4')), ('y', pg_temp.answer('b2', 'f4'));
select pg_temp.sign_in('b1');
select throws_ok($$ select * from api.admin_custom_requests() $$, '42501', 'forbidden', 'an agency does not read the list');
select throws_ok($$ select * from api.admin_custom_request(pg_temp.request('f4')) $$, '42501', 'forbidden', 'nor a request');
select throws_ok($$ select api.admin_remove_custom_offer((select id from k where name = 'y'), 'spam') $$, '42501', 'forbidden', 'nor removes another one''s offer');
select throws_ok($$ select api.admin_remove_custom_request(pg_temp.request('f4'), 'spam') $$, '42501', 'forbidden', 'nor a request');
select pg_temp.sign_in('f4');
select throws_ok($$ select api.admin_remove_custom_offer((select id from k where name = 'y'), 'spam') $$, '42501', 'forbidden', 'nor does a tourist');
select pg_temp.sign_in('a1');
select results_eq($$ select status, customer_email, agency_count, sent_count, children from api.admin_custom_requests('OPEN') where request_id = pg_temp.request('f4') $$,
  $$ values ('OPEN', 'tell.f4@test.local', 2, 2, 2) $$, 'an admin reads the requests');
select results_eq($$ select r.booking_reference from api.admin_custom_requests('BOOKED') r $$, $$ select reference from public.bookings where id = (select id from k where name = 'b') $$, 'booked ones lead to their booking');
select results_eq($$ select jsonb_array_length(offers), jsonb_array_length(agencies), cardinality(own_activities) from api.admin_custom_request(pg_temp.request('f4')) $$, $$ values (2, 2, 2) $$, 'and one with its offers');
select throws_ok($$ select api.admin_remove_custom_offer((select id from k where name = 'x'), ' ') $$, 'P0001', 'invalid_reason', 'a removal has a reason');

-- A draft is its agency's own.
select pg_temp.server();
select pg_temp.ask('f6');
insert into public.custom_offers (request_id, agency_id) values (pg_temp.request('f6'), pg_temp.agency('b1'));
insert into k select 'draft', id from public.custom_offers where request_id = pg_temp.request('f6');
select pg_temp.sign_in('a1');
select throws_ok($$ select api.admin_remove_custom_offer((select id from k where name = 'draft'), 'spam') $$, 'P0001', 'not_found', 'a draft is not removed');

-- An offer in checkout: the app ends that checkout first.
select pg_temp.server();
insert into k values ('hold', pg_temp.book('f4', (select id from k where name = 'x')));
select pg_temp.sign_in('a1');
select throws_ok($$ select api.admin_remove_custom_offer((select id from k where name = 'x'), 'A phone number in a photo') $$, 'P0001', 'payment_open', 'an offer in checkout is not removed under the traveler');
select pg_temp.server();
select api.checkout_cancel_hold((select id from k where name = 'hold'));
select pg_temp.sign_in('a1');
select lives_ok($$ select api.admin_remove_custom_offer((select id from k where name = 'x'), ' A phone number in a photo ') $$, 'then it is removed');
select is_empty($$ select 1 from public.custom_offers where id = (select id from k where name = 'x') $$, 'with its text');
select is((select count(*)::int from private.custom_media_trash where name like 'trips/' || (select id from k where name = 'x') || '/%'), 3, 'and its photos wait to be deleted');
select is((select custom_request_id from public.trips where id = (pg_temp.trip((select id from k where name = 'hold'))).id), null, 'its copy is emptied');
select results_eq($$ select actor_role, new_value ->> 'reason', actor_user_id from public.audit_log where entity_id = (select id::text from k where name = 'x') and action = 'custom_offer.removed' $$,
  $$ select 'admin', 'A phone number in a photo', pg_temp.uid('a1') $$, 'the audit log says who and why');
select throws_ok($$ select api.admin_remove_custom_offer((select id from k where name = 'x'), 'again') $$, 'P0001', 'not_found', 'once');
select pg_temp.sign_in('b1');
select results_eq($$ select outcome from api.agency_custom_outcomes() where request_id = pg_temp.request('f4') $$, $$ values ('removed') $$, 'its agency reads that Leal removed it');
select throws_ok($$ select * from api.save_custom_offer_draft(pg_temp.request('f4'), '{}') $$, 'P0001', 'not_found', 'and cannot answer this request again');

-- A request with a payment that runs, then without.
select pg_temp.server();
insert into k values ('pay', pg_temp.book('f4', (select id from k where name = 'y')));
select pg_temp.details((select id from k where name = 'pay')), pg_temp.start((select id from k where name = 'pay'), 'pay');
select pg_temp.sign_in('a1');
select throws_ok($$ select api.admin_remove_custom_request(pg_temp.request('f4'), 'Not a trip') $$, 'P0001', 'payment_open', 'nor a request while its traveler pays');
select pg_temp.server();
select pg_temp.failed('pay');
select pg_temp.sign_in('a1');
select lives_ok($$ select api.admin_remove_custom_request(pg_temp.request('f4'), 'Not a trip') $$, 'then it is removed');
select results_eq($$ select status, child_ages from public.custom_requests where id = pg_temp.request('f4') $$, $$ values ('CANCELLED', '{}'::smallint[]) $$, 'it closes like a cancelled one');
select is_empty($$ select 1 from public.custom_offers where request_id = pg_temp.request('f4') $$, 'without offers');
select results_eq($$ select actor_role, new_value ->> 'reason' from public.audit_log where entity_id = pg_temp.request('f4')::text and action like 'custom_request.%' and action <> 'custom_request.sent' $$,
  $$ values ('admin', 'Not a trip') $$, 'one line in the audit log, with the reason');
select throws_ok($$ select api.admin_remove_custom_request(pg_temp.request('f4'), 'again') $$, 'P0001', 'request_closed', 'a closed one is not removed again');
select throws_ok($$ select api.admin_remove_custom_request(pg_temp.request('f1'), 'late') $$, 'P0001', 'request_closed', 'nor a booked one');
select throws_ok($$ select api.admin_remove_custom_offer((select id from public.custom_offers where request_id = pg_temp.request('f1') limit 1), 'late') $$, 'P0001', 'request_closed', 'nor an offer of a booked one');
-- A traveler's own cancel still says so.
select pg_temp.sign_in('f2');
select api.cancel_my_custom_request(pg_temp.request('f2'));
select is((select actor_role || ' ' || action from public.audit_log where entity_id = pg_temp.request('f2')::text and action <> 'custom_request.sent'), 'tourist custom_request.cancelled', 'a traveler''s cancel is a cancel');

select * from finish();
rollback;
