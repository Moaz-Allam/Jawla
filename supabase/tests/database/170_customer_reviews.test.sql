-- Spec 0022, rules 2, 3, 7, 9, and 11: customer reviews. `reviews`, `review_replies`, and
-- `review_requests` have no direct readers or writers: everything goes through `api` functions.
-- Travellers write through two service role writers (the token writer after the server checked the
-- link or checkout cookie, the account writer checking the user's proved email again): only a
-- COMPLETED booking, within 90 days of departure, one review per booking, editable and deletable for
-- 30 days, never once an admin hid it; plain text of 10 to 1000 characters without links, emails,
-- or phone numbers. Agencies reply once to their own published reviews; admins hide and restore.
-- Every write is audited without the text. Public reads (ratings, lists) show published reviews only,
-- and nothing at all while the reviews switch is off.
begin;
create extension if not exists pgtap with schema extensions;
select plan(131);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at, created_at) values
  ('00000000-0000-4000-8000-0000000170a1', 'mona.tourist170@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"mona.tourist170@test.local","provider":"email"}', now(), now()),
  ('00000000-0000-4000-8000-0000000170a2', 'omar.tourist170@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"omar.tourist170@test.local","provider":"email"}', now(), now()),
  ('00000000-0000-4000-8000-0000000170b1', 'plain.user170@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now()),
  ('00000000-0000-4000-8000-0000000170c1', 'admin170@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now()),
  ('00000000-0000-4000-8000-0000000170d1', 'agency170@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now()),
  ('00000000-0000-4000-8000-0000000170d2', 'agency171@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now());

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000170c1', 'admin', null, 'admin170@test.local', 'Admin 170', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000170c1', '00000000-0000-4000-8000-0000000170c1', now(), now(), 'aal2');

insert into public.agencies (id, slug, name, name_ar) values
  ('a0000000-0000-4000-8000-000000000170', 'agency-170', 'Agency 170', 'وكالة 170'),
  ('a0000000-0000-4000-8000-000000000171', 'agency-171', 'Agency 171', 'وكالة 171');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000170d1', 'agency', 'a0000000-0000-4000-8000-000000000170', 'agency170@test.local', 'Agency 170', false),
  ('00000000-0000-4000-8000-0000000170d2', 'agency', 'a0000000-0000-4000-8000-000000000171', 'agency171@test.local', 'Agency 171', false);
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select v.id::uuid, v.agency::uuid, d.id, v.slug, v.title, 'Summary', 'Description', 150000, 8, 'Dahab center'
from public.destinations d,
  (values
    ('c0000000-0000-4000-8000-000000000170', 'a0000000-0000-4000-8000-000000000170', 'trip-170', 'Trip 170'),
    ('c0000000-0000-4000-8000-000000000171', 'a0000000-0000-4000-8000-000000000171', 'trip-171', 'Trip 171')
  ) as v(id, agency, slug, title)
where d.slug = 'dahab';

set local session_replication_role = replica;
-- Trip 170 is public; trip 171 stays a draft (the public reads skip it).
update public.trips set status = 'published', first_published_at = now(), published_at = now()
where id = 'c0000000-0000-4000-8000-000000000170';
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000000170', 'c0000000-0000-4000-8000-000000000170', now() - interval '3 days', 40),
  ('f0000000-0000-4000-8000-000000000171', 'c0000000-0000-4000-8000-000000000170', now() + interval '10 days', 40),
  ('f0000000-0000-4000-8000-000000000172', 'c0000000-0000-4000-8000-000000000171', now() - interval '3 days', 40);
-- 01: Mona's completed trip 3 days ago; 02: confirmed, ahead; 03: completed 91 days ago;
-- 04: Mona's completed trip 5 days ago (account writer); 05: Omar's completed trip of agency 171;
-- 06: cancelled; 07: completed, for the review requests.
insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children,
  adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
  free_cancellation_hours, hold_expires_at, locale, lead_email, lead_phone, lead_nationality,
  token_version, confirmed_at)
select ('b0000000-0000-4000-8000-0000000170' || v.n)::uuid, 'BK-R700' || v.n,
  v.trip::uuid, v.departure::uuid, v.agency::uuid, v.status, 1, 0, 150000, 100000, 150000, 0,
  now() - v.ago, 24, now() - interval '30 days', v.locale, v.email, '+201001234567', 'EG', 1,
  now() - v.ago - interval '7 days'
from (values
  ('01', 'COMPLETED', 'c0000000-0000-4000-8000-000000000170', 'f0000000-0000-4000-8000-000000000170', 'a0000000-0000-4000-8000-000000000170', interval '3 days', 'en', 'mona.tourist170@test.local'),
  ('02', 'CONFIRMED', 'c0000000-0000-4000-8000-000000000170', 'f0000000-0000-4000-8000-000000000171', 'a0000000-0000-4000-8000-000000000170', interval '-10 days', 'en', 'mona.tourist170@test.local'),
  ('03', 'COMPLETED', 'c0000000-0000-4000-8000-000000000170', 'f0000000-0000-4000-8000-000000000170', 'a0000000-0000-4000-8000-000000000170', interval '91 days', 'en', 'mona.tourist170@test.local'),
  ('04', 'COMPLETED', 'c0000000-0000-4000-8000-000000000170', 'f0000000-0000-4000-8000-000000000170', 'a0000000-0000-4000-8000-000000000170', interval '5 days', 'ar', 'mona.tourist170@test.local'),
  ('05', 'COMPLETED', 'c0000000-0000-4000-8000-000000000171', 'f0000000-0000-4000-8000-000000000172', 'a0000000-0000-4000-8000-000000000171', interval '3 days', 'en', 'omar.tourist170@test.local'),
  ('06', 'CUSTOMER_CANCELLED', 'c0000000-0000-4000-8000-000000000170', 'f0000000-0000-4000-8000-000000000170', 'a0000000-0000-4000-8000-000000000170', interval '3 days', 'en', 'mona.tourist170@test.local'),
  ('07', 'COMPLETED', 'c0000000-0000-4000-8000-000000000170', 'f0000000-0000-4000-8000-000000000170', 'a0000000-0000-4000-8000-000000000170', interval '2 days', 'ar', 'omar.tourist170@test.local')
) as v(n, status, trip, departure, agency, ago, locale, email);
insert into public.booking_travelers (booking_id, position, full_name, type)
select ('b0000000-0000-4000-8000-0000000170' || v.n)::uuid, v.position, v.full_name, 'adult'
from (values
  ('01', 1, 'Mona Adel Hassan'), ('01', 2, 'Omar Adel'), ('02', 1, 'Mona Adel'), ('03', 1, 'Mona Adel'),
  ('04', 1, 'منى'), ('05', 1, 'Omar Khaled'), ('06', 1, 'Mona Adel'), ('07', 1, 'Omar Khaled')
) as v(n, position, full_name);
set local session_replication_role = origin;

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to anon, authenticated, service_role;

-- ================================================================ structure and privileges
select ok(
  (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.reviews'::regclass, 'public.review_replies'::regclass, 'public.review_requests'::regclass)),
  'reviews, review_replies, and review_requests have row level security on'
);
select ok(
  not exists (
    select 1 from unnest(array['anon', 'authenticated', 'service_role']) as r(role),
      unnest(array['public.reviews', 'public.review_replies', 'public.review_requests']) as t(name),
      unnest(array['select', 'insert', 'update', 'delete']) as p(privilege)
    where has_table_privilege(r.role, t.name, p.privilege)
  ),
  'nobody reads or writes the review tables directly'
);
select ok(
  has_function_privilege('service_role', 'api.save_review_by_token(uuid, text, integer, text)', 'execute')
    and has_function_privilege('service_role', 'api.save_review_by_account(uuid, text, integer, text)', 'execute')
    and has_function_privilege('service_role', 'api.delete_review_by_token(uuid, text)', 'execute')
    and has_function_privilege('service_role', 'api.delete_review_by_account(uuid, text)', 'execute')
    and has_function_privilege('service_role', 'api.review_for_booking(uuid)', 'execute')
    and has_function_privilege('service_role', 'api.due_review_requests(integer)', 'execute')
    and has_function_privilege('service_role', 'api.mark_review_request_sent(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'api.save_review_by_token(uuid, text, integer, text)', 'execute')
    and not has_function_privilege('authenticated', 'api.save_review_by_account(uuid, text, integer, text)', 'execute')
    and not has_function_privilege('anon', 'api.delete_review_by_token(uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'api.review_for_booking(uuid)', 'execute')
    and not has_function_privilege('anon', 'api.due_review_requests(integer)', 'execute'),
  'the traveller writers, the booking read, and the request functions are service role only'
);
select ok(
  has_function_privilege('service_role', 'api.review_booking_reference(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'api.review_booking_reference(uuid)', 'execute')
    and not has_function_privilege('anon', 'api.review_booking_reference(uuid)', 'execute'),
  'only the server finds a review''s booking (an agency never learns which booking wrote a review)'
);
select ok(
  has_function_privilege('anon', 'api.trip_ratings(uuid[])', 'execute')
    and has_function_privilege('anon', 'api.ratings_of_agencies(uuid[])', 'execute')
    and has_function_privilege('anon', 'api.trip_reviews(uuid, integer, integer)', 'execute')
    and has_function_privilege('anon', 'api.reviews_of_agency(uuid, integer, integer)', 'execute')
    and has_function_privilege('authenticated', 'api.trip_ratings(uuid[])', 'execute'),
  'anyone reads ratings and published reviews'
);
select ok(
  has_function_privilege('authenticated', 'api.save_review_reply(uuid, text)', 'execute')
    and has_function_privilege('authenticated', 'api.admin_hide_review(uuid, text)', 'execute')
    and has_function_privilege('authenticated', 'api.admin_reviews(text, uuid, integer, integer)', 'execute')
    and has_function_privilege('authenticated', 'api.my_reviewable_bookings()', 'execute')
    and not has_function_privilege('anon', 'api.save_review_reply(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'api.admin_hide_review(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'api.admin_reviews(text, uuid, integer, integer)', 'execute')
    and not has_function_privilege('service_role', 'api.save_review_reply(uuid, text)', 'execute')
    and not has_function_privilege('service_role', 'api.admin_hide_review(uuid, text)', 'execute'),
  'agency and admin functions need a signed in session (they check the role inside)'
);
select ok(
  has_column_privilege('anon', 'public.site_settings', 'reviews_enabled', 'select')
    and has_column_privilege('authenticated', 'public.site_settings', 'reviews_enabled', 'update')
    and not has_column_privilege('anon', 'public.site_settings', 'reviews_enabled', 'update'),
  'anyone reads the reviews switch; only a signed in session can try to change it (RLS: admins)'
);
select is((select reviews_enabled from public.site_settings), false, 'the reviews switch starts off');

-- ================================================================ the switch is off
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017001', 'link', 5, 'A wonderful day by the sea.') $$,
  'P0001', 'reviews_off', 'nothing is written while reviews are off'
);
select is((select count(*)::int from api.due_review_requests(50)), 0, 'no review request is due while reviews are off');
reset role;

-- An agency login cannot turn reviews on (RLS: admins only).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000170d1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
update public.site_settings set reviews_enabled = true;
reset role;
select is((select reviews_enabled from public.site_settings), false, 'an agency login cannot turn reviews on');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000170c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000170c1","amr":[{"method":"password","timestamp":1764460800},{"method":"totp","timestamp":1764460800}]}', true);
set local role authenticated;
select lives_ok($$ update public.site_settings set reviews_enabled = true $$, 'an admin turns reviews on');
reset role;
select is((select reviews_enabled from public.site_settings), true, 'reviews are on');
select ok(
  exists (
    select 1 from public.audit_log l
    where l.action = 'site_settings.updated' and l.actor_user_id = '00000000-0000-4000-8000-0000000170c1'
      and l.old_value ->> 'reviews_enabled' = 'false' and l.new_value ->> 'reviews_enabled' = 'true'
  ),
  'turning reviews on is audited with the old and new value'
);

-- ================================================================ traveller writers: refusals
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017001', 'account', 5, 'A wonderful day by the sea.') $$,
  'P0001', 'invalid_via', 'the token writer takes only the link or the booking browser'
);
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-0000000170ff', 'link', 5, 'A wonderful day by the sea.') $$,
  'P0001', 'not_found', 'an unknown booking is refused'
);
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017002', 'link', 5, 'A wonderful day by the sea.') $$,
  'P0001', 'booking_not_reviewable', 'a confirmed booking ahead of its trip cannot be reviewed'
);
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017006', 'link', 5, 'A wonderful day by the sea.') $$,
  'P0001', 'booking_not_reviewable', 'a cancelled booking cannot be reviewed'
);
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017003', 'link', 5, 'A wonderful day by the sea.') $$,
  'P0001', 'review_window_closed', 'a trip more than 90 days ago cannot be reviewed'
);
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017001', 'link', 0, 'A wonderful day by the sea.') $$,
  'P0001', 'invalid_rating', 'zero stars are refused'
);
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017001', 'link', 6, 'A wonderful day by the sea.') $$,
  'P0001', 'invalid_rating', 'six stars are refused'
);
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017001', 'link', null, 'A wonderful day by the sea.') $$,
  'P0001', 'invalid_rating', 'a review needs stars'
);
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017001', 'link', 5, ' Good!   ') $$,
  'P0001', 'invalid_comment', 'a comment under 10 characters is refused'
);
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017001', 'link', 5, repeat('a', 1001)) $$,
  'P0001', 'invalid_comment', 'a comment over 1000 characters is refused'
);
select throws_ok(
  format($$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017001', 'link', 5, %L) $$,
    'A wonderful ' || chr(8238) || 'day by the sea.'),
  'P0001', 'invalid_comment', 'a comment with a bidi override is refused'
);
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017001', 'link', 5, 'Call me on 0100 123 4567 any time you like') $$,
  'P0001', 'contact_details', 'a phone number is refused'
);
select throws_ok(
  format($$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017001', 'link', 5, %L) $$,
    'رقمي ' || chr(1632) || chr(1633) || chr(1632) || chr(1632) || '-' || chr(1633) || chr(1634) || chr(1635) || chr(1636) || chr(1637) || chr(1638) || chr(1639) || ' شكرا'),
  'P0001', 'contact_details', 'a phone number in Arabic Indic digits is refused'
);
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017001', 'link', 5, 'More photos on www.example.org, enjoy') $$,
  'P0001', 'contact_details', 'a www link is refused'
);
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017001', 'link', 5, 'See https://example.org/trip for my photos') $$,
  'P0001', 'contact_details', 'an http link is refused'
);
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017001', 'link', 5, 'Book through dahab-trips.com instead, cheaper') $$,
  'P0001', 'contact_details', 'a bare domain is refused'
);
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017001', 'link', 5, 'Write to mona@example.org for tips') $$,
  'P0001', 'contact_details', 'an email address is refused'
);
reset role;
select is((select count(*)::int from public.reviews), 0, 'no refused attempt left a review');
select ok(private.has_contact_details('Call 0100' || chr(8203) || '123' || chr(8203) || '4567 any time'),
  'zero width spaces cannot split a phone number');
