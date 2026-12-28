-- Spec 0028 (owner, 2026-12-22): payout details are private to the agency and admins, saved only by
-- the server after its password check, never overwritten, audited without the number, and required
-- before an agency login publishes a trip or adds a date. Sample numbers belong to nobody (all zeros);
-- the IBAN is the ISO registry's own example for Egypt.
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000190a1', 'pay.admin@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000190b1', 'pay.one@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000190b2', 'pay.two@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000190b3', 'pay.off@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000001901', 'pay-one', 'Pay One'),
  ('a0000000-0000-4000-8000-000000001902', 'pay-two', 'Pay Two'),
  ('a0000000-0000-4000-8000-000000001903', 'pay-off', 'Pay Off');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000190a1', 'admin', null, 'pay.admin@test.local', 'Admin', false),
  ('00000000-0000-4000-8000-0000000190b1', 'agency', 'a0000000-0000-4000-8000-000000001901', 'pay.one@test.local', 'One', false),
  ('00000000-0000-4000-8000-0000000190b2', 'agency', 'a0000000-0000-4000-8000-000000001902', 'pay.two@test.local', 'Two', false),
  ('00000000-0000-4000-8000-0000000190b3', 'agency', 'a0000000-0000-4000-8000-000000001903', 'pay.off@test.local', 'Off', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000190a1', '00000000-0000-4000-8000-0000000190a1', now(), now(), 'aal2');
update public.agencies set disabled_at = now(), disabled_reason = 'test' where id = 'a0000000-0000-4000-8000-000000001903';

-- c1 a complete draft; c2 already live before the step existed.
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select v.id::uuid, 'a0000000-0000-4000-8000-000000001901', d.id, v.slug, v.slug, 'Summary', 'Description', 150000, 8, 'Dahab center'
from (values ('c0000000-0000-4000-8000-000000001901', 'pay-draft'), ('c0000000-0000-4000-8000-000000001902', 'pay-live')) as v(id, slug)
cross join (select id from public.destinations where slug = 'dahab') d;
insert into private.media_objects (name, content_type, byte_size, confirmed_at) values
  ('trips/c0000000-0000-4000-8000-000000001901/e0000000-0000-4000-8000-000000001901.jpg', 'image/jpeg', 2000, now()),
  ('trips/c0000000-0000-4000-8000-000000001902/e0000000-0000-4000-8000-000000001902.jpg', 'image/jpeg', 2000, now());
insert into public.trip_media (trip_id, kind, storage_path, width, height) values
  ('c0000000-0000-4000-8000-000000001901', 'photo', 'trips/c0000000-0000-4000-8000-000000001901/e0000000-0000-4000-8000-000000001901.jpg', 800, 600),
  ('c0000000-0000-4000-8000-000000001902', 'photo', 'trips/c0000000-0000-4000-8000-000000001902/e0000000-0000-4000-8000-000000001902.jpg', 800, 600);
update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000001902';

create function pg_temp.save(p_user text, p_method text, p_provider text, p_name text, p_account text)
returns text language sql as $$
  select api.save_agency_payout_details(('00000000-0000-4000-8000-0000000190' || p_user)::uuid, p_method, p_provider, p_name, p_account)
$$;
create function pg_temp.sign_in(p_user text, p_aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-4000-8000-0000000190' || p_user, 'role', 'authenticated', 'aal', p_aal,
    'session_id', '00000000-0000-4000-8000-0000000190' || p_user,
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', 1764460800)))::text, true)
$$;

-- ---------------------------------------------------------------- no direct way in
select table_privs_are('public', 'agency_payout_details', 'anon', array[]::text[], 'anon has no grant');
select table_privs_are('public', 'agency_payout_details', 'authenticated', array[]::text[], 'a signed in user has no grant');
select table_privs_are('public', 'agency_payout_details', 'service_role', array[]::text[], 'the secret key writes only through the function');

-- ---------------------------------------------------------------- the required step
select pg_temp.sign_in('b1');
set local role authenticated;
select is_empty($$ select 1 from api.payout_details() $$, 'an agency starts with no payout details');
select throws_ok(
  $$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000001901' $$,
  'P0001', 'payout_details_required', 'an agency cannot publish a trip before the step'
);
select throws_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001902', array[current_date + 5], '07:00', 10) $$,
  'P0001', 'payout_details_required', 'an agency cannot add dates before the step, not even to a live trip'
);
select is((select status from public.trips where id = 'c0000000-0000-4000-8000-000000001902'), 'published', 'a trip already live stays live');
select throws_ok(
  $$ select api.save_agency_payout_details('00000000-0000-4000-8000-0000000190b1', 'vodafone_cash', '', 'Sample Agency', '01000000000') $$,
  '42501', null, 'an agency session cannot save by itself: only the server, after the password check'
);
reset role;

-- An admin is never held by the step.
select pg_temp.sign_in('a1', 'aal2');
set local role authenticated;
select lives_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001902', array[current_date + 6], '07:00', 10) $$,
  'an admin adds dates for an agency without details'
);
reset role;
select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------- what is accepted
select throws_ok($$ select pg_temp.save('b1', 'cash', '', 'Sample Agency', '01000000000') $$, 'P0001', 'invalid_payout_method', 'an unknown method is refused');
select throws_ok($$ select pg_temp.save('b1', null, '', 'Sample Agency', '01000000000') $$, 'P0001', 'invalid_payout_method', 'a missing method is refused');
select throws_ok($$ select pg_temp.save('b1', 'vodafone_cash', '', ' ', '01000000000') $$, 'P0001', 'invalid_payout_name', 'a missing name is refused');
select throws_ok($$ select pg_temp.save('b1', 'wallet', ' ', 'Sample Agency', '01000000000') $$, 'P0001', 'invalid_payout_provider', 'another wallet needs its name');
select throws_ok($$ select pg_temp.save('b1', 'vodafone_cash', '', 'Sample Agency', '0100000000') $$, 'P0001', 'invalid_payout_account', 'a short number is refused');
select throws_ok($$ select pg_temp.save('b1', 'vodafone_cash', '', 'Sample Agency', 'sample.agency@instapay') $$, 'P0001', 'invalid_payout_account', 'an InstaPay address is not a wallet number');
select throws_ok($$ select pg_temp.save('b1', 'instapay', '', 'Sample Agency', 'sample@bank') $$, 'P0001', 'invalid_payout_account', 'another address is not InstaPay');
select throws_ok($$ select pg_temp.save('b1', 'bank', 'Sample Bank', 'Sample Agency', 'EG380019000500000000263180003') $$, 'P0001', 'invalid_payout_account', 'an IBAN with one wrong digit is refused');
select throws_ok($$ select pg_temp.save('b1', 'bank', 'Sample Bank', 'Sample Agency', null) $$, 'P0001', 'invalid_payout_account', 'a missing account is refused');
select throws_ok($$ select pg_temp.save('a1', 'vodafone_cash', '', 'Sample Agency', '01000000000') $$, 'P0001', 'not_found', 'an admin login has no payout details');
select throws_ok($$ select pg_temp.save('b3', 'vodafone_cash', '', 'Sample Agency', '01000000000') $$, 'P0001', 'not_found', 'a disabled agency cannot save');

