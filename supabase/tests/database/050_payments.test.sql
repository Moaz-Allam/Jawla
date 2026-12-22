-- Spec 0004 slice 05, AC-18, AC-21 to AC-26, AC-29, AC-30, AC-32, rules 1, 2, 3, 5, 7: payments,
-- refunds, and payment events. Starting a payment (extension once, minimum window, attempts, the stale
-- CREATED cleanup), every outcome of applying a verified result, refunds (ours, matched by payment
-- intent, made in the dashboard), lookups and email marks, the guards, the purge skipping money in
-- motion, who may read what, the audit trail, and the recheck job. Races between sessions live in 051.
begin;
create extension if not exists pgtap with schema extensions;
select plan(105);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000005a1', 'admin.pay@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000005b1', 'agency.pay@test.local', 'authenticated', 'authenticated');

insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000051', 'pay-agency', 'Pay Agency');

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000005a1', 'admin', null, 'admin.pay@test.local', 'Admin Pay', false),
  ('00000000-0000-4000-8000-0000000005b1', 'agency', 'a0000000-0000-4000-8000-000000000051', 'agency.pay@test.local', 'Agency Pay', false);

insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area, extra_costs)
select 'c0000000-0000-4000-8000-000000000051', 'a0000000-0000-4000-8000-000000000051', d.id, 'pay-trip', 'Pay trip',
  'Summary', 'Description', 150000, 8, 'Dahab center', '[]'
from public.destinations d where d.slug = 'dahab';

insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  values
    ('media', 'trips/c0000000-0000-4000-8000-000000000051/e0000000-0000-4000-8000-000000000051.jpg', '{"mimetype": "image/jpeg", "size": 2000}')
) as f(bucket_id, name, metadata);
insert into public.trip_media (trip_id, kind, storage_path, width, height) values
  ('c0000000-0000-4000-8000-000000000051', 'photo', 'trips/c0000000-0000-4000-8000-000000000051/e0000000-0000-4000-8000-000000000051.jpg', 1600, 1200);
update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000000051';

-- d1 retries (brief test 4), d2 two seats (late, sold), d3 confirmations, d4 late with seats,
-- d5 cancelled, d6 moved, d7 left, d8 amount checks, d9 starts.
insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000000051', 'c0000000-0000-4000-8000-000000000051', now() + interval '5 days', 10),
  ('f0000000-0000-4000-8000-000000000052', 'c0000000-0000-4000-8000-000000000051', now() + interval '6 days', 2),
  ('f0000000-0000-4000-8000-000000000053', 'c0000000-0000-4000-8000-000000000051', now() + interval '7 days', 10),
  ('f0000000-0000-4000-8000-000000000054', 'c0000000-0000-4000-8000-000000000051', now() + interval '8 days', 10),
  ('f0000000-0000-4000-8000-000000000055', 'c0000000-0000-4000-8000-000000000051', now() + interval '9 days', 10),
  ('f0000000-0000-4000-8000-000000000056', 'c0000000-0000-4000-8000-000000000051', now() + interval '10 days', 10),
  ('f0000000-0000-4000-8000-000000000057', 'c0000000-0000-4000-8000-000000000051', now() + interval '11 days', 10),
  ('f0000000-0000-4000-8000-000000000058', 'c0000000-0000-4000-8000-000000000051', now() + interval '12 days', 10),
  ('f0000000-0000-4000-8000-000000000059', 'c0000000-0000-4000-8000-000000000051', now() + interval '13 days', 10);

-- A hold of adults only from its own address, with the pilot settings.
create function pg_temp.hold(p_dep uuid, p_adults integer, p_client text)
returns uuid language sql as $$
  select h.booking_id
  from api.checkout_create_hold(p_dep, p_adults, 0, repeat(p_client, 64), 'en', 10, 24, 10, 2, 0, 24, 'ph-anon-5') h
$$;

-- Valid details for every seat.
create function pg_temp.details(p_booking uuid)
returns void language sql as $$
  select api.checkout_save_details(p_booking, 'lead@example.com', '+201001234567', 'EG',
    (select jsonb_agg(jsonb_build_object('full_name', 'Traveler ' || n, 'type', 'adult'))
     from generate_series(1, (select b.adults from public.bookings b where b.id = p_booking)) n))
$$;

-- Pay start with the pilot settings (3 attempts, 10 minute extension, 3 minute minimum window).
create function pg_temp.start(p_booking uuid)
returns uuid language sql as $$
  select s.payment_id from api.checkout_start_payment(p_booking, 'fake', 3, 10, 3) s
$$;

create function pg_temp.session(p_payment uuid, p_session text)
returns text language sql as $$
  select api.checkout_payment_session(p_payment, p_session, 'https://pay.example/' || p_session)
$$;

create function pg_temp.paid(p_session text, p_amount integer, p_event text)
returns text language sql as $$
  select r.outcome from api.apply_payment_result(
    'fake', p_session, null, true, null, p_amount, 'EGP', 'pi_' || p_session, p_event, 'checkout.session.completed', false) r
$$;

create function pg_temp.failed(p_session text, p_reason text, p_event text)
returns text language sql as $$
  select r.outcome from api.apply_payment_result(
    'fake', p_session, null, false, p_reason, null, null, null, p_event, 'checkout.session.expired', false) r
