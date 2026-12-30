-- Spec 0030 (activities, owner 2026-12-27), AC-1 to AC-8, rules 1, 2, 3, 7: the activity columns and
-- their checks, the fixed kind, options (who writes, how many, the contact rule, child prices), dates
-- that belong to an option, start times in one call, the price rule with the option's price, each
-- option's cutoff and cancellation rule in the public reads and the hold's snapshot, and the audit.
begin;
create extension if not exists pgtap with schema extensions;
select plan(76);

-- ---------------------------------------------------------------- fixtures (no guards)
set local session_replication_role = replica;
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000194b1', 'act.one@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000194b2', 'act.two@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000001941', 'act-one', 'Act One'),
  ('a0000000-0000-4000-8000-000000001942', 'act-two', 'Act Two');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000194b1', 'agency', 'a0000000-0000-4000-8000-000000001941', 'act.one@test.local', 'One', false),
  ('00000000-0000-4000-8000-0000000194b2', 'agency', 'a0000000-0000-4000-8000-000000001942', 'act.two@test.local', 'Two', false);
-- Spec 0028: an agency login sells only once its payout details exist (sample number, nobody's).
insert into public.agency_payout_details (agency_id, method, account_name, account, created_by) values
  ('a0000000-0000-4000-8000-000000001941', 'vodafone_cash', 'Sample Agency', '01000000000', '00000000-0000-4000-8000-0000000194b1'),
  ('a0000000-0000-4000-8000-000000001942', 'vodafone_cash', 'Sample Agency', '01000000000', '00000000-0000-4000-8000-0000000194b2');
-- A: a published activity (adult 1,000, child 600 up to 11) with one option; T: a published trip;
-- D: a draft activity with a photo and no option; B: agency two's published activity.
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, child_price_per_person_piasters, child_max_age, duration_hours, pickup_area,
  kind, activity_type, status, first_published_at, published_at)
select v.id::uuid, v.agency::uuid, d.id, v.slug, v.slug, 'Summary', 'Description',
  100000, v.child, v.age, 3, 'Dahab', v.kind, v.atype, v.status, v.pub, v.pub
from (values
  ('c0000000-0000-4000-8000-000000001941', 'a0000000-0000-4000-8000-000000001941', 'act-kayak', 60000, 11, 'activity', 'kayaking', 'published', now()),
  ('c0000000-0000-4000-8000-000000001942', 'a0000000-0000-4000-8000-000000001941', 'act-trip', null, null, 'trip', null, 'published', now()),
  ('c0000000-0000-4000-8000-000000001943', 'a0000000-0000-4000-8000-000000001941', 'act-draft', null, null, 'activity', 'hiking', 'draft', null),
  ('c0000000-0000-4000-8000-000000001944', 'a0000000-0000-4000-8000-000000001942', 'act-other', null, null, 'activity', 'diving', 'published', now())
) as v(id, agency, slug, child, age, kind, atype, status, pub)
cross join (select id from public.destinations where slug = 'dahab') d;
insert into public.trip_media (trip_id, kind, storage_path, width, height)
select t.id, 'photo', 'trips/' || t.id || '/e0000000-0000-4000-8000-' || right(t.id::text, 12) || '.jpg', 800, 600
from public.trips t where t.slug like 'act-%';
insert into public.activity_options (id, trip_id, title, cancellation_policy) values
  ('b0000000-0000-4000-8000-000000001941', 'c0000000-0000-4000-8000-000000001941', 'Meet at the beach', 'flexible'),
  ('b0000000-0000-4000-8000-000000001944', 'c0000000-0000-4000-8000-000000001944', 'Boat dive', 'flexible');
set local session_replication_role = origin;

create function pg_temp.error_detail(p_sql text)
returns text language plpgsql as $$
declare d text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return d;
end;
$$;
create function pg_temp.hold(p_dep uuid, p_client text)
returns uuid language sql as $$
  select h.booking_id
  from api.checkout_create_hold(p_dep, 1, 0, p_client, 'en', 10, 24, 10, 5, 0, 24, null) h