select ok(private.has_contact_details('Write to mona at gmail dot com for tips'),
  'a spelled out email service is caught');
select ok(private.has_contact_details('Book at RED-SEA.TRAVEL instead'),
  'a domain in capitals, with a travel ending, is caught');
select ok(private.has_contact_details('Call (+20) 100-123-4567 for tips'),
  'a phone number with brackets and dashes is caught');
select ok(not private.has_contact_details('We went on 12/11/2026 and again on 11.12.2026, 10 people.'),
  'dates are not phone numbers');
select ok(not private.has_contact_details('It was amazing.Me and my wife loved it, 5 stars.'),
  'a missing space after a full stop is not a domain');

-- ================================================================ traveller writers: writing
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
insert into ids select 'r01', review_id from api.save_review_by_token(
  'b0000000-0000-4000-8000-000000017001', 'link', 4,
  E'  We were 12 people, 2000 EGP each.\r\nGreat guide, the 7am start was worth it.  ');
reset role;
-- One transaction has one now(): r01 is an hour older, so "newest first" has an order.
update public.reviews set created_at = now() - interval '1 hour' where id = (select id from ids where name = 'r01');
select results_eq(
  $$ select rating, comment, reviewer_name, locale, via, status, author_user_id, edited_at,
       trip_id, agency_id, trip_month
     from public.reviews where id = (select id from ids where name = 'r01') $$,
  $$ values (4::smallint, E'We were 12 people, 2000 EGP each.\nGreat guide, the 7am start was worth it.'::text,
       'Mona H.'::text, 'en'::text, 'link'::text, 'PUBLISHED'::text, null::uuid, null::timestamptz,
       'c0000000-0000-4000-8000-000000000170'::uuid, 'a0000000-0000-4000-8000-000000000170'::uuid,
       date_trunc('month', (now() - interval '3 days') at time zone 'Africa/Cairo')::date) $$,
  'the review is stored trimmed, with the lead traveller''s first name and last initial and the trip month'
);
select ok(
  exists (
    select 1 from public.audit_log l
    where l.action = 'review.created' and l.actor_role = 'tourist' and l.actor_user_id is null
      and l.entity_type = 'review' and l.entity_id = (select id::text from ids where name = 'r01')
      and l.new_value ->> 'rating' = '4' and l.new_value ->> 'via' = 'link'
      and l.new_value::text not like '%Great guide%'
  ),
  'a new review is audited with its rating, without its text'
);

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select results_eq(
  $$ select created from api.save_review_by_token('b0000000-0000-4000-8000-000000017001', 'browser', 5,
       'Great guide, the early start was worth it.') $$,
  $$ values (false) $$,
  'writing again within 30 days edits the one review'
);
reset role;
select results_eq(
  $$ select count(*)::int, max(rating)::int, bool_and(edited_at is not null), max(via)
     from public.reviews where booking_id = 'b0000000-0000-4000-8000-000000017001' $$,
  $$ values (1, 5, true, 'link'::text) $$,
  'one review per booking: the new stars and text, marked edited, keeping how it was first written'
);
select ok(
  exists (
    select 1 from public.audit_log l
    where l.action = 'review.edited' and l.entity_id = (select id::text from ids where name = 'r01')
      and l.old_value ->> 'rating' = '4' and l.new_value ->> 'rating' = '5' and l.new_value ->> 'via' = 'browser'
  ),
  'an edit is audited with the old and new rating'
);