$$;

-- Time passing, written directly (replica mode skips the guards and the audit trigger).
create function pg_temp.set_hold(p_booking uuid, p_expires timestamptz)
returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  update public.bookings set hold_expires_at = p_expires where id = p_booking;
  set local session_replication_role = origin;
end;
$$;

create function pg_temp.age_payment(p_payment uuid, p_age interval)
returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  update public.payments set created_at = now() - p_age where id = p_payment;
  set local session_replication_role = origin;
end;
$$;

create function pg_temp.seats(p_dep uuid)
returns table (confirmed integer, held integer, available integer) language sql security definer as $$
  select c.confirmed, c.held, c.available from private.departure_seat_counts(p_dep) c
$$;

-- The DETAIL of the error a statement raises, or null when it succeeds.
create function pg_temp.error_detail(q text) returns text language plpgsql as $$
declare
  d text;
begin
  execute q;
  return null;
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return d;
end;
$$;

create temporary table ids (name text primary key, id uuid);
create temporary table result (outcome text, booking_id uuid, payment_id uuid, refund_id uuid, reason text,
  newly_confirmed boolean, trip_hidden boolean, email_confirmation_due boolean, email_ops_due boolean, email_refund_due boolean);
grant all on ids, result to service_role, authenticated;

-- ---------------------------------------------------------------- privileges (AC-18, rule 3)
select ok(
  not has_table_privilege('anon', 'public.payments', 'select')
  and not has_table_privilege('anon', 'public.refunds', 'select')
  and not has_table_privilege('anon', 'public.payment_events', 'select'),
  'anon cannot read payments, refunds, or payment events'
);
select ok(
  not has_table_privilege('authenticated', 'public.payments', 'insert')
  and not has_table_privilege('authenticated', 'public.payments', 'update')
  and not has_table_privilege('authenticated', 'public.refunds', 'insert')
  and not has_table_privilege('authenticated', 'public.refunds', 'update')
  and not has_table_privilege('authenticated', 'public.payment_events', 'insert'),
  'no signed in user writes payments, refunds, or events directly'
);
select ok(
  has_table_privilege('service_role', 'public.payments', 'select')
  and has_table_privilege('service_role', 'public.refunds', 'select')
  and has_table_privilege('service_role', 'public.payment_events', 'select')
  and not has_table_privilege('service_role', 'public.payments', 'insert')
  and not has_table_privilege('service_role', 'public.payments', 'update')
  and not has_table_privilege('service_role', 'public.refunds', 'update')
  and not has_table_privilege('service_role', 'public.payment_events', 'insert'),
  'the server reads them and writes only through the functions'
);
select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'api'
       and p.proname in ('checkout_start_payment', 'checkout_payment_session', 'checkout_payment_failed',
         'apply_payment_result', 'apply_refund_result', 'refund_requested', 'refund_request_failed',
         'checkout_claim_lookup', 'checkout_mark_email_sent')
       and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
            or not has_function_privilege('service_role', p.oid, 'execute')) $$,
  'only the server runs the payment functions (nobody confirms a booking from the browser)'
);
select ok(
  not has_function_privilege('service_role', 'private.reconcile_tick()', 'execute')
  and not has_function_privilege('authenticated', 'private.guard_payments()', 'execute')
  and not has_function_privilege('service_role', 'private.reopen_hold(uuid)', 'execute'),
  'the recheck tick, the guards, and the helpers are not callable through the API'
);

-- ---------------------------------------------------------------- start a payment (AC-21)
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;

insert into ids values ('b1', pg_temp.hold('f0000000-0000-4000-8000-000000000051', 2, '1'));
select throws_ok(
  $$ select pg_temp.start((select id from ids where name = 'b1')) $$,
  'P0001', 'invalid_state', 'payment needs the traveler details first'
);
select pg_temp.details((select id from ids where name = 'b1'));
reset role; select pg_temp.set_hold((select id from ids where name = 'b1'), now() + interval '2 minutes'); set local role service_role;
insert into ids values ('p1', pg_temp.start((select id from ids where name = 'b1')));
select results_eq(
  $$ select provider, status, amount_piasters, currency, provider_session_id from public.payments
     where id = (select id from ids where name = 'p1') $$,
  $$ values ('fake', 'CREATED', 300000, 'EGP', null::text) $$,
  'a CREATED payment for exactly the booking total'
);
-- The extension starts from the clock at the pay start (after its lock), so it lies between this
-- transaction's start and the current clock, plus 10 minutes.
select results_eq(
  $$ select status, hold_extended,
       hold_expires_at between now() + interval '10 minutes' and clock_timestamp() + interval '10 minutes'
     from public.bookings where id = (select id from ids where name = 'b1') $$,
  $$ values ('PAYMENT_PENDING', true, true) $$,
  'the booking moves to PAYMENT_PENDING and the hold is extended once to 10 minutes from now'
);
select throws_ok(
  $$ select pg_temp.start((select id from ids where name = 'b1')) $$,
  'P0001', 'invalid_state', 'only one payment is open at a time'
);
select is(pg_temp.session((select id from ids where name = 'p1'), 'cs_b1_1'), 'PENDING', 'the session moves the payment to PENDING');
select results_eq(
  $$ select status, provider_session_id, checkout_url from public.payments where id = (select id from ids where name = 'p1') $$,
  $$ values ('PENDING', 'cs_b1_1', 'https://pay.example/cs_b1_1') $$,
  'the session id and its URL are stored for "Continue to payment"'
);

