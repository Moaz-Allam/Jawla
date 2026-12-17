-- Owner 2026-12-17 (Vercel CPU): background jobs post the app only when there is work. The payment
-- recheck runs hourly and only when `private.recheck_has_work()` finds something its route would act
-- on; the rates refresh only once the feed's next update time has passed; the review email job only
-- when a request is due.
--
-- Fixtures are written with triggers and foreign keys off (`session_replication_role = replica`):
-- this file tests which rows count as work, not how rows get there (050 covers that).
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

set local session_replication_role = replica;
delete from public.refunds;
delete from public.payments;
delete from public.bookings;
delete from public.fx_rates;

-- A payment of a made up booking (foreign keys are off).
create function pg_temp.payment(
  p_status text,
  p_created timestamptz,
  p_checked timestamptz default null,
  p_failed timestamptz default null,
  p_reason text default null
) returns uuid language sql as $$
  insert into public.payments (booking_id, provider, provider_session_id, status, amount_piasters,
    created_at, last_checked_at, failed_at, failure_reason)
  values (gen_random_uuid(), 'xpay', 'sess-' || gen_random_uuid(), p_status, 150000,
    p_created, p_checked, p_failed, p_reason)
  returning id
$$;

-- A booking in a state, with its email marks.
create function pg_temp.booking(
  p_status text,
  p_at timestamptz,
  p_cancelled_by text default null,
  p_emails_sent boolean default true
) returns uuid language sql as $$
  insert into public.bookings (reference, trip_id, departure_id, agency_id, status, adults, children,
    adult_price_piasters, child_price_piasters, total_piasters, commission_bps, departs_at,
    free_cancellation_hours, hold_expires_at, locale, lead_email, lead_phone, lead_nationality,
    confirmed_at, cancelled_at, cancelled_by, confirmation_email_sent_at, ops_email_sent_at,
    refund_email_sent_at, cancellation_email_sent_at)
  values ('BK-' || upper(substr(md5(random()::text), 1, 6)) , gen_random_uuid(), gen_random_uuid(),
    gen_random_uuid(), p_status, 1, 0, 100000, 100000, 100000, 1000, now() + interval '5 days', 24,
    now(), 'en', 'lead@example.com', '+201001234567', 'EG',
    p_at, case when p_cancelled_by is null then null else p_at end, p_cancelled_by,
    case when p_emails_sent then p_at end, case when p_emails_sent then p_at end,
    case when p_emails_sent then p_at end, case when p_emails_sent then p_at end)
  returning id
$$;

-- ---------------------------------------------------------------- privileges and schedule
select ok(
  not has_function_privilege('anon', 'private.recheck_has_work()', 'execute')
    and not has_function_privilege('authenticated', 'private.recheck_has_work()', 'execute')
    and not has_function_privilege('service_role', 'private.recheck_has_work()', 'execute'),
  'the work check is not callable through the API'
);
select results_eq(
  $$ select schedule, command from cron.job where jobname = 'reconcile-payments' $$,
  $$ values ('7 * * * *', 'select private.reconcile_tick()') $$,
  'the payment recheck runs hourly, at minute 7'
);

-- ---------------------------------------------------------------- recheck: nothing to do
select is(private.recheck_has_work(), false, 'no payments, refunds, or bookings: no work');

select pg_temp.payment('PENDING', now() - interval '10 minutes');
select is(private.recheck_has_work(), false, 'a pending payment whose session is still open is not work');

select pg_temp.payment('CREATED', now() - interval '2 hours');
select is(private.recheck_has_work(), false, 'a payment that never reached XPay is not work');

select pg_temp.booking('CONFIRMED', now() - interval '1 day');
select is(private.recheck_has_work(), false, 'a confirmed booking with its emails sent is not work');

select pg_temp.booking('CONFIRMED', now() - interval '4 days', null, false);
select is(private.recheck_has_work(), false, 'an unsent email older than 3 days is no longer retried');

-- With the Vault entries set and no work, the tick posts nothing.
select vault.create_secret('https://leal.example/api/cron/reconcile-payments', 'reconcile_url');
select vault.create_secret('test-cron-secret', 'reconcile_secret');
select is(private.reconcile_tick(), null, 'with nothing to recheck, the tick posts nothing');

-- ---------------------------------------------------------------- recheck: pending payments
savepoint s;
select pg_temp.payment('PENDING', now() - interval '40 minutes');
select is(private.recheck_has_work(), true, 'a pending payment whose session ended, never checked, is work');
select isnt(private.reconcile_tick(), null, 'with work, the tick queues one request through pg_net');
rollback to savepoint s;

