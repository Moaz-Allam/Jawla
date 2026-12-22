-- Spec 0019 AC-9 and AC-12, rules 3, 7, and 9: saved checkout details and tourist cancellation
-- requests. `tourist_details` is reached only through api.my_details() and api.save_my_details(),
-- for a tourist `private.tourist_email()` accepts; the database checks the checkout rules again and
-- the row goes with the account. `cancellation_requests` has no direct writers: both request
-- writers are service role only (the token writer after the server checked the link or checkout
-- cookie, the account writer checking the user's proved email again), both refuse every state but a
-- confirmed booking before departure, a second open request, a fourth request, and hidden characters,
-- and each request and decline is audited in the same transaction. Admins read and decline; agencies
-- and tourists read nothing; a booking cancelled any way or completed closes its open request; and an
-- admin's customer cancel counts from the open request's arrival (Terms 16.5).
begin;
create extension if not exists pgtap with schema extensions;
select plan(73);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at, created_at) values
  ('00000000-0000-4000-8000-0000000150a1', 'mona.tourist150@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"mona.tourist150@test.local","provider":"email"}', now(), now()),
  ('00000000-0000-4000-8000-0000000150a2', 'omar.tourist150@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"omar.tourist150@test.local","provider":"email"}', now(), now()),
  ('00000000-0000-4000-8000-0000000150b1', 'plain.user150@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now()),
  ('00000000-0000-4000-8000-0000000150c1', 'admin150@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now()),
  ('00000000-0000-4000-8000-0000000150d1', 'agency150@test.local', 'authenticated', 'authenticated', '{"provider":"email"}', now(), now());

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000150c1', 'admin', null, 'admin150@test.local', 'Admin 150', false);
-- Spec 0011: an admin session that passed the authenticator.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000150c1', '00000000-0000-4000-8000-0000000150c1', now(), now(), 'aal2');

insert into public.agencies (id, slug, name, name_ar) values
  ('a0000000-0000-4000-8000-000000000150', 'agency-150', 'Agency 150', 'وكالة 150');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000150d1', 'agency', 'a0000000-0000-4000-8000-000000000150', 'agency150@test.local', 'Agency 150', false);
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select 'c0000000-0000-4000-8000-000000000150', 'a0000000-0000-4000-8000-000000000150', d.id,
  'trip-150', 'Trip 150', 'Summary', 'Description', 150000, 8, 'Dahab center'
from public.destinations d where d.slug = 'dahab';

set local session_replication_role = replica;
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000000150', 'c0000000-0000-4000-8000-000000000150', now() + interval '10 days', 40),
  ('f0000000-0000-4000-8000-000000000151', 'c0000000-0000-4000-8000-000000000150', now() - interval '2 hours', 40);
-- k1 to k4, k6: Mona's confirmed bookings ahead; k5: departed; k7: still a hold; k8: Omar's.
insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children,
  adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
  free_cancellation_hours, hold_expires_at, locale, lead_email, lead_phone, lead_nationality)
select ('b0000000-0000-4000-8000-0000000150' || v.n)::uuid, 'BK-K500' || v.n,
  'c0000000-0000-4000-8000-000000000150',
  case when v.n = '05' then 'f0000000-0000-4000-8000-000000000151' else 'f0000000-0000-4000-8000-000000000150' end::uuid,
  'a0000000-0000-4000-8000-000000000150', v.status, 1, 0, 150000, 100000, 150000, 0,
  case when v.n = '05' then now() - interval '2 hours' else now() + interval '10 days' end,
  24, now() + case when v.status = 'CHECKOUT_HOLD' then interval '10 minutes' else interval '-1 day' end, 'en',
  v.email, '+201001234567', 'EG'
from (values
  ('01', 'CONFIRMED', 'mona.tourist150@test.local'),
  ('02', 'CONFIRMED', 'mona.tourist150@test.local'),
  ('03', 'CONFIRMED', 'mona.tourist150@test.local'),
  ('04', 'CONFIRMED', 'mona.tourist150@test.local'),
  ('05', 'CONFIRMED', 'mona.tourist150@test.local'),
  ('06', 'CONFIRMED', 'mona.tourist150@test.local'),
  ('07', 'CHECKOUT_HOLD', 'mona.tourist150@test.local'),
  ('08', 'CONFIRMED', 'omar.tourist150@test.local')
) as v(n, status, email);
set local session_replication_role = origin;

-- ================================================================ saved details (AC-9)
select ok(
  has_function_privilege('authenticated', 'api.my_details()', 'execute')
    and has_function_privilege('authenticated', 'api.save_my_details(text, text, text)', 'execute')
    and not has_function_privilege('anon', 'api.save_my_details(text, text, text)', 'execute')
    and not has_function_privilege('anon', 'api.my_details()', 'execute')
    and not has_function_privilege('service_role', 'api.save_my_details(text, text, text)', 'execute'),
  'only signed in users may call my_details and save_my_details'
);
select ok(
  not has_table_privilege('anon', 'public.tourist_details', 'select')
    and not has_table_privilege('authenticated', 'public.tourist_details', 'select')
    and not has_table_privilege('authenticated', 'public.tourist_details', 'insert')
    and not has_table_privilege('authenticated', 'public.tourist_details', 'update')
    and not has_table_privilege('service_role', 'public.tourist_details', 'select'),
  'nobody reads or writes tourist_details directly'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.tourist_details'::regclass),
  'tourist_details has row level security on'
);

select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select api.save_my_details('Mona Adel', '+201001234567', 'EG') $$, '42501', null,
  'anonymous callers cannot save details');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000150b1","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok($$ select api.save_my_details('Plain User', '+201001234567', 'EG') $$, 'P0001', 'not_allowed',
  'a user without the tourist mark cannot save details');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000150c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000150c1","amr":[{"method":"password","timestamp":1764460800},{"method":"totp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok($$ select api.save_my_details('Admin', '+201001234567', 'EG') $$, 'P0001', 'not_allowed',
  'an admin cannot save tourist details');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000150a1","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok($$ select api.save_my_details('Mona Adel', '01001234567', 'EG') $$, 'P0001', 'invalid_phone',
  'a phone without + and the country code is refused');
