-- Spec 0032 (promo codes, owner 2026-12-30), AC-1 to AC-7 and AC-10 to AC-11, rules 1, 2, 3, 5, 7:
-- admin only codes, the discount the database computes on a hold, every refusal, one use per
-- customer with folded emails, the payment for the discounted total, the agency's full price in the
-- settlement, locked code and percent after a paid use, the usage counts, and the audit trail.
begin;
create extension if not exists pgtap with schema extensions;
select plan(69);

-- ---------------------------------------------------------------- fixtures (no guards)
set local session_replication_role = replica;
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000197a1', 'promo.admin@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000197b1', 'promo.agency@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000001971', 'promo-one', 'Promo One'),
  ('a0000000-0000-4000-8000-000000001972', 'promo-two', 'Promo Two');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000197a1', 'admin', null, 'promo.admin@test.local', 'Promo Admin', false),
  ('00000000-0000-4000-8000-0000000197b1', 'agency', 'a0000000-0000-4000-8000-000000001971', 'promo.agency@test.local', 'Promo Agency', false);
-- t1: adult EGP 1,450 (agency one); t2: adult EGP 1,000 (agency two).
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area, status, first_published_at, published_at)
select v.id::uuid, v.agency::uuid, d.id, v.slug, v.slug, 'Summary', 'Description', v.adult, 4, 'Dahab',
  'published', now(), now()
from (values
  ('c0000000-0000-4000-8000-000000001971', 'a0000000-0000-4000-8000-000000001971', 'promo-trip-one', 145000),
  ('c0000000-0000-4000-8000-000000001972', 'a0000000-0000-4000-8000-000000001972', 'promo-trip-two', 100000)
) as v(id, agency, slug, adult)
cross join (select id from public.destinations where slug = 'dahab') d;
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000001971', 'c0000000-0000-4000-8000-000000001971', now() + interval '10 days', 50),
  ('f0000000-0000-4000-8000-000000001972', 'c0000000-0000-4000-8000-000000001972', now() + interval '10 days', 50);
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000197a1', '00000000-0000-4000-8000-0000000197a1', now(), now(), 'aal2');
set local session_replication_role = origin;

create temporary table ids (name text primary key, id uuid);
grant all on ids to authenticated;

create function pg_temp.as_admin() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000197a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000197a1"}', true);
$$;
create function pg_temp.as_agency() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000197b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
$$;
-- A hold of p_adults on a departure, from its own client address.
create function pg_temp.hold(p_dep uuid, p_adults integer, p_client text)
returns uuid language sql as $$
  select h.booking_id
  from api.checkout_create_hold(p_dep, p_adults, 0, encode(sha256(convert_to(p_client, 'UTF8')), 'hex'), 'en', 10, 24, 10, 5, 0, 24, null) h
$$;
create function pg_temp.details(p_booking uuid, p_email text)
returns void language sql as $$
  select api.checkout_save_details(p_booking, p_email, '+201001234567', 'EG',
    (select jsonb_agg(jsonb_build_object('full_name', 'Traveler ' || n, 'type', 'adult'))
     from generate_series(1, (select b.adults from public.bookings b where b.id = p_booking)) n))
$$;
-- Pay and confirm with the fake provider, for exactly the booking's total.
create function pg_temp.pay(p_booking uuid, p_tag text)
returns text language plpgsql as $$
declare
  v_payment uuid;
begin
  select s.payment_id into v_payment from api.checkout_start_payment(p_booking, 'fake', 3, 10, 3) s;
  perform api.checkout_payment_session(v_payment, 's-' || p_tag, 'https://pay.example/s-' || p_tag);
  return (select r.outcome from api.apply_payment_result('fake', 's-' || p_tag, null, true, null,
    (select b.total_piasters from public.bookings b where b.id = p_booking), 'EGP', 'pi-' || p_tag,
    'ev-' || p_tag, 'checkout.session.completed', false) r);
end;
$$;