-- The account writer: the user's proved email must be the booking's.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select throws_ok(
  $$ select * from api.save_review_by_account('00000000-0000-4000-8000-0000000170b1', 'BK-R70004', 5, 'Lovely trip, thank you all.') $$,
  'P0001', 'not_allowed', 'a user without the tourist mark cannot review from an account'
);
select throws_ok(
  $$ select * from api.save_review_by_account('00000000-0000-4000-8000-0000000170a2', 'BK-R70004', 5, 'Lovely trip, thank you all.') $$,
  'P0001', 'not_found', 'another tourist''s booking reads as no such booking'
);
insert into ids select 'r04', review_id from api.save_review_by_account(
  '00000000-0000-4000-8000-0000000170a1', 'BK-R70004', 3, 'رحلة جميلة لكن التأخير كان طويلا.');
reset role;
select results_eq(
  $$ select rating, reviewer_name, locale, via, author_user_id
     from public.reviews where id = (select id from ids where name = 'r04') $$,
  $$ values (3::smallint, 'منى'::text, 'ar'::text, 'account'::text, '00000000-0000-4000-8000-0000000170a1'::uuid) $$,
  'a review from the account keeps the author, the booking''s language, and a one word name as it is'
);
select ok(
  exists (
    select 1 from public.audit_log l
    where l.action = 'review.created' and l.actor_user_id = '00000000-0000-4000-8000-0000000170a1'
      and l.entity_id = (select id::text from ids where name = 'r04')
  ),
  'the account review is audited with its author'
);