$$;
-- A Cairo date some days ahead.
create function pg_temp.day(p_days integer)
returns date language sql as $$ select ((now() at time zone 'Africa/Cairo')::date + p_days) $$;
grant execute on function pg_temp.error_detail(text), pg_temp.day(integer) to authenticated, anon;

-- ---------------------------------------------------------------- AC-1: columns and checks
select col_default_is('public', 'trips', 'kind', 'trip'::text, 'a trip is a trip unless it says otherwise');
select throws_ok(
  $$ update public.trips set activity_type = 'hiking' where id = 'c0000000-0000-4000-8000-000000001942' $$,
  '23514', null, 'a trip has no activity kind'
);
select throws_ok(
  $$ update public.trips set difficulty = 'hard' where id = 'c0000000-0000-4000-8000-000000001942' $$,
  '23514', null, 'nor a difficulty'
);
select throws_ok(
  $$ update public.trips set activity_type = 'surfing' where id = 'c0000000-0000-4000-8000-000000001941' $$,
  '23514', null, 'an activity kind outside the list is refused'
);
select throws_ok(
  $$ update public.trips set duration_hours = null, duration_days = 2, duration_nights = 1 where id = 'c0000000-0000-4000-8000-000000001941' $$,
  '23514', null, 'an activity is never stored in days and nights'
);

-- ---------------------------------------------------------------- the agency writes
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000194b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;

select lives_ok(
  $$ update public.trips set difficulty = 'moderate' where id = 'c0000000-0000-4000-8000-000000001941' $$,
  'an agency sets the difficulty of its own activity'
);
select lives_ok(
  $$ insert into public.trips (agency_id, destination_id, slug, title, kind, activity_type, duration_hours)
     select 'a0000000-0000-4000-8000-000000001941', d.id, 'act-new', 'New activity', 'activity', 'cycling', 2
     from public.destinations d where d.slug = 'dahab' $$,
  'an agency adds an activity as a draft'
);

-- AC-2: the kind is fixed.
select throws_ok(
  $$ update public.trips set kind = 'trip', activity_type = null, difficulty = null where id = 'c0000000-0000-4000-8000-000000001941' $$,
  'P0001', 'kind_locked', 'a published activity stays an activity'
);
select throws_ok(
  $$ update public.trips set kind = 'activity' where id = 'c0000000-0000-4000-8000-000000001942' $$,
  'P0001', 'kind_locked', 'a published trip stays a trip'
);
select lives_ok(
  $$ update public.trips set kind = 'trip', activity_type = null where slug = 'act-new' $$,
  'a draft without dates or options may change its kind'
);

-- AC-1: publishing an activity needs an option.
select throws_ok(
  $$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000001943' $$,
  'P0001', 'activity_needs_option', 'an activity without an option is not published'
);