-- ---------------------------------------------------------------- AC-1: admins only
select pg_temp.as_admin();
set local role authenticated;
select lives_ok(
  $$ insert into public.promo_codes (label, code, percent, starts_at, ends_at)
     values ('Launch', ' launch15 ', 15, now() - interval '1 hour', now() + interval '30 days') $$,
  'an admin creates a code'
);
select is((select code from public.promo_codes where label = 'Launch'), 'LAUNCH15', 'the code is stored trimmed, in capitals');
select throws_ok(
  $$ insert into public.promo_codes (label, code, percent) values ('Again', 'Launch15', 10) $$,
  'P0001', 'promo_code_taken', 'a code is unique in any case'
);
select throws_ok(
  $$ insert into public.promo_codes (label, code, percent) values ('Bad', 'AB', 10) $$,
  '23514', null, 'a code shorter than 4 characters is refused'
);
select throws_ok(
  $$ insert into public.promo_codes (label, code, percent) values ('Bad', 'SPACE CODE', 10) $$,
  '23514', null, 'a code with a space is refused'
);
select throws_ok(
  $$ insert into public.promo_codes (label, code, percent) values ('Bad', 'NINETYONE', 91) $$,
  '23514', null, 'more than 90% is refused'
);
select throws_ok(
  $$ insert into public.promo_codes (label, code, percent) values ('Bad', 'ZEROPCT', 0) $$,
  '23514', null, '0% is refused'
);
select throws_ok(
  $$ insert into public.promo_codes (label, code, percent, starts_at, ends_at) values ('Bad', 'BACKWARDS', 10, now(), now() - interval '1 day') $$,
  '23514', null, 'an end before the start is refused'
);
select lives_ok(
  $$ insert into public.promo_codes (label, code, percent, starts_at, ends_at, max_discount_piasters, scope, status, first_booking_only)
     values ('Soon', 'SOON10', 10, now() + interval '1 day', null, null, 'all', 'active', false),
            ('Over', 'OVER10', 10, now() - interval '2 days', now() - interval '1 day', null, 'all', 'active', false),
            ('Paused', 'PAUSED10', 10, now() - interval '1 day', null, null, 'all', 'paused', false),
            ('Two only', 'TWOONLY', 20, now() - interval '1 day', null, null, 'trips', 'active', false),
            ('Capped', 'CAPPED50', 50, now() - interval '1 day', null, 50000, 'all', 'active', false),
            ('First', 'FIRST20', 20, now() - interval '1 day', null, null, 'all', 'active', true) $$,
  'an admin creates codes with dates, a cap, a scope, a status, and first booking only'
);
select lives_ok(
  $$ insert into public.promo_code_targets (promo_code_id, trip_id)
     select id, 'c0000000-0000-4000-8000-000000001972' from public.promo_codes where code = 'TWOONLY' $$,
  'an admin limits a code to one trip'
);
select throws_ok(
  $$ delete from public.promo_codes where code = 'SOON10' $$,
  '42501', null, 'a code is never deleted'
);
reset role;
select set_config('request.jwt.claims', '', true);

select pg_temp.as_agency();
set local role authenticated;
select is((select count(*)::integer from public.promo_codes), 0, 'an agency reads no codes');
select throws_ok(
  $$ insert into public.promo_codes (label, code, percent) values ('Mine', 'AGENCYCODE', 10) $$,
  '42501', null, 'an agency creates no code'
);
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$ select count(*) from public.promo_codes $$, '42501', null, 'anon reads no codes');
reset role;

-- ---------------------------------------------------------------- AC-2: apply and remove
insert into ids select 'h1', pg_temp.hold('f0000000-0000-4000-8000-000000001971', 3, 'promo-1');
select results_eq(
  $$ select promo_code, promo_percent, discount_piasters, total_piasters
     from api.checkout_apply_promo((select id from ids where name = 'h1'), 'launch15') $$,
  $$ values ('LAUNCH15'::text, 15, 65200, 369800) $$,
  '3 x EGP 1,450 = EGP 4,350; 15% is EGP 652.50, rounded down to EGP 652; the tourist pays EGP 3,698'
);
select results_eq(
  $$ select promo_code, promo_percent, discount_piasters, total_piasters from public.bookings where id = (select id from ids where name = 'h1') $$,
  $$ values ('LAUNCH15'::text, 15, 65200, 369800) $$,
  'the booking keeps the snapshot (rule 2)'
);
select is(
  (select count(*)::integer from public.audit_log where action = 'booking_promo.updated' and entity_id = (select id::text from ids where name = 'h1')),
  1, 'applying a code is audited (rule 7)'
);
select ok(api.checkout_remove_promo((select id from ids where name = 'h1')), 'the tourist removes the code');
select results_eq(
  $$ select promo_code_id, discount_piasters, total_piasters from public.bookings where id = (select id from ids where name = 'h1') $$,
  $$ values (null::uuid, 0, 435000) $$,
  'the total is the subtotal again'
);
select ok(not api.checkout_remove_promo((select id from ids where name = 'h1')), 'removing twice is a no-op');
select results_eq(
  $$ select discount_piasters, total_piasters from api.checkout_apply_promo((select id from ids where name = 'h1'), 'CAPPED50') $$,
  $$ values (50000, 385000) $$,
  'a largest discount caps 50% at EGP 500'
);
select results_eq(
  $$ select promo_code, total_piasters from api.checkout_apply_promo((select id from ids where name = 'h1'), 'LAUNCH15') $$,
  $$ values ('LAUNCH15'::text, 369800) $$,
  'a second code replaces the first: one code per booking'
);
select throws_ok(
  $$ update public.bookings set total_piasters = 100 where id = (select id from ids where name = 'h1') $$,
  'P0001', 'immutable_column', 'nothing else changes the total'
);
select throws_ok(
  $$ update public.bookings set discount_piasters = 300000, total_piasters = 135000 where id = (select id from ids where name = 'h1') $$,
  'P0001', 'immutable_column', 'nothing else changes the discount'
);

