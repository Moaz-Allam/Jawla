-- Spec 0033 slice A: custom trip requests. The switch (AC-25), the form's limits in the database (AC-2,
-- AC-3), only served places (AC-4), one open request and 3 a day (AC-5), who receives it (AC-6), what an
-- agency may read (AC-7, rule 3), closing, extending, account deletion, and the audit log (rule 7).
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ---------------------------------------------------------------- fixtures (system context)
-- t1, t2 tourists; a1 admin; b1 Agency One (a live trip in Dahab); b2 Agency Two (Luxor in its
-- profile); b3 Agency Off (disabled, a live trip in Aswan); b4 Agency Draft (a draft in Siwa).
insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at) values
  ('00000000-0000-4000-8000-0000000197f1', 'ask.one@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"ask.one@test.local"}', now()),
  ('00000000-0000-4000-8000-0000000197f2', 'ask.two@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"ask.two@test.local"}', now());
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000197a1', 'ask.admin@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000197b1', 'ask.b1@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000197b2', 'ask.b2@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000197b3', 'ask.b3@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000197b4', 'ask.b4@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000001971', 'ask-one', 'Ask One'),
  ('a0000000-0000-4000-8000-000000001972', 'ask-two', 'Ask Two'),
  ('a0000000-0000-4000-8000-000000001973', 'ask-off', 'Ask Off'),
  ('a0000000-0000-4000-8000-000000001974', 'ask-draft', 'Ask Draft');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000197a1', 'admin', null, 'ask.admin@test.local', 'Admin', false),
  ('00000000-0000-4000-8000-0000000197b1', 'agency', 'a0000000-0000-4000-8000-000000001971', 'ask.b1@test.local', 'One', false),
  ('00000000-0000-4000-8000-0000000197b2', 'agency', 'a0000000-0000-4000-8000-000000001972', 'ask.b2@test.local', 'Two', false),
  ('00000000-0000-4000-8000-0000000197b3', 'agency', 'a0000000-0000-4000-8000-000000001973', 'ask.b3@test.local', 'Off', false),
  ('00000000-0000-4000-8000-0000000197b4', 'agency', 'a0000000-0000-4000-8000-000000001974', 'ask.b4@test.local', 'Draft', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal)
select u.id, u.id, now(), now(), 'aal2' from auth.users u where u.email like 'ask.%@test.local';

-- Other live trips in this database would serve places too; these tests own the whole list.
set local session_replication_role = replica;
update public.trips set status = 'unpublished' where status = 'published';
delete from public.agency_destinations;
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area, status, first_published_at, published_at)
select v.id::uuid, v.agency::uuid, d.id, v.slug, v.slug, 'Summary', 'Description', 150000, 8, 'Center', v.status,
  case when v.status = 'published' then now() end, case when v.status = 'published' then now() end
from (values
  ('c0000000-0000-4000-8000-000000001971', 'a0000000-0000-4000-8000-000000001971', 'ask-dahab', 'dahab', 'published'),
  ('c0000000-0000-4000-8000-000000001973', 'a0000000-0000-4000-8000-000000001973', 'ask-aswan', 'aswan', 'published'),
  ('c0000000-0000-4000-8000-000000001974', 'a0000000-0000-4000-8000-000000001974', 'ask-siwa', 'siwa', 'draft')
) v(id, agency, slug, place, status)
join public.destinations d on d.slug = v.place;
set local session_replication_role = origin;
update public.agencies set disabled_at = now(), disabled_reason = 'test' where id = 'a0000000-0000-4000-8000-000000001973';

create function pg_temp.sign_in(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-4000-8000-0000000197' || p_user, 'role', 'authenticated',
    'session_id', '00000000-0000-4000-8000-0000000197' || p_user, 'aal', 'aal2',
    'amr', json_build_array(json_build_object('method', case when p_user like 'f%' then 'otp' else 'password' end,
      'timestamp', 1764460800)))::text, true)
$$;
create function pg_temp.mode(p_mode text, p_agency uuid default null) returns void language sql as $$
  select set_config('request.jwt.claims', '', true);
  update public.site_settings set custom_trips = p_mode, custom_trips_test_agency_id = p_agency