select throws_ok($$ select api.save_my_details(E'Mona\u0007Adel', '+201001234567', 'EG') $$, 'P0001', 'invalid_name',
  'a name with a control character is refused');
select throws_ok($$ select api.save_my_details('   ', '+201001234567', 'EG') $$, 'P0001', 'invalid_name',
  'an empty name is refused');
select throws_ok($$ select api.save_my_details('Mona Adel', '+201001234567', 'Egypt') $$, 'P0001', 'invalid_nationality',
  'a nationality that is not a 2 letter code is refused');
select lives_ok($$ select api.save_my_details('  Mona Adel ', '+20 100 123 4567', 'eg') $$,
  'a tourist saves their details');
select results_eq(
  $$ select full_name, phone, nationality from api.my_details() $$,
  $$ values ('Mona Adel'::text, '+201001234567'::text, 'EG'::text) $$,
  'saved details come back trimmed, without spaces in the phone, and the code in capitals'
);
select lives_ok($$ select api.save_my_details('Mona Adel', '+447700900123', 'GB') $$,
  'saving again replaces the details');
select results_eq(
  $$ select phone, nationality from api.my_details() $$,
  $$ values ('+447700900123'::text, 'GB'::text) $$,
  'the newest details are kept'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000150a2","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select is((select count(*)::int from api.my_details()), 0, 'another tourist never sees those details');
reset role;

select is((select count(*)::int from public.tourist_details), 1, 'one row per tourist');

-- ================================================================ cancellation requests: privileges (AC-12)
select ok(
  not has_table_privilege('anon', 'public.cancellation_requests', 'select')
    and has_table_privilege('authenticated', 'public.cancellation_requests', 'select')
    and not has_table_privilege('authenticated', 'public.cancellation_requests', 'insert')
    and not has_table_privilege('authenticated', 'public.cancellation_requests', 'update')
    and not has_table_privilege('authenticated', 'public.cancellation_requests', 'delete')
    and has_table_privilege('service_role', 'public.cancellation_requests', 'select')
    and not has_table_privilege('service_role', 'public.cancellation_requests', 'insert')
    and not has_table_privilege('service_role', 'public.cancellation_requests', 'update'),
  'nobody writes cancellation_requests directly; signed in users and the secret key may only read'
);
select ok(
  has_function_privilege('service_role', 'api.request_cancellation_by_token(uuid, text, text)', 'execute')
    and not has_function_privilege('authenticated', 'api.request_cancellation_by_token(uuid, text, text)', 'execute')
    and not has_function_privilege('anon', 'api.request_cancellation_by_token(uuid, text, text)', 'execute')
    and has_function_privilege('service_role', 'api.request_cancellation_by_account(uuid, text, text)', 'execute')
    and not has_function_privilege('authenticated', 'api.request_cancellation_by_account(uuid, text, text)', 'execute')
    and not has_function_privilege('anon', 'api.request_cancellation_by_account(uuid, text, text)', 'execute'),
  'only the secret key may call the request writers, so every request passes the server that alerts the team'
);
select ok(
  has_function_privilege('authenticated', 'api.admin_decline_cancellation_request(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'api.admin_decline_cancellation_request(uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'private.create_cancellation_request(uuid, text, text, uuid)', 'execute')
    and not has_function_privilege('service_role', 'private.create_cancellation_request(uuid, text, text, uuid)', 'execute')
    and not has_function_privilege('authenticated', 'private.tourist_email_of(uuid)', 'execute')
    and not has_function_privilege('service_role', 'private.tourist_email_of(uuid)', 'execute'),
  'the decline needs a session; the inner writer and the email lookup are reachable by nobody'
);
select ok(
  (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
   from pg_proc p where p.oid in (
     'api.request_cancellation_by_token(uuid, text, text)'::regprocedure,
     'api.request_cancellation_by_account(uuid, text, text)'::regprocedure,
     'api.admin_decline_cancellation_request(uuid, text)'::regprocedure,
     'private.create_cancellation_request(uuid, text, text, uuid)'::regprocedure,
     'private.tourist_email_of(uuid)'::regprocedure,
     'api.my_details()'::regprocedure,
     'api.save_my_details(text, text, text)'::regprocedure)),
  'every new function is a definer function with an empty search path'
);

-- ---------------------------------------------------------------- the token writer
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select throws_ok($$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015001', 'link', '  ') $$,
  'P0001', 'invalid_reason', 'an empty reason is refused');
select throws_ok($$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015001', 'link', 'Duplicate_Payment') $$,
  'P0001', 'invalid_reason', 'a system code is not a reason');
select throws_ok($$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015001', 'link', repeat('x', 501)) $$,
  'P0001', 'invalid_reason', 'a reason over 500 characters is refused');
select throws_ok($$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-0000000150ff', 'link', 'Plans changed') $$,
  'P0001', 'not_found', 'an unknown booking is refused');
select throws_ok($$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015005', 'link', 'Plans changed') $$,
  'P0001', 'booking_not_cancellable', 'a booking whose departure passed is refused');
select throws_ok($$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015007', 'link', 'Plans changed') $$,
  'P0001', 'booking_not_cancellable', 'a hold that was never confirmed is refused');
select lives_ok($$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015001', 'link', '  My plans changed  ') $$,
  'a confirmed booking ahead of departure takes a request through the link');
select throws_ok($$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015001', 'link', 'Again') $$,
  'P0001', 'request_pending', 'a second open request for the same booking is refused');
reset role;

select results_eq(
  $$ select reason, via, requester_user_id, status from public.cancellation_requests
     where booking_id = 'b0000000-0000-4000-8000-000000015001' $$,
  $$ values ('My plans changed'::text, 'link'::text, null::uuid, 'PENDING'::text) $$,
  'the request is stored trimmed, from the link, with no account, open'
);
select results_eq(
  $$ select actor_user_id, actor_role, new_value ->> 'via', new_value ? 'reason' from public.audit_log
     where action = 'booking.cancellation_requested' and entity_id = 'b0000000-0000-4000-8000-000000015001' $$,
  $$ values (null::uuid, 'tourist'::text, 'link'::text, false) $$,
  'the request is audited as the tourist, without the reason text'
);

-- ---------------------------------------------------------------- the account writer
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select throws_ok($$ select * from api.request_cancellation_by_account('00000000-0000-4000-8000-0000000150b1', 'BK-K50002', 'Plans changed') $$,
  'P0001', 'not_allowed', 'a user without the tourist mark cannot ask from an account');
select throws_ok($$ select * from api.request_cancellation_by_account('00000000-0000-4000-8000-0000000150c1', 'BK-K50002', 'Plans changed') $$,
  'P0001', 'not_allowed', 'an admin is not a tourist account');
select throws_ok($$ select * from api.request_cancellation_by_account(null, 'BK-K50002', 'Plans changed') $$,
  'P0001', 'not_allowed', 'no user, no account request');
select throws_ok($$ select * from api.request_cancellation_by_account('00000000-0000-4000-8000-0000000150a1', 'BK-K50008', 'Plans changed') $$,
  'P0001', 'not_found', 'another email''s booking reads as no such booking');
select throws_ok($$ select * from api.request_cancellation_by_account('00000000-0000-4000-8000-0000000150a1', 'BK-K50007', 'Plans changed') $$,
  'P0001', 'not_found', 'a hold is not one of the account''s bookings');
select lives_ok($$ select * from api.request_cancellation_by_account('00000000-0000-4000-8000-0000000150a1', 'BK-K50002', 'Feeling unwell') $$,
  'a tourist asks to cancel their own booking from the account');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000150a1","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select is((select count(*)::int from public.cancellation_requests), 0,
  'a tourist reads no requests directly, not even their own');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000150d1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select is((select count(*)::int from public.cancellation_requests), 0,
  'an agency reads no requests, not even on its own bookings');
reset role;

select results_eq(
  $$ select via, requester_user_id, status from public.cancellation_requests
     where booking_id = 'b0000000-0000-4000-8000-000000015002' $$,
  $$ values ('account'::text, '00000000-0000-4000-8000-0000000150a1'::uuid, 'PENDING'::text) $$,
  'the account request names the tourist'
);
select is(
  (select actor_user_id from public.audit_log
   where action = 'booking.cancellation_requested' and entity_id = 'b0000000-0000-4000-8000-000000015002'),
  '00000000-0000-4000-8000-0000000150a1'::uuid,
  'the account request is audited with the tourist''s user id'
);

-- ---------------------------------------------------------------- admins read and decline
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000150a1","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ select api.admin_decline_cancellation_request((select id from public.cancellation_requests limit 1), 'No') $$,
  '42501', 'forbidden', 'a tourist cannot decline');
reset role;

create temp table k2 on commit drop as
  select id from public.cancellation_requests where booking_id = 'b0000000-0000-4000-8000-000000015002';
grant select on k2 to authenticated;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000150c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000150c1","amr":[{"method":"password","timestamp":1764460800},{"method":"totp","timestamp":1764460800}]}', true);
set local role authenticated;
select is((select count(*)::int from public.cancellation_requests), 2, 'an admin reads every request');
select throws_ok($$ select api.admin_decline_cancellation_request((select id from k2), '  ') $$,
  'P0001', 'invalid_reason', 'a decline needs a note');
select lives_ok($$ select api.admin_decline_cancellation_request((select id from k2), 'Inside 24 hours, call us') $$,
  'an admin declines with a note');
select throws_ok($$ select api.admin_decline_cancellation_request((select id from k2), 'Again') $$,
  'P0001', 'invalid_state', 'a request already decided cannot be declined again');
reset role;

select results_eq(
  $$ select status, decline_note, decided_by, decided_at is not null from public.cancellation_requests
     where id = (select id from k2) $$,
  $$ values ('DECLINED'::text, 'Inside 24 hours, call us'::text, '00000000-0000-4000-8000-0000000150c1'::uuid, true) $$,
  'the decline keeps its note, the admin, and the time'
);
select is(
  (select actor_role || ':' || (new_value ->> 'status') from public.audit_log
   where action = 'booking.cancellation_declined' and entity_id = 'b0000000-0000-4000-8000-000000015002'),
  'admin:DECLINED',
  'the decline is audited as the admin'
);

-- ---------------------------------------------------------------- at most 3 requests per booking
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select lives_ok($$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015002', 'browser', 'Second try') $$,
  'after a decline the tourist may ask again');
reset role;
update public.cancellation_requests set status = 'DECLINED', decline_note = 'No', decided_at = now()
  where booking_id = 'b0000000-0000-4000-8000-000000015002' and status = 'PENDING';
set local role service_role;
select lives_ok($$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015002', 'link', 'Third try') $$,
  'a third request is still taken');
reset role;
update public.cancellation_requests set status = 'DECLINED', decline_note = 'No', decided_at = now()
  where booking_id = 'b0000000-0000-4000-8000-000000015002' and status = 'PENDING';
set local role service_role;
select throws_ok($$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015002', 'link', 'Fourth try') $$,
  'P0001', 'too_many_requests', 'a fourth request is refused');
reset role;

-- ---------------------------------------------------------------- a cancel closes the open request
set local role service_role;
select lives_ok($$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015006', 'link', 'Weather') $$,
  'another booking takes a request');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000150c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000150c1","amr":[{"method":"password","timestamp":1764460800},{"method":"totp","timestamp":1764460800}]}', true);
set local role authenticated;
select lives_ok(
  $$ select api.admin_cancel_booking('b0000000-0000-4000-8000-000000015001', 'customer', 'The tourist''s cancellation request', false, 100) $$,
  'the admin confirms the request by cancelling for the tourist');
select lives_ok(
  $$ select api.admin_cancel_booking('b0000000-0000-4000-8000-000000015006', 'agency', 'Boat broke down', false, 100) $$,
  'the admin cancels another booking for the agency');
reset role;

select results_eq(
  $$ select booking_id, status, decided_by from public.cancellation_requests
     where booking_id in ('b0000000-0000-4000-8000-000000015001', 'b0000000-0000-4000-8000-000000015006')
     order by booking_id $$,
  $$ values ('b0000000-0000-4000-8000-000000015001'::uuid, 'APPROVED'::text, '00000000-0000-4000-8000-0000000150c1'::uuid),
            ('b0000000-0000-4000-8000-000000015006'::uuid, 'CLOSED'::text, '00000000-0000-4000-8000-0000000150c1'::uuid) $$,
  'a customer cancel approves the open request; any other cancel closes it'
);
select is(
  (select count(*)::int from public.audit_log
   where entity_id = 'b0000000-0000-4000-8000-000000015001'
     and coalesce(old_value::text, '') || coalesce(new_value::text, '') like '%My plans changed%'),
  0,
  'confirming a request leaves the tourist''s words out of the audit log'
);

set local role service_role;
select throws_ok($$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015001', 'link', 'Once more') $$,
  'P0001', 'booking_not_cancellable', 'a cancelled booking takes no request');
reset role;

-- ---------------------------------------------------------------- table rules
select throws_ok(
  $$ insert into public.cancellation_requests (booking_id, reason, via, status, decided_at)
     values ('b0000000-0000-4000-8000-000000015003', 'x', 'link', 'DECLINED', now()) $$,
  '23514', null, 'a declined request always has a note');
select throws_ok(
  $$ insert into public.cancellation_requests (booking_id, reason, via, requester_user_id)
     values ('b0000000-0000-4000-8000-000000015003', 'x', 'link', '00000000-0000-4000-8000-0000000150a1') $$,
  '23514', null, 'only an account request names a user');

-- ---------------------------------------------------------------- confirming counts the request's time
-- Terms 16.5: asked while a full refund applied, confirmed after the free cancellation line.
set local role service_role;
select lives_ok($$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015003', 'browser', 'Asked in time') $$,
  'a request arrives while a full refund still applies');
reset role;
update public.cancellation_requests set created_at = now() - interval '2 days'
  where booking_id = 'b0000000-0000-4000-8000-000000015003';
set local session_replication_role = replica;
update public.bookings set departs_at = now() + interval '2 hours' where id = 'b0000000-0000-4000-8000-000000015003';
set local session_replication_role = origin;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000150c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000150c1","amr":[{"method":"password","timestamp":1764460800},{"method":"totp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  $$ select * from api.admin_cancel_booking('b0000000-0000-4000-8000-000000015003', 'customer', 'Late', false, 0) $$,
  'P0001', 'outcome_changed', 'a page showing no refund is refused: the request was asked in time');