-- Brief test 4: the payment fails, the booking returns to its hold, a retry is possible.
select is(pg_temp.failed('cs_b1_1', 'expired', 'evt_b1_1'), 'failed', 'an expired session fails the payment');
select results_eq(
  $$ select p.status, p.failure_reason, b.status from public.payments p join public.bookings b on b.id = p.booking_id
     where p.id = (select id from ids where name = 'p1') $$,
  $$ values ('FAILED', 'expired', 'CHECKOUT_HOLD') $$,
  'the payment is FAILED and the booking is back in CHECKOUT_HOLD'
);
select is((select available from pg_temp.seats('f0000000-0000-4000-8000-000000000051')), 8, 'the seats stay held while the hold lasts');

reset role; select pg_temp.set_hold((select id from ids where name = 'b1'), now() + interval '5 minutes'); set local role service_role;
insert into ids values ('p1b', pg_temp.start((select id from ids where name = 'b1')));
select is(
  (select hold_expires_at from public.bookings where id = (select id from ids where name = 'b1')),
  now() + interval '5 minutes',
  'a retry never extends the hold again'
);
select pg_temp.session((select id from ids where name = 'p1b'), 'cs_b1_2');
select pg_temp.failed('cs_b1_2', 'cancelled', 'evt_b1_2');
reset role; select pg_temp.set_hold((select id from ids where name = 'b1'), now() + interval '2 minutes'); set local role service_role;
select throws_ok(
  $$ select pg_temp.start((select id from ids where name = 'b1')) $$,
  'P0001', 'payment_window_too_short', 'a retry with under 3 minutes left is refused'
);
reset role; select pg_temp.set_hold((select id from ids where name = 'b1'), now() + interval '5 minutes'); set local role service_role;
insert into ids values ('p1c', pg_temp.start((select id from ids where name = 'b1')));
select pg_temp.session((select id from ids where name = 'p1c'), 'cs_b1_3');
select pg_temp.failed('cs_b1_3', 'provider_failed', 'evt_b1_3');
select throws_ok(
  $$ select pg_temp.start((select id from ids where name = 'b1')) $$,
  'P0001', 'payment_attempts_exhausted', 'a fourth payment that would reach the provider is refused'
);
select is(
  pg_temp.error_detail($$ select pg_temp.start((select id from ids where name = 'b1')) $$)::jsonb ->> 'max',
  '3',
  'the refusal names the limit'
);
reset role; select pg_temp.set_hold((select id from ids where name = 'b1'), now() - interval '1 second'); set local role service_role;
select results_eq(
  $$ select status, (select available from pg_temp.seats('f0000000-0000-4000-8000-000000000051'))
     from public.bookings where id = (select id from ids where name = 'b1') $$,
  $$ values ('CHECKOUT_HOLD', 10) $$,
  'brief test 4: once the hold ends the seats return and nothing was confirmed'
);
select throws_ok(
  $$ select pg_temp.start((select id from ids where name = 'b1')) $$,
  'P0001', 'hold_expired', 'no payment starts after the hold ended'
);

-- Attempts that never reached the provider do not count.
insert into ids values ('b2', pg_temp.hold('f0000000-0000-4000-8000-000000000059', 1, '2'));
select pg_temp.details((select id from ids where name = 'b2'));
select api.checkout_payment_failed(pg_temp.start((select id from ids where name = 'b2')), 'provider_error') from generate_series(1, 3);
select results_eq(
  $$ select count(*)::int, min(status), min(failure_reason) from public.payments where booking_id = (select id from ids where name = 'b2') $$,
  $$ values (3, 'FAILED', 'provider_error') $$,
  'three attempts failed before the provider created a session'
);
select lives_ok(
  $$ select pg_temp.start((select id from ids where name = 'b2')) $$,
  'they do not use up the 3 attempts'
);
select is(
  api.checkout_payment_failed((select id from public.payments where booking_id = (select id from ids where name = 'b2') and status = 'CREATED'), 'provider_error'),
  true,
  'checkout_payment_failed ends an open payment'
);
select is(
  api.checkout_payment_failed((select id from public.payments where booking_id = (select id from ids where name = 'b2') limit 1), 'provider_error'),
  false,
  'and changes nothing on a payment that is no longer open'
);

-- A payment left CREATED by a crash is failed by the next attempt after 60 seconds.
insert into ids values ('b4', pg_temp.hold('f0000000-0000-4000-8000-000000000059', 1, '4'));
select pg_temp.details((select id from ids where name = 'b4'));
insert into ids values ('p4', pg_temp.start((select id from ids where name = 'b4')));
select throws_ok(
  $$ select pg_temp.start((select id from ids where name = 'b4')) $$,
  'P0001', 'invalid_state', 'a fresh CREATED payment still counts as open'
);
reset role; select pg_temp.age_payment((select id from ids where name = 'p4'), interval '61 seconds'); set local role service_role;
insert into ids values ('p4b', pg_temp.start((select id from ids where name = 'b4')));
select results_eq(
  $$ select status, failure_reason from public.payments where id = (select id from ids where name = 'p4') $$,
  $$ values ('FAILED', 'provider_error') $$,
  'a CREATED payment older than 60 seconds is failed as provider_error'
);
select is(
  (select status from public.payments where id = (select id from ids where name = 'p4b')),
  'CREATED',
  'and the new attempt goes ahead'
);