$$;
create function pg_temp.place(p_slug text) returns uuid language sql security definer as $$
  select id from public.destinations where slug = p_slug
$$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Africa/Cairo')::date $$;
-- A valid request with chosen parts replaced.
create function pg_temp.ask(p jsonb default '{}') returns integer language sql as $$
  select agency_count from api.create_custom_request(
    pg_temp.today() + coalesce((p ->> 'days')::int, 30),
    coalesce((p ->> 'flexible')::boolean, false),
    case when p ? 'city' then p ->> 'city' else 'cairo' end,
    coalesce((p ->> 'nights')::int, 2),
    coalesce(p ->> 'group', 'family'),
    coalesce((p ->> 'adults')::int, 2),
    case when p ? 'ages' then array(select v::int from jsonb_array_elements_text(p -> 'ages') v) else '{}' end,
    case when p ? 'activities' then array(select jsonb_array_elements_text(p -> 'activities')) else array['snorkel'] end,
    case when p ? 'own' then array(select jsonb_array_elements_text(p -> 'own')) else '{}' end,
    p ->> 'stay', (p ->> 'budget')::int, p ->> 'currency',
    case when p ? 'places' then array(select pg_temp.place(v) from jsonb_array_elements_text(p -> 'places') v) else '{}' end,
    coalesce(p ->> 'locale', 'en'))
$$;
create function pg_temp.reset_requests() returns void language sql security definer as $$
  delete from public.custom_requests;
  delete from public.rate_limits where key like 'custom_request:%'
$$;
-- The open request of one of the tourists here, or of the caller.
create function pg_temp.open_request(p_user text default null) returns uuid language sql security definer as $$
  select id from public.custom_requests
  where status = 'OPEN' and user_id = coalesce(('00000000-0000-4000-8000-0000000197' || p_user)::uuid, auth.uid())
$$;
grant usage on schema extensions to authenticated;

-- ---------------------------------------------------------------- no direct way in (rule 3)
select table_privs_are('public', t, r, array[]::text[], r || ' has no grant on ' || t)
from unnest(array['agency_destinations', 'custom_requests', 'custom_request_destinations', 'custom_request_agencies']) t
cross join unnest(array['anon', 'authenticated', 'service_role']) r;
select ok(has_column_privilege('anon', 'public.site_settings', 'custom_trips', 'select'), 'anyone may read the switch');
select ok(not has_column_privilege(r, 'public.site_settings', 'custom_trips_test_agency_id', 'select'),
  r || ' cannot read which agency tests it') from unnest(array['anon', 'authenticated']) r;

-- ---------------------------------------------------------------- off (AC-25)
select is((select custom_trips from public.site_settings), 'off', 'the switch starts off');
select pg_temp.sign_in('f1');
set local role authenticated;
select throws_ok($$ select pg_temp.ask() $$, 'P0001', 'feature_off', 'off: no request');
select throws_ok($$ select * from api.custom_request_options() $$, 'P0001', 'feature_off', 'off: no form');
select is_empty($$ select 1 from api.my_custom_request() $$, 'off: nothing to read');
select pg_temp.sign_in('b1');
select is(api.agency_custom_trips_on(), false, 'off: the agency sees nothing');
select throws_ok($$ select api.save_my_agency_places('{}') $$, 'P0001', 'feature_off', 'off: no places saved');

-- Only an admin moves the switch.
update public.site_settings set custom_trips = 'on' where id;
reset role;
select is((select custom_trips from public.site_settings), 'off', 'an agency cannot switch it on');
select pg_temp.sign_in('f1');
set local role authenticated;
update public.site_settings set custom_trips = 'on' where id;
reset role;
select is((select custom_trips from public.site_settings), 'off', 'a tourist cannot switch it on');
select pg_temp.sign_in('a1');
set local role authenticated;
select lives_ok($$ update public.site_settings set custom_trips = 'on' where id $$, 'an admin switches it on');
reset role;
select is((select new_value ->> 'custom_trips' from public.audit_log where entity_type = 'site_settings' order by id desc limit 1),
  'on', 'and the audit log has it');

