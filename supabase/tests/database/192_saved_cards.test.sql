-- Spec 0029 part A: saved cards. A tourist reads only their own; every write is the service role's; a
-- card is kept only from a PAID payment that asked for it, made with the account's own proved email;
-- and nothing here holds a card number.
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at, created_at) values
  ('00000000-0000-4000-8000-0000000192a1', 'one192@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"one192@test.local"}', now(), now()),
  ('00000000-0000-4000-8000-0000000192a2', 'two192@test.local', 'authenticated', 'authenticated', '{"account":"tourist","tourist_email":"two192@test.local"}', now(), now());
insert into public.agencies (id, slug, name, name_ar) values
  ('a0000000-0000-4000-8000-000000000192', 'agency-192', 'Agency 192', 'وكالة 192');
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select 'c0000000-0000-4000-8000-000000000192', 'a0000000-0000-4000-8000-000000000192', d.id,
  'trip-192', 'Trip 192', 'Summary', 'Description', 150000, 8, 'Dahab center'
from public.destinations d where d.slug = 'dahab';
set local session_replication_role = replica;
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000000192', 'c0000000-0000-4000-8000-000000000192', now() + interval '10 days', 40);
insert into public.bookings (id, reference, trip_id, departure_id, agency_id, status, adults, children,
  adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
  free_cancellation_hours, hold_expires_at, locale, lead_email, lead_phone, lead_nationality)
values ('b0000000-0000-4000-8000-000000019201', 'BK-K92001', 'c0000000-0000-4000-8000-000000000192',
  'f0000000-0000-4000-8000-000000000192', 'a0000000-0000-4000-8000-000000000192', 'PAYMENT_PENDING', 2, 0,
  150000, 100000, 300000, 0, now() + interval '10 days', 24, now() + interval '9 minutes', 'en',
  'one192@test.local', '+201001234567', 'EG');
insert into public.payments (id, booking_id, provider, provider_session_id, status, amount_piasters) values
  ('d0000000-0000-4000-8000-000000019201', 'b0000000-0000-4000-8000-000000019201', 'fake', 'cs_192_1', 'PENDING', 300000);
set local session_replication_role = origin;

-- ---------------------------------------------------------------- grants and shape
select ok(not has_table_privilege('anon', 'public.saved_cards', 'select')
  and not has_table_privilege('authenticated', 'public.saved_cards', 'select')
  and not has_table_privilege('service_role', 'public.saved_cards', 'select'),
  'nobody reads the table directly');
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.saved_cards'::regclass), 'row level security is on');
select ok(has_function_privilege('authenticated', 'api.my_saved_cards()', 'execute')
  and not has_function_privilege('anon', 'api.my_saved_cards()', 'execute'), 'signed in users read their own cards');
select is(
  (select count(*)::integer from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'api' and p.proname in ('payment_saves_card', 'keep_paid_card', 'saved_card_reference', 'forget_saved_card')
     and has_function_privilege('service_role', p.oid, 'execute')
     and not has_function_privilege('authenticated', p.oid, 'execute')
     and not has_function_privilege('anon', p.oid, 'execute')
     and p.prosecdef and p.proconfig @> array['search_path=""']),
  4, 'the four writers are definer functions of the service role only');
select throws_ok(
  $$ insert into public.saved_cards (user_id, provider, provider_method_id, brand, last4, exp_month, exp_year)
     values ('00000000-0000-4000-8000-0000000192a1', 'fake', 'pm_x', 'visa', '4111111111111111', 1, 2030) $$,
  '23514', null, 'a full card number does not fit where the last 4 digits go');

-- ---------------------------------------------------------------- asking to keep the card
set local role service_role;
select throws_ok($$ select api.payment_saves_card('d0000000-0000-4000-8000-000000019201', '00000000-0000-4000-8000-0000000192a2') $$,
  'P0001', 'not_found', 'another account cannot keep the card of this booking');
select is(api.keep_paid_card('d0000000-0000-4000-8000-000000019201', 'pm_1', 'visa', '4242', 12, 2030), false,
  'nothing is kept when nobody asked');
select lives_ok($$ select api.payment_saves_card('d0000000-0000-4000-8000-000000019201', '00000000-0000-4000-8000-0000000192a1') $$,
  'the account that booked can ask');
select is(api.keep_paid_card('d0000000-0000-4000-8000-000000019201', 'pm_1', 'visa', '4242', 12, 2030), false,
  'an unpaid payment keeps no card');
reset role;