-- AC-3: options.
select lives_ok(
  $$ insert into public.activity_options (id, trip_id, title, title_ar, details, duration_minutes,
       adult_price_piasters, child_price_piasters, meeting, guide_languages, booking_cutoff_minutes, cancellation_policy)
     values ('b0000000-0000-4000-8000-000000001945', 'c0000000-0000-4000-8000-000000001941', 'With hotel pickup',
       'مع التوصيل من الفندق', 'Pickup from hotels in Dahab town.', 240, 150000, 90000, 'pickup', array['en', 'ar'], 60, 'strict') $$,
  'an agency adds an option to its own activity'
);
select is(
  (select array[meeting, cancellation_policy, guide_languages::text, booking_cutoff_minutes::text]
   from public.activity_options where id = 'b0000000-0000-4000-8000-000000001945'),
  array['pickup', 'strict', '{en,ar}', '60'],
  'and it is stored'
);
select throws_ok(
  $$ insert into public.activity_options (trip_id, title) values ('c0000000-0000-4000-8000-000000001942', 'Option') $$,
  'P0001', 'not_an_activity', 'a trip has no options'
);
select throws_ok(
  $$ insert into public.activity_options (trip_id, title) values ('c0000000-0000-4000-8000-000000001943', 'Call 01012345678') $$,
  'P0001', 'contact_in_text', 'the contact rule covers an option''s title'
);
select throws_ok(
  $$ update public.activity_options set details_ar = 'www.example.com' where id = 'b0000000-0000-4000-8000-000000001945' $$,
  'P0001', 'contact_in_text', 'and its Arabic details'
);
select throws_ok(
  $$ insert into public.activity_options (trip_id, title, guide_languages) values ('c0000000-0000-4000-8000-000000001943', 'Option', array['en', 'en']) $$,
  '23514', null, 'a guide language is listed once'
);
select throws_ok(
  $$ insert into public.activity_options (trip_id, title, guide_languages) values ('c0000000-0000-4000-8000-000000001943', 'Option', array['English']) $$,
  '23514', null, 'as a two letter code'
);
select throws_ok(
  $$ insert into public.activity_options (trip_id, title, booking_cutoff_minutes) values ('c0000000-0000-4000-8000-000000001943', 'Option', 10) $$,
  '23514', null, 'a cutoff under 30 minutes is refused'
);
select throws_ok(
  $$ insert into public.activity_options (trip_id, title, adult_price_piasters, child_price_piasters) values ('c0000000-0000-4000-8000-000000001941', 'Option', 50000, 60000) $$,
  '23514', null, 'a child never pays more than an adult'
);
select throws_ok(
  $$ insert into public.activity_options (trip_id, title, child_price_piasters) values ('c0000000-0000-4000-8000-000000001943', 'Option', 50000) $$,
  'P0001', 'no_child_price', 'a child price needs an activity with a child price'
);
select throws_ok(
  $$ insert into public.activity_options (trip_id, title) values ('c0000000-0000-4000-8000-000000001944', 'Option') $$,
  '42501', null, 'an agency cannot add an option to another agency''s activity'
);
select is_empty(
  $$ select 1 from public.activity_options where trip_id = 'c0000000-0000-4000-8000-000000001944' $$,
  'nor read its options'
);
select lives_ok(
  $$ insert into public.activity_options (trip_id, title, position)
     select 'c0000000-0000-4000-8000-000000001943', 'Option ' || n, n from generate_series(1, 8) n $$,
  'an activity takes 8 options'
);
select throws_ok(
  $$ insert into public.activity_options (trip_id, title) values ('c0000000-0000-4000-8000-000000001943', 'Option 9') $$,
  'P0001', 'too_many_options', 'but not a ninth'
);
select lives_ok(
  $$ delete from public.activity_options where trip_id = 'c0000000-0000-4000-8000-000000001943' and position = 8 $$,
  'an option without dates may be deleted'
);

-- AC-5: dates belong to an option.
select throws_ok(
  $$ insert into public.departures (trip_id, departs_at, allocated_seats) values ('c0000000-0000-4000-8000-000000001941', now() + interval '3 days', 10) $$,
  'P0001', 'option_required', 'an activity''s date needs an option'
);
select throws_ok(
  $$ insert into public.departures (trip_id, option_id, departs_at, allocated_seats)
     values ('c0000000-0000-4000-8000-000000001942', 'b0000000-0000-4000-8000-000000001941', now() + interval '3 days', 10) $$,
  'P0001', 'not_an_activity', 'a trip''s date has none'
);
select throws_ok(
  $$ insert into public.departures (trip_id, option_id, departs_at, allocated_seats)
     values ('c0000000-0000-4000-8000-000000001943', 'b0000000-0000-4000-8000-000000001941', now() + interval '3 days', 10) $$,
  'P0001', 'option_not_found', 'a date never takes another activity''s option'
);
select is(
  (select count(*)::integer from public.create_departures('c0000000-0000-4000-8000-000000001941',
     array[pg_temp.day(3), pg_temp.day(4)], '09:00', 8, null, null, 'b0000000-0000-4000-8000-000000001941', array['13:00'::time, '16:00'::time])),
  6,
  'one call adds every start time on every date'
);
select is(
  (select count(*)::integer from public.create_departures('c0000000-0000-4000-8000-000000001941',
     array[pg_temp.day(3)], '09:00', 8, null, null, 'b0000000-0000-4000-8000-000000001945', null)),
  1,
  'two options may start at the same time'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001941', array[pg_temp.day(3)], '09:00', 8, null, null,
       'b0000000-0000-4000-8000-000000001941', null) $$,
  'P0001', 'departure_exists', 'one option never has two dates at the same time'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001941', array[pg_temp.day(5)], '09:00', 8, null, null,
       'b0000000-0000-4000-8000-000000001941', array['09:00'::time]) $$,
  'P0001', 'duplicate_time', 'a start time is given once'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001941', array[pg_temp.day(5)], '06:00', 8, null, null,
       'b0000000-0000-4000-8000-000000001941', array['07:00','08:00','09:00','10:00','11:00','12:00','13:00','14:00']::time[]) $$,
  'P0001', 'too_many_times', 'at most 8 start times in one call'
);
select throws_ok(
  $$ update public.departures set option_id = 'b0000000-0000-4000-8000-000000001945'
     where option_id = 'b0000000-0000-4000-8000-000000001941' $$,
  'P0001', 'immutable_column', 'a date never changes option'
);
select throws_ok(
  $$ delete from public.activity_options where id = 'b0000000-0000-4000-8000-000000001941' $$,
  'P0001', 'option_has_dates', 'an option with dates is never deleted'
);
select results_eq(
  $$ select count(*)::integer, count(distinct option_id)::integer from api.admin_trip_departures('c0000000-0000-4000-8000-000000001941') $$,
  $$ values (7, 2) $$,
  'the agency reads each date with its option'
);