-- ---------------------------------------------------------------- confirm (AC-22, AC-23)
insert into ids values ('b5', pg_temp.hold('f0000000-0000-4000-8000-000000000053', 2, '5'));
select pg_temp.details((select id from ids where name = 'b5'));
insert into ids values ('p5', pg_temp.start((select id from ids where name = 'b5')));
select pg_temp.session((select id from ids where name = 'p5'), 'cs_happy');
insert into result select * from api.apply_payment_result(
  'fake', 'cs_happy', null, true, null, 300000, 'EGP', 'pi_cs_happy', 'evt_happy', 'checkout.session.completed', false);
select results_eq(
  $$ select outcome, booking_id, payment_id, refund_id, newly_confirmed, trip_hidden,
       email_confirmation_due, email_ops_due, email_refund_due from result $$,
  $$ select 'confirmed', (select id from ids where name = 'b5'), (select id from ids where name = 'p5'), null::uuid,
       true, false, true, true, false $$,
  'a verified paid session for the total during the hold confirms the booking'
);
select results_eq(
  $$ select status, confirmed_at, client_hash from public.bookings where id = (select id from ids where name = 'b5') $$,
  $$ values ('CONFIRMED', now(), null::text) $$,
  'the booking is CONFIRMED with its time, and the address hash is cleared'
);
select results_eq(
  $$ select status, paid_amount_piasters, paid_currency, provider_payment_id, paid_at
     from public.payments where id = (select id from ids where name = 'p5') $$,
  $$ values ('PAID', 300000, 'EGP', 'pi_cs_happy', now()) $$,
  'the payment is PAID with what was captured and the payment intent for refunds'
);
select results_eq(
  $$ select * from pg_temp.seats('f0000000-0000-4000-8000-000000000053') $$,
  $$ values (2, 0, 8) $$,
  'the seats move from held to confirmed (brief test 1 after payment)'
);
select results_eq(
  $$ select event_type, payment_id, outcome, processed_at is not null from public.payment_events where event_id = 'evt_happy' $$,
  $$ values ('checkout.session.completed', (select id from ids where name = 'p5'), 'applied', true) $$,
  'the event is recorded once, without its body'
);
delete from result;
insert into result select * from api.apply_payment_result(
  'fake', 'cs_happy', null, true, null, 300000, 'EGP', 'pi_cs_happy', 'evt_happy', 'checkout.session.completed', false);
select results_eq(
  $$ select outcome, newly_confirmed, email_confirmation_due from result $$,
  $$ values ('noop', false, true) $$,
  'a replayed event changes nothing but still reports the email that is due'
);
select is(pg_temp.paid('cs_happy', 300000, null), 'noop', 'a lookup with the same answer changes nothing');
select is(pg_temp.failed('cs_happy', 'expired', 'evt_happy_late'), 'noop', 'a late expiry never undoes a payment');
select is(
  (select outcome from public.payment_events where event_id = 'evt_happy_late'),
  'ignored',
  'and is recorded as ignored'
);
select lives_ok(
  $$ select api.checkout_mark_email_sent((select id from ids where name = 'b5'), 'confirmation') $$,
  'the confirmation email is marked sent'
);
delete from result;
insert into result select * from api.apply_payment_result(
  'fake', 'cs_happy', null, true, null, 300000, 'EGP', null, null, null, null);
select results_eq(
  $$ select email_confirmation_due, email_ops_due from result $$,
  $$ values (false, true) $$,
  'after the mark, only the ops email is still due'
);
select throws_ok(
  $$ select api.checkout_mark_email_sent((select id from ids where name = 'b5'), 'other') $$,
  'P0001', 'invalid_settings', 'only the three email kinds exist'
);

-- Paid after we marked it FAILED (an expire racing a payment), while the hold lasts: confirmed.
insert into ids values ('b7', pg_temp.hold('f0000000-0000-4000-8000-000000000053', 1, '7'));
select pg_temp.details((select id from ids where name = 'b7'));
select pg_temp.session(pg_temp.start((select id from ids where name = 'b7')), 'cs_failed_then_paid');
select pg_temp.failed('cs_failed_then_paid', 'replaced', 'evt_ftp_1');
select is(pg_temp.paid('cs_failed_then_paid', 150000, 'evt_ftp_2'), 'confirmed', 'a payment we marked FAILED but XPay took is confirmed');
select is(
  (select status from public.payments where provider_session_id = 'cs_failed_then_paid'),
  'PAID',
  'the payment went FAILED -> PAID'
);