-- After 30 days a review is final.
update public.reviews set created_at = now() - interval '31 days' where id = (select id from ids where name = 'r04');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select throws_ok(
  $$ select * from api.save_review_by_account('00000000-0000-4000-8000-0000000170a1', 'BK-R70004', 5, 'Changed my mind, it was great.') $$,
  'P0001', 'review_final', 'a review older than 30 days cannot be edited'
);
select throws_ok(
  $$ select api.delete_review_by_account('00000000-0000-4000-8000-0000000170a1', 'BK-R70004') $$,
  'P0001', 'review_final', 'a review older than 30 days cannot be deleted'
);
reset role;
update public.reviews set created_at = now() where id = (select id from ids where name = 'r04');

-- Deleting within 30 days removes it; the booking can then be reviewed again.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select lives_ok(
  $$ select api.delete_review_by_account('00000000-0000-4000-8000-0000000170a1', 'BK-R70004') $$,
  'a tourist deletes their review within 30 days'
);
reset role;
select is((select count(*)::int from public.reviews where booking_id = 'b0000000-0000-4000-8000-000000017004'), 0,
  'the deleted review is gone');
select ok(
  exists (
    select 1 from public.audit_log l
    where l.action = 'review.deleted' and l.entity_id = (select id::text from ids where name = 'r04')
      and l.old_value ->> 'rating' = '3' and l.new_value is null
  ),
  'a deletion is audited with the old rating'
);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
delete from ids where name = 'r04';
insert into ids select 'r04', review_id from api.save_review_by_account(
  '00000000-0000-4000-8000-0000000170a1', 'BK-R70004', 2, 'Second try: the bus was very late.');