-- AC-7: a date 2 hours ahead on the option with a 1 hour cutoff, and on a trip.
select lives_ok(
  $$ insert into public.departures (id, trip_id, option_id, departs_at, allocated_seats) values
       ('f0000000-0000-4000-8000-000000001941', 'c0000000-0000-4000-8000-000000001941', 'b0000000-0000-4000-8000-000000001945', now() + interval '2 hours', 8),
       ('f0000000-0000-4000-8000-000000001942', 'c0000000-0000-4000-8000-000000001941', 'b0000000-0000-4000-8000-000000001941', now() + interval '2 hours', 8),
       ('f0000000-0000-4000-8000-000000001943', 'c0000000-0000-4000-8000-000000001942', null, now() + interval '2 hours', 8) $$,
  'dates 2 hours ahead are added'
);

-- AC-6: an option price change that leaves a child paying more is refused. A date's own child price
-- of 1,400 under the option's adult price of 1,500; the option then asks 1,200.
select lives_ok(
  $$ update public.departures set child_price_piasters = 140000 where id = 'f0000000-0000-4000-8000-000000001941' $$,
  'a date sets its own child price'
);
select throws_ok(
  $$ update public.activity_options set adult_price_piasters = 120000, child_price_piasters = 90000 where id = 'b0000000-0000-4000-8000-000000001945' $$,
  'P0001', 'date_price_conflict', 'an option price that leaves a child paying more is refused'
);
reset role;
select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------- AC-4, AC-6, AC-7: public reads
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select results_eq(
  $$ select title from public.activity_options where trip_id = 'c0000000-0000-4000-8000-000000001941' order by position, title $$,
  $$ values ('Meet at the beach'::text), ('With hotel pickup'::text) $$,
  'anon reads a published activity''s options'
);
select is_empty(
  $$ select 1 from public.activity_options where trip_id = 'c0000000-0000-4000-8000-000000001943' $$,
  'but not a draft''s'
);
select results_eq(
  $$ select kind, activity_type, difficulty from public.trips where id = 'c0000000-0000-4000-8000-000000001941' $$,
  $$ values ('activity'::text, 'kayaking'::text, 'moderate'::text) $$,
  'anon reads the activity columns'
);
select results_eq(
  $$ select id from api.trip_departures('c0000000-0000-4000-8000-000000001941', 24) where departs_at < now() + interval '1 day' $$,
  $$ values ('f0000000-0000-4000-8000-000000001941'::uuid) $$,
  'within 24 hours only the date of the option with a 1 hour cutoff is open'
);
select is_empty(
  $$ select 1 from api.trip_departures('c0000000-0000-4000-8000-000000001942', 24) $$,
  'a trip''s date 2 hours ahead stays closed'
);
select results_eq(
  $$ select adult_price_piasters, child_price_piasters, option_id from api.trip_departures('c0000000-0000-4000-8000-000000001941', 24)
     where id = 'f0000000-0000-4000-8000-000000001941' $$,
  $$ values (150000, 140000, 'b0000000-0000-4000-8000-000000001945'::uuid) $$,
  'a date sells at its own price, else its option''s'
);
select results_eq(
  $$ select distinct adult_price_piasters, child_price_piasters from api.trip_departures('c0000000-0000-4000-8000-000000001941', 24)
     where option_id = 'b0000000-0000-4000-8000-000000001941' $$,
  $$ values (100000, 60000) $$,
  'else the activity''s'
);
select results_eq(
  $$ select departure_id from api.trips_next_departures(array['c0000000-0000-4000-8000-000000001941'::uuid], 24) $$,
  $$ values ('f0000000-0000-4000-8000-000000001941'::uuid) $$,
  'the card''s next date is the one still on sale'
);
select results_eq(
  $$ select min_adult_piasters, max_adult_piasters from api.trip_price_ranges(24) where trip_id = 'c0000000-0000-4000-8000-000000001941' $$,
  $$ values (100000, 150000) $$,
  'the price range covers both options'
);
reset role;
select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------- AC-7, AC-8: the hold
create temp table holds as
select 'strict' as rule, pg_temp.hold('f0000000-0000-4000-8000-000000001941', repeat('a', 64)) as booking_id
union all
select 'flexible', pg_temp.hold((select d.id from public.departures d where d.option_id = 'b0000000-0000-4000-8000-000000001941'
  and d.departs_at > now() + interval '2 days' order by d.departs_at limit 1), repeat('b', 64));