savepoint s;
select pg_temp.payment('PENDING', now() - interval '3 hours', now() - interval '1 hour');
select is(private.recheck_has_work(), false, 'a pending payment checked after its session ended waits 6 hours');
select pg_temp.payment('PENDING', now() - interval '10 hours', now() - interval '7 hours');
select is(private.recheck_has_work(), true, 'a pending payment last checked over 6 hours ago is work');
rollback to savepoint s;

savepoint s;
select pg_temp.payment('PENDING', now() - interval '3 hours', now() - interval '3 hours');
select is(private.recheck_has_work(), true, 'a pending payment checked before its session ended is work');
rollback to savepoint s;

-- ---------------------------------------------------------------- recheck: payments we failed
savepoint s;
select pg_temp.payment('FAILED', now() - interval '1 hour', null, now() - interval '30 minutes', 'replaced');
select is(private.recheck_has_work(), true, 'a payment we failed, not yet checked, is work');
rollback to savepoint s;

savepoint s;
select pg_temp.payment('FAILED', now() - interval '3 hours', now() - interval '1 hour', now() - interval '2 hours', 'cancelled');
select is(private.recheck_has_work(), false, 'a payment we failed, checked since, waits for its second look');
select pg_temp.payment('FAILED', now() - interval '30 hours', now() - interval '28 hours', now() - interval '29 hours', 'provider_error');
select is(private.recheck_has_work(), true, 'a payment we failed 24 hours ago is due its second look');
rollback to savepoint s;

savepoint s;
select pg_temp.payment('FAILED', now() - interval '1 hour', null, now() - interval '30 minutes', 'expired');
select pg_temp.payment('FAILED', now() - interval '3 days', null, now() - interval '3 days', 'replaced');
select is(private.recheck_has_work(), false, 'an expired payment, or one failed over 48 hours ago, is not work');
rollback to savepoint s;

-- ---------------------------------------------------------------- recheck: refunds
savepoint s;
insert into public.refunds (payment_id, booking_id, amount_piasters, currency, status, provider_refund_id, requested_at)
values (gen_random_uuid(), gen_random_uuid(), 150000, 'EGP', 'REFUND_PENDING', 'rf-1', now() - interval '1 day');
select is(private.recheck_has_work(), true, 'a refund XPay accepted and has not completed is work');
rollback to savepoint s;

savepoint s;
insert into public.refunds (payment_id, booking_id, amount_piasters, currency, status, created_at)
values (gen_random_uuid(), gen_random_uuid(), 150000, 'EGP', 'REFUND_PENDING', now() - interval '2 minutes');
select is(private.recheck_has_work(), false, 'a refund request under 5 minutes old is left to its own request');
insert into public.refunds (payment_id, booking_id, amount_piasters, currency, status, created_at)
values (gen_random_uuid(), gen_random_uuid(), 150000, 'EGP', 'REFUND_PENDING', now() - interval '10 minutes');
select is(private.recheck_has_work(), true, 'a refund request that never reached XPay is work after 5 minutes');
rollback to savepoint s;

savepoint s;
insert into public.refunds (payment_id, booking_id, amount_piasters, currency, status, created_at, last_error_at)
values (gen_random_uuid(), gen_random_uuid(), 150000, 'EGP', 'REFUND_PENDING', now() - interval '30 hours', now() - interval '1 hour');
select is(private.recheck_has_work(), false, 'a stuck refund already alerted after its window is not work');
rollback to savepoint s;

-- ---------------------------------------------------------------- recheck: emails
savepoint s;
select pg_temp.booking('CONFIRMED', now() - interval '1 hour', null, false);
select is(private.recheck_has_work(), true, 'a confirmed booking without its emails is work');
rollback to savepoint s;

savepoint s;
select pg_temp.booking('CUSTOMER_CANCELLED', now() - interval '1 hour', 'admin', false);
select is(private.recheck_has_work(), true, 'a cancellation made by an admin without its email is work');
rollback to savepoint s;

-- ---------------------------------------------------------------- rates refresh
select vault.create_secret('https://leal.example/api/cron/refresh-rates', 'fx_refresh_url');
select isnt(private.fx_refresh_tick(), null, 'with no stored rates, the rates tick posts');
insert into public.fx_rates (currency, per_egp_e10, source_updated_at, source_next_update_at)
values ('USD', 200000000, now() - interval '2 hours', now() + interval '20 hours'),
       ('EUR', 190000000, now() - interval '2 hours', now() + interval '20 hours'),
       ('GBP', 160000000, now() - interval '2 hours', now() + interval '20 hours');
select is(private.fx_refresh_tick(), null, 'before the feed''s next update time, the rates tick posts nothing');
update public.fx_rates set source_next_update_at = now() - interval '1 minute' where currency = 'EUR';
select isnt(private.fx_refresh_tick(), null, 'once the feed''s next update time has passed, the rates tick posts');

select * from finish();
rollback;