-- ---------------------------------------------------------------- places an agency adds (AC-6)
select pg_temp.sign_in('b2');
set local role authenticated;
select is(api.save_my_agency_places(array[pg_temp.place('luxor'), pg_temp.place('hurghada')]), 2, 'an agency adds two places');
select is(api.save_my_agency_places(array[pg_temp.place('luxor')]), 1, 'and removes one');
select is(api.save_my_agency_places(array[pg_temp.place('luxor')]), 0, 'the same list again changes nothing');
select throws_ok($$ select api.save_my_agency_places(array[gen_random_uuid()]) $$, 'P0001', 'not_found', 'an unknown place is refused');
select results_eq(
  $$ select name, from_trips, added from api.agency_places() where from_trips or added $$,
  $$ values ('Luxor', false, true) $$, 'it reads its own places'
);
select is_empty(
  $$ select 1 from api.agency_places('a0000000-0000-4000-8000-000000001971') where from_trips $$,
  'naming another agency still reads its own'
);
select pg_temp.sign_in('b1');
select results_eq(
  $$ select name, from_trips, added from api.agency_places() where from_trips or added $$,
  $$ values ('Dahab', true, false) $$, 'a live trip counts its place'
);
select pg_temp.sign_in('b3');
select throws_ok($$ select api.save_my_agency_places('{}') $$, '42501', null, 'a disabled agency saves nothing');
select pg_temp.sign_in('f1');
select throws_ok($$ select api.save_my_agency_places('{}') $$, '42501', null, 'a tourist saves no places');
select is_empty($$ select 1 from api.agency_places('a0000000-0000-4000-8000-000000001971') $$, 'and reads none');
reset role;
select results_eq(
  $$ select old_value -> 'places', new_value -> 'places' from public.audit_log where action = 'agency.places_changed' and actor_user_id::text like '%0000000197__' order by id $$,
  $$ values ('[]'::jsonb, '["hurghada", "luxor"]'::jsonb), ('["hurghada", "luxor"]'::jsonb, '["luxor"]'::jsonb) $$,
  'every change of places is in the audit log'
);

-- ---------------------------------------------------------------- what the form offers (AC-4)
select pg_temp.sign_in('f1');
set local role authenticated;
select is(
  (select array_agg(p ->> 'name' order by p ->> 'name') from api.custom_request_options(), jsonb_array_elements(places) p),
  array['Dahab', 'Luxor'],
  'only places an active agency serves: no disabled agency, no draft'
);
select ok((select jsonb_array_length(activities) > 5 from api.custom_request_options()), 'and Leal''s activity list');

