-- Spec 0031 (owner, 2026-12-28): the standard trip listing. An agency's text never reaches a page (not
-- even through the Data API), a page goes live only with a finished form and approved photos in its
-- boxes, the largest group caps every date, and trips made before the form stay as they are.
begin;
create extension if not exists pgtap with schema extensions;
select plan(81);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000195a1', 'std.admin@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000195b1', 'std.one@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000195b2', 'std.two@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000195c1', 'std.tourist@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000001951', 'std-one', 'Std One'),
  ('a0000000-0000-4000-8000-000000001952', 'std-two', 'Std Two');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000195a1', 'admin', null, 'std.admin@test.local', 'Admin', false),
  ('00000000-0000-4000-8000-0000000195b1', 'agency', 'a0000000-0000-4000-8000-000000001951', 'std.one@test.local', 'One', false),
  ('00000000-0000-4000-8000-0000000195b2', 'agency', 'a0000000-0000-4000-8000-000000001952', 'std.two@test.local', 'Two', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000195a1', '00000000-0000-4000-8000-0000000195a1', now(), now(), 'aal2');
insert into public.agency_payout_details (agency_id, method, account_name, account, created_by) values
  ('a0000000-0000-4000-8000-000000001951', 'vodafone_cash', 'Std One', '01000000000', '00000000-0000-4000-8000-0000000195b1');

create function pg_temp.sign_in(p_user text, p_aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-4000-8000-0000000195' || p_user, 'role', 'authenticated', 'aal', p_aal,
    'session_id', '00000000-0000-4000-8000-0000000195' || p_user,
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', 1764460800)))::text, true)
$$;
create function pg_temp.sign_out() returns void language sql as $$
  select set_config('request.jwt.claims', '', true)
$$;

-- A photo file already stored for a trip, and its path.
create function pg_temp.file(p_trip text, p_n integer) returns text language plpgsql security definer as $$
declare
  v_path text := format('trips/c0000000-0000-4000-8000-00000000%s/e0000000-0000-4000-8000-%s.jpg', p_trip, lpad(p_n::text, 12, '0'));
begin
  insert into private.media_objects (name, content_type, byte_size, confirmed_at) values (v_path, 'image/jpeg', 2000, now())
  on conflict do nothing;
  return v_path;
end;
$$;
-- The answers of a day trip with every question answered.
create function pg_temp.answers(p_more jsonb default '{}') returns jsonb language sql as $$
  select '{"destination": "dahab", "city": "dahab", "length": "day", "start": "08:00", "end": "16:00",
    "groupMax": 12, "groupMin": 4, "languages": ["en"], "minAge": 0,
    "effort": "easy", "audience": ["adults"], "notSuitable": ["everyone"],
    "stops": [{"place": "blue_hole"}, {"place": "three_pools"}], "shopping": "none", "join": "meeting",
    "meetingPoint": "dahab_lighthouse", "vehicle": "minibus", "ac": "yes", "driveMinutes": 30,
    "meals": [{"id": "lunch", "cost": "included"}], "drinks": "water", "photography": "no",
    "bring": ["id"], "notAllowed": ["nothing"], "price": 1500}'::jsonb || p_more
$$;
create function pg_temp.fields(p_more jsonb default '{}') returns jsonb language sql as $$
  select '{"slug": "from-dahab-blue-hole", "title": "From Dahab: Blue Hole", "title_ar": "من دهب: البلو هول",
    "summary": "Full day Dahab trip.", "description": "See the reef.", "price_per_person_piasters": 150000,
    "duration_hours": 8, "pickup_area": "Dahab Lighthouse", "incl_meals": "included", "audience": ["adults"],
    "itinerary": [{"title": "Blue Hole"}], "extra_costs": []}'::jsonb || p_more
$$;
create function pg_temp.apply(p_user text, p_trip text, p_publish boolean, p_answers jsonb default pg_temp.answers(), p_fields jsonb default pg_temp.fields())
returns jsonb language sql as $$
  select api.apply_trip_form(('00000000-0000-4000-8000-0000000195' || p_user)::uuid,
    ('c0000000-0000-4000-8000-00000000' || p_trip)::uuid, p_answers, '{"en": {"title": "x"}, "ar": {"title": "x"}}', p_fields, p_publish)