select is(
  (select b.free_cancellation_hours from public.bookings b join holds h on h.booking_id = b.id where h.rule = 'strict'),
  168::smallint,
  'a hold on a strict option''s date snapshots 7 days of free cancellation'
);
select is(
  (select b.free_cancellation_hours from public.bookings b join holds h on h.booking_id = b.id where h.rule = 'flexible'),
  24::smallint,
  'a flexible option''s date snapshots 24 hours'
);
select results_eq(
  $$ select b.adult_price_piasters, b.total_piasters from public.bookings b join holds h on h.booking_id = b.id where h.rule = 'strict' $$,
  $$ values (150000, 150000) $$,
  'the hold snapshots the option''s price, which the booking guard checks (spec 0032 total)'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000001942', repeat('c', 64)) $$,
  'P0001', 'departure_closed', 'an option without its own cutoff closes 24 hours ahead'
);
select throws_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000001943', repeat('d', 64)) $$,
  'P0001', 'departure_closed', 'and so does a trip'
);


-- ---------------------------------------------------------------- review follow ups
-- A trip that stops pricing children drops its options' child prices too.
update public.trips set child_price_per_person_piasters = null, child_max_age = null where id = 'c0000000-0000-4000-8000-000000001941';
select is(
  (select child_price_piasters from public.activity_options where id = 'b0000000-0000-4000-8000-000000001945'),
  null::integer,
  'an activity that stops pricing children drops its options'' child prices'
);
update public.trips set child_price_per_person_piasters = 30000, child_max_age = 11 where id = 'c0000000-0000-4000-8000-000000001941';
select is(
  (select p.child from public.departures d join public.trips t on t.id = d.trip_id
   cross join lateral private.date_prices(t, d) p
   where d.option_id = 'b0000000-0000-4000-8000-000000001945' and d.child_price_piasters is null limit 1),
  30000,
  'so a new child price is the one that sells, not an old option price'
);
select is(private.cancellation_policy_hours('moderate'), 48, 'a moderate rule is 48 hours');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000194b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ update public.trips set kind = 'trip', activity_type = null where id = 'c0000000-0000-4000-8000-000000001943' $$,
  'P0001', 'kind_locked', 'a draft with options keeps its kind'
);
select lives_ok(
  $$ insert into public.trips (agency_id, destination_id, slug, title, kind, activity_type, duration_hours)
     select 'a0000000-0000-4000-8000-000000001941', d.id, 'act-gone', 'Gone', 'activity', 'hiking', 2
     from public.destinations d where d.slug = 'dahab' $$,
  'an agency adds another draft activity (spec 0033: the database picks its id)'
);
select lives_ok(
  $$ insert into public.activity_options (trip_id, title) select t.id, 'Only option' from public.trips t where t.slug = 'act-gone' $$,
  'with an option'
);
select lives_ok(
  $$ delete from public.trips where slug = 'act-gone' $$,
  'and deletes the draft, its option with it'
);
select is_empty(
  $$ delete from public.activity_options where id = 'b0000000-0000-4000-8000-000000001944' returning 1 $$,
  'an agency never deletes another agency''s option'
);
select is_empty(
  $$ update public.activity_options set title = 'Taken' where id = 'b0000000-0000-4000-8000-000000001944' returning 1 $$,
  'nor changes it'
);
reset role;
select set_config('request.jwt.claims', '', true);
select is_empty(
  $$ select 1 from public.activity_options where title = 'Only option' $$,
  'the deleted draft''s option went with it'
);