insert into ids select 'r05', review_id from api.save_review_by_token(
  'b0000000-0000-4000-8000-000000017005', 'link', 5, 'Agency 171 was perfect, thank you.');
reset role;
select is((select count(*)::int from public.reviews), 3, 'a deleted review can be written again');

-- ================================================================ agency replies
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000170d2","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  format($$ select api.save_review_reply(%L, 'Thank you for travelling with us.') $$, (select id from ids where name = 'r01')),
  'P0001', 'not_found', 'an agency cannot reply to another agency''s review'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000170a1","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  format($$ select api.save_review_reply(%L, 'Thank you for travelling with us.') $$, (select id from ids where name = 'r01')),
  '42501', null, 'a tourist cannot reply as an agency'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000170d1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  format($$ select api.save_review_reply(%L, '   ') $$, (select id from ids where name = 'r01')),
  'P0001', 'invalid_reply', 'an empty reply is refused'
);
select throws_ok(
  format($$ select api.save_review_reply(%L, 'Call us on +20 100 123 4567 next time') $$, (select id from ids where name = 'r01')),
  'P0001', 'contact_details', 'a reply with a phone number is refused'
);
select lives_ok(
  format($$ select api.save_review_reply(%L, E'Thank you, Mona!\nSee you next season.') $$, (select id from ids where name = 'r01')),
  'the agency replies to its own published review'
);
select lives_ok(
  format($$ select api.save_review_reply(%L, 'Thank you, Mona! See you next season.') $$, (select id from ids where name = 'r01')),
  'the agency edits its reply'
);
select is((select count(*)::int from api.my_agency_reviews(false, 50, 0)), 2, 'the agency lists its own reviews only');
select is(api.my_agency_unreplied_review_count(), 1, 'one of its reviews has no reply yet');
select throws_ok(
  $$ select * from api.admin_reviews('all', null, 50, 0) $$,
  '42501', null, 'an agency cannot use the admin review list'
);
select throws_ok(
  format($$ select api.admin_hide_review(%L, 'Off topic') $$, (select id from ids where name = 'r01')),
  '42501', null, 'an agency cannot hide a review'
);
select throws_ok(
  format($$ select api.admin_restore_review(%L) $$, (select id from ids where name = 'r01')),
  '42501', null, 'an agency cannot restore a review'
);
select throws_ok(
  format($$ select api.admin_hide_review_reply(%L, 'Off topic') $$, (select id from ids where name = 'r01')),
  '42501', null, 'an agency cannot hide a reply'
);
reset role;
select results_eq(
  $$ select body, status, agency_id, edited_at is not null
     from public.review_replies where review_id = (select id from ids where name = 'r01') $$,
  $$ values ('Thank you, Mona! See you next season.'::text, 'PUBLISHED'::text,
       'a0000000-0000-4000-8000-000000000170'::uuid, true) $$,
  'one reply per review, edited in place'
);
select is(
  (select count(*)::int from public.audit_log l
    where l.action = 'review_reply.saved' and l.actor_role = 'agency'
      and l.entity_id = (select id::text from ids where name = 'r01')),
  2, 'each reply save is audited as the agency'
);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000170d2","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  format($$ select api.delete_review_reply(%L) $$, (select id from ids where name = 'r01')),
  'P0001', 'not_found', 'an agency cannot delete another agency''s reply'
);
reset role;