$$;
-- That many days from now, at the form's time.
create function pg_temp.day(p_days integer) returns timestamptz language sql as $$
  select ((now() at time zone 'Africa/Cairo')::date + p_days + time '08:00') at time zone 'Africa/Cairo'
$$;

-- An old trip, live before the form existed, with one plain photo and a 40 seat date.
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select 'c0000000-0000-4000-8000-000000001951', 'a0000000-0000-4000-8000-000000001951', d.id, 'std-old', 'Old trip',
  'Summary', 'Description', 150000, 8, 'Dahab center'
from public.destinations d where d.slug = 'dahab';
insert into public.trip_media (trip_id, kind, storage_path, width, height) values
  ('c0000000-0000-4000-8000-000000001951', 'photo', pg_temp.file('1951', 1), 800, 600);
update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000001951';
insert into public.departures (trip_id, departs_at, allocated_seats) values
  ('c0000000-0000-4000-8000-000000001951', now() + interval '20 days', 40);

-- ---------------------------------------------------------------- the lists
select is((select count(*)::integer from public.trip_options where kind = 'place' and destination_id in
  (select id from public.destinations where slug = 'dahab')), 7, 'Dahab starts with its places');
select is_empty(
  $$ select p.code, a from public.trip_options p cross join lateral jsonb_array_elements_text(p.details -> 'do') a
     where p.kind = 'place' and not exists (select 1 from public.trip_options x where x.kind = 'activity' and x.code = a) $$,
  'every activity a place offers is on the list'
);
select is_empty(
  $$ select code from public.trip_options where kind = 'place'
     and (char_length(details ->> 'see') > 60 or char_length(details ->> 'see_ar') > 60) $$,
  'the short names fit the one sentence summary'
);
select table_privs_are('public', 'trip_options', 'anon', array[]::text[], 'visitors cannot read the lists');
select table_privs_are('public', 'trip_drafts', 'anon', array[]::text[], 'visitors cannot read drafts');
select table_privs_are('public', 'trip_option_requests', 'anon', array[]::text[], 'visitors cannot read requests');
select ok(not has_column_privilege('anon', 'public.trips', 'answers', 'select'), 'visitors cannot read raw answers');
select ok(has_column_privilege('anon', 'public.trips', 'page', 'select'), 'visitors read the finished page');
select ok(not has_function_privilege('authenticated', 'api.apply_trip_form(uuid, uuid, jsonb, jsonb, jsonb, boolean, timestamptz)', 'execute'),
  'only the server puts answers on a trip');

