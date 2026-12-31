-- Spec 0031, the fixes from its reviews (2026-12-28): a photo is approved for a plan and for one file,
-- a page shows only photos that belong to it, a trip taken off the site does not come back by itself,
-- and every new date keeps the form's group and time.
begin;
create extension if not exists pgtap with schema extensions;
select plan(61);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000196a1', 'fix.admin@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000196b1', 'fix.one@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values ('a0000000-0000-4000-8000-000000001961', 'fix-one', 'Fix One');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000196a1', 'admin', null, 'fix.admin@test.local', 'Admin', false),
  ('00000000-0000-4000-8000-0000000196b1', 'agency', 'a0000000-0000-4000-8000-000000001961', 'fix.one@test.local', 'One', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000196a1', '00000000-0000-4000-8000-0000000196a1', now(), now(), 'aal2');
insert into public.agency_payout_details (agency_id, method, account_name, account, created_by) values
  ('a0000000-0000-4000-8000-000000001961', 'vodafone_cash', 'Fix One', '01000000000', '00000000-0000-4000-8000-0000000196b1');

create function pg_temp.sign_in(p_user text, p_aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-4000-8000-0000000196' || p_user, 'role', 'authenticated', 'aal', p_aal,
    'session_id', '00000000-0000-4000-8000-0000000196' || p_user,
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', 1764460800)))::text, true)
$$;
create function pg_temp.sign_out() returns void language sql as $$
  select set_config('request.jwt.claims', '', true)
$$;
create function pg_temp.file(p_trip text, p_n integer, p_video boolean default false) returns text language plpgsql security definer as $$
declare
  v_path text := format('trips/c0000000-0000-4000-8000-00000000%s/e0000000-0000-4000-8000-%s', p_trip, lpad(p_n::text, 12, '0'));
begin
  insert into private.media_objects (name, content_type, byte_size, confirmed_at) values
    (v_path || case when p_video then '.mp4' else '.jpg' end, case when p_video then 'video/mp4' else 'image/jpeg' end, 2000, now()),
    (v_path || '-poster.jpg', 'image/jpeg', 2000, now())
  on conflict do nothing;
  return v_path || case when p_video then '.mp4' else '.jpg' end;
end;
$$;
-- The same answers as `EXAMPLE` in src/lib/trips/standard/photos.test.ts, so both languages agree on
-- what each photo stands for.
create function pg_temp.answers(p_more jsonb default '{}') returns jsonb language sql as $$
  select '{"destination": "dahab", "city": "dahab", "length": "day", "start": "08:00", "end": "16:00",
    "groupMax": 12, "groupMin": 4, "languages": ["en"], "minAge": 0,
    "effort": "easy", "audience": ["adults"], "notSuitable": ["everyone"],
    "stops": [
      {"place": "three_pools", "doing": [{"id": "swim", "cost": "included"}]},
      {"place": "blue_hole", "main": true, "doing": [
        {"id": "swim", "cost": "included"}, {"id": "snorkel", "cost": "included"}, {"id": "photo_stop", "cost": "included"}]}],
    "shopping": "no", "join": "meeting",
    "meetingPoint": "dahab_lighthouse", "vehicle": "minibus", "ac": "yes", "driveMinutes": 30,
    "meals": [{"id": "lunch", "cost": "included"}], "drinks": "water", "photography": "no",
    "bring": ["id"], "notAllowed": ["nothing"], "price": 1500}'::jsonb || p_more
$$;
create function pg_temp.apply(p_user text, p_trip text, p_publish boolean, p_answers jsonb default pg_temp.answers(), p_version timestamptz default null)
returns jsonb language sql as $$
  select api.apply_trip_form(('00000000-0000-4000-8000-0000000196' || p_user)::uuid,
    ('c0000000-0000-4000-8000-00000000' || p_trip)::uuid, p_answers, '{"en": {"title": "x"}, "ar": {"title": "x"}}',
    '{"slug": "from-dahab-fix", "title": "From Dahab: Blue Hole", "title_ar": "من دهب: البلو هول",
      "summary": "Full day Dahab trip.", "description": "See the reef.", "price_per_person_piasters": 150000,
      "duration_hours": 8, "pickup_area": "Dahab Lighthouse", "audience": ["adults"], "itinerary": [], "extra_costs": []}',
    p_publish, p_version)
$$;
create function pg_temp.day(p_days integer, p_time time default '08:00') returns timestamptz language sql as $$
  select ((now() at time zone 'Africa/Cairo')::date + p_days + p_time) at time zone 'Africa/Cairo'
$$;
create function pg_temp.trip(p_trip text) returns uuid language sql as $$
  select ('c0000000-0000-4000-8000-00000000' || p_trip)::uuid