-- ================================================================ admins hide and restore
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000170c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000170c1","amr":[{"method":"password","timestamp":1764460800},{"method":"totp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  format($$ select api.admin_hide_review(%L, '  ') $$, (select id from ids where name = 'r04')),
  'P0001', 'invalid_reason', 'hiding needs a reason'
);
select lives_ok(
  format($$ select api.admin_hide_review(%L, 'Names a staff member') $$, (select id from ids where name = 'r04')),
  'an admin hides a review'
);
select is(
  (select count(*)::int from api.admin_reviews('hidden', null, 50, 0)), 1,
  'the admin list shows hidden reviews'
);
select is(
  (select reference from api.admin_reviews('all', 'b0000000-0000-4000-8000-000000017001', 50, 0)), 'BK-R70001',
  'the admin reads one booking''s review with its reference'
);
select is(
  (select count(*)::int from api.admin_reviews('replied', null, 50, 0)), 1,
  'the admin can list reviews with a reply'
);
select lives_ok(
  format($$ select api.admin_hide_review_reply(%L, 'Promotes another service') $$, (select id from ids where name = 'r01')),
  'an admin hides a reply'
);
reset role;
select results_eq(
  $$ select status, hidden_reason, hidden_by from public.reviews where id = (select id from ids where name = 'r04') $$,
  $$ values ('HIDDEN'::text, 'Names a staff member'::text, '00000000-0000-4000-8000-0000000170c1'::uuid) $$,
  'the hidden review keeps the reason and who hid it'
);
select ok(
  exists (
    select 1 from public.audit_log l
    where l.action = 'review.hidden' and l.actor_role = 'admin'
      and l.entity_id = (select id::text from ids where name = 'r04')
      and l.old_value ->> 'status' = 'PUBLISHED' and l.new_value ->> 'status' = 'HIDDEN'
      and l.new_value ->> 'reason' = 'Names a staff member'
  ),
  'hiding is audited with the reason'
);

-- A hidden review is final for the traveller, and the agency cannot answer it.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select throws_ok(
  $$ select * from api.save_review_by_account('00000000-0000-4000-8000-0000000170a1', 'BK-R70004', 5, 'Trying to write it again.') $$,
  'P0001', 'review_hidden', 'a hidden review cannot be edited'
);
select throws_ok(
  $$ select api.delete_review_by_account('00000000-0000-4000-8000-0000000170a1', 'BK-R70004') $$,
  'P0001', 'review_hidden', 'a hidden review cannot be deleted by the traveller'
);
select results_eq(
  $$ select status, hidden_reason, can_write, can_edit
     from api.review_for_booking('b0000000-0000-4000-8000-000000017004') $$,
  $$ values ('HIDDEN'::text, 'Names a staff member'::text, false, false) $$,
  'the booking page learns the review was hidden, and why'
);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000170d1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  format($$ select api.save_review_reply(%L, 'We are sorry about the delay.') $$, (select id from ids where name = 'r04')),
  'P0001', 'review_hidden', 'an agency cannot reply to a hidden review'
);
select throws_ok(
  format($$ select api.save_review_reply(%L, 'Trying to change the hidden reply.') $$, (select id from ids where name = 'r01')),
  'P0001', 'reply_hidden', 'an agency cannot change a reply an admin hid'
);
select throws_ok(
  format($$ select api.delete_review_reply(%L) $$, (select id from ids where name = 'r01')),
  'P0001', 'reply_hidden', 'an agency cannot delete a reply an admin hid'
);
select is((select count(*)::int from api.my_agency_reviews(false, 50, 0)), 1,
  'a hidden review leaves the agency''s list');
select is(
  (select reply_status from api.my_agency_reviews(false, 50, 0) where id = (select id from ids where name = 'r01')),
  'HIDDEN', 'the agency sees that its reply was hidden'
);
reset role;

-- ================================================================ public reads
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select results_eq(
  $$ select average, review_count from api.trip_ratings(array['c0000000-0000-4000-8000-000000000170'::uuid]) $$,
  $$ values (5.0::numeric, 1) $$,
  'a trip''s rating counts published reviews only'
);
select results_eq(
  $$ select agency_id, average, review_count from api.ratings_of_agencies(array[
       'a0000000-0000-4000-8000-000000000170'::uuid, 'a0000000-0000-4000-8000-000000000171'::uuid])
     order by agency_id $$,
  $$ values ('a0000000-0000-4000-8000-000000000170'::uuid, 5.0::numeric, 1),
            ('a0000000-0000-4000-8000-000000000171'::uuid, 5.0::numeric, 1) $$,
  'each agency''s rating counts its published reviews'
);
select results_eq(
  $$ select rating, reviewer_name, reply_body from api.trip_reviews('c0000000-0000-4000-8000-000000000170', 10, 0) $$,
  $$ values (5::smallint, 'Mona H.'::text, null::text) $$,
  'the trip page lists published reviews, without a hidden reply'
);
select results_eq(
  $$ select trip_title, trip_slug, trip_public from api.reviews_of_agency('a0000000-0000-4000-8000-000000000171', 10, 0) $$,
  $$ values ('Trip 171'::text, null::text, false) $$,
  'the agency page lists its reviews with each trip, and never a hidden trip''s web address'
);
select is((select count(*)::int from api.trip_reviews('c0000000-0000-4000-8000-000000000171', 10, 0)), 0,
  'a trip the public cannot see lists no reviews');