-- ---------------------------------------------------------------- AC-3: refusals
select throws_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h1'), 'NOSUCHCODE') $$,
  'P0001', 'promo_invalid', 'an unknown code is refused');
select throws_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h1'), 'PAUSED10') $$,
  'P0001', 'promo_invalid', 'a paused code reads the same as an unknown one');
select throws_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h1'), '') $$,
  'P0001', 'promo_invalid', 'an empty code is refused');
select throws_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h1'), 'SOON10') $$,
  'P0001', 'promo_not_started', 'a code before its start is refused');
select throws_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h1'), 'OVER10') $$,
  'P0001', 'promo_ended', 'a code after its end is refused');
select throws_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h1'), 'TWOONLY') $$,
  'P0001', 'promo_not_for_trip', 'a code for another trip is refused');
insert into ids select 'h2', pg_temp.hold('f0000000-0000-4000-8000-000000001972', 1, 'promo-2');
select results_eq(
  $$ select total_piasters from api.checkout_apply_promo((select id from ids where name = 'h2'), 'TWOONLY') $$,
  $$ values (80000) $$, 'and works on its own trip'
);
select is(
  (select promo_code from public.bookings where id = (select id from ids where name = 'h1')), 'LAUNCH15',
  'a refused code leaves the applied one in place'
);

-- ---------------------------------------------------------------- AC-6, AC-7: pay and confirm
select pg_temp.details((select id from ids where name = 'h1'), 'sara.ali+trips@gmail.com');
select is(pg_temp.pay((select id from ids where name = 'h1'), 'promo-1'), 'confirmed', 'the discounted booking is paid and confirmed');
select is(
  (select amount_piasters from public.payments where booking_id = (select id from ids where name = 'h1')),
  369800, 'XPay is asked for the discounted total'
);
select results_eq(
  $$ select gross_piasters, amount_piasters from public.settlements where booking_id = (select id from ids where name = 'h1') $$,
  $$ values (435000, 435000) $$,
  'Leal pays the discount: the agency is owed the full EGP 4,350'
);
select throws_ok(
  $$ select api.checkout_apply_promo((select id from ids where name = 'h1'), 'CAPPED50') $$,
  'P0001', 'invalid_state', 'a paid booking takes no code'
);

-- ---------------------------------------------------------------- AC-4: one use per customer
select is(private.promo_customer_key('saraali@gmail.com'), private.promo_customer_key('Sara.Ali+trips@googlemail.com'),
  'Gmail dots, "+tags", googlemail.com, and capitals fold to one customer');
select isnt(private.promo_customer_key('sara.ali@example.com'), private.promo_customer_key('saraali@example.com'),
  'dots count outside Gmail');
insert into ids select 'h3', pg_temp.hold('f0000000-0000-4000-8000-000000001971', 1, 'promo-3');
select lives_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h3'), 'LAUNCH15') $$,
  'before the email is known the code applies');
select pg_temp.details((select id from ids where name = 'h3'), 'saraali@gmail.com');
select throws_ok($$ select api.checkout_start_payment((select id from ids where name = 'h3'), 'fake', 3, 10, 3) $$,
  'P0001', 'promo_not_eligible', 'Pay refuses the same customer under another spelling');
select throws_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h3'), 'LAUNCH15') $$,
  'P0001', 'promo_not_eligible', 'and applying again says so at once');
select throws_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h3'), 'FIRST20') $$,
  'P0001', 'promo_not_eligible', 'a first booking code refuses a customer with a paid booking, with the same answer');
-- Decision 4: an agency's or Leal's cancel gives the use back; the tourist's own cancel does not.
set local session_replication_role = replica;
update public.bookings set status = 'AGENCY_CANCELLED' where id = (select id from ids where name = 'h1');
set local session_replication_role = origin;
select ok(not private.promo_used_by((select id from public.promo_codes where code = 'LAUNCH15'),
  private.promo_customer_key('saraali@gmail.com'), (select id from ids where name = 'h3')),
  'an agency cancel gives the use back');