select results_eq(
  $$ select refund_percent from api.admin_cancel_booking('b0000000-0000-4000-8000-000000015003', 'customer', 'The tourist''s cancellation request', false, 100) $$,
  $$ values (100) $$,
  'asked before the free cancellation line and confirmed after it: a full refund');
reset role;

-- ---------------------------------------------------------------- plain text only
set local role service_role;
select throws_ok(
  format($f$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015004', 'link', %L) $f$,
    'Plans' || chr(8238) || 'changed'),
  'P0001', 'invalid_reason', 'a bidi override in a reason is refused');
select throws_ok(
  format($f$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015004', 'link', %L) $f$,
    'Plans' || chr(7) || 'changed'),
  'P0001', 'invalid_reason', 'a control character in a reason is refused');
select throws_ok(
  $$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015004', 'account', 'Plans changed') $$,
  'P0001', 'invalid_via', 'the token writer takes only the link or the booking browser');
select lives_ok(
  format($f$ select * from api.request_cancellation_by_token('b0000000-0000-4000-8000-000000015004', 'link', %L) $f$,
    'Line one' || chr(13) || chr(10) || 'Line two' || chr(9) || 'and a tab'),
  'a reason with line breaks as a browser sends them is taken');
reset role;
select is(
  (select reason from public.cancellation_requests where booking_id = 'b0000000-0000-4000-8000-000000015004'),
  'Line one' || chr(10) || 'Line two and a tab',
  'line breaks are stored as LF and tabs as spaces');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000150c1","role":"authenticated","aal":"aal2","session_id":"00000000-0000-4000-8000-0000000150c1","amr":[{"method":"password","timestamp":1764460800},{"method":"totp","timestamp":1764460800}]}', true);