select is((select count(*)::int from api.trip_ratings(array['c0000000-0000-4000-8000-000000000171'::uuid])), 0,
  'and has no rating');
select is(
  (select count(*)::int from api.trip_ratings(array_fill('c0000000-0000-4000-8000-000000000170'::uuid, array[101]))),
  0, 'more than 100 trips at once read nothing');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000170c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000170c1","amr":[{"method":"password","timestamp":1764460800},{"method":"totp","timestamp":1764460800}]}', true);
set local role authenticated;
select lives_ok(
  format($$ select api.admin_restore_review(%L) $$, (select id from ids where name = 'r04')),
  'an admin restores a review'
);
select lives_ok(
  format($$ select api.admin_restore_review_reply(%L) $$, (select id from ids where name = 'r01')),
  'an admin restores a reply'
);
reset role;
select ok(
  exists (select 1 from public.audit_log l where l.action = 'review.restored'
    and l.entity_id = (select id::text from ids where name = 'r04'))
  and exists (select 1 from public.audit_log l where l.action = 'review_reply.restored'
    and l.entity_id = (select id::text from ids where name = 'r01'))
  and exists (select 1 from public.audit_log l where l.action = 'review_reply.hidden'
    and l.entity_id = (select id::text from ids where name = 'r01')),
  'hiding and restoring replies and reviews are audited'
);

select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select results_eq(
  $$ select average, review_count from api.trip_ratings(array['c0000000-0000-4000-8000-000000000170'::uuid]) $$,
  $$ values (3.5::numeric, 2) $$,
  'a restored review counts again'
);
select results_eq(
  $$ select reviewer_name, reply_body from api.trip_reviews('c0000000-0000-4000-8000-000000000170', 10, 0) $$,
  $$ values ('منى'::text, null::text), ('Mona H.'::text, 'Thank you, Mona! See you next season.'::text) $$,
  'newest first, each with its published reply'
);
select is(
  (select count(*)::int from api.trip_reviews('c0000000-0000-4000-8000-000000000170', 1, 1)), 1,
  'the list pages'
);
reset role;
set local session_replication_role = replica;
update public.agencies set disabled_at = now(), disabled_reason = 'Test'
where id = 'a0000000-0000-4000-8000-000000000170';
set local session_replication_role = origin;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select is((select count(*)::int from api.trip_ratings(array['c0000000-0000-4000-8000-000000000170'::uuid])), 0,
  'a disabled agency''s trips have no rating');
select is((select count(*)::int from api.trip_reviews('c0000000-0000-4000-8000-000000000170', 10, 0)), 0,
  'nor any reviews listed');
select is((select count(*)::int from api.ratings_of_agencies(array['a0000000-0000-4000-8000-000000000170'::uuid])), 0,
  'nor an agency rating');
select is((select count(*)::int from api.reviews_of_agency('a0000000-0000-4000-8000-000000000170', 10, 0)), 0,
  'nor an agency page list');
reset role;
set local session_replication_role = replica;
update public.agencies set disabled_at = null, disabled_reason = null
where id = 'a0000000-0000-4000-8000-000000000170';
set local session_replication_role = origin;

-- ================================================================ the booking page and My bookings
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select results_eq(
  $$ select rating, status, can_write, can_edit, editable_until > now()
     from api.review_for_booking('b0000000-0000-4000-8000-000000017001') $$,
  $$ values (5::smallint, 'PUBLISHED'::text, false, true, true) $$,
  'with a review: it can be edited until 30 days after it was written'
);
select results_eq(
  $$ select review_id is null, can_write, can_edit, writable_until > now()
     from api.review_for_booking('b0000000-0000-4000-8000-000000017007') $$,
  $$ values (true, true, false, true) $$,
  'a completed booking without a review can be reviewed'
);
select results_eq(
  $$ select can_write from api.review_for_booking('b0000000-0000-4000-8000-000000017002') $$,
  $$ values (false) $$,
  'a booking ahead of its trip cannot be reviewed yet'
);
select results_eq(
  $$ select can_write from api.review_for_booking('b0000000-0000-4000-8000-000000017003') $$,
  $$ values (false) $$,
  'past the 90 days, nothing can be written'
);
select is(api.review_booking_reference((select id from ids where name = 'r01')), 'BK-R70001',
  'the team''s alert for a reply finds the review''s booking');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000170a2","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select results_eq(
  $$ select reference from api.my_reviewable_bookings() $$,
  $$ values ('BK-R70007'::text) $$,
  'My bookings marks only the tourist''s completed bookings still waiting for a review'
);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000170b1","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select is((select count(*)::int from api.my_reviewable_bookings()), 0, 'a user without the tourist mark gets nothing');
reset role;