set local session_replication_role = replica;
update public.bookings set status = 'CUSTOMER_CANCELLED' where id = (select id from ids where name = 'h1');
set local session_replication_role = origin;
select ok(private.promo_used_by((select id from public.promo_codes where code = 'LAUNCH15'),
  private.promo_customer_key('saraali@gmail.com'), (select id from ids where name = 'h3')),
  'a tourist cancel keeps it spent');
set local session_replication_role = replica;
update public.bookings set status = 'CONFIRMED' where id = (select id from ids where name = 'h1');
set local session_replication_role = origin;

-- A code paused between Apply and Pay stops the payment.
insert into ids select 'h4', pg_temp.hold('f0000000-0000-4000-8000-000000001971', 1, 'promo-4');
select lives_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h4'), 'CAPPED50') $$, 'another customer applies a code');
select pg_temp.details((select id from ids where name = 'h4'), 'omar@example.com');
update public.promo_codes set status = 'paused' where code = 'CAPPED50';
select throws_ok($$ select api.checkout_start_payment((select id from ids where name = 'h4'), 'fake', 3, 10, 3) $$,
  'P0001', 'promo_invalid', 'Pay refuses a code paused since it was applied');
update public.promo_codes set status = 'active' where code = 'CAPPED50';
select lives_ok($$ select api.checkout_start_payment((select id from ids where name = 'h4'), 'fake', 3, 10, 3) $$,
  'and goes ahead once it is active again');
select is(
  (select promo_customer_key from public.bookings where id = (select id from ids where name = 'h4')),
  private.promo_customer_key('omar@example.com'), 'Pay records the customer key'
);

-- ---------------------------------------------------------------- AC-1: locks and usage
select pg_temp.as_admin();
set local role authenticated;
select throws_ok($$ update public.promo_codes set percent = 20 where code = 'LAUNCH15' $$,
  'P0001', 'promo_code_locked', 'the percent locks once a booking paid with the code');
select throws_ok($$ update public.promo_codes set code = 'LAUNCH16' where code = 'LAUNCH15' $$,
  'P0001', 'promo_code_locked', 'and so does the code');
select lives_ok($$ update public.promo_codes set label = 'Launch week', ends_at = now() + interval '60 days', status = 'paused' where code = 'LAUNCH15' $$,
  'the label, dates, and status stay editable');
select lives_ok($$ update public.promo_codes set percent = 25 where code = 'FIRST20' $$,
  'an unused code''s percent can change');
select throws_ok($$ update public.promo_codes set code = 'CAPPED60' where code = 'CAPPED50' $$,
  'P0001', 'promo_code_locked', 'a code carried by a hold keeps its text');
select results_eq(
  $$ select u.used, u.held, u.discount_piasters from api.admin_promo_code_usage() u
     join public.promo_codes p on p.id = u.promo_code_id where p.code = 'LAUNCH15' $$,
  $$ values (1::bigint, 1::bigint, 65200::bigint) $$,
  'usage: one paid use with its discount, one live hold'
);
reset role;
select set_config('request.jwt.claims', '', true);
select ok(
  exists (select 1 from public.audit_log where action = 'promo_code.paused' and actor_role = 'admin'),
  'pausing a code is audited with the admin'
);

-- ---------------------------------------------------------------- review fixes (2026-12-30)
insert into public.promo_codes (label, code, percent, starts_at) values
  ('Change', 'CHANGE10', 10, now() - interval '1 day'),
  ('Late', 'LATE30', 30, now() - interval '1 day'),
  ('Tiny', 'ONEPCT', 1, now() - interval '1 day'),
  ('Commission', 'COMM10', 10, now() - interval '1 day');
insert into public.promo_codes (label, code, percent, starts_at, scope) values
  ('Agency two', 'AGENCYTWO', 10, now() - interval '1 day', 'agencies');
insert into public.promo_code_targets (promo_code_id, agency_id)
  select id, 'a0000000-0000-4000-8000-000000001972' from public.promo_codes where code = 'AGENCYTWO';

-- Pay charges only the discount the code gives now.
insert into ids select 'h5', pg_temp.hold('f0000000-0000-4000-8000-000000001971', 2, 'promo-5');
select lives_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h5'), 'CHANGE10') $$, 'a 10% code applies');
update public.promo_codes set percent = 5 where code = 'CHANGE10';
select pg_temp.details((select id from ids where name = 'h5'), 'nour@example.com');
select throws_ok($$ select api.checkout_start_payment((select id from ids where name = 'h5'), 'fake', 3, 10, 3) $$,
  'P0001', 'promo_changed', 'Pay refuses a discount the code no longer gives');