set local role authenticated;
select throws_ok(
  format($f$ select api.admin_decline_cancellation_request(
    (select id from public.cancellation_requests where booking_id = 'b0000000-0000-4000-8000-000000015004'), %L) $f$,
    'No' || chr(8238) || 'te'),
  'P0001', 'invalid_reason', 'a bidi override in a decline note is refused');
reset role;

-- ---------------------------------------------------------------- a completed booking closes its request
set local session_replication_role = replica;
update public.bookings set departs_at = now() - interval '25 hours' where id = 'b0000000-0000-4000-8000-000000015004';
set local session_replication_role = origin;
select set_config('request.jwt.claims', '', true);
select lives_ok($$ select * from private.operations_tick() $$, 'the operations job runs');
select is(
  (select status from public.cancellation_requests where booking_id = 'b0000000-0000-4000-8000-000000015004'),
  'CLOSED',
  'the trip took place: the booking completes and its open request closes');

-- ---------------------------------------------------------------- the account goes, its details go
delete from auth.users where id = '00000000-0000-4000-8000-0000000150a1';
select is((select count(*)::int from public.tourist_details), 0, 'deleting the account deletes its saved details');
select is(
  (select requester_user_id from public.cancellation_requests where booking_id = 'b0000000-0000-4000-8000-000000015002' and via = 'account'),
  null::uuid,
  'a request outlives the account that sent it, without its user id'
);

-- Performance advisor 2026-12-12: both foreign keys to auth.users have a covering index.
select has_index('public', 'cancellation_requests', 'cancellation_requests_requester_user_idx',
  array['requester_user_id'], 'the requester foreign key has an index');
select has_index('public', 'cancellation_requests', 'cancellation_requests_decided_by_idx',
  array['decided_by'], 'the decided by foreign key has an index');

select * from finish();
rollback;