-- A second paid session for a booking already confirmed (two tabs): refunded, booking unchanged.
insert into ids values ('b6', pg_temp.hold('f0000000-0000-4000-8000-000000000053', 1, '6'));
select pg_temp.details((select id from ids where name = 'b6'));
select pg_temp.session(pg_temp.start((select id from ids where name = 'b6')), 'cs_dup_a');
select pg_temp.failed('cs_dup_a', 'replaced', 'evt_dup_1');
select pg_temp.session(pg_temp.start((select id from ids where name = 'b6')), 'cs_dup_b');
select pg_temp.paid('cs_dup_b', 150000, 'evt_dup_2');
delete from result;
insert into result select * from api.apply_payment_result(
  'fake', 'cs_dup_a', null, true, null, 150000, 'EGP', 'pi_cs_dup_a', 'evt_dup_3', 'checkout.session.completed', false);
select results_eq(
  $$ select outcome, reason, refund_id is not null, email_refund_due from result $$,
  $$ values ('refund_needed', 'duplicate_payment', true, false) $$,
  'AC-26: the duplicate payment is refunded'
);
select results_eq(
  $$ select b.status, r.status, r.amount_piasters, r.reason, p.status
     from public.refunds r join public.payments p on p.id = r.payment_id join public.bookings b on b.id = r.booking_id
     where p.provider_session_id = 'cs_dup_a' $$,
  $$ values ('CONFIRMED', 'REFUND_PENDING', 150000, 'duplicate_payment', 'REFUND_PENDING') $$,
  'the booking stays confirmed; the refund and its payment are REFUND_PENDING'
);

-- Metadata match: the event arrives before the session id was stored.
insert into ids values ('b16', pg_temp.hold('f0000000-0000-4000-8000-000000000053', 1, 'a'));
select pg_temp.details((select id from ids where name = 'b16'));
insert into ids values ('p16', pg_temp.start((select id from ids where name = 'b16')));
select is(
  (select r.outcome from api.apply_payment_result('fake', 'cs_meta', (select id from ids where name = 'p16'), true, null,
     150000, 'EGP', 'pi_cs_meta', 'evt_meta', 'checkout.session.completed', false) r),
  'confirmed',
  'an event is matched by the payment id in its metadata'
);
select is(
  pg_temp.session((select id from ids where name = 'p16'), 'cs_meta'),
  'PAID',
  'the late session call learns the payment was already paid'
);
select results_eq(
  $$ select provider_session_id, checkout_url from public.payments where id = (select id from ids where name = 'p16') $$,
  $$ values ('cs_meta', 'https://pay.example/cs_meta') $$,
  'and both ids are stored'
);
select throws_ok(
  $$ select r.outcome from api.apply_payment_result('fake', 'cs_unknown', null, true, null, 100, 'EGP', null,
       'evt_unknown', 'checkout.session.completed', false) r $$,
  'P0001', 'payment_not_found', 'an event matching no payment is refused'
);
select is((select count(*)::int from public.payment_events where event_id = 'evt_unknown'), 0, 'and not recorded, so a later delivery is processed');
select throws_ok(
  $$ select r.outcome from api.apply_payment_result('fake', 'cs_happy', null, true, null, null, null, null, null, null, null) r $$,
  'P0001', 'invalid_result', 'a lookup without the paid amount never confirms'
);

-- ---------------------------------------------------------------- late payments and refunds (AC-24, Q13)
insert into ids values ('b8', pg_temp.hold('f0000000-0000-4000-8000-000000000054', 2, '8'));
select pg_temp.details((select id from ids where name = 'b8'));
select pg_temp.session(pg_temp.start((select id from ids where name = 'b8')), 'cs_late_ok');
reset role; select pg_temp.set_hold((select id from ids where name = 'b8'), now() - interval '1 minute'); set local role service_role;
select is(pg_temp.paid('cs_late_ok', 300000, 'evt_late_ok'), 'confirmed', 'paid after the hold ended with the seats still free: confirmed');

insert into ids values ('b9', pg_temp.hold('f0000000-0000-4000-8000-000000000052', 2, '9'));
select pg_temp.details((select id from ids where name = 'b9'));
select pg_temp.session(pg_temp.start((select id from ids where name = 'b9')), 'cs_late_sold');
reset role; select pg_temp.set_hold((select id from ids where name = 'b9'), now() - interval '1 minute'); set local role service_role;
select lives_ok(
  $$ select pg_temp.hold('f0000000-0000-4000-8000-000000000052', 2, 'b') $$,
  'someone else holds the two seats meanwhile'
);
delete from result;
insert into result select * from api.apply_payment_result(
  'fake', 'cs_late_sold', null, true, null, 300000, 'EGP', 'pi_cs_late_sold', 'evt_late_sold', 'checkout.session.completed', false);
select results_eq(
  $$ select outcome, reason, newly_confirmed, email_confirmation_due, email_ops_due, email_refund_due from result $$,
  $$ values ('refund_needed', 'seats_unavailable', false, false, true, true) $$,
  'paid after the hold ended with the seats gone: refund'
);
select results_eq(
  $$ select status, cancelled_by, cancellation_reason, cancelled_at, client_hash from public.bookings where id = (select id from ids where name = 'b9') $$,
  $$ values ('ADMIN_CANCELLED', 'system', 'seats_unavailable', now(), null::text) $$,
  'the booking is ADMIN_CANCELLED by system with the reason'
);
select results_eq(
  $$ select r.status, r.amount_piasters, r.currency, r.reason, r.provider_refund_id, r.created_by, p.status
     from public.refunds r join public.payments p on p.id = r.payment_id
     where r.booking_id = (select id from ids where name = 'b9') $$,
  $$ values ('REFUND_PENDING', 300000, 'EGP', 'seats_unavailable', null::text, null::uuid, 'REFUND_PENDING') $$,
  'a refund for everything captured is REFUND_PENDING, as is the payment'
);
select results_eq(
  $$ select * from pg_temp.seats('f0000000-0000-4000-8000-000000000052') $$,
  $$ values (0, 2, 0) $$,
  'never oversold: the other hold keeps the two seats'
);
select is(
  (select r.refund_id from api.apply_payment_result('fake', 'cs_late_sold', null, true, null, 300000, 'EGP', null, null, null, null) r),
  (select id from public.refunds where booking_id = (select id from ids where name = 'b9')),
  'until it was requested, the refund is handed back on every delivery'
);