-- ---------------------------------------------------------------- limits (AC-2, AC-3)
select throws_ok(format($$ select pg_temp.ask(%L) $$, v.input), 'P0001', v.code, v.label)
from (values
  ('{"days": 3}', 'date_out_of_range', '3 days ahead is too soon'),
  ('{"days": 366}', 'date_out_of_range', '366 days ahead is too far'),
  ('{"city": "paris"}', 'invalid_input', 'an unknown city'),
  ('{"city": null}', 'invalid_input', 'no city'),
  ('{"nights": 15}', 'invalid_input', '15 nights'),
  ('{"nights": -1}', 'invalid_input', 'negative nights'),
  ('{"nights": 99999}', 'invalid_input', 'a number that does not fit'),
  ('{"group": "team"}', 'invalid_input', 'an unknown group'),
  ('{"adults": 0}', 'invalid_input', 'no adult'),
  ('{"adults": 9, "ages": [4, 5]}', 'invalid_input', '11 people'),
  ('{"ages": [18]}', 'invalid_input', 'a child of 18'),
  ('{"ages": [-1]}', 'invalid_input', 'a child of minus 1'),
  ('{"group": "couple", "adults": 3}', 'invalid_input', 'a couple of 3'),
  ('{"group": "couple", "ages": [4]}', 'invalid_input', 'a couple with a child'),
  ('{"group": "solo", "adults": 2}', 'invalid_input', 'solo with 2'),
  ('{"group": "youth", "ages": [15]}', 'invalid_input', 'youth with a child'),
  ('{"group": "friends", "ages": [15]}', 'invalid_input', 'friends with a child'),
  ('{"activities": []}', 'invalid_input', 'no activity at all'),
  ('{"activities": ["base_jump"]}', 'invalid_input', 'an activity off the list'),
  ('{"own": ["a"]}', 'invalid_input', 'an own activity of 1 character'),
  ('{"own": ["1a","2a","3a","4a","5a","6a"]}', 'invalid_input', '6 own activities'),
  ('{"own": ["call me 010 1234 5678"]}', 'contact_in_text', 'a phone number'),
  ('{"own": ["call 010 1234", "567 8901 please"]}', 'contact_in_text', 'a phone number split over two'),
  ('{"own": ["०१०१२३४५६७८"]}', 'contact_in_text', 'digits of another script'),
  ('{"own": ["\u200b\u200b\u200b"]}', 'invalid_input', 'nothing anyone can see'),
  ('{"own": ["me@example.com"]}', 'contact_in_text', 'an email'),
  ('{"own": ["see www.example.com"]}', 'contact_in_text', 'a link'),
  ('{"nights": 0, "stay": "hotel3"}', 'invalid_input', 'a hotel for a day trip'),
  ('{"stay": "palace"}', 'invalid_input', 'an unknown place to sleep'),
  ('{"budget": 100}', 'invalid_input', 'a budget without a currency'),
  ('{"budget": 0, "currency": "USD"}', 'invalid_input', 'a budget of 0'),
  ('{"locale": "fr"}', 'invalid_input', 'an unknown language'),
  ('{"places": ["aswan"]}', 'no_agency', 'only a disabled agency there'),
  ('{"places": ["dahab", "siwa"]}', 'no_agency', 'one place nobody serves')
) v(input, code, label);
select throws_ok(format($$ select pg_temp.ask(jsonb_build_object('own', jsonb_build_array(%L))) $$, repeat('x', 61)),
  'P0001', 'invalid_input', 'an own activity of 61 characters');
select throws_ok($$ select pg_temp.ask(jsonb_build_object('own', jsonb_build_array(repeat('x', 100000)))) $$,
  'P0001', 'invalid_input', 'a huge text is refused before the text rules');
select is_empty($$ select 1 from api.my_custom_request() $$, 'nothing was saved by a refusal');

-- ---------------------------------------------------------------- a good request
select is(pg_temp.ask('{"places": ["dahab", "luxor"], "ages": [4, 11], "own": ["  Birthday \n dinner ", "Birthday dinner"], "stay": "hotel4", "budget": 300, "currency": "USD", "flexible": true, "locale": "ar"}'),
  2, 'it goes to every agency serving one of the places');
select results_eq(
  $$ select trip_date, flexible, city, nights::int, group_type, adults::int, child_ages::int[], jsonb_array_length(places),
       activities -> 0 ->> 'code', own_activities, stay, budget_amount, budget_currency, agency_count, can_extend from api.my_custom_request() $$,
  $$ values (pg_temp.today() + 30, true, 'cairo', 2, 'family', 2, array[4, 11], 2, 'snorkel', array['Birthday dinner'], 'hotel4', 300, 'USD', 2, true) $$,
  'the tourist reads back what they asked, own words tidied'
);
select throws_ok($$ select pg_temp.ask() $$, 'P0001', 'request_open', 'a second one is refused while it is open (AC-5)');
select is((select closes_at from api.my_custom_request()), now() + interval '7 days', 'it stays open 7 days');

select pg_temp.sign_in('f2');
select is_empty($$ select 1 from api.my_custom_request() $$, 'another tourist does not see it');
select throws_ok($$ select api.cancel_my_custom_request(pg_temp.open_request('f1')) $$, 'P0001', 'not_found', 'nor cancels it');
select throws_ok($$ select api.extend_my_custom_request(pg_temp.open_request('f1')) $$, 'P0001', 'not_found', 'nor extends it');