-- ---------------------------------------------------------------- spec 0033: private trips
-- The custom trip functions' flag opens private trips only, never an activity's options.
select set_config('leal.custom_trip', 'on', true);
select throws_ok(
  $$ insert into public.activity_options (trip_id, title) values ('c0000000-0000-4000-8000-000000001941', 'Flagged') $$,
  '42501', null, 'the custom trip flag never writes an activity''s options'
);
select set_config('leal.custom_trip', '', true);
select ok(
  (select pg_get_triggerdef(t.oid) ~ 'leal.custom_trip' from pg_trigger t where t.tgname = 'trips_audit' and t.tgrelid = 'public.trips'::regclass),
  'the trips audit still steps aside for the custom trip functions'
);
select ok(
  (select pg_get_triggerdef(t.oid) ~ 'leal.custom_trip' from pg_trigger t where t.tgname = 'departures_audit' and t.tgrelid = 'public.departures'::regclass),
  'and so does the departures audit'
);

-- A published activity keeps its last option (agency two's dive, as an admin would delete it).
select throws_ok(
  $$ delete from public.activity_options where id = 'b0000000-0000-4000-8000-000000001944' $$,
  'P0001', 'activity_needs_option', 'a published activity keeps its last option'
);
select throws_ok(
  $$ update public.trips set activity_type = null where id = 'c0000000-0000-4000-8000-000000001944' $$,
  '23514', null, 'a published activity keeps its kind of activity'
);
select throws_ok(
  $$ insert into public.activity_options (trip_id, title, guide_languages) values ('c0000000-0000-4000-8000-000000001943', 'Option', array['a1']) $$,
  '23514', null, 'a guide language code is two letters'
);
select throws_ok(
  $$ insert into public.activity_options (trip_id, title, booking_cutoff_minutes) values ('c0000000-0000-4000-8000-000000001943', 'Option', 1500) $$,
  '23514', null, 'a cutoff over 24 hours is refused'
);
select throws_ok(
  $$ insert into public.activity_options (trip_id, title, meeting) values ('c0000000-0000-4000-8000-000000001943', 'Option', 'both') $$,
  '23514', null, 'an option is a meeting point or a pickup, never both'
);

set local role anon;
select ok(
  not has_column_privilege('anon', 'public.activity_options', 'created_by', 'select'),
  'anon never reads who created an option'
);
select throws_ok(
  $$ select created_by from public.activity_options $$,
  '42501', null, 'not even by asking for the column'
);
reset role;

-- ---------------------------------------------------------------- AC-4: audit
select ok(
  exists (select 1 from public.audit_log where action = 'activity_option.created' and entity_id = 'b0000000-0000-4000-8000-000000001945'),
  'adding an option is audited'
);
select ok(
  exists (select 1 from public.audit_log where action = 'activity_option.updated' and entity_id = 'b0000000-0000-4000-8000-000000001945'),
  'and so is changing one'
);

select * from finish();
rollback;