set local session_replication_role = replica;
update public.payments set status = 'PAID', paid_amount_piasters = 300000, paid_currency = 'EGP', paid_at = now(), provider_payment_id = 'pi_192_1'
  where id = 'd0000000-0000-4000-8000-000000019201';
set local session_replication_role = origin;

set local role service_role;
select throws_ok($$ select api.payment_saves_card('d0000000-0000-4000-8000-000000019201', '00000000-0000-4000-8000-0000000192a1') $$,
  'P0001', 'not_found', 'too late to ask once it is paid');
select is(api.keep_paid_card('d0000000-0000-4000-8000-000000019201', 'pm_1', 'visa', '4242', 12, 2030), true, 'a paid payment keeps its card');
select is(api.keep_paid_card('d0000000-0000-4000-8000-000000019201', 'pm_1', 'visa', '4242', 11, 2031), true, 'the same result again is fine');
reset role;
select results_eq($$ select last4, exp_month::integer, exp_year::integer from public.saved_cards where user_id = '00000000-0000-4000-8000-0000000192a1' $$,
  $$ values ('4242', 11, 2031) $$, 'one card, with its newest expiry');
select is((select count(*)::integer from public.audit_log where action = 'tourist.card_saved' and entity_id = '00000000-0000-4000-8000-0000000192a1' and old_value is null and new_value is null), 1,
  'one audit entry, without the card');

-- ---------------------------------------------------------------- who sees it
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000192a1","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select results_eq($$ select brand, last4 from api.my_saved_cards() $$, $$ values ('visa', '4242') $$, 'the tourist sees their card');
select throws_ok($$ select * from public.saved_cards $$, '42501', null, 'but never the table');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000192a2","role":"authenticated","amr":[{"method":"otp","timestamp":1764460800}]}', true);
set local role authenticated;
select is_empty($$ select * from api.my_saved_cards() $$, 'another tourist sees nothing');
reset role;
-- A password the account never added through us opens nothing (part B).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000192a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select is_empty($$ select * from api.my_saved_cards() $$, 'an unmarked password session sees no card');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

-- ---------------------------------------------------------------- the limit of 5
insert into public.saved_cards (user_id, provider, provider_method_id, brand, last4, exp_month, exp_year, created_at)
select '00000000-0000-4000-8000-0000000192a1', 'fake', 'pm_old_' || n, 'visa', '000' || n, 1, 2030, now() - make_interval(days => n)
from generate_series(1, 5) n;
set local role service_role;
select is(api.keep_paid_card('d0000000-0000-4000-8000-000000019201', 'pm_1', 'visa', '4242', 11, 2031), true, 'keeping again tidies the list');
reset role;
select is((select count(*)::integer from public.saved_cards where user_id = '00000000-0000-4000-8000-0000000192a1'), 5, 'at most 5 cards');
select ok(not exists (select 1 from public.saved_cards where provider_method_id = 'pm_old_5'), 'the oldest made room');

-- ---------------------------------------------------------------- forgetting
set local role service_role;
select is_empty($$ select * from api.saved_card_reference((select '00000000-0000-4000-8000-000000000000'::uuid), '00000000-0000-4000-8000-0000000192a1') $$, 'an unknown card has no reference');
reset role;
create temp table one_card as select id from public.saved_cards where provider_method_id = 'pm_1';
grant select on one_card to service_role;
set local role service_role;
select is_empty($$ select * from api.saved_card_reference((select id from one_card), '00000000-0000-4000-8000-0000000192a2') $$, 'another account gets no reference');
select is(api.forget_saved_card((select id from one_card), '00000000-0000-4000-8000-0000000192a2'), false, 'nor can it forget the card');
select results_eq($$ select provider_method_id from api.saved_card_reference((select id from one_card), '00000000-0000-4000-8000-0000000192a1') $$, $$ values ('pm_1') $$, 'its owner''s request finds it');
select is(api.forget_saved_card((select id from one_card), '00000000-0000-4000-8000-0000000192a1'), true, 'and forgets it');
reset role;

-- ---------------------------------------------------------------- with the account
delete from auth.users where id = '00000000-0000-4000-8000-0000000192a1';
select is((select count(*)::integer from public.saved_cards where user_id = '00000000-0000-4000-8000-0000000192a1'), 0, 'cards go with the account');
select is((select save_card_for from public.payments where id = 'd0000000-0000-4000-8000-000000019201'), null, 'the payment stays, without the account');

select * from finish();
rollback;