-- ---------------------------------------------------------------- what agencies read (AC-7)
select pg_temp.sign_in('b1');
select results_eq(
  $$ select group_type, adults::int, child_ages::int[], own_activities, budget_amount, total_count from api.agency_custom_requests() $$,
  $$ values ('family', 2, array[4, 11], array['Birthday dinner'], 300, 1::bigint) $$, 'a receiving agency reads the request'
);
select is_empty($$ select 1 from api.agency_custom_requests(2) $$, 'page 2 is empty');
select is_empty($$ select 1 from api.my_custom_request() $$, 'staff has no request of its own');
select throws_ok($$ select pg_temp.ask() $$, 'P0001', 'not_allowed', 'staff cannot ask');
select pg_temp.sign_in('b4');
select is_empty($$ select 1 from api.agency_custom_requests() $$, 'an agency that does not serve the places reads nothing');
select pg_temp.sign_in('a1');
select is_empty($$ select 1 from api.agency_custom_requests() $$, 'an admin is not an agency');
reset role;
set local role anon;
select throws_ok($$ select * from api.agency_custom_requests() $$, '42501', null, 'anon cannot call it');
select throws_ok($$ select * from api.my_custom_request() $$, '42501', null, 'nor the tourist''s');
reset role;
select is_empty(
  $$ select 1 from unnest((select proargnames from pg_proc where proname = 'agency_custom_requests')) n
     where n ~ '(user|email|phone|name|locale|created)' $$,
  'the agency list has no column about who asked'
);

-- Fixed when sent: a place added later brings no old request.
insert into public.agency_destinations (agency_id, destination_id)
values ('a0000000-0000-4000-8000-000000001974', pg_temp.place('dahab'));
select pg_temp.sign_in('b4');
set local role authenticated;
select is_empty($$ select 1 from api.agency_custom_requests() $$, 'the list of agencies is fixed when the request is sent (AC-6)');
reset role;
delete from public.agency_destinations where agency_id = 'a0000000-0000-4000-8000-000000001974';

-- ---------------------------------------------------------------- extend once
select pg_temp.sign_in('f1');
set local role authenticated;
select is(api.extend_my_custom_request(pg_temp.open_request()), now() + interval '14 days', 'extending adds 7 days');
select throws_ok($$ select api.extend_my_custom_request(pg_temp.open_request()) $$, 'P0001', 'already_extended', 'only once');
select is((select can_extend from api.my_custom_request()), false, 'and the page knows');

-- ---------------------------------------------------------------- cancel
select lives_ok($$ select api.cancel_my_custom_request(pg_temp.open_request()) $$, 'the tourist cancels');
select is_empty($$ select 1 from api.my_custom_request() $$, 'the page is empty again');
select pg_temp.sign_in('b1');
select is_empty($$ select 1 from api.agency_custom_requests() $$, 'and it left the portal');
reset role;
select results_eq(
  $$ select status, closed_at is not null, cardinality(child_ages) from public.custom_requests $$,
  $$ values ('CANCELLED', true, 0) $$, 'closing clears the children''s ages'
);
select results_eq(
  $$ select action, actor_role, new_value ->> 'status' from public.audit_log where entity_type = 'custom_request' and actor_user_id::text like '%0000000197__' order by id $$,
  $$ values ('custom_request.sent', 'tourist', 'OPEN'), ('custom_request.extended', 'tourist', null), ('custom_request.cancelled', 'tourist', 'CANCELLED') $$,
  'sent, extended, cancelled: all audited (rule 7)'
);
select is_empty(
  $$ select 1 from public.audit_log where entity_type = 'custom_request' and (coalesce(old_value::text, '') || new_value::text) ~* 'birthday|snorkel' $$,
  'never with the tourist''s words'
);