-- The departure changed since the hold: cancelled, moved, or already left.
insert into ids values ('b11', pg_temp.hold('f0000000-0000-4000-8000-000000000055', 1, 'c'));
select pg_temp.details((select id from ids where name = 'b11'));
select pg_temp.session(pg_temp.start((select id from ids where name = 'b11')), 'cs_cancelled_dep');
reset role; select pg_temp.set_hold((select id from ids where name = 'b11'), now() - interval '1 minute'); set local role service_role;
insert into ids values ('b12', pg_temp.hold('f0000000-0000-4000-8000-000000000056', 1, 'd'));
select pg_temp.details((select id from ids where name = 'b12'));
select pg_temp.session(pg_temp.start((select id from ids where name = 'b12')), 'cs_moved_dep');
reset role; select pg_temp.set_hold((select id from ids where name = 'b12'), now() - interval '1 minute'); set local role service_role;
insert into ids values ('b13', pg_temp.hold('f0000000-0000-4000-8000-000000000057', 1, 'e'));
select pg_temp.details((select id from ids where name = 'b13'));
select pg_temp.session(pg_temp.start((select id from ids where name = 'b13')), 'cs_left_dep');

reset role;
update public.departures set status = 'cancelled' where id = 'f0000000-0000-4000-8000-000000000055';
update public.departures set departs_at = departs_at + interval '2 hours' where id = 'f0000000-0000-4000-8000-000000000056';
set local session_replication_role = replica;
update public.departures set departs_at = now() - interval '1 hour' where id = 'f0000000-0000-4000-8000-000000000057';
update public.bookings set departs_at = now() - interval '1 hour' where id = (select id from ids where name = 'b13');
set local session_replication_role = origin;
set local role service_role;

select is(
  (select r.reason from api.apply_payment_result('fake', 'cs_cancelled_dep', null, true, null, 150000, 'EGP', 'pi_cs_cancelled_dep', 'evt_cd', null, false) r),
  'departure_unavailable',
  'a cancelled departure is refunded'
);
select is(
  (select r.reason from api.apply_payment_result('fake', 'cs_moved_dep', null, true, null, 150000, 'EGP', 'pi_cs_moved_dep', 'evt_md', null, false) r),
  'departure_unavailable',
  'a departure moved since the hold is refunded'
);
select is(
  (select r.reason from api.apply_payment_result('fake', 'cs_left_dep', null, true, null, 150000, 'EGP', 'pi_cs_left_dep', 'evt_ld', null, false) r),
  'departure_unavailable',
  'a departure that has already left is refunded'
);

-- Amount or currency different from the booking: refunded for exactly what was captured.
insert into ids values ('b14', pg_temp.hold('f0000000-0000-4000-8000-000000000058', 2, 'f'));
select pg_temp.details((select id from ids where name = 'b14'));
select pg_temp.session(pg_temp.start((select id from ids where name = 'b14')), 'cs_short');
select is(pg_temp.paid('cs_short', 299900, 'evt_short'), 'refund_needed', 'a different paid amount is never confirmed');
select results_eq(
  $$ select b.status, b.cancellation_reason, r.amount_piasters, r.currency, p.paid_amount_piasters
     from public.refunds r join public.bookings b on b.id = r.booking_id join public.payments p on p.id = r.payment_id
     where p.provider_session_id = 'cs_short' $$,
  $$ values ('ADMIN_CANCELLED', 'amount_mismatch', 299900, 'EGP', 299900) $$,
  'the refund returns exactly the captured amount'
);
insert into ids values ('b15', pg_temp.hold('f0000000-0000-4000-8000-000000000058', 1, '0'));
select pg_temp.details((select id from ids where name = 'b15'));
select pg_temp.session(pg_temp.start((select id from ids where name = 'b15')), 'cs_usd');
select is(
  (select r.reason from api.apply_payment_result('fake', 'cs_usd', null, true, null, 150000, 'USD', 'pi_cs_usd', 'evt_usd', null, false) r),
  'amount_mismatch',
  'a different currency is never confirmed either'
);
select is(
  (select currency from public.refunds r where r.booking_id = (select id from ids where name = 'b15')),
  'USD',
  'and is refunded in the currency captured'
);

