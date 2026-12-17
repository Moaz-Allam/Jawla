-- Background jobs call the app only when there is work (owner, 2026-12-17: Vercel's free plan has 4
-- hours of function CPU a month; background work stays well under 1 hour, and CPU is spent only for
-- real traffic). The XPay webhook is the primary path; the payment recheck is its backup.
--
--   1. `private.recheck_has_work()`: true only when the recheck route would find something to do
--      (the same reads as `src/lib/bookings/recheck.ts`). The check runs in the database, so an idle
--      hour costs no Vercel CPU at all.
--   2. `private.reconcile_tick()` posts the recheck route only when there is work, and the job runs
--      hourly (was every 10 minutes: about 4,300 calls a month, nearly all with nothing to do).
--   3. `private.fx_refresh_tick()` posts the rates route only when the feed has new rates: the stored
--      `source_next_update_at` has passed, or nothing is stored yet (the feed updates once a day, so
--      about 30 calls a month instead of 720).
--   4. `private.review_requests_tick()` posts the review email route only when a request is due.

-- ============================================================================ recheck work
-- Mirrors `runRecheck` and `paymentLookupDue` (spec 0015): the timings are the constants of
-- `src/lib/bookings/timing.ts` (RECHECK_PENDING_AGE_MINUTES 35, RECHECK_PENDING_REPEAT_HOURS 6,
-- RECHECK_FAILED_LOOKBACK_HOURS 48, RECHECK_FAILED_SECOND_LOOK_HOURS 24, REFUND_RETRY_AFTER_MINUTES 5,
-- REFUND_RETRY_WINDOW_HOURS 24, EMAIL_RETRY_DAYS 3). It may say yes where the route then does
-- nothing (an email while email is off, a stuck refund already alerted): that costs one call, never
-- a missed payment.
create function private.recheck_has_work()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    -- Pending payments whose session ended: once after it ended, then every 6 hours.
    exists (
      select 1 from public.payments p
      where p.status = 'PENDING'
        and p.provider_session_id is not null
        and p.created_at < now() - interval '35 minutes'
        and (
          p.last_checked_at is null
          or p.last_checked_at < p.created_at + interval '35 minutes'
          or p.last_checked_at <= now() - interval '6 hours'
        )
    )
    -- Payments we failed ourselves in the last 48 hours: on the first run after, and once 24 hours on.
    or exists (
      select 1 from public.payments p
      where p.status = 'FAILED'
        and p.failure_reason in ('provider_error', 'replaced', 'cancelled')
        and p.provider_session_id is not null
        and p.failed_at >= now() - interval '48 hours'
        and (
          p.last_checked_at is null
          or p.last_checked_at < p.failed_at
          or (now() >= p.failed_at + interval '24 hours' and p.last_checked_at < p.failed_at + interval '24 hours')
        )
    )
    -- Refunds XPay accepted that have not completed.
    or exists (
      select 1 from public.refunds r
      where r.status = 'REFUND_PENDING' and r.provider_refund_id is not null
    )
    -- Refund requests that never reached XPay, 5 minutes on; past the 24 hour window only until the
    -- one alert is marked.
    or exists (
      select 1 from public.refunds r
      where r.status = 'REFUND_PENDING'
        and r.provider_refund_id is null
        and coalesce(r.requested_at, r.created_at) < now() - interval '5 minutes'
        and (
          coalesce(r.requested_at, r.created_at) >= now() - interval '24 hours'
          or r.last_error_at is null
          or r.last_error_at <= coalesce(r.requested_at, r.created_at) + interval '24 hours'
        )
    )
    -- Emails not yet sent for bookings confirmed, refunded, or cancelled in the last 3 days.
    or exists (
      select 1 from public.bookings b
      where b.status = 'CONFIRMED'
        and b.confirmed_at >= now() - interval '3 days'
        and (b.confirmation_email_sent_at is null or b.ops_email_sent_at is null)
    )
    or exists (
      select 1 from public.bookings b
      where b.status = 'ADMIN_CANCELLED'
        and b.cancelled_by = 'system'
        and b.cancelled_at >= now() - interval '3 days'
        and (b.refund_email_sent_at is null or b.ops_email_sent_at is null)
    )
    or exists (
      select 1 from public.bookings b
      where b.status in ('CUSTOMER_CANCELLED', 'AGENCY_CANCELLED', 'ADMIN_CANCELLED')
        and b.cancelled_by in ('customer', 'agency', 'admin')
        and b.cancelled_at >= now() - interval '3 days'
        and b.cancellation_email_sent_at is null
    )
$$;

-- ============================================================================ recheck tick
-- As before (spec 0004 AC-30), and now quiet when there is nothing to recheck.
create or replace function private.reconcile_tick()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'reconcile_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'reconcile_secret';
  if v_url is null or v_secret is null or v_url !~ '^https://' then
    return null;
  end if;
  if not private.recheck_has_work() then
    return null;
  end if;
  return net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
    timeout_milliseconds := 60000
  );
end;
$$;

-- ============================================================================ rates tick
-- As before (spec 0005 AC-22, AC-26), and now only once the feed's own next update time has passed.
create or replace function private.fx_refresh_tick()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_next timestamptz;
begin
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'fx_refresh_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'reconcile_secret';
  if v_url is null or v_secret is null or v_url !~ '^https://' then
    return null;
  end if;
  select min(r.source_next_update_at) into v_next from public.fx_rates r;
  if v_next is not null and v_next > now() then
    return null;
  end if;
  return net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
    timeout_milliseconds := 30000
  );
end;
$$;

-- ============================================================================ review requests tick
-- As before (spec 0022), and now only when at least one request is due.
create or replace function private.review_requests_tick()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  if not private.reviews_enabled() then
    return null;
  end if;
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'reconcile_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'reconcile_secret';
  if v_url is null or v_secret is null or v_url !~ '^https://[^/]+/api/cron/reconcile-payments$' then
    return null;
  end if;
  if not exists (select 1 from api.due_review_requests(1)) then
    return null;
  end if;
  return net.http_post(
    url := regexp_replace(v_url, '/api/cron/reconcile-payments$', '/api/cron/review-requests'),
    body := '{}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
    timeout_milliseconds := 30000
  );
end;
$$;

-- ============================================================================ function privileges
revoke all on function private.recheck_has_work() from public, anon, authenticated, service_role;

-- ============================================================================ schedule
-- Hourly at minute 7 (off the hour, away from the rates job at 25 and the review job at 40).
-- `cron.schedule` with an existing name updates that job.
select cron.schedule('reconcile-payments', '7 * * * *', 'select private.reconcile_tick()');
