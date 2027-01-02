-- Spec 0040 (owner 2027-01-02, notes from Taye3): a public trip's plan is its days, with no places;
-- no shop or drinks question; a meeting point the agency names itself, with a Google Maps link; and
-- photos day by day. Rule 2: the database decides what a page still needs.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

create function pg_temp.day(p_day integer) returns jsonb language sql as $$
  select jsonb_build_object('place', 'day', 'day', p_day, 'doing', '[]'::jsonb,
    'typed', jsonb_build_array(jsonb_build_object('text', 'Sandboarding at sunset', 'id', 'sandboard', 'cost', 'included')))
$$;
create function pg_temp.days(p_nights integer) returns jsonb language sql as $$
  select jsonb_build_object('destination', 'fayoum', 'length', 'overnight', 'nights', p_nights,
    'stops', (select jsonb_agg(pg_temp.day(d)) from generate_series(1, p_nights + 1) d))
$$;

-- ---------------------------------------------------------------- a plan of days
select ok(private.is_day_plan(pg_temp.days(1)), 'a plan whose stops are days is a plan of days');
select ok(private.is_day_plan('{}'), 'so is a plan with no stop yet');
select ok(not private.is_day_plan('{"stops": [{"place": "magic_lake", "doing": []}]}'), 'a plan of places is not');

-- ---------------------------------------------------------------- photos day by day
select is(private.trip_photo_boxes(pg_temp.days(2)), array['cover', 'day_1', 'day_2', 'day_3'],
  'a plan of days asks for a cover and each day''s photos');
select is(private.trip_photo_boxes('{"destination": "fayoum", "length": "day", "stops": []}'), array['cover', 'day_1'],
  'a day trip has one day');
select ok('place' = any (private.trip_photo_boxes('{"stops": [{"place": "magic_lake", "doing": []}]}')),
  'a plan of places keeps its boxes');
select is(private.trip_photo_subject(pg_temp.days(1), 'day_2'), array['day:2'], 'a day''s photo shows that day');
select is(private.trip_photo_subject(pg_temp.days(1), 'day_3'), '{}'::text[], 'a day the trip does not have asks for none');
select is(private.trip_photo_subject(pg_temp.days(1), 'cover'), array['destination:fayoum'],
  'the cover shows the destination');

-- ---------------------------------------------------------------- the questions
select ok(not ('shopping' = any (private.trip_answers_missing('{}'))), 'no shop question any more');
select ok(not ('drinks' = any (private.trip_answers_missing('{}'))), 'no drinks question any more');
select ok('meetingPoints' = any (private.trip_answers_missing('{"join": "meeting"}')),
  'travelers who meet still need a meeting point');
select ok(not (private.trip_answers_missing(
  '{"join": "meeting", "cities": ["cairo"], "meetingOwn": [{"city": "cairo", "name": "Cairo Tower gate"}]}')
  && array['meetingPoint', 'meetingPoints']),
  'a meeting point the agency named itself is one');

-- ---------------------------------------------------------------- the agency's own words
set local session_replication_role = replica;
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000002111', 'round-four', 'Round Four');
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area, status, standard, answers, page, group_max, group_min)
select 'c0000000-0000-4000-8000-000000002111', 'a0000000-0000-4000-8000-000000002111', d.id, 'round-four',
  'Round four', 'Summary', 'Description', 100000, 8, 'Cairo', 'draft', true,
  pg_temp.days(1), '{"en": {}, "ar": {}}', 20, 1
from (select id from public.destinations order by slug limit 1) d;
set local session_replication_role = origin;

select throws_ok(
  $$ update public.trips set answers = jsonb_set(answers, '{stops,0,typed,0,text}',
       '"One two three four five six seven eight nine ten eleven"') where slug = 'round-four' $$,
  'P0001', 'invalid_input', 'an activity''s name is at most 10 words'
);
-- This trip's answers are not finished, so the next guard stops it: the link itself passed.
select throws_ok(
  $$ update public.trips set answers = answers || '{"meetingOwn": [{"city": "cairo", "name": "Cairo Tower gate", "map": "https://maps.app.goo.gl/AbCd123"}]}'
     where slug = 'round-four' $$,
  'P0001', 'trip_form_incomplete', 'a meeting point of its own takes a Google Maps link'
);
select throws_ok(
  $$ update public.trips set answers = answers || '{"meetingOwn": [{"city": "cairo", "name": "Cairo Tower gate", "map": "https://example.com/maps"}]}'
     where slug = 'round-four' $$,
  'P0001', 'invalid_map_url', 'and no other link'
);
select throws_ok(
  $$ update public.trips set answers = answers || '{"meetingOwn": [{"city": "cairo", "name": "Call 01001234567"}]}'
     where slug = 'round-four' $$,
  'P0001', 'contact_in_text', 'its name holds no phone number'
);

-- ---------------------------------------------------------------- the photo boxes
select ok(
  (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'trip_media_slot_values')
    ~ 'day_',
  'a photo may be one of a day''s'
);

select * from finish();
rollback;