-- ---------------------------------------------------------------- refund results (AC-24)
insert into ids select 'r9', id from public.refunds where booking_id = (select id from ids where name = 'b9');
select lives_ok(
  $$ select api.refund_requested((select id from ids where name = 'r9'), 're_late_sold') $$,
  'the provider''s refund id is recorded'
);
select results_eq(
  $$ select provider_refund_id, requested_at from public.refunds where id = (select id from ids where name = 'r9') $$,
  $$ values ('re_late_sold', now()) $$,
  'with the first request time'
);
select throws_ok(
  $$ select api.refund_requested((select id from ids where name = 'r9'), 're_other') $$,
  'P0001', 'invalid_state', 'a refund never changes provider id'
);
select results_eq(
  $$ select r.outcome, r.booking_id from api.apply_refund_result('fake', 're_late_sold', null, true, 'evt_rf_1', 'charge.refunded', false) r $$,
  $$ values ('refunded', (select id from ids where name = 'b9')) $$,
  'XPay''s confirmation completes the refund'
);
select results_eq(
  $$ select r.status, r.refunded_at, p.status from public.refunds r join public.payments p on p.id = r.payment_id
     where r.id = (select id from ids where name = 'r9') $$,
  $$ values ('REFUNDED', now(), 'REFUNDED') $$,
  'refund and payment are REFUNDED'
);
select is(
  (select r.outcome from api.apply_refund_result('fake', 're_late_sold', null, true, 'evt_rf_1', 'charge.refunded', false) r),
  'noop',
  'a replayed refund event changes nothing'
);

insert into ids select 'r11', id from public.refunds where booking_id = (select id from ids where name = 'b11');
select is(api.refund_request_failed((select id from ids where name = 'r11')), now(), 'a failed request returns the first request time');
select results_eq(
  $$ select requested_at, last_error_at, provider_refund_id from public.refunds where id = (select id from ids where name = 'r11') $$,
  $$ values (now(), now(), null::text) $$,
  'and records the error'
);
select is(
  (select r.outcome from api.apply_refund_result('fake', 're_found_later', 'pi_cs_cancelled_dep', true, 'evt_rf_2', 'charge.refunded', false) r),
  'refunded',
  'a refund we never got an id for is matched by its payment intent'
);
select results_eq(
  $$ select status, provider_refund_id from public.refunds where id = (select id from ids where name = 'r11') $$,
  $$ values ('REFUNDED', 're_found_later') $$,
  'and gets the provider''s id'
);

select is(
  (select r.outcome from api.apply_refund_result('fake', 're_short', 'pi_cs_short', false, 'evt_rf_3', 'refund.created', false) r),
  'recorded',
  'refund.created only records the provider''s id'
);
select is(
  (select r.status from public.refunds r join public.payments p on p.id = r.payment_id where p.provider_session_id = 'cs_short'),
  'REFUND_PENDING',
  'the refund stays pending until XPay confirms it'
);

-- A refund made by hand in the XPay dashboard on a confirmed booking.
select is(
  (select r.outcome from api.apply_refund_result('fake', 're_manual', 'pi_cs_happy', true, 'evt_rf_4', 'charge.refunded', false) r),
  'refunded',
  'a manual dashboard refund is recognized by its payment'
);
select results_eq(
  $$ select r.status, r.amount_piasters, r.reason, r.created_by, p.status, b.status
     from public.refunds r join public.payments p on p.id = r.payment_id join public.bookings b on b.id = r.booking_id
     where p.id = (select id from ids where name = 'p5') $$,
  $$ values ('REFUNDED', 300000, null::text, null::uuid, 'REFUNDED', 'CONFIRMED') $$,
  'it creates the missing refund record; the booking itself is not changed here (position 10)'
);
select throws_ok(
  $$ select r.outcome from api.apply_refund_result('fake', 're_nobody', 'pi_nobody', true, 'evt_rf_5', null, false) r $$,
  'P0001', 'payment_not_found', 'a refund matching no payment is refused'
);

-- ---------------------------------------------------------------- lookups (AC-27)
select is(api.checkout_claim_lookup((select id from ids where name = 'p4b'), 5), true, 'the first lookup is allowed');
select is(api.checkout_claim_lookup((select id from ids where name = 'p4b'), 5), false, 'a second one within 5 seconds is not');

-- ---------------------------------------------------------------- guards (rule 5)
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok(
  $$ update public.payments set status = 'PAID' where id = (select id from ids where name = 'p4b') $$,
  'P0001', 'invalid_transition', 'CREATED never jumps to PAID, even for the database owner'
);
select throws_ok(
  $$ update public.bookings set status = 'CONFIRMED' where id = (select id from ids where name = 'b4') $$,
  'P0001', 'invalid_transition', 'a booking is confirmed only with a paid payment'
);
select throws_ok(
  $$ update public.payments set amount_piasters = 1 where id = (select id from ids where name = 'p5') $$,
  'P0001', 'immutable_column', 'a payment''s amount never changes'
);
select throws_ok(
  $$ update public.refunds set amount_piasters = 1 where id = (select id from ids where name = 'r9') $$,
  'P0001', 'immutable_column', 'a refund''s amount never changes'
);
select throws_ok(
  $$ update public.refunds set status = 'REFUND_PENDING' where id = (select id from ids where name = 'r9') $$,
  'P0001', 'invalid_transition', 'a completed refund is final'
);
select throws_ok(
  $$ delete from public.payments where id = (select id from ids where name = 'p5') $$,
  '42501', null, 'payments are never deleted'
);
select throws_ok(
  $$ insert into public.payments (booking_id, provider, status, amount_piasters)
     values ((select id from ids where name = 'b5'), 'fake', 'CREATED', 300000) $$,
  'P0001', 'invalid_state', 'no payment starts for a booking that is not an active hold'
);
select throws_ok(
  $$ update public.bookings set cancellation_reason = 'changed' where id = (select id from ids where name = 'b9') $$,
  'P0001', 'immutable_column', 'the cancellation reason never changes afterwards'
);