-- ---------------------------------------------------------------- an agency writes no page text
-- These tests name their trips by fixed ids, which an agency cannot choose (tested with the offers' folders, file 200).
alter table public.trips disable trigger trips_assign_id;
select pg_temp.sign_in('b1');
set local role authenticated;
select lives_ok(
  $$ insert into public.trips (id, agency_id, destination_id, slug, title)
     select 'c0000000-0000-4000-8000-000000001952', 'a0000000-0000-4000-8000-000000001951', id, 'std-new', 'New Dahab trip'
     from public.destinations where slug = 'dahab' $$,
  'an agency starts a draft'
);
select ok((select standard from public.trips where id = 'c0000000-0000-4000-8000-000000001952'), 'every new agency trip uses the form');
select lives_ok(
  $$ insert into public.trips (id, agency_id, destination_id, slug, title, standard, unlimited_seats)
     select 'c0000000-0000-4000-8000-000000001953', 'a0000000-0000-4000-8000-000000001951', id, 'std-sneaky', 'Sneaky', false, true
     from public.destinations where slug = 'dahab' $$,
  'asking for the old form is ignored'
);
select results_eq(
  $$ select standard, unlimited_seats from public.trips where id = 'c0000000-0000-4000-8000-000000001953' $$,
  $$ values (true, false) $$, 'the trip still uses the form, without unlimited seats'
);
select throws_ok(
  $$ update public.trips set title = 'Best trip ever' where id = 'c0000000-0000-4000-8000-000000001952' $$,
  'P0001', 'trip_form_required', 'an agency cannot type a title'
);
select throws_ok(
  $$ update public.trips set not_included_other = array['Lunch'] where id = 'c0000000-0000-4000-8000-000000001951' $$,
  'P0001', 'trip_form_required', 'nor change the words of an old trip'
);
select throws_ok(
  $$ update public.trips set answers = pg_temp.answers(), page = '{"en": {}, "ar": {}}', group_max = 12, group_min = 4
     where id = 'c0000000-0000-4000-8000-000000001952' $$,
  'P0001', 'forbidden_column', 'nor write answers past the server''s checks'
);
select throws_ok(
  $$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000001952' $$,
  'P0001', 'trip_incomplete', 'nor publish an empty draft'
);
select throws_ok(
  $$ insert into public.departures (trip_id, departs_at, allocated_seats)
     values ('c0000000-0000-4000-8000-000000001952', pg_temp.day(10), 10) $$,
  'P0001', 'trip_form_required', 'dates come after the form, which says how large a group is'
);

-- ---------------------------------------------------------------- drafts
select lives_ok(
  $$ insert into public.trip_drafts (trip_id, answers) values ('c0000000-0000-4000-8000-000000001952', '{"city": "dahab"}') $$,
  'an agency saves its answers as it goes'
);
select lives_ok(
  $$ update public.trip_drafts set submitted_at = now() where trip_id = 'c0000000-0000-4000-8000-000000001952' $$,
  'and sends them'
);
select isnt((select submitted_by from public.trip_drafts where trip_id = 'c0000000-0000-4000-8000-000000001952'), null, 'the draft keeps who sent it');
select lives_ok(
  $$ update public.trip_drafts set answers = '{"city": "cairo"}' where trip_id = 'c0000000-0000-4000-8000-000000001952' $$,
  'a sent draft can still change'
);
select is((select submitted_at from public.trip_drafts where trip_id = 'c0000000-0000-4000-8000-000000001952'), null,
  'but then it has to be sent again');

-- ---------------------------------------------------------------- photo boxes
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height)
     values ('c0000000-0000-4000-8000-000000001952', 'photo', pg_temp.file('1952', 1), 1600, 1000) $$,
  'P0001', 'photo_box_required', 'an agency photo names its box'
);
-- Spec 0035 (owner 2026-12-31): a photo may be upright, as long as it is 1280 pixels wide.
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height, slot)
     values ('c0000000-0000-4000-8000-000000001952', 'photo', pg_temp.file('1952', 1), 1000, 1600, 'cover') $$,
  'P0001', 'photo_too_small', 'an upright photo under 1280 pixels wide is refused'
);
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height, slot)
     values ('c0000000-0000-4000-8000-000000001952', 'photo', pg_temp.file('1952', 1), 1279, 800, 'cover') $$,
  'P0001', 'photo_too_small', 'a small photo is refused'
);
select lives_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height, slot, caption, review)
     select 'c0000000-0000-4000-8000-000000001952', 'photo', pg_temp.file('1952', s.n), 1600, 1000, s.slot, 'Call me now', 'approved'
     from (values (1, 'cover'), (2, 'place'), (3, 'activity'), (4, 'group'), (5, 'second_place'), (6, 'food'), (7, 'vehicle')) s(n, slot)
     order by s.n $$,
  'seven boxes are filled'
);
select results_eq(
  $$ select distinct review, caption from public.trip_media where trip_id = 'c0000000-0000-4000-8000-000000001952' $$,
  $$ values ('pending', null::text) $$, 'they wait for Leal, without typed words'
);
select throws_ok(
  $$ update public.trip_media set review = 'approved' where trip_id = 'c0000000-0000-4000-8000-000000001952' $$,
  'P0001', 'forbidden_column', 'an agency cannot approve its own photos'
);
select throws_ok(
  $$ update public.trip_media set caption = 'Visit our site' where trip_id = 'c0000000-0000-4000-8000-000000001951' $$,
  'P0001', 'forbidden_column', 'nor write a caption, on an old trip either'
);
update public.trip_drafts set answers = pg_temp.answers() where trip_id = 'c0000000-0000-4000-8000-000000001952';
reset role;