$$;

-- 1961: an old trip, live before the form. 1962: a trip written by the form.
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description, price_per_person_piasters, duration_hours, pickup_area)
select pg_temp.trip('1961'), 'a0000000-0000-4000-8000-000000001961', d.id, 'fix-old', 'Old trip', 'Summary', 'Description', 150000, 8, 'Dahab center'
from public.destinations d where d.slug = 'dahab';
insert into public.trip_media (trip_id, kind, storage_path, width, height) values
  (pg_temp.trip('1961'), 'photo', pg_temp.file('1961', 1), 800, 600);
insert into public.trip_media (trip_id, kind, storage_path, poster_path, width, height) values
  (pg_temp.trip('1961'), 'video', pg_temp.file('1961', 2, true), replace(pg_temp.file('1961', 2, true), '.mp4', '-poster.jpg'), 800, 600);
update public.trips set status = 'published' where id = pg_temp.trip('1961');
insert into public.trips (id, agency_id, destination_id, slug, title, standard)
select pg_temp.trip('1962'), 'a0000000-0000-4000-8000-000000001961', d.id, 'fix-new', 'New trip', true
from public.destinations d where d.slug = 'dahab';
insert into public.trip_drafts (trip_id, answers) values (pg_temp.trip('1962'), pg_temp.answers());