-- ---------------------------------------------------------------- purge skips money in motion (AC-17)
reset role; select pg_temp.set_hold((select id from ids where name = 'b1'), now() - interval '8 days'); set local role service_role;
reset role; select pg_temp.set_hold((select id from ids where name = 'b4'), now() - interval '8 days'); reset role;
select is(private.purge_abandoned_checkouts(7), 1, 'the purge erases one booking');
select results_eq(
  $$ select reference is not null, lead_email, details_erased_at is not null from public.bookings
     where id = (select id from ids where name = 'b1') $$,
  $$ values (true, null::text, true) $$,
  'a booking whose payments all failed loses its details'
);
select is(
  (select lead_email from public.bookings where id = (select id from ids where name = 'b4')),
  'lead@example.com',
  'a booking with a payment still open keeps them'
);

-- ---------------------------------------------------------------- reads (AC-18)
-- Spec 0011: an admin session passed the authenticator (aal2) and still exists in auth.sessions.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000005a1', '00000000-0000-4000-8000-0000000005a1', now(), now(), 'aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000005a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000005a1"}', true);
set local role authenticated;
select ok(
  exists (select 1 from public.payments) and exists (select 1 from public.refunds) and exists (select 1 from public.payment_events),
  'an admin reads payments, refunds, and events'
);
select throws_ok(
  $$ update public.payments set last_checked_at = now() $$,
  '42501', null, 'an admin cannot change payments'
);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000005b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select ok(
  not exists (select 1 from public.payments) and not exists (select 1 from public.refunds)
  and not exists (select 1 from public.payment_events),
  'an agency user reads none of them (position 07)'
);
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select id from public.payments $$, '42501', null, 'anon cannot read payments');
reset role;
select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------- audit (AC-32, rule 7)
select results_eq(
  $$ select action from public.audit_log where entity_type = 'booking' and entity_id = (select id::text from ids where name = 'b1')
     order by id $$,
  $$ values ('booking.payment_pending'), ('booking.checkout_hold'), ('booking.payment_pending'), ('booking.checkout_hold'),
       ('booking.payment_pending'), ('booking.checkout_hold') $$,
  'every booking status change is audited'
);
select results_eq(
  $$ select action, new_value from public.audit_log where entity_type = 'booking' and entity_id = (select id::text from ids where name = 'b9')
     order by id $$,
  $$ values ('booking.payment_pending', '{"status": "PAYMENT_PENDING"}'::jsonb),
       ('booking.admin_cancelled', '{"status": "ADMIN_CANCELLED", "cancellation_reason": "seats_unavailable"}'::jsonb) $$,
  'a refunded booking is audited as admin_cancelled with its reason'
);
select results_eq(
  $$ select action from public.audit_log where entity_type = 'payment' and entity_id = (select id::text from ids where name = 'p5')
     order by id $$,
  $$ values ('payment.created'), ('payment.pending'), ('payment.paid'), ('payment.refund_pending'), ('payment.refunded') $$,
  'every payment status change is audited'
);
select results_eq(
  $$ select action from public.audit_log where entity_type = 'refund' and entity_id = (select id::text from ids where name = 'r9')
     order by id $$,
  $$ values ('refund.created'), ('refund.refunded') $$,
  'refunds are audited when created and when completed'
);
select is(
  (select count(*)::int from public.audit_log where entity_type = 'booking' and action = 'booking.confirmed'
     and entity_id = (select id::text from ids where name = 'b5')),
  1,
  'a replayed confirmation is not audited twice'
);
select is_empty(
  $$ select id from public.audit_log where entity_type in ('booking', 'payment', 'refund')
     and (actor_role <> 'system' or actor_user_id is not null) $$,
  'the tourist and webhook paths are audited as system'
);
select is_empty(
  $$ select id from public.audit_log where entity_type in ('booking', 'payment', 'refund')
     and (coalesce(old_value::text, '') || coalesce(new_value::text, '')) ~ '(@|lead_|full_name|\+20)' $$,
  'no personal data in audit values'
);

-- ---------------------------------------------------------------- recheck job (AC-30)
select is(private.reconcile_tick(), null, 'without Vault entries the recheck does nothing (local and CI stay quiet)');
select vault.create_secret('https://leal.example/api/cron/reconcile-payments', 'reconcile_url');
select vault.create_secret('test-cron-secret', 'reconcile_secret');
select is(private.reconcile_tick() is not null, private.recheck_has_work(),
  'with both entries it queues one request through pg_net when there is work (182 covers the work check)');
select results_eq(
  $$ select schedule, command from cron.job where jobname = 'reconcile-payments' $$,
  $$ values ('7 * * * *', 'select private.reconcile_tick()') $$,
  'the recheck runs hourly (owner 2026-12-17; the webhook is the primary path)'
);

select * from finish();
rollback;