-- ---------------------------------------------------------------- publishing
select pg_temp.sign_out();
set local role service_role;
select throws_ok(
  $$ select pg_temp.apply('b1', '1952', true) $$,
  'P0001', 'trip_photos_needed', 'photos nobody checked do not go live'
);
select throws_ok($$ select pg_temp.apply('b2', '1952', true) $$, 'P0001', 'not_found', 'another agency cannot publish it');
select throws_ok($$ select pg_temp.apply('c1', '1952', true) $$, 'P0001', 'not_found', 'nor a visitor');
select throws_ok(
  $$ select pg_temp.apply('b1', '1952', false, pg_temp.answers() - 'languages') $$,
  'P0001', 'trip_form_incomplete', 'a missing answer is refused'
);
select throws_ok(
  $$ select pg_temp.apply('b1', '1952', false, pg_temp.answers() - 'ac') $$,
  'P0001', 'trip_form_incomplete', 'so is a missing follow up'
);
select throws_ok(
  $$ select pg_temp.apply('b1', '1952', false, pg_temp.answers('{"stay": "hotel3", "nights": 1}')) $$,
  'P0001', 'trip_form_incomplete', 'a day trip never sells a bed'
);
reset role;
select is(private.trip_photo_boxes(pg_temp.answers('{"stops": [{"place": "blue_hole"}]}')),
  array['cover', 'place', 'activity', 'group', 'food', 'vehicle'], 'a trip to one place has no box for a second one');
select is(private.trip_answers_missing(pg_temp.answers('{"vehicle": "none"}') - 'ac' - 'driveMinutes'), array[]::text[], 'no vehicle, no drive questions');
select is(private.trip_answers_missing(pg_temp.answers('{"length": "overnight", "nights": 1}')), array['stay'], 'an overnight trip says where people sleep');
select is(private.trip_photo_boxes(pg_temp.answers('{"length": "overnight", "vehicle": "none", "meals": []}')),
  array['cover', 'place', 'activity', 'group', 'second_place', 'room'], 'the boxes follow the answers');

select pg_temp.sign_in('a1', 'aal2');
set local role authenticated;
select lives_ok(
  $$ update public.trip_media set review = 'approved' where trip_id = 'c0000000-0000-4000-8000-000000001952' and slot <> 'cover' $$,
  'an admin approves photos'
);
select lives_ok(
  $$ update public.trip_media set review = 'rejected', reject_reason = 'text' where trip_id = 'c0000000-0000-4000-8000-000000001952' and slot = 'cover' $$,
  'and refuses a flyer, with the reason'
);
select results_eq(
  $$ select review, reject_reason, reviewed_by from public.trip_media where trip_id = 'c0000000-0000-4000-8000-000000001952' and slot = 'cover' $$,
  $$ values ('rejected', 'text', '00000000-0000-4000-8000-0000000195a1'::uuid) $$, 'the check keeps who and why'
);
reset role;

select pg_temp.sign_out();
set local role service_role;
select throws_ok($$ select pg_temp.apply('b1', '1952', true) $$, 'P0001', 'trip_photos_needed', 'a refused cover keeps the trip waiting');
reset role;
select pg_temp.sign_in('a1', 'aal2');
set local role authenticated;
update public.trip_media set review = 'approved', reject_reason = null where trip_id = 'c0000000-0000-4000-8000-000000001952' and slot = 'cover';
reset role;
select pg_temp.sign_out();
set local role service_role;
select is(pg_temp.apply('b1', '1952', true), '{"status": "published", "slug": "from-dahab-blue-hole", "was": "draft"}'::jsonb,
  'a finished form with approved photos goes live');
reset role;
select results_eq(
  $$ select group_max::integer, group_min::integer, unlimited_seats, title, incl_meals from public.trips where id = 'c0000000-0000-4000-8000-000000001952' $$,
  $$ values (12, 4, false, 'From Dahab: Blue Hole', 'included') $$, 'the trip carries what the form says'
);
select is(
  (select actor_user_id from public.audit_log where entity_type = 'trip' and entity_id = 'c0000000-0000-4000-8000-000000001952'
     and action = 'trip.published' order by id desc limit 1),
  '00000000-0000-4000-8000-0000000195b1'::uuid, 'the log names the person, not the server');
select isnt_empty(
  $$ select 1 from public.audit_log where entity_id = 'c0000000-0000-4000-8000-000000001952' and new_value ? 'answers' $$,
  'and keeps the answers');
select is(current_setting('leal.audit_actor', true), '', 'the borrowed name does not stay');

-- ---------------------------------------------------------------- what visitors see
insert into public.trip_media (trip_id, kind, storage_path, width, height) values
  ('c0000000-0000-4000-8000-000000001952', 'photo', pg_temp.file('1952', 20), 800, 600);