select is(pg_temp.save('b1', 'instapay', 'ignored', ' Sample Agency ', 'sample.agency@instapay'), 'created', 'the first details are created');
select is(pg_temp.save('b1', 'instapay', '', 'Sample Agency', 'sample.agency@instapay'), 'unchanged', 'the same details again write nothing');
select is(pg_temp.save('b1', 'bank', 'Sample Bank', 'Sample Agency', 'EG380019000500000000263180002'), 'changed', 'a bank account replaces them');
select is(pg_temp.save('b2', 'wallet', 'Sample Wallet', 'Second Agency', '01000000000'), 'created', 'another agency saves its own');
select results_eq(
  $$ select method, provider, account_name from public.agency_payout_details where agency_id = 'a0000000-0000-4000-8000-000000001901' order by id $$,
  $$ values ('instapay', null, 'Sample Agency'), ('bank', 'Sample Bank', 'Sample Agency') $$,
  'nothing is overwritten: the earlier details stay'
);

-- ---------------------------------------------------------------- audit (rule 7)
select results_eq(
  $$ select action, actor_user_id, actor_role, old_value ->> 'account_ending', new_value ->> 'account_ending'
     from public.audit_log where entity_type = 'agency_payout' and entity_id = 'a0000000-0000-4000-8000-000000001901' order by id $$,
  $$ values
    ('agency_payout.created', '00000000-0000-4000-8000-0000000190b1'::uuid, 'agency', null, 'ency'),
    ('agency_payout.changed', '00000000-0000-4000-8000-0000000190b1'::uuid, 'agency', 'ency', '0002') $$,
  'each save names who did it, with only the last 4 characters'
);
select is_empty(
  $$ select 1 from public.audit_log where entity_type = 'agency_payout'
     and (old_value::text || new_value::text) ~ '(instapay"?[,}].*@|EG38|01000000000|Sample Agency)' $$,
  'no full number or name reaches the audit log'
);

