-- Spec 0033 slice C: booking a custom trip. The private copy (AC-14, AC-18, AC-19), one price for the group
-- (AC-9), one booking per request with every other payment refunded (AC-15), what an agency may do meanwhile
-- (AC-11), finishing (AC-17), closing (AC-20), and who reads what (rule 3).
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ---------------------------------------------------------------- fixtures (system context)
-- f1 to f9 and e1 to e4 tourists; a1 admin; b1 Book One and b2 Book Two serve Luxor and Aswan.
insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at)
select ('00000000-0000-4000-8000-0000000205' || v)::uuid, 'book.' || v || '@test.local', 'authenticated', 'authenticated',
  jsonb_build_object('account', 'tourist', 'tourist_email', 'book.' || v || '@test.local'), now()
from unnest(array['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'e1', 'e2', 'e3', 'e4']) v;
insert into auth.users (id, email, aud, role)
select ('00000000-0000-4000-8000-0000000205' || v)::uuid, 'book.' || v || '@test.local', 'authenticated', 'authenticated'
from unnest(array['a1', 'b1', 'b2']) v;
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-0000000205b1', 'book-one', 'Book One'),
  ('a0000000-0000-4000-8000-0000000205b2', 'book-two', 'Book Two');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000205a1', 'admin', null, 'book.a1@test.local', 'Admin', false),
  ('00000000-0000-4000-8000-0000000205b1', 'agency', 'a0000000-0000-4000-8000-0000000205b1', 'book.b1@test.local', 'One', false),
  ('00000000-0000-4000-8000-0000000205b2', 'agency', 'a0000000-0000-4000-8000-0000000205b2', 'book.b2@test.local', 'Two', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal)
select u.id, u.id, now(), now(), 'aal2' from auth.users u where u.email like 'book.%@test.local';

set local session_replication_role = replica;
update public.trips set status = 'unpublished' where status = 'published';
delete from public.agency_destinations;
insert into public.agency_destinations (agency_id, destination_id)
select ('a0000000-0000-4000-8000-0000000205' || a)::uuid, d.id
from unnest(array['b1', 'b2']) a cross join public.destinations d where d.slug in ('luxor', 'aswan');
insert into public.agency_payout_details (agency_id, method, account_name, account, created_by)
select ('a0000000-0000-4000-8000-0000000205' || a)::uuid, 'instapay', 'Book', a || '@instapay', ('00000000-0000-4000-8000-0000000205' || a)::uuid
from unnest(array['b1', 'b2']) a;
set local session_replication_role = origin;
update public.site_settings set custom_trips = 'on';

create function pg_temp.sign_in(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-4000-8000-0000000205' || p_user, 'role', 'authenticated',
    'session_id', '00000000-0000-4000-8000-0000000205' || p_user, 'aal', 'aal2',
    'amr', json_build_array(json_build_object('method', case when p_user ~ '^[ef]' then 'otp' else 'password' end,
      'timestamp', 1764460800)))::text, true)
$$;
-- The server with its secret key: nobody is signed in.
create function pg_temp.server() returns void language sql as $$ select set_config('request.jwt.claims', '', true) $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Africa/Cairo')::date $$;
create function pg_temp.uid(p text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-0000000205' || p)::uuid $$;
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
  where r.user_id = pg_temp.uid(p_tourist) and o.agency_id = ('a0000000-0000-4000-8000-0000000205' || p_agency)::uuid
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

-- ---------------------------------------------------------------- Book (AC-14)
select pg_temp.ask('f1');
insert into k values ('one', pg_temp.answer('b1', 'f1')), ('two', pg_temp.answer('b2', 'f1', pg_temp.group_form(), pg_temp.group_fields()));
select is((select count(*)::int from public.trips where status = 'private'), 0, 'sending an offer leaves no private trip behind');
select throws_ok($$ select pg_temp.book('f1', (select id from k where name = 'one'), 2) $$, 'P0001', 'offer_changed', 'only the version the traveler read is booked');
select throws_ok($$ select pg_temp.book('f2', (select id from k where name = 'one')) $$, 'P0001', 'offer_gone', 'somebody else''s offer does not exist');
insert into k values ('b1', pg_temp.book('f1', (select id from k where name = 'one')));
select results_eq(
  $$ select status, adults::int, children::int, adult_price_piasters, child_price_piasters, group_price_piasters, total_piasters, commission_bps::int,
       departs_at, mandatory_fees from public.bookings where id = (select id from k where name = 'b1') $$,
  $$ values ('CHECKOUT_HOLD', 3, 1, 500000, 300000, null::int, 1800000, 1000, (pg_temp.today() + 30 + time '07:00') at time zone 'Africa/Cairo',
       '[{"label": "Ticket for Karnak", "per": "person", "amount_piasters": 60000}]'::jsonb) $$,
  'the hold has the people, the prices, the day, and the costs of the offer');
select results_eq(
  $$ select t.status, t.slug = 'custom-' || t.id, t.title, t.standard, t.group_max::int, t.custom_offer_version, d.slug, t.first_published_at
     from pg_temp.trip((select id from k where name = 'b1')) t join public.destinations d on d.id = t.destination_id $$,
  $$ values ('private', true, 'From Cairo to Luxor', true, 4, 1, 'luxor', null::timestamptz) $$, 'on a private copy of the offer');
select results_eq(
  $$ select slot, review, on_page, position::int from public.trip_media where trip_id = (pg_temp.trip((select id from k where name = 'b1'))).id order by position $$,
  $$ values ('cover', 'approved', true, 0), ('more', 'approved', true, 1), ('more', 'approved', true, 2) $$, 'with its photos');
select results_eq($$ select allocated_seats, status from public.departures where trip_id = (pg_temp.trip((select id from k where name = 'b1'))).id $$,
  $$ values (4, 'scheduled') $$, 'and one date with exactly this group''s seats');
select is((select lead_email from public.bookings where id = (select id from k where name = 'b1')), 'book.f1@test.local', 'the account''s email is on it from the start');
select is(pg_temp.book('f1', (select id from k where name = 'one'), null, 'another phone'), (select id from k where name = 'b1'), 'Book again, on another device, is the same checkout');
select throws_ok($$ select pg_temp.book('f1', (select id from k where name = 'two')) $$, 'P0001', 'other_checkout_open', 'another offer waits for that checkout to end');
select is_empty($$ select 1 from public.audit_log where entity_type in ('trip', 'departure', 'trip_media')
  and concat(old_value, new_value) ~ 'Cook|Cairo|Karnak' $$, 'the audit log has none of the words (rule 7)');

select results_eq($$ select action, actor_user_id, actor_role from public.audit_log where action in ('trip.created', 'departure.created')
    and new_value ->> 'status' in ('private', 'scheduled') and actor_role = 'tourist' order by 1 $$,
  $$ values ('departure.created', pg_temp.uid('f1'), 'tourist'), ('trip.created', pg_temp.uid('f1'), 'tourist') $$, 'and names the traveler who booked');

-- ---------------------------------------------------------------- the agency meanwhile (AC-11, AC-18)
select throws_ok($$ select pg_temp.send('b1', (select id from k where name = 'one'), pg_temp.form('{"price": 4000}'), pg_temp.fields('{"price_per_person_piasters": 400000}')) $$, 'P0001', 'offer_in_checkout', 'an offer in checkout does not change');
select is(pg_temp.send('b1', (select id from k where name = 'one')), 1, 'sending the same again is no change');
select throws_ok($$ select pg_temp.photo('b1', (select id from k where name = 'one')) $$, 'P0001', 'offer_in_checkout', 'nor do its photos');
select pg_temp.sign_in('b1');
select throws_ok($$ select api.withdraw_custom_offer((select id from k where name = 'one')) $$, 'P0001', 'offer_in_checkout', 'nor is it taken back');
grant select on k to authenticated, anon;
set local role authenticated;
select is_empty($$ select 1 from public.trips where status = 'private' $$, 'the agency does not learn that somebody is paying');
select is_empty($$ select 1 from public.departures $$, 'not from the dates');
select is_empty($$ select 1 from public.trip_media $$, 'not from the photos');
select is_empty($$ select 1 from api.agency_departures() $$, 'not from the portal');
select is_empty($$ select 1 from api.agency_trips() $$, 'nor is it one of its trips');
select throws_ok($$ insert into public.trips (id, agency_id, destination_id, slug, title, custom_offer_id, custom_offer_version)
  select gen_random_uuid(), 'a0000000-0000-4000-8000-0000000205b1', id, 'fake-private', 'Fake', gen_random_uuid(), 1 from public.destinations limit 1 $$, '23514', null, 'an agency writes no private trip');
insert into public.trips (agency_id, destination_id, slug, title)
  select 'a0000000-0000-4000-8000-0000000205b1', id, 'book-public', 'Public' from public.destinations where slug = 'luxor';
select throws_ok($$ update public.trips set status = 'private' where slug = 'book-public' $$, '42501', null, 'nor makes one private');
reset role;
select throws_ok($$ insert into public.trip_media (trip_id, custom_offer_id, kind, slot, storage_path, width, height)
  select t.id, m.offer_id, 'photo', 'cover', m.storage_path, 1600, 900 from public.trips t, public.custom_offer_media m where t.slug = 'book-public' limit 1 $$, '42501', null, 'a photo of an offer never reaches a public trip (AC-10)');

create function pg_temp.touching() returns setof text language plpgsql as $$
declare v_trip uuid := (pg_temp.trip((select id from k where name = 'b1'))).id; v_sql text;
begin
  foreach v_sql in array array[
    'update public.trips set title = ''X'' where id = $1', 'update public.trips set status = ''published'' where id = $1',
    'update public.trips set group_price_piasters = 100 where id = $1', 'delete from public.trips where id = $1',
    'update public.departures set status = ''cancelled'' where trip_id = $1', 'update public.departures set allocated_seats = 3 where trip_id = $1',
    'insert into public.departures (trip_id, departs_at, allocated_seats) values ($1, now() + interval ''40 days'', 4)',
    'delete from public.trip_media where trip_id = $1', 'update public.trip_media set position = 9 where trip_id = $1',
    'insert into public.trip_drafts (trip_id) values ($1)'] loop
    begin
      execute v_sql using v_trip;
      return next 'done: ' || v_sql;
    exception when insufficient_privilege then
      null;
    end;
  end loop;
end $$;
select is_empty($$ select * from pg_temp.touching() $$, 'an agency changes nothing of a private trip, whatever it can reach');
select pg_temp.sign_in('a1');
select is_empty($$ select * from pg_temp.touching() $$, 'nor does an admin');
select pg_temp.server();
select is_empty($$ select * from pg_temp.touching() $$, 'nor the server, outside the functions made for it');
select throws_ok($$ select api.apply_trip_form(pg_temp.uid('a1'), (pg_temp.trip((select id from k where name = 'b1'))).id, pg_temp.form(), '{"en": {}, "ar": {}}', pg_temp.fields(), true) $$, '42501', null, 'the trip form neither');

-- ---------------------------------------------------------------- nobody else finds it (AC-19)
set local role anon;
select is_empty($$ select 1 from public.trips where status = 'private' or title like 'From Cairo%' $$, 'no visitor reads the trip');
select is_empty($$ select 1 from public.trip_media $$, 'nor its photos');
reset role;
select is_empty($$ select 1 from api.trip_departures((pg_temp.trip((select id from k where name = 'b1'))).id, 24) $$, 'it has no public date');
select is_empty($$ select 1 from api.trip_price_ranges(24) where trip_id = (pg_temp.trip((select id from k where name = 'b1'))).id $$, 'no price range');
select is_empty($$ select 1 from api.trip_last_changes() where trip_id = (pg_temp.trip((select id from k where name = 'b1'))).id $$, 'no line in the sitemap');
select throws_ok($$ select * from api.checkout_create_hold((select departure_id from public.bookings where id = (select id from k where name = 'b1')), 1, 0, repeat('a', 64), 'en', 10, 24, 10, 5, 0, 24, null) $$, 'P0001', 'departure_closed', 'and cannot be booked around the offer');

-- ---------------------------------------------------------------- paying (AC-14, AC-17)
select pg_temp.details((select id from k where name = 'b1'));
select is((select lead_email from public.bookings where id = (select id from k where name = 'b1')), 'book.f1@test.local', 'the booking has the account''s email, whatever was sent');
select pg_temp.start((select id from k where name = 'b1'), '1');
select pg_temp.sign_in('f1');
select throws_ok($$ select api.cancel_my_custom_request((select id from public.custom_requests where user_id = pg_temp.uid('f1'))) $$, 'P0001', 'payment_open', 'no cancelling during a payment');
select throws_ok($$ select api.delete_my_account() $$, 'P0001', 'payment_open', 'nor deleting the account');
select pg_temp.server();
select results_eq($$ select * from pg_temp.paid('1') $$, $$ values ('confirmed', null::text, false) $$, 'the payment confirms it, and it is not "hidden"');
select results_eq($$ select status, booking_id, closed_at is not null, cardinality(child_ages) from public.custom_requests where user_id = pg_temp.uid('f1') $$,
  $$ select 'BOOKED', id, true, 2 from k where name = 'b1' $$, 'the request is booked with it');
select is((select gross_piasters from public.settlements where booking_id = (select id from k where name = 'b1')), 1800000, 'the settlement counts the total');
select is((select count(*)::int from public.audit_log where action = 'custom_request.booked'), 1, 'audited');

select is(api.custom_request_finish((select id from k where name = 'b1')), true, 'then the offers go');
select is((select count(*)::int from public.custom_offers), 0, 'all of them');
select results_eq($$ select a.agency_id::text, a.outcome from public.custom_request_agencies a order by 1 $$,
  $$ values ('a0000000-0000-4000-8000-0000000205b1', 'won'), ('a0000000-0000-4000-8000-0000000205b2', 'chosen_other') $$, 'each agency has its outcome');
select is(api.custom_request_finish((select id from k where name = 'b1')), true, 'running it again is harmless');
select is(api.custom_request_finish(gen_random_uuid()), false, 'and it does nothing for another booking');
select is((select count(*)::int from api.release_custom_media()), 3, 'the other agency''s files are released');
select results_eq($$ select count(*)::int, bool_and(private.media_file_in_use(m.storage_path)), bool_and(o.name is not null)
  from public.trip_media m left join private.media_objects o on o.name = m.storage_path where m.custom_offer_id is not null $$, $$ values (3, true, true) $$, 'the winner''s stay');
select is((select count(*)::int from private.custom_media_trash), 0, 'nothing waits');

-- ---------------------------------------------------------------- kept for those who had it (AC-18)
select pg_temp.sign_in('b1');
set local role authenticated;
select results_eq($$ select trip_title, status, lead_name, lead_phone, custom_request_id is not null from api.agency_bookings('upcoming') $$,
  $$ values ('From Cairo to Luxor', 'CONFIRMED', 'Traveler 1', '+201001234567', true) $$, 'the winning agency reads the name and phone');
select results_eq($$ select confirmed_seats, available_seats, custom_request_id is not null from api.agency_departures() $$, $$ values (4, 0, true) $$, 'and the date');
select results_eq($$ select reference is not null, total_piasters, trip from api.agency_custom_booked() $$, $$ values (true, 1800000, null::jsonb) $$, 'it is in Custom trips');
select results_eq($$ select trip ->> 'total_piasters', jsonb_array_length(trip -> 'photos'), trip -> 'page' -> 'en' ->> 'title' from api.agency_custom_booked((select request_id from api.agency_custom_booked())) $$,
  $$ values ('1800000', 3, 'A') $$, 'with its whole page');
select is_empty($$ select 1 from public.trips where status = 'private' $$, 'only there');
select pg_temp.sign_in('b2');
select is_empty($$ select 1 from api.agency_custom_booked() $$, 'the other agency reads nothing');
select is_empty($$ select 1 from api.agency_bookings('upcoming') $$, 'not in its bookings either');
select results_eq($$ select outcome from api.agency_custom_outcomes() $$, $$ values ('chosen_other') $$, 'only that another offer was chosen');
select pg_temp.sign_in('f1');
select is_empty($$ select 1 from api.my_custom_request() $$, 'the traveler''s list is empty again');
select is((select trip_title from api.my_bookings()), 'From Cairo to Luxor', 'and My bookings has the trip');
reset role;
select pg_temp.server();
select is(api.custom_trip_of_booking((select id from k where name = 'b1')) ->> 'adults', '3', 'the booking page reads it through the server');
select is_empty($$ select * from pg_temp.touching() $$, 'and nobody changes it now either');
select isnt(pg_temp.ask('f1'), null, 'a new request may start');
delete from public.custom_requests where status = 'OPEN';

-- ---------------------------------------------------------------- a review says "Custom trip" (AC-19)
update public.site_settings set reviews_enabled = true;
set local session_replication_role = replica;
insert into public.reviews (booking_id, trip_id, agency_id, rating, comment, reviewer_name, trip_month, locale, via, status)
  select b.id, b.trip_id, b.agency_id, 5, 'A lovely trip with a guide who knew every stone.', 'T.', date_trunc('month', now())::date, 'en', 'link', 'PUBLISHED' from public.bookings b where b.id = (select id from k where name = 'b1');
set local session_replication_role = origin;
select results_eq($$ select trip_title, trip_title_ar, trip_slug, trip_public from api.reviews_of_agency('a0000000-0000-4000-8000-0000000205b1', 6, 0) $$,
  $$ values ('Custom trip', 'رحلة حسب الطلب', null::text, false) $$, 'a public review does not say what was asked for');
select is_empty($$ select 1 from api.trip_reviews((pg_temp.trip((select id from k where name = 'b1'))).id, 10, 0) $$, 'the trip itself shows none');

-- ---------------------------------------------------------------- two payments, one booking (AC-15)
-- The first checkout is given up, the second one is paid, then the first payment arrives after all.
select pg_temp.ask('f2');
insert into k values ('two-1', pg_temp.answer('b1', 'f2')), ('two-2', pg_temp.answer('b2', 'f2', pg_temp.group_form(), pg_temp.group_fields()));
insert into k values ('b2-1', pg_temp.book('f2', (select id from k where name = 'two-1')));
select pg_temp.details((select id from k where name = 'b2-1'));
select pg_temp.start((select id from k where name = 'b2-1'), '2-1');
select pg_temp.failed('2-1');
select api.checkout_cancel_hold((select id from k where name = 'b2-1'));
select lives_ok($$ insert into k values ('b2-2', pg_temp.book('f2', (select id from k where name = 'two-2'))) $$, 'the first checkout ended, so the second offer can be booked (AC-16)');
select pg_temp.details((select id from k where name = 'b2-2'));
select pg_temp.start((select id from k where name = 'b2-2'), '2-2');
select is((pg_temp.paid('2-2')).outcome, 'confirmed', 'the second is paid');
select results_eq($$ select * from pg_temp.paid('2-1') $$, $$ values ('refund_needed', 'departure_unavailable', false) $$, 'the first payment is refunded');
select is(pg_temp.state((select id from k where name = 'b2-1')), 'ADMIN_CANCELLED', 'and its booking cancelled');
select is((select amount_piasters from public.refunds where booking_id = (select id from k where name = 'b2-1')), 1800000, 'in full');
select api.custom_request_finish((select id from k where name = 'b2-2'));
select results_eq($$ select t.title, t.page, t.answers, t.extra_costs, t.custom_request_id, (select count(*)::int from public.trip_media m where m.trip_id = t.id)
  from pg_temp.trip((select id from k where name = 'b2-1')) t $$,
  $$ values ('Custom trip (no longer offered)', null::jsonb, null::jsonb, '[]'::jsonb, null::uuid, 0) $$, 'the copy that was not chosen keeps nothing of the offer');

-- The other way round: the late payment comes first, while the second checkout is still open.
select pg_temp.ask('f3');
insert into k values ('three-1', pg_temp.answer('b1', 'f3')), ('three-2', pg_temp.answer('b2', 'f3'));
insert into k values ('b3-1', pg_temp.book('f3', (select id from k where name = 'three-1')));
select pg_temp.details((select id from k where name = 'b3-1'));
select pg_temp.start((select id from k where name = 'b3-1'), '3-1');
select pg_temp.failed('3-1');
select api.checkout_cancel_hold((select id from k where name = 'b3-1'));
insert into k values ('b3-2', pg_temp.book('f3', (select id from k where name = 'three-2')));
select pg_temp.details((select id from k where name = 'b3-2'));
select is((pg_temp.paid('3-1')).outcome, 'confirmed', 'a late payment for an offer that still stands confirms');
select throws_ok($$ select pg_temp.start((select id from k where name = 'b3-2'), '3-2') $$, 'P0001', 'offer_gone', 'and the other checkout can no longer pay');
-- The offers are still there until the request is finished: neither agency can end anything any more (AC-18).
select pg_temp.sign_in('b1');
select throws_ok($$ select api.withdraw_custom_offer((select id from k where name = 'three-1')) $$, 'P0001', 'request_closed', 'the paid offer is not taken back');
select pg_temp.sign_in('b2');
select throws_ok($$ select api.withdraw_custom_offer((select id from k where name = 'three-2')) $$, 'P0001', 'request_closed', 'nor the other one');
select pg_temp.server();
select throws_ok($$ select private.end_custom_trip((pg_temp.trip((select id from k where name = 'b3-1'))).id) $$, 'P0001', 'request_closed', 'and nothing empties a trip that was paid for');
select is((pg_temp.trip((select id from k where name = 'b3-1'))).title, 'From Cairo to Luxor', 'the booked trip is whole');
select api.custom_request_finish((select id from k where name = 'b3-1'));
select throws_ok($$ select pg_temp.start((select id from k where name = 'b3-2'), '3-2') $$, 'P0001', 'offer_gone', 'nor after the offers went');

-- ---------------------------------------------------------------- the offer changes after the hold ended (AC-11, AC-14)
select pg_temp.ask('f4');
insert into k values ('four', pg_temp.answer('b1', 'f4'));
insert into k values ('b4-1', pg_temp.book('f4', (select id from k where name = 'four')));
select pg_temp.details((select id from k where name = 'b4-1'));
select pg_temp.start((select id from k where name = 'b4-1'), '4-1');
select pg_temp.expire((select id from k where name = 'b4-1'));
select throws_ok($$ select pg_temp.book('f4', (select id from k where name = 'four')) $$, 'P0001', 'other_checkout_open', 'a payment nobody settled is settled first');
select pg_temp.sign_in('f4');
select throws_ok($$ select api.cancel_my_custom_request((select id from public.custom_requests where user_id = pg_temp.uid('f4'))) $$, 'P0001', 'payment_open', 'also before cancelling, though the hold ended');
select throws_ok($$ select api.delete_my_account() $$, 'P0001', 'payment_open', 'and before deleting the account');
select pg_temp.server();
select is(pg_temp.send('b1', (select id from k where name = 'four'), pg_temp.form('{"price": 4500}'), pg_temp.fields('{"price_per_person_piasters": 450000}')), 2, 'the agency changes the price');
select results_eq($$ select * from pg_temp.paid('4-1') $$, $$ values ('refund_needed', 'departure_unavailable', false) $$, 'the old price is never confirmed: refunded');
insert into k values ('b4-2', pg_temp.book('f4', (select id from k where name = 'four')));
select isnt((pg_temp.trip((select id from k where name = 'b4-2'))).id, (pg_temp.trip((select id from k where name = 'b4-1'))).id, 'the new version is a new copy');
select is((select total_piasters from public.bookings where id = (select id from k where name = 'b4-2')), 1650000, 'at the new price');
select api.checkout_cancel_hold((select id from k where name = 'b4-2'));
select is((pg_temp.trip(pg_temp.book('f4', (select id from k where name = 'four')))).id, (pg_temp.trip((select id from k where name = 'b4-2'))).id, 'booking the same version again holds the same copy');
select pg_temp.expire(b.id) from public.bookings b where b.trip_id = (pg_temp.trip((select id from k where name = 'b4-2'))).id;
select pg_temp.sign_in('b1');
select lives_ok($$ select api.withdraw_custom_offer((select id from k where name = 'four')) $$, 'the agency takes it back once nobody holds it');
select pg_temp.server();
select is((select count(*)::int from public.trip_media where custom_offer_id = (select id from k where name = 'four')), 0, 'its photos leave the copy');
select throws_ok($$ select pg_temp.book('f4', (select id from k where name = 'four'), 2) $$, 'P0001', 'offer_gone', 'and it cannot be booked');

-- ---------------------------------------------------------------- one price for the group, with a promo code (AC-9)
select pg_temp.ask('f5');
insert into k values ('five', pg_temp.answer('b2', 'f5', pg_temp.group_form(), pg_temp.group_fields()));
insert into k values ('b5', pg_temp.book('f5', (select id from k where name = 'five')));
select results_eq($$ select adults::int, children::int, adult_price_piasters, child_price_piasters, group_price_piasters, total_piasters from public.bookings where id = (select id from k where name = 'b5') $$,
  $$ values (2, 2, null::int, null::int, 1500000, 1500000) $$, 'the group pays one price, and nobody has their own');
select throws_ok($$ update public.bookings set group_price_piasters = 1 where id = (select id from k where name = 'b5') $$, 'P0001', 'immutable_column', 'which is fixed');
set local session_replication_role = replica;
select throws_ok($$ update public.bookings set total_piasters = 1400000 where id = (select id from k where name = 'b5') $$, '23514', null, 'and is the total');
select throws_ok($$ update public.bookings set group_price_piasters = null where id = (select id from k where name = 'b5') $$, '23514', null, 'a booking always has a price');
set local session_replication_role = origin;
select pg_temp.sign_in('a1');
insert into public.promo_codes (label, code, percent) values ('Custom', 'CUSTOM10', 10);
select pg_temp.server();
select lives_ok($$ select api.checkout_apply_promo((select id from k where name = 'b5'), 'CUSTOM10') $$, 'a promo code applies to the group price');
select results_eq($$ select total_piasters, discount_piasters from public.bookings where id = (select id from k where name = 'b5') $$, $$ values (1350000, 150000) $$, '10 percent off');
select pg_temp.details((select id from k where name = 'b5'));
select pg_temp.start((select id from k where name = 'b5'), '5');
select is((pg_temp.paid('5')).outcome, 'confirmed', 'and is paid');
select is((select gross_piasters from public.settlements where booking_id = (select id from k where name = 'b5')), 1500000, 'Leal pays the discount, not the agency');
select pg_temp.sign_in('b2');
select is((select total_piasters from api.agency_custom_booked() where reference = (select reference from public.bookings where id = (select id from k where name = 'b5'))), 1500000, 'which reads its own price');
select pg_temp.server();

-- ---------------------------------------------------------------- closing time (AC-20)
select pg_temp.ask('f6');
insert into k values ('six', pg_temp.answer('b1', 'f6'));
insert into k values ('b6', pg_temp.book('f6', (select id from k where name = 'six')));
update public.custom_requests set closes_at = now() - interval '1 minute' where user_id = pg_temp.uid('f6');
select private.custom_trips_tick();
select is((select count(*)::int from public.custom_offers), 1, 'the job finished the booked request (AC-17) and left the one in checkout');
select is((select status from public.custom_requests where user_id = pg_temp.uid('f6')), 'OPEN', 'which waits for its payment');
select is(pg_temp.book('f6', (select id from k where name = 'six')), (select id from k where name = 'b6'), 'the running checkout can be reopened');
select pg_temp.details((select id from k where name = 'b6'));
select lives_ok($$ select pg_temp.start((select id from k where name = 'b6'), '6') $$, 'and paid after the closing time');
select pg_temp.failed('6');
select api.checkout_cancel_hold((select id from k where name = 'b6'));
select throws_ok($$ select pg_temp.book('f6', (select id from k where name = 'six')) $$, 'P0001', 'request_closed', 'but no new one starts');
select is(private.custom_trips_tick(), 1, 'then the job closes it');
select is((select status from public.custom_requests where user_id = pg_temp.uid('f6')), 'EXPIRED', 'as expired');
select results_eq($$ select * from pg_temp.paid('6') $$, $$ values ('refund_needed', 'departure_unavailable', false) $$, 'and a payment that still arrives goes back');

-- ---------------------------------------------------------------- one person, only own wishes
select pg_temp.sign_in('f7');
select isnt((select request_id from api.create_custom_request(pg_temp.today() + 30, false, 'cairo', 2, 'solo', 1, '{}', '{}', array['Learn to bake bread'], null, null, null,
  array(select id from public.destinations where slug in ('luxor', 'aswan')), 'ar')), null, 'one person asks with a wish of their own');
insert into k values ('seven', pg_temp.answer('b1', 'f7',
  pg_temp.group_form('{"groupMax": 1, "groupMin": 1, "audience": ["solo"], "own": [{"n": 1, "cost": "included"}]}'), pg_temp.group_fields()));
insert into k values ('b7', pg_temp.book('f7', (select id from k where name = 'seven')));
select results_eq($$ select adults::int, children::int, total_piasters from public.bookings where id = (select id from k where name = 'b7') $$, $$ values (1, 0, 1500000) $$, 'and books');

-- ---------------------------------------------------------------- the traveler leaves during a hold
select pg_temp.sign_in('f7');
select lives_ok($$ select api.cancel_my_custom_request((select id from public.custom_requests where user_id = pg_temp.uid('f7') and status = 'OPEN')) $$, 'a hold without a payment does not stop a cancel');
select pg_temp.server();
select throws_ok($$ select pg_temp.details((select id from k where name = 'b7')) $$, 'P0001', 'offer_gone', 'the checkout that is still open says so');

-- ---------------------------------------------------------------- a login removed outside the app
select pg_temp.ask('f8');
insert into k values ('eight', pg_temp.answer('b1', 'f8'));
insert into k values ('b8', pg_temp.book('f8', (select id from k where name = 'eight')));
select pg_temp.details((select id from k where name = 'b8'));
select pg_temp.start((select id from k where name = 'b8'), '8');
select lives_ok($$ delete from auth.users where id = pg_temp.uid('f8') $$, 'the project''s dashboard deletes a login');
select is_empty($$ select 1 from public.custom_requests where id in (select request_id from public.custom_offers where id = (select id from k where name = 'eight')) $$, 'its request is gone');
select is((pg_temp.trip((select id from k where name = 'b8'))).page, null, 'and the copy is empty');
select is((pg_temp.paid('8')).reason, 'departure_unavailable', 'a payment that still arrives goes back');

-- ---------------------------------------------------------------- the switch, a disabled agency, too late (AC-20, AC-25)
select pg_temp.ask('f9');
insert into k values ('nine', pg_temp.answer('b1', 'f9')), ('nine-2', pg_temp.answer('b2', 'f9'));
update public.agencies set disabled_at = now(), disabled_reason = 'test' where slug = 'book-two';
select throws_ok($$ select pg_temp.book('f9', (select id from k where name = 'nine-2')) $$, 'P0001', 'offer_gone', 'nothing is booked with an agency Leal switched off');
update public.site_settings set custom_trips = 'off';
select throws_ok($$ select pg_temp.book('f9', (select id from k where name = 'nine')) $$, 'P0001', 'feature_off', 'off: no new checkout');
update public.site_settings set custom_trips = 'test', custom_trips_test_agency_id = 'a0000000-0000-4000-8000-0000000205b2';
select throws_ok($$ select pg_temp.book('f9', (select id from k where name = 'nine')) $$, 'P0001', 'feature_off', 'in a test only with the picked agency');
update public.site_settings set custom_trips = 'on', custom_trips_test_agency_id = null;
set local session_replication_role = replica;
update public.custom_offers set offer_date = pg_temp.today() where id = (select id from k where name = 'nine');
set local session_replication_role = origin;
select throws_ok($$ select pg_temp.book('f9', (select id from k where name = 'nine')) $$, 'P0001', 'departure_closed', 'nothing that leaves within 24 hours');
set local session_replication_role = replica;
update public.custom_offers set offer_date = pg_temp.today() + 30 where id = (select id from k where name = 'nine');
set local session_replication_role = origin;
insert into k values ('b9', pg_temp.book('f9', (select id from k where name = 'nine')));
update public.site_settings set custom_trips = 'off';
select is(pg_temp.book('f9', (select id from k where name = 'nine')), (select id from k where name = 'b9'), 'switched off meanwhile, a running checkout stays open');
select pg_temp.details((select id from k where name = 'b9'));
select pg_temp.start((select id from k where name = 'b9'), '9');
select is((pg_temp.paid('9')).outcome, 'confirmed', 'and may finish');
select pg_temp.sign_in('b1');
select is((select count(*)::int from api.agency_custom_booked() where reference = (select reference from public.bookings where id = (select id from k where name = 'b9'))), 1, 'the booked trip stays visible');
select pg_temp.server();

-- ---------------------------------------------------------------- promo codes across normal and custom trips (spec 0032)
set local session_replication_role = replica;
update public.site_settings set custom_trips = 'on';
update public.agencies set disabled_at = null, disabled_reason = null where slug = 'book-two';
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description, price_per_person_piasters, duration_hours, pickup_area, status, first_published_at, published_at)
  select 'c0000000-0000-4000-8000-000000002051', 'a0000000-0000-4000-8000-0000000205b1', id, 'book-normal', 'Normal', 'S', 'D', 100000, 4, 'Luxor', 'published', now(), now()
  from public.destinations where slug = 'luxor';
insert into public.departures (id, trip_id, departs_at, allocated_seats)
  values ('f0000000-0000-4000-8000-000000002051', 'c0000000-0000-4000-8000-000000002051', now() + interval '10 days', 50);
set local session_replication_role = origin;
create function pg_temp.hold(p_client text) returns uuid language sql as $$
  select h.booking_id from api.checkout_create_hold('f0000000-0000-4000-8000-000000002051', 1, 0,
    encode(sha256(convert_to(p_client, 'UTF8')), 'hex'), 'en', 10, 24, 10, 5, 0, 24, null) h
$$;
create function pg_temp.promo(p_booking text, p_code text) returns void language sql as $$
  select api.checkout_apply_promo((select id from k where name = p_booking), p_code)
$$;
create function pg_temp.cancel(p_booking text, p_initiator text) returns void language plpgsql as $$
begin
  perform pg_temp.sign_in('a1');
  perform api.admin_cancel_booking((select id from k where name = p_booking), p_initiator, 'Test', false, 100);
  perform pg_temp.server();
end $$;
select pg_temp.sign_in('a1');
insert into public.promo_codes (label, code, percent, max_discount_piasters, scope) values
  ('Once', 'ONCE10', 10, null, 'all'), ('Fresh', 'FRESH10', 10, null, 'all'), ('Capped', 'CAPPED50', 50, 100000, 'all'),
  ('One trip', 'ONETRIP', 10, null, 'trips'), ('One agency', 'AGENCYONE', 10, null, 'agencies');
insert into public.promo_code_targets (promo_code_id, trip_id) select id, 'c0000000-0000-4000-8000-000000002051' from public.promo_codes where code = 'ONETRIP';
insert into public.promo_code_targets (promo_code_id, agency_id) select id, 'a0000000-0000-4000-8000-0000000205b1' from public.promo_codes where code = 'AGENCYONE';
select pg_temp.server();

-- One use per customer counts both kinds of trip.
insert into k values ('e1-normal', pg_temp.hold('e1-normal'));
select pg_temp.promo('e1-normal', 'ONCE10');
select pg_temp.details((select id from k where name = 'e1-normal'), 'book.e1@test.local');
select pg_temp.start((select id from k where name = 'e1-normal'), 'e1-normal');
select is((pg_temp.paid('e1-normal')).outcome, 'confirmed', 'a customer uses a code on a trip from the site');
select pg_temp.ask('e1');
insert into k values ('e1-one', pg_temp.answer('b1', 'e1')), ('e1-two', pg_temp.answer('b2', 'e1', pg_temp.group_form(), pg_temp.group_fields()));
insert into k values ('e1-custom', pg_temp.book('e1', (select id from k where name = 'e1-one')));
select throws_ok($$ select pg_temp.promo('e1-custom', 'ONCE10') $$, 'P0001', 'promo_not_eligible', 'and not again on a custom trip');
select pg_temp.cancel('e1-normal', 'agency');
select lives_ok($$ select pg_temp.promo('e1-custom', 'ONCE10') $$, 'an agency cancellation gives the use back');
select results_eq($$ select total_piasters, discount_piasters from public.bookings where id = (select id from k where name = 'e1-custom') $$, $$ values (1620000, 180000) $$, '10 percent off the prices per person');

-- Which codes work on a custom trip, and how far.
select throws_ok($$ select pg_temp.promo('e1-custom', 'ONETRIP') $$, 'P0001', 'promo_not_for_trip', 'a code for chosen trips never works on a private one');
select lives_ok($$ select pg_temp.promo('e1-custom', 'AGENCYONE') $$, 'a code for the offer''s agency does');
select api.checkout_cancel_hold((select id from k where name = 'e1-custom'));
insert into k values ('e1-group', pg_temp.book('e1', (select id from k where name = 'e1-two')));
select throws_ok($$ select pg_temp.promo('e1-group', 'AGENCYONE') $$, 'P0001', 'promo_not_for_trip', 'and not with another agency');
select pg_temp.promo('e1-group', 'CAPPED50');
select results_eq($$ select total_piasters, discount_piasters from public.bookings where id = (select id from k where name = 'e1-group') $$, $$ values (1400000, 100000) $$, 'the largest discount holds for a group price');

-- What was paid is what is asked for, and what goes back.
select pg_temp.promo('e1-group', 'FRESH10');
select pg_temp.details((select id from k where name = 'e1-group'));
select pg_temp.sign_in('a1');
update public.promo_codes set percent = 20 where code = 'FRESH10';
select pg_temp.server();
select throws_ok($$ select pg_temp.start((select id from k where name = 'e1-group'), 'e1-group') $$, 'P0001', 'promo_changed', 'a percent edited meanwhile is shown before paying');
select pg_temp.promo('e1-group', 'ONCE10');
select results_eq($$ select amount_piasters from api.checkout_start_payment((select id from k where name = 'e1-group'), 'fake', 3, 10, 3) $$, $$ values (1350000) $$, 'Pay asks for the discounted group price');
select api.checkout_payment_session((select id from public.payments where booking_id = (select id from k where name = 'e1-group')), 's-e1-group', 'https://pay.example/s-e1-group');
select is((pg_temp.paid('e1-group')).outcome, 'confirmed', 'which confirms');
select api.custom_request_finish((select id from k where name = 'e1-group'));
select results_eq($$ select gross_piasters, commission_piasters from public.settlements where booking_id = (select id from k where name = 'e1-group') $$, $$ values (1500000, 150000) $$, 'the agency is owed the group price less the commission on it');
select pg_temp.cancel('e1-group', 'customer');
select is((select amount_piasters from public.refunds where booking_id = (select id from k where name = 'e1-group')), 1350000, 'a refund returns what was paid');
select pg_temp.sign_in('b2');
select is_empty($$ select 1 from api.agency_departures() where custom_request_id = (select custom_request_id from public.trips where id = (pg_temp.trip((select id from k where name = 'e1-group'))).id) $$, 'a cancelled custom trip leaves the upcoming dates');
select isnt_empty($$ select 1 from api.agency_custom_booked() where status = 'CUSTOMER_CANCELLED' $$, 'and stays in the agency''s booked list');
select pg_temp.server();
insert into k values ('e1-again', pg_temp.hold('e1-again'));
select pg_temp.promo('e1-again', 'ONCE10');
select throws_ok($$ select pg_temp.details((select id from k where name = 'e1-again'), 'book.e1@test.local'), pg_temp.start((select id from k where name = 'e1-again'), 'e1-again') $$, 'P0001', 'promo_not_eligible', 'the customer''s own cancellation keeps the use, on trips from the site too');

-- An offer edited after a payment with a code: refunded, and the use comes back once that payment cannot arrive any more.
select pg_temp.ask('e2');
insert into k values ('e2-one', pg_temp.answer('b1', 'e2'));
insert into k values ('e2-first', pg_temp.book('e2', (select id from k where name = 'e2-one')));
select pg_temp.promo('e2-first', 'ONCE10');
select pg_temp.details((select id from k where name = 'e2-first'));
select pg_temp.start((select id from k where name = 'e2-first'), 'e2-first');
select pg_temp.expire((select id from k where name = 'e2-first'));
select pg_temp.send('b1', (select id from k where name = 'e2-one'), pg_temp.form('{"price": 4500}'), pg_temp.fields('{"price_per_person_piasters": 450000}'));
create function pg_temp.used() returns boolean language sql as $$
  select private.promo_used_by((select id from public.promo_codes where code = 'ONCE10'), private.promo_customer_key('book.e2@test.local'), gen_random_uuid())
$$;
select ok(pg_temp.used(), 'the open payment still holds the code');
select is((pg_temp.paid('e2-first')).outcome, 'refund_needed', 'the money for the old version goes back');
set local session_replication_role = replica;
update public.payments set created_at = now() - interval '36 minutes' where booking_id = (select id from k where name = 'e2-first');
set local session_replication_role = origin;
select ok(not pg_temp.used(), 'and the code is free again');

select * from finish();
rollback;