select pg_temp.sign_in('b1');
set local role authenticated;
insert into public.trip_media (trip_id, kind, storage_path, width, height, slot) values
  ('c0000000-0000-4000-8000-000000001952', 'photo', pg_temp.file('1952', 21), 1600, 1000, 'more');
reset role;
select pg_temp.sign_out();
set local role anon;
select is((select count(*)::integer from public.trip_media where trip_id = 'c0000000-0000-4000-8000-000000001952'), 7,
  'visitors see the approved boxes only: no waiting photo, none without a box');
select is((select count(*)::integer from public.trip_media where trip_id = 'c0000000-0000-4000-8000-000000001951'), 1,
  'an old trip keeps its photos');
select is_empty($$ select 1 from public.trips where id = 'c0000000-0000-4000-8000-000000001953' $$, 'drafts stay hidden');
reset role;

-- ---------------------------------------------------------------- a live page keeps its pictures
select pg_temp.sign_in('b1');
set local role authenticated;
select throws_ok(
  $$ delete from public.trip_media where trip_id = 'c0000000-0000-4000-8000-000000001952' and slot = 'vehicle' $$,
  'P0001', 'trip_photos_needed', 'a live page never loses a box'
);
select lives_ok(
  $$ delete from public.trip_media where trip_id = 'c0000000-0000-4000-8000-000000001952' and slot = 'more' $$,
  'an extra photo can go'
);

reset role;
select pg_temp.sign_out();
insert into public.trip_media (trip_id, kind, storage_path, width, height, slot)
select 'c0000000-0000-4000-8000-000000001953', 'photo', pg_temp.file('1953', 100 + n), 1600, 1000, 'more' from generate_series(1, 7) n;
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height, slot)
     values ('c0000000-0000-4000-8000-000000001953', 'photo', pg_temp.file('1953', 108), 1600, 1000, 'more') $$,
  'P0001', 'media_limit', 'a page takes 7 extra photos'
);
insert into public.trip_media (trip_id, kind, storage_path, width, height)
select 'c0000000-0000-4000-8000-000000001951', 'photo', pg_temp.file('1951', 100 + n), 800, 600 from generate_series(1, 14) n;
select throws_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height)
     values ('c0000000-0000-4000-8000-000000001951', 'photo', pg_temp.file('1951', 120), 800, 600) $$,
  'P0001', 'media_limit', 'an old trip still holds 15 photos'
);
select lives_ok(
  $$ insert into public.trip_media (trip_id, kind, storage_path, width, height, slot)
     values ('c0000000-0000-4000-8000-000000001951', 'photo', pg_temp.file('1951', 121), 1600, 1000, 'cover') $$,
  'and fills the boxes beside them'
);
delete from public.trip_media where slot = 'more' or storage_path in (
  select pg_temp.file('1951', 100 + n) from generate_series(1, 21) n);
select pg_temp.sign_in('b1');
set local role authenticated;

-- ---------------------------------------------------------------- the largest group caps a date
select throws_ok(
  $$ insert into public.departures (trip_id, departs_at, allocated_seats)
     values ('c0000000-0000-4000-8000-000000001952', pg_temp.day(10), 13) $$,
  'P0001', 'seats_above_group', 'a date never offers more seats than the largest group'
);
select lives_ok(
  $$ insert into public.departures (id, trip_id, departs_at, allocated_seats)
     values ('d0000000-0000-4000-8000-000000001951', 'c0000000-0000-4000-8000-000000001952', pg_temp.day(10), 12) $$,
  'up to the largest group is fine'
);
select throws_ok(
  $$ update public.departures set allocated_seats = 20 where id = 'd0000000-0000-4000-8000-000000001951' $$,
  'P0001', 'seats_above_group', 'nor later'
);
select throws_ok(
  $$ update public.trips set unlimited_seats = true where id = 'c0000000-0000-4000-8000-000000001952' $$,
  'P0001', 'trip_form_required', 'unlimited seats are not offered'
);
reset role;
select pg_temp.sign_out();
set local role service_role;
select throws_ok(
  $$ select pg_temp.apply('b1', '1952', false, pg_temp.answers('{"groupMax": 10}')) $$,
  'P0001', 'group_below_dates', 'a smaller group waits until the dates fit it'
);
reset role;