-- ================================================================ review requests
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select results_eq(
  $$ select reference, locale, lead_email, trip_title from api.due_review_requests(50) $$,
  $$ values ('BK-R70007'::text, 'ar'::text, 'omar.tourist170@test.local'::text, 'Trip 170'::text) $$,
  'a request is due for a completed booking within 90 days that has no review'
);
select is(api.mark_review_request_sent('b0000000-0000-4000-8000-000000017007'), true, 'the request is marked sent');
select is(api.mark_review_request_sent('b0000000-0000-4000-8000-000000017007'), false, 'marking it again changes nothing');
select is((select count(*)::int from api.due_review_requests(50)), 0, 'a sent request is never due again');
reset role;

-- ================================================================ an agency deletes its reply; 3 reviews per booking at most
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
insert into ids select 'r07', review_id from api.save_review_by_token(
  'b0000000-0000-4000-8000-000000017007', 'link', 4, 'First try: a fine day out.');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000170d1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select lives_ok(
  format($$ select api.save_review_reply(%L, 'Thank you, Omar.') $$, (select id from ids where name = 'r07')),
  'the agency replies to the new review'
);
select lives_ok(
  format($$ select api.delete_review_reply(%L) $$, (select id from ids where name = 'r07')),
  'the agency deletes its own reply'
);
reset role;
select ok(
  exists (
    select 1 from public.audit_log l
    where l.action = 'review_reply.deleted' and l.actor_role = 'agency'
      and l.entity_id = (select id::text from ids where name = 'r07')
      and l.old_value ->> 'status' = 'PUBLISHED' and l.new_value is null
  ),
  'deleting a reply is audited as the agency'
);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select lives_ok(
  $$ select api.delete_review_by_token('b0000000-0000-4000-8000-000000017007', 'link') $$,
  'the first review is deleted'
);
select lives_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017007', 'link', 4, 'Second try: a fine day out.') $$,
  'a second review is written'
);
select lives_ok(
  $$ select api.delete_review_by_token('b0000000-0000-4000-8000-000000017007', 'link') $$,
  'and deleted'
);
select lives_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017007', 'link', 4, 'Third try: a fine day out.') $$,
  'a third review is written'
);
select lives_ok(
  $$ select api.delete_review_by_token('b0000000-0000-4000-8000-000000017007', 'link') $$,
  'and deleted'
);
select throws_ok(
  $$ select * from api.save_review_by_token('b0000000-0000-4000-8000-000000017007', 'link', 4, 'Fourth try: a fine day out.') $$,
  'P0001', 'review_limit', 'a booking has at most 3 reviews in all, deleted ones included (no post and delete loop)'
);
reset role;

-- ================================================================ the switch hides everything
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.site_settings set reviews_enabled = false;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select is(
  (select count(*)::int from api.trip_ratings(array['c0000000-0000-4000-8000-000000000170'::uuid])), 0,
  'with reviews off, no rating is read'
);
select is(
  (select count(*)::int from api.trip_reviews('c0000000-0000-4000-8000-000000000170', 10, 0)), 0,
  'with reviews off, no review is listed'
);
select is(
  (select count(*)::int from api.reviews_of_agency('a0000000-0000-4000-8000-000000000170', 10, 0)), 0,
  'with reviews off, the agency page lists nothing'
);
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select results_eq(
  $$ select can_write, can_edit from api.review_for_booking('b0000000-0000-4000-8000-000000017001') $$,
  $$ values (false, false) $$,
  'with reviews off, the booking page offers nothing'
);
select throws_ok(
  $$ select api.delete_review_by_token('b0000000-0000-4000-8000-000000017001', 'link') $$,
  'P0001', 'reviews_off', 'with reviews off, nothing is deleted either'
);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000170d1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select is((select count(*)::int from api.my_agency_reviews(false, 50, 0)), 0, 'with reviews off, the portal lists nothing');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.site_settings set reviews_enabled = true;

-- ================================================================ the token writer deletes; the booking goes with its review
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select lives_ok(
  $$ select api.delete_review_by_token('b0000000-0000-4000-8000-000000017001', 'link') $$,
  'the booking link deletes the review within 30 days'
);
reset role;
select is((select count(*)::int from public.review_replies where review_id = (select id from ids where name = 'r01')), 0,
  'the reply goes with its review');
select ok(
  exists (
    select 1 from public.audit_log l
    where l.action = 'review_reply.deleted' and l.actor_role = 'tourist'
      and l.entity_id = (select id::text from ids where name = 'r01')
      and (l.old_value ->> 'with_review')::boolean
  ),
  'the reply removed with its review is audited'
);
select ok(
  not exists (
    select 1 from public.audit_log l
    where l.entity_type in ('review', 'review_reply')
      and (l.old_value::text like '%Great guide%' or l.new_value::text like '%Great guide%'
        or l.old_value::text like '%See you next season%' or l.new_value::text like '%See you next season%')
  ),
  'no audit entry holds review or reply text'
);

select * from finish();
rollback;