-- ---------------------------------------------------------------- what a photo stands for
-- Spec 0035: an offer (answers with a date) still has a main place; a public trip's first place leads.
select is(private.trip_photo_subject(pg_temp.answers('{"date": "2027-01-10"}'), 'cover'), array['place:blue_hole'], 'the cover shows the main place');
select is(private.trip_photo_subject(pg_temp.answers('{"date": "2027-01-10"}'), 'place'), array['place:blue_hole'], 'so does the place photo');
select is(private.trip_photo_subject(pg_temp.answers('{"date": "2027-01-10"}') #- '{stops,1,main}', 'cover'), array['place:three_pools'], 'without a main place it is the first one');
select is(private.trip_photo_subject(pg_temp.answers(), 'cover'), array['place:three_pools'],
  'a public trip leads with its first place, whatever an older draft marks (spec 0035)');
select set_eq(
  $$ select unnest(private.trip_photo_subject(pg_temp.answers('{"date": "2027-01-10"}'), 'activity')) $$,
  array['place:blue_hole', 'do:swim', 'do:snorkel'], 'the activity photo shows what people do there, not the photo stop'
);
select is(private.trip_photo_subject(pg_temp.answers('{"date": "2027-01-10"}'), 'second_place'), array['place:three_pools'], 'another stop is one of the others');
select is(private.trip_photo_subject(pg_temp.answers(), 'vehicle'), array['vehicle:minibus'], 'the vehicle is the vehicle');
select is(private.trip_photo_subject(pg_temp.answers('{"vehicle": "none"}'), 'vehicle'), '{}'::text[], 'or nothing');
select is(private.trip_photo_subject(pg_temp.answers('{"length": "overnight", "nights": 1, "stay": "hotel3"}'), 'room'), array['stay:hotel3'], 'the room is where they sleep');
select is(private.trip_photo_subject(pg_temp.answers(), 'room'), '{}'::text[], 'which a day trip does not have');
select is(private.trip_photo_subject(pg_temp.answers('{"meals": []}'), 'food'), '{}'::text[], 'no meal, no food photo');
select is(private.trip_photo_subject(pg_temp.answers(), 'food'), array['destination:dahab'], 'the food belongs to the destination');
select is(private.trip_photo_subject(pg_temp.answers(), 'video'), array['destination:dahab'], 'so does a video');
select is(private.trip_photo_subject('{}', 'cover'), '{}'::text[], 'an empty plan asks for no photo yet');
select ok(not has_function_privilege('authenticated', 'private.trip_photo_subject_now(uuid, text)', 'execute'), 'the helpers are not callable');

-- ---------------------------------------------------------------- one approval, one file
select pg_temp.sign_in('b1');
set local role authenticated;
insert into public.trip_media (id, trip_id, kind, storage_path, width, height, slot, approved_for)
select 'e1000000-0000-4000-8000-000000001962', pg_temp.trip('1962'), 'photo', pg_temp.file('1962', 1), 1600, 1000, 'cover', array['place:blue_hole'];
select is_empty($$ select 1 from public.trip_media where id = 'e1000000-0000-4000-8000-000000001962' $$,
  'an agency never chooses a photo''s id, so it cannot swap the file an admin looks at');
select results_eq(
  $$ select review, approved_for from public.trip_media where trip_id = pg_temp.trip('1962') $$,
  $$ values ('pending', '{}'::text[]) $$, 'nor say what it was approved for');
select throws_ok(
  $$ update public.trip_media set approved_for = array['place:blue_hole'] where trip_id = pg_temp.trip('1962') $$,
  'P0001', 'forbidden_column', 'not later either');
insert into public.trip_media (trip_id, kind, storage_path, width, height, slot)
select pg_temp.trip('1962'), 'photo', pg_temp.file('1962', s.n), 1600, 1000, s.slot
from (values (2, 'place'), (3, 'activity'), (4, 'group'), (5, 'second_place'), (6, 'food'), (7, 'vehicle')) s(n, slot);
reset role;

-- ---------------------------------------------------------------- approved for a plan
select pg_temp.sign_in('a1', 'aal2');
set local role authenticated;
update public.trip_media set review = 'approved' where trip_id = pg_temp.trip('1962') and slot <> 'cover';
update public.trip_media set review = 'approved', approved_for = array['place:blue_hole'] where trip_id = pg_temp.trip('1962') and slot = 'cover';
select is((select approved_for from public.trip_media where trip_id = pg_temp.trip('1962') and slot = 'vehicle'), array['vehicle:minibus'],
  'an approval keeps what the photo was checked against');
select is((select approved_for from public.trip_media where trip_id = pg_temp.trip('1962') and slot = 'cover'), array['place:blue_hole'],
  'what the admin saw wins over what the plan says now');
reset role;
select pg_temp.sign_out();
set local role service_role;
select throws_ok($$ select pg_temp.apply('b1', '1962', true) $$, 'P0001', 'trip_photos_needed', 'a cover of another place does not fill the box');
reset role;
select pg_temp.sign_in('a1', 'aal2');
set local role authenticated;
update public.trip_media set review = 'rejected', reject_reason = 'wrong_box' where trip_id = pg_temp.trip('1962') and slot = 'cover';
select is((select approved_for from public.trip_media where trip_id = pg_temp.trip('1962') and slot = 'cover'), '{}'::text[], 'a photo sent back is approved for nothing');
update public.trip_media set review = 'approved', reject_reason = null where trip_id = pg_temp.trip('1962') and slot = 'cover';
reset role;
select ok((select not bool_or(on_page) from public.trip_media where trip_id = pg_temp.trip('1962')), 'no page yet, so nothing is on it');
select pg_temp.sign_out();
set local role service_role;
select is(pg_temp.apply('b1', '1962', true) ->> 'status', 'published', 'with the right cover the trip goes live');
select throws_ok(
  $$ select pg_temp.apply('b1', '1962', true, pg_temp.answers('{"destination": "luxor", "stops": [{"place": "karnak", "doing": []}, {"place": "memnon", "doing": []}]}')) $$,
  'P0001', 'trip_photos_needed', 'approved photos do not move to another destination');
select throws_ok(
  $$ select pg_temp.apply('b1', '1962', true, pg_temp.answers('{"vehicle": "bus"}')) $$,
  'P0001', 'trip_photos_needed', 'nor a photo of the minibus to a trip by bus');
select lives_ok(
  $$ select pg_temp.apply('b1', '1962', true, jsonb_insert(pg_temp.answers(), '{stops,1,doing,0}', '{"id": "free_time", "cost": "included"}')) $$,
  'a plan that only grew keeps its photos');
reset role;
select ok((select bool_and(on_page) from public.trip_media where trip_id = pg_temp.trip('1962')), 'its seven photos are on the page');

-- ---------------------------------------------------------------- the live page while a new plan is written
update public.trip_drafts set answers = pg_temp.answers('{"vehicle": "bus"}') where trip_id = pg_temp.trip('1962');
select pg_temp.sign_in('b1');
set local role authenticated;
insert into public.trip_media (trip_id, kind, storage_path, width, height, slot) values
  (pg_temp.trip('1962'), 'photo', pg_temp.file('1962', 17), 1600, 1000, 'vehicle');
reset role;
select pg_temp.sign_in('a1', 'aal2');
set local role authenticated;
update public.trip_media set review = 'approved' where trip_id = pg_temp.trip('1962') and storage_path = pg_temp.file('1962', 17);
reset role;
select pg_temp.sign_out();
set local role anon;
select is((select count(*)::integer from public.trip_media where trip_id = pg_temp.trip('1962') and slot = 'vehicle'), 1,
  'the bus stays hidden while the page still says minibus');
reset role;
select pg_temp.sign_in('a1', 'aal2');
set local role authenticated;
select throws_ok(
  $$ delete from public.trip_media where trip_id = pg_temp.trip('1962') and storage_path = pg_temp.file('1962', 7) $$,
  'P0001', 'trip_photos_needed', 'and the page keeps its minibus until then');
reset role;
select pg_temp.sign_out();
set local role service_role;
select lives_ok($$ select pg_temp.apply('b1', '1962', true, pg_temp.answers('{"vehicle": "bus"}')) $$, 'the new plan goes live with its new photo');
reset role;
select results_eq(
  $$ select right(storage_path, 6), on_page from public.trip_media where trip_id = pg_temp.trip('1962') and slot = 'vehicle' order by 1 $$,
  $$ values ('07.jpg', false), ('17.jpg', true) $$, 'the pictures change places in the same moment');
select pg_temp.sign_in('b1');
set local role authenticated;
select lives_ok(
  $$ delete from public.trip_media where trip_id = pg_temp.trip('1962') and storage_path = pg_temp.file('1962', 7) $$,
  'the minibus can go now');
reset role;

-- ---------------------------------------------------------------- an old trip that is moving to the form
select pg_temp.sign_out();
insert into public.trip_drafts (trip_id, answers) values (pg_temp.trip('1961'), pg_temp.answers());
select pg_temp.sign_in('b1');
set local role authenticated;
insert into public.trip_media (trip_id, kind, storage_path, width, height, slot) values
  (pg_temp.trip('1961'), 'photo', pg_temp.file('1961', 11), 1600, 1000, 'cover');
reset role;
select pg_temp.sign_in('a1', 'aal2');
set local role authenticated;
update public.trip_media set review = 'approved' where trip_id = pg_temp.trip('1961') and slot = 'cover';
reset role;
select pg_temp.sign_out();
set local role anon;
select is((select count(*)::integer from public.trip_media where trip_id = pg_temp.trip('1961') and slot is not null), 0,
  'an approved photo of the new page does not show on the old one');
select is((select count(*)::integer from public.trip_media where trip_id = pg_temp.trip('1961')), 2, 'which keeps its photo and its video');
reset role;
select is((select approved_for from public.trip_media where trip_id = pg_temp.trip('1961') and kind = 'video'), array['destination:dahab'],
  'the video was checked for this destination');
select pg_temp.sign_in('b1');
set local role authenticated;
select throws_ok(
  $$ delete from public.trip_media where trip_id = pg_temp.trip('1961') and kind = 'photo' and slot is null $$,
  'P0001', 'trip_photos_needed', 'and never loses its only visible photo');
reset role;

-- ---------------------------------------------------------------- the waiting line
select pg_temp.sign_in('b1');
set local role authenticated;
update public.trip_drafts set submitted_at = now() where trip_id = pg_temp.trip('1962');
select isnt((select submitted_at from public.trip_drafts where trip_id = pg_temp.trip('1962')), null, 'a change to a live trip waits for the check');
select lives_ok($$ update public.trips set status = 'unpublished' where id = pg_temp.trip('1962') $$, 'the agency takes the trip off');
select is((select submitted_at from public.trip_drafts where trip_id = pg_temp.trip('1962')), null, 'so an approval does not put it back');
update public.trip_drafts set submitted_at = now() where trip_id = pg_temp.trip('1962');
reset role;
select pg_temp.sign_in('a1', 'aal2');
set local role authenticated;
update public.trips set hidden_by_admin = true where id = pg_temp.trip('1962');
select is((select submitted_at from public.trip_drafts where trip_id = pg_temp.trip('1962')), null, 'hiding a trip takes it out of the line too');
update public.trips set is_featured = false where id = pg_temp.trip('1962');
update public.trip_drafts set submitted_at = now() where trip_id = pg_temp.trip('1962');
update public.trips set is_featured = true where id = pg_temp.trip('1962');
select isnt((select submitted_at from public.trip_drafts where trip_id = pg_temp.trip('1962')), null, 'another change leaves it alone');

update public.trip_drafts set submitted_at = null, held_back = '{"code": "group_below_dates", "detail": {"date": "2027-01-05", "seats": 20}}'
where trip_id = pg_temp.trip('1962');
select is((select held_back ->> 'code' from public.trip_drafts where trip_id = pg_temp.trip('1962')), 'group_below_dates', 'a refusal after the check is kept');
update public.trip_drafts set submitted_at = now() where trip_id = pg_temp.trip('1962');
select is((select held_back from public.trip_drafts where trip_id = pg_temp.trip('1962')), null, 'a new try clears it');
update public.trip_drafts set submitted_at = null, held_back = '{"code": "x"}' where trip_id = pg_temp.trip('1962');
update public.trip_drafts set answers = pg_temp.answers('{"vehicle": "bus", "price": 1600}') where trip_id = pg_temp.trip('1962');
select is((select held_back from public.trip_drafts where trip_id = pg_temp.trip('1962')), null, 'so does a new answer');
select throws_ok(
  $$ update public.trip_drafts set held_back = '["x"]' where trip_id = pg_temp.trip('1962') $$,
  '23514', null, 'only a reason fits there');
reset role;

-- ---------------------------------------------------------------- the draft the server read
select pg_temp.sign_out();
set local role service_role;
select throws_ok(
  $$ select pg_temp.apply('a1', '1962', true, pg_temp.answers('{"vehicle": "bus"}'), now() - interval '1 day') $$,
  'P0001', 'draft_changed', 'a page is not written from answers that changed since');
reset role;
create temp table version as select updated_at from public.trip_drafts where trip_id = pg_temp.trip('1962');
grant select on version to service_role;
set local role service_role;
select is(pg_temp.apply('a1', '1962', true, pg_temp.answers('{"vehicle": "bus"}'), (select updated_at from version)) ->> 'status', 'published',
  'the same draft goes live');
reset role;

-- ---------------------------------------------------------------- dates
select pg_temp.sign_in('b1');
set local role authenticated;
select throws_ok(
  $$ insert into public.departures (trip_id, departs_at, allocated_seats, status) values (pg_temp.trip('1962'), pg_temp.day(10), 40, 'cancelled') $$,
  'P0001', 'seats_above_group', 'a date sent as cancelled does not slip past the largest group');
select throws_ok(
  $$ insert into public.departures (trip_id, departs_at, allocated_seats) values (pg_temp.trip('1962'), pg_temp.day(10), 3) $$,
  'P0001', 'seats_below_group', 'a new date holds the smallest group');
select throws_ok(
  $$ insert into public.departures (trip_id, departs_at, allocated_seats) values (pg_temp.trip('1962'), pg_temp.day(10, '09:30'), 10) $$,
  'P0001', 'date_time_fixed', 'and leaves at the time on the page');
select lives_ok(
  $$ insert into public.departures (id, trip_id, departs_at, allocated_seats)
     values ('d0000000-0000-4000-8000-000000001961', pg_temp.trip('1962'), pg_temp.day(10), 10) $$, 'a date that fits is fine');
select lives_ok(
  $$ update public.departures set allocated_seats = 1 where id = 'd0000000-0000-4000-8000-000000001961' $$,
  'its seats may go down later: the agency also sells elsewhere');
select throws_ok(
  $$ update public.departures set departs_at = pg_temp.day(11, '10:00') where id = 'd0000000-0000-4000-8000-000000001961' $$,
  'P0001', 'date_time_fixed', 'its time cannot move away from the page');
reset role;
select pg_temp.sign_out();
set local role service_role;
select lives_ok($$ select pg_temp.apply('a1', '1962', true, pg_temp.answers('{"vehicle": "bus", "start": "07:00"}')) $$, 'the form gets a new start time');
reset role;
select pg_temp.sign_in('b1');
set local role authenticated;
select lives_ok($$ update public.departures set departs_at = pg_temp.day(12) where id = 'd0000000-0000-4000-8000-000000001961' $$,
  'a date from before keeps its own time when its day moves');
select lives_ok($$ update public.departures set departs_at = pg_temp.day(12, '07:00') where id = 'd0000000-0000-4000-8000-000000001961' $$,
  'or takes the new one');
select lives_ok($$ insert into public.departures (trip_id, departs_at, allocated_seats) values (pg_temp.trip('1961'), pg_temp.day(10, '05:15'), 1) $$,
  'an old trip''s dates stay free');
reset role;

-- ---------------------------------------------------------------- the lists
select pg_temp.sign_out();
select throws_ok(
  $$ insert into public.trip_options (kind, code, city, label, label_ar, details)
     values ('meeting_point', 'bad_link', 'cairo', 'Bad', 'سيئ', '{"map_url": "https://www.google.com/mapsx"}') $$,
  '23514', null, 'a map link a trip cannot take is refused in the list too');
select is_empty(
  $$ select code from public.trip_options where details::text ~* 'sunrise' and kind = 'place' and code <> 'mount_sinai' $$,
  'no place promises a sunrise');
select results_eq(
  $$ select details -> 'do' ? 'sunrise', details ->> 'line' ~* 'sunrise', details ->> 'see' ~* 'sunrise' from public.trip_options where code = 'mount_sinai' $$,
  $$ values (true, false, false) $$, 'Mount Sinai offers it instead of promising it');

select * from finish();
rollback;