-- ---------------------------------------------------------------- 3 a day, short notice, expiry
select pg_temp.sign_in('f1');
set local role authenticated;
select is(pg_temp.ask('{"days": 4, "nights": 0}'), 2, 'no place named: every agency that serves any place (AC-4)');
select is((select closes_at from api.my_custom_request()), (pg_temp.today() + 2)::timestamp at time zone 'Africa/Cairo',
  'close to the trip it ends 2 days before, at midnight in Egypt');
select is((select can_extend from api.my_custom_request()), false, 'with nothing left to extend');
select throws_ok($$ select api.extend_my_custom_request(pg_temp.open_request()) $$, 'P0001', 'extend_not_possible', 'extending says so');
reset role;
update public.custom_requests set closes_at = now() - interval '1 minute' where status = 'OPEN';
select pg_temp.sign_in('b1');
set local role authenticated;
select is_empty($$ select 1 from api.agency_custom_requests() $$, 'past its closing time agencies no longer see it');
select pg_temp.sign_in('f1');
select is_empty($$ select 1 from api.my_custom_request() $$, 'nor does the tourist');
select is(pg_temp.ask(), 2, 'and a new one can be sent');
select lives_ok($$ select api.cancel_my_custom_request(pg_temp.open_request()) $$, 'which is cancelled');
select throws_ok($$ select pg_temp.ask() $$, 'P0001', 'too_many_requests', 'the 4th in 24 hours is refused');
reset role;
select is((select count(*)::int from public.custom_requests where status = 'EXPIRED'), 1, 'the old one is expired');
select is((select actor_role from public.audit_log where action = 'custom_request.expired'), 'system', 'by the system');

-- ---------------------------------------------------------------- test mode (AC-25)
select pg_temp.reset_requests();
select pg_temp.mode('test', 'a0000000-0000-4000-8000-000000001972');
select pg_temp.sign_in('f1');
set local role authenticated;
select is(
  (select array_agg(p ->> 'name') from api.custom_request_options(), jsonb_array_elements(places) p),
  array['Luxor'], 'in test only the picked agency''s places count'
);
select is(pg_temp.ask(), 1, 'and only it receives');
select pg_temp.sign_in('b1');
select is(api.agency_custom_trips_on(), false, 'other agencies see nothing');
select pg_temp.sign_in('b2');
select is(api.agency_custom_trips_on(), true, 'the picked one does');
select is(api.custom_trips_test_agency(), null, 'but no agency can ask which one is picked');
select is((select count(*)::int from api.agency_custom_requests()), 1, 'with the request');
reset role;

-- Off again: hidden everywhere, but the tourist can still take it back.
select pg_temp.mode('off');
select pg_temp.sign_in('b2');
set local role authenticated;
select is_empty($$ select 1 from api.agency_custom_requests() $$, 'switched off, the portal is empty');
select pg_temp.sign_in('f1');
select throws_ok($$ select api.extend_my_custom_request(pg_temp.open_request()) $$, 'P0001', 'feature_off', 'no extension');
select lives_ok($$ select api.cancel_my_custom_request(pg_temp.open_request()) $$, 'but a request can still be cancelled');
reset role;

-- ---------------------------------------------------------------- the table's own rules
select throws_ok(
  $$ update public.custom_requests set status = 'BOOKED' where status = 'CANCELLED' $$, '23514', null,
  'booked needs its booking'
);
select throws_ok(
  $$ update public.custom_requests set closed_at = null where status = 'CANCELLED' $$, '23514', null,
  'a closed request keeps its closing time'
);
select ok(pg_get_functiondef('private.custom_own_activities_valid(text[])'::regprocedure) !~ 'contact|hidden',
  'the table''s own check holds no rule that may change later');

-- ---------------------------------------------------------------- who receives (AC-6)
select pg_temp.reset_requests();
select pg_temp.mode('on');
select pg_temp.sign_in('f1');
set local role authenticated;
select is(pg_temp.ask('{"places": ["luxor"], "ages": [4, 7]}'), 1, 'one place goes only to the agency there');
select pg_temp.sign_in('b2');
select is((select count(*)::int from api.agency_custom_requests()), 1, 'which reads it');
select pg_temp.sign_in('b1');
select is_empty($$ select 1 from api.agency_custom_requests() $$, 'an agency working elsewhere does not');
select pg_temp.sign_in('f1');
select throws_ok($$ select api.cancel_my_custom_request(gen_random_uuid()) $$, 'P0001', 'not_found',
  'an old tab cannot cancel another request');