select results_eq(
  $$ select discount_piasters from api.checkout_apply_promo((select id from ids where name = 'h5'), 'CHANGE10') $$,
  $$ values (14500) $$, 'applying it again takes the new 5%');
select lives_ok($$ select api.checkout_start_payment((select id from ids where name = 'h5'), 'fake', 3, 10, 3) $$,
  'and Pay goes ahead');

-- A payment XPay may still take counts as a use after its hold ended (no reuse by paying late).
insert into ids select 'h6', pg_temp.hold('f0000000-0000-4000-8000-000000001971', 1, 'promo-6');
select api.checkout_apply_promo((select id from ids where name = 'h6'), 'LATE30');
select pg_temp.details((select id from ids where name = 'h6'), 'late@example.com');
select lives_ok($$ select api.checkout_start_payment((select id from ids where name = 'h6'), 'fake', 3, 10, 3) $$,
  'the first booking reaches payment');
set local session_replication_role = replica;
update public.bookings set hold_expires_at = now() - interval '1 minute' where id = (select id from ids where name = 'h6');
set local session_replication_role = origin;
insert into ids select 'h7', pg_temp.hold('f0000000-0000-4000-8000-000000001971', 1, 'promo-7');
select pg_temp.details((select id from ids where name = 'h7'), 'late@example.com');
select throws_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h7'), 'LATE30') $$,
  'P0001', 'promo_not_eligible', 'a second booking cannot use the code while the first payment is still open');
set local session_replication_role = replica;
update public.payments set created_at = now() - interval '40 minutes' where booking_id = (select id from ids where name = 'h6');
set local session_replication_role = origin;
select lives_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h7'), 'LATE30') $$,
  'once that payment can no longer be taken, the use comes back');

-- Scope by agency, and a discount under one pound.
select throws_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h7'), 'AGENCYTWO') $$,
  'P0001', 'promo_not_for_trip', 'a code for another agency is refused');
select lives_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h2'), 'AGENCYTWO') $$,
  'and works on that agency''s trip');
set local session_replication_role = replica;
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area, status, first_published_at, published_at)
select 'c0000000-0000-4000-8000-000000001973', 'a0000000-0000-4000-8000-000000001971', d.id, 'promo-trip-tiny', 'promo-trip-tiny',
  'Summary', 'Description', 5000, 4, 'Dahab', 'published', now(), now()
from public.destinations d where d.slug = 'dahab';
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000001973', 'c0000000-0000-4000-8000-000000001973', now() + interval '10 days', 50);
set local session_replication_role = origin;
insert into ids select 'h8', pg_temp.hold('f0000000-0000-4000-8000-000000001973', 1, 'promo-8');
select throws_ok($$ select api.checkout_apply_promo((select id from ids where name = 'h8'), 'ONEPCT') $$,
  'P0001', 'promo_too_small', '1% of EGP 50 rounds to nothing and is refused');

-- Commission is taken from the full price the agency is owed.
insert into ids select 'h9', h.booking_id
  from api.checkout_create_hold('f0000000-0000-4000-8000-000000001971', 3, 0, encode(sha256(convert_to('promo-9', 'UTF8')), 'hex'), 'en', 10, 24, 10, 5, 1000, 24, null) h;
select api.checkout_apply_promo((select id from ids where name = 'h9'), 'COMM10');
select pg_temp.details((select id from ids where name = 'h9'), 'comm@example.com');
select is(pg_temp.pay((select id from ids where name = 'h9'), 'promo-9'), 'confirmed', 'a 10% commission booking with a code is paid');
select results_eq(
  $$ select gross_piasters, commission_piasters, amount_piasters from public.settlements where booking_id = (select id from ids where name = 'h9') $$,
  $$ values (435000, 43500, 391500) $$,
  'gross is the full EGP 4,350 and the 10% commission comes from it');

-- Removing needs a live hold.
set local session_replication_role = replica;
update public.bookings set hold_expires_at = now() - interval '1 minute' where id = (select id from ids where name = 'h7');
set local session_replication_role = origin;
select throws_ok($$ select api.checkout_remove_promo((select id from ids where name = 'h7')) $$,
  'P0001', 'hold_expired', 'an expired hold''s code is not removed');

-- The usage read is for admins only.
select throws_ok($$ select * from api.admin_promo_code_usage() $$, null, null, 'nobody but an admin reads the usage');

select * from finish();
rollback;