-- ---------------------------------------------------------------- who reads what
select pg_temp.sign_in('b1');
set local role authenticated;
select results_eq(
  $$ select account, is_current, is_first from api.payout_details() $$,
  $$ values ('EG380019000500000000263180002', true, false) $$,
  'an agency reads its own details in use'
);
select is_empty(
  $$ select 1 from api.payout_details('a0000000-0000-4000-8000-000000001902') $$,
  'an agency never reads another agency''s details'
);
select is((select count(*)::int from api.payout_details('a0000000-0000-4000-8000-000000001901', true)), 1, 'earlier details are for admins');
select throws_ok(
  $$ update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000001901' $$,
  'P0001', 'trip_form_required', 'with the step done, only the form is left (spec 0031)'
);
select lives_ok(
  $$ select public.create_departures('c0000000-0000-4000-8000-000000001901', array[current_date + 5], '07:00', 10) $$,
  'and adds dates'
);
reset role;

select pg_temp.sign_in('a1', 'aal2');
set local role authenticated;
select is(
  (select count(*)::int from api.payout_details() where agency_id in ('a0000000-0000-4000-8000-000000001901', 'a0000000-0000-4000-8000-000000001902')),
  2, 'an admin reads every agency''s details in use'
);
select results_eq(
  $$ select method, is_current, is_first from api.payout_details('a0000000-0000-4000-8000-000000001901', true) $$,
  $$ values ('bank', true, false), ('instapay', false, true) $$,
  'an admin reads one agency''s earlier details, newest first'
);
reset role;

-- The same admin without the authenticator code reads nothing.
select pg_temp.sign_in('a1', 'aal1');
set local role authenticated;
select is_empty($$ select 1 from api.payout_details() $$, 'an admin session below aal2 reads nothing');
reset role;

select pg_temp.sign_in('b3');
set local role authenticated;
select is_empty($$ select 1 from api.payout_details() $$, 'a disabled agency reads nothing');
reset role;

set local role anon;
select throws_ok($$ select 1 from api.payout_details() $$, '42501', null, 'visitors cannot call the read');
select throws_ok($$ select api.save_agency_payout_details(null, null, null, null, null) $$, '42501', null, 'or the save');
reset role;

-- ---------------------------------------------------------------- the IBAN check
select ok(private.is_egypt_iban('EG380019000500000000263180002'), 'the registry''s example IBAN passes');
select ok(not private.is_egypt_iban('EG830019000500000000263180002'), 'swapped check digits fail');

select * from finish();
rollback;