-- ---------------------------------------------------------------- old trips
select pg_temp.sign_in('a1', 'aal2');
set local role authenticated;
select lives_ok(
  $$ update public.trips set incl_accommodation = null where id = 'c0000000-0000-4000-8000-000000001951' $$,
  'an admin still corrects an old trip'
);
select throws_ok(
  $$ update public.trips set title = 'Better title' where id = 'c0000000-0000-4000-8000-000000001952' $$,
  'P0001', 'trip_form_required', 'but not the words of a standard trip'
);
select lives_ok(
  $$ update public.trips set is_featured = true where id = 'c0000000-0000-4000-8000-000000001952' $$,
  'featuring a trip is not content'
);
reset role;
select pg_temp.sign_in('b1');
set local role authenticated;
select lives_ok($$ update public.trips set status = 'unpublished' where id = 'c0000000-0000-4000-8000-000000001951' $$, 'an agency takes its old trip off');
select throws_ok(
  $$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000001951' $$,
  'P0001', 'trip_form_required', 'and moves it to the form to put it back'
);
select lives_ok($$ update public.trips set status = 'unpublished' where id = 'c0000000-0000-4000-8000-000000001952' $$, 'a standard trip comes off');
select lives_ok($$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000001952' $$, 'and goes back as it was');
reset role;
select pg_temp.sign_in('a1', 'aal2');
set local role authenticated;
select lives_ok($$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000001951' $$, 'an admin puts an old trip back');

-- ---------------------------------------------------------------- "not in the list"
reset role;
select pg_temp.sign_in('b1');
set local role authenticated;
select lives_ok(
  $$ insert into public.trip_option_requests (id, agency_id, trip_id, kind, name)
     values ('f0000000-0000-4000-8000-000000001951', 'a0000000-0000-4000-8000-000000001951', 'c0000000-0000-4000-8000-000000001953', 'place', '  White   Canyon ') $$,
  'an agency asks for a place'
);
select is((select name from public.trip_option_requests), 'White Canyon', 'the name is tidied');
select throws_ok(
  $$ insert into public.trip_options (kind, code, label, label_ar, details)
     values ('activity', 'mine', 'Mine', 'لي', '{"verb": "x", "noun": "x", "noun_ar": "x"}') $$,
  '42501', null, 'but never writes the list'
);
reset role;
select pg_temp.sign_in('b2');
set local role authenticated;
select is_empty($$ select 1 from public.trip_option_requests union all select 1 from public.trip_drafts $$, 'another agency sees no request and no draft');
reset role;
select pg_temp.sign_in('a1', 'aal2');
set local role authenticated;
select lives_ok($$ update public.trip_option_requests set status = 'added' where id = 'f0000000-0000-4000-8000-000000001951' $$, 'an admin answers it');
select lives_ok($$ delete from public.trips where id = 'c0000000-0000-4000-8000-000000001953' $$, 'a draft with a request can still be deleted');


-- ---------------------------------------------------------------- what still stops the form
reset role;
select pg_temp.sign_out();
update public.trips set status = 'unpublished', hidden_by_admin = true where id = 'c0000000-0000-4000-8000-000000001952';
set local role service_role;
select throws_ok($$ select pg_temp.apply('b1', '1952', true) $$, 'P0001', 'trip_hidden_by_admin', 'a trip an admin hid stays hidden');
select is(pg_temp.apply('b1', '1952', false) ->> 'status', 'unpublished', 'its answers can still change');
select is(pg_temp.apply('a1', '1952', true) ->> 'status', 'published', 'an admin publishes it again');
reset role;
insert into public.trips (id, agency_id, destination_id, slug, title, standard)
select 'c0000000-0000-4000-8000-000000001954', 'a0000000-0000-4000-8000-000000001952', id, 'std-two-trip', 'Two', true
from public.destinations where slug = 'dahab';
set local role service_role;
select throws_ok($$ select pg_temp.apply('b2', '1954', true) $$, 'P0001', 'payout_details_required', 'and selling still needs payout details');
select is(pg_temp.apply('b2', '1954', false) ->> 'slug', 'from-dahab-blue-hole-2', 'two trips never share a web address');
reset role;

select * from finish();
rollback;