select throws_ok($$ select api.extend_my_custom_request(gen_random_uuid()) $$, 'P0001', 'not_found', 'nor extend it');
reset role;

-- ---------------------------------------------------------------- the hourly job
select results_eq(
  $$ select schedule, command from cron.job where jobname = 'custom-trips-tick' $$,
  $$ values ('50 * * * *', 'select private.custom_trips_tick()') $$, 'it runs every hour'
);
select is(private.custom_trips_tick(), 0, 'an open request in time is left alone');
update public.custom_requests set closes_at = now() - interval '1 minute' where status = 'OPEN';
select is(private.custom_trips_tick(), 1, 'one past its time is closed');
select results_eq(
  $$ select status, cardinality(child_ages), closed_at is not null from public.custom_requests $$,
  $$ values ('EXPIRED', 0, true) $$, 'and the children''s ages are gone'
);
update public.custom_requests set closed_at = now() - interval '9 days';
select private.custom_trips_tick();
select is((select count(*)::int from public.custom_requests), 1, 'after 9 days it is still there');
update public.custom_requests set closed_at = now() - interval '11 days';
select private.custom_trips_tick();
select is((select count(*)::int from public.custom_requests), 0, 'after 10 it is deleted');

-- ---------------------------------------------------------------- a test hides what others received
select pg_temp.sign_in('f1');
set local role authenticated;
select is(pg_temp.ask('{"ages": [4]}'), 2, 'sent to both while on');
reset role;
select pg_temp.mode('test', 'a0000000-0000-4000-8000-000000001972');
select pg_temp.sign_in('b1');
set local role authenticated;
select is_empty($$ select 1 from api.agency_custom_requests() $$, 'then in test the other agency reads nothing');
select pg_temp.sign_in('a1');
select is(api.custom_trips_test_agency(), 'a0000000-0000-4000-8000-000000001972'::uuid, 'the admin sees which agency tests');
select pg_temp.sign_in('f1');
select is(api.custom_trips_test_agency(), null, 'a tourist does not');
reset role;

-- ---------------------------------------------------------------- account deletion
-- A login removed outside the app (the project's dashboard).
select set_config('request.jwt.claims', '', true);
select lives_ok($$ delete from auth.users where id = '00000000-0000-4000-8000-0000000197f1' $$, 'a login is removed by hand');
select is((select count(*)::int from public.custom_requests), 0, 'its open request goes with it');
select is((select count(*)::int from public.audit_log where action = 'custom_request.cancelled' and actor_role = 'system'
    and occurred_at >= now()), 1, 'and that is audited');

select pg_temp.mode('on');
select pg_temp.sign_in('f2');
set local role authenticated;
select is(pg_temp.ask('{"ages": [7]}'), 2, 'a second tourist asks');
select lives_ok($$ select api.delete_my_account() $$, 'and deletes the account');
reset role;
select is((select count(*)::int from public.custom_requests), 0, 'nothing they wrote is kept');
select is((select actor_role from public.audit_log where action = 'custom_request.cancelled' order by id desc limit 1),
  'tourist', 'closed by them first');
insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at) values
  ('00000000-0000-4000-8000-0000000197f3', 'ask.again@test.local', 'authenticated', 'authenticated',
   '{"account":"tourist","tourist_email":"ask.again@test.local"}', now());
insert into public.rate_limits (key, window_start, count)
values ('custom_request:' || encode(sha256('ask.again@test.local'), 'hex'), to_timestamp(floor(extract(epoch from now()) / 86400) * 86400), 3);
select pg_temp.sign_in('f3');
set local role authenticated;
select throws_ok($$ select pg_temp.ask() $$, 'P0001', 'too_many_requests', 'a new account on the same email keeps the day''s limit');
reset role;

select * from finish();
rollback;
