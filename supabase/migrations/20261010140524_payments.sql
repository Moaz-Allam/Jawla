-- Position 05 (spec 0004 slice 05): payment and confirmation.
--
-- Payments, refunds, and payment events are separate records with the brief's states only (rule 5).
-- A booking or payment changes state only from a verified source (Q2 rule): the server calls the
-- functions below after verifying an XPay webhook signature, or with the answer of a server to server
-- lookup made with our secret key. The browser's return never changes state.
--
-- Who sees what (AC-18, rule 3):
--   anon, agency user   nothing on payments, refunds, or payment events.
--   admin               reads all three; writes none of them.
--   service role        the server: reads them, writes only through the api.* functions below.
--
-- Lock order, every function (spec 0004): booking -> payment -> departure, and booking -> payment ->
-- refund. A function that starts from a payment, a session, or a refund reads the booking id without
-- a lock, locks the booking, then the payment, then reads both again before deciding. So the webhook
-- path, the recheck path, and the checkout path can never deadlock each other.
--
-- Money is never stranded: every verified paid amount ends either attached to a confirmed booking or
-- in a refund for exactly what XPay captured (AC-23, AC-24, AC-26).
--
-- Codes (P0001, the code as message, JSON detail where the page needs numbers): hold_expired,
-- invalid_state, payment_window_too_short, payment_attempts_exhausted {max}, payment_not_found,
-- not_found, invalid_transition, immutable_column, forbidden (42501). invalid_settings and
-- invalid_result mean a server bug, never a tourist mistake.

-- ============================================================================ pg_net
-- The 10 minute recheck (AC-30) calls our route from inside the database.
create extension if not exists pg_net with schema extensions;

-- ============================================================================ payments (AC-21)
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete restrict,
  provider text not null constraint payments_provider check (provider in ('xpay', 'fake')),
  provider_session_id text
    constraint payments_provider_session_id_length check (char_length(provider_session_id) between 1 and 255),
  checkout_url text
    constraint payments_checkout_url_format check (checkout_url ~ '^https?://' and char_length(checkout_url) <= 2048),
  provider_payment_id text
    constraint payments_provider_payment_id_length check (char_length(provider_payment_id) between 1 and 255),
  status text not null
    constraint payments_status check (status in ('CREATED', 'PENDING', 'PAID', 'FAILED', 'REFUND_PENDING', 'REFUNDED')),
  amount_piasters integer not null constraint payments_amount_positive check (amount_piasters > 0),
  currency text not null default 'EGP' constraint payments_currency check (currency = 'EGP'),
  paid_amount_piasters integer constraint payments_paid_amount_positive check (paid_amount_piasters > 0),
  paid_currency text constraint payments_paid_currency_format check (paid_currency ~ '^[A-Z]{3}$'),
  paid_at timestamptz,
  failed_at timestamptz,
  failure_reason text
    constraint payments_failure_reason check (failure_reason in ('cancelled', 'expired', 'provider_failed', 'replaced', 'provider_error')),
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payments_session_key unique (provider, provider_session_id),
  -- A pending payment has a session the tourist can be sent to.
  constraint payments_pending_has_session check (status <> 'PENDING' or provider_session_id is not null),
  -- Everything XPay captured is recorded, so a refund returns exactly that (AC-24).
  constraint payments_paid_recorded check (
    status not in ('PAID', 'REFUND_PENDING', 'REFUNDED')
    or (paid_amount_piasters is not null and paid_currency is not null and paid_at is not null)
  ),
  constraint payments_failed_recorded check (status <> 'FAILED' or (failure_reason is not null and failed_at is not null))
);

comment on table public.payments is
  'Payment attempts of a booking at the provider (spec 0004 AC-21). The brief''s 6 payment states only. A FAILED payment may still become PAID on a verified paid result (a race with an expire). Never deleted.';
comment on column public.payments.paid_amount_piasters is
  'What the provider reports it captured; refunds return exactly this (AC-24).';
comment on column public.payments.last_checked_at is
  'When the server last asked the provider about this payment; throttles lookups (AC-27).';

-- At most one open payment per booking.
create unique index payments_open_key on public.payments (booking_id) where status in ('CREATED', 'PENDING');
create unique index payments_provider_payment_key on public.payments (provider, provider_payment_id)
  where provider_payment_id is not null;
create index payments_booking_idx on public.payments (booking_id);
create index payments_status_created_idx on public.payments (status, created_at);

-- ============================================================================ refunds (AC-24)
create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id) on delete restrict,
  booking_id uuid not null references public.bookings (id) on delete restrict,
  amount_piasters integer not null constraint refunds_amount_positive check (amount_piasters > 0),
  currency text not null constraint refunds_currency_format check (currency ~ '^[A-Z]{3}$'),
  status text not null constraint refunds_status check (status in ('REFUND_PENDING', 'REFUNDED')),
  -- Empty only for a refund made in the provider's dashboard on a booking without a reason.
  reason text
    constraint refunds_reason check (reason in ('seats_unavailable', 'departure_unavailable', 'amount_mismatch', 'duplicate_payment')),
  provider_refund_id text
    constraint refunds_provider_refund_id_length check (char_length(provider_refund_id) between 1 and 255),
  requested_at timestamptz,
  refunded_at timestamptz,
  last_error_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  constraint refunds_refunded_at check ((status = 'REFUNDED') = (refunded_at is not null))
);

comment on table public.refunds is
  'Refunds of captured payments (spec 0004 AC-24), always the whole captured amount. id is also the idempotency key sent to the provider. created_by empty = system. Never deleted.';
comment on column public.refunds.requested_at is
  'First request to the provider; the provider keeps idempotency keys 24 hours, so retries stop after that (AC-24).';

-- One refund per payment: a payment is only ever refunded in full, once.
create unique index refunds_payment_key on public.refunds (payment_id);
create unique index refunds_provider_refund_key on public.refunds (provider_refund_id) where provider_refund_id is not null;
create index refunds_booking_idx on public.refunds (booking_id);
create index refunds_status_idx on public.refunds (status);

-- ============================================================================ payment events (AC-22)
create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null constraint payment_events_provider check (provider in ('xpay', 'fake')),
  event_id text not null constraint payment_events_event_id_length check (char_length(event_id) between 1 and 255),
  event_type text not null constraint payment_events_event_type_length check (char_length(event_type) between 1 and 100),
  provider_session_id text,
  payment_id uuid references public.payments (id) on delete restrict,
  livemode boolean not null,
  outcome text not null constraint payment_events_outcome check (outcome in ('applied', 'duplicate', 'ignored', 'error')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  constraint payment_events_event_key unique (provider, event_id)
);

comment on table public.payment_events is
  'Verified provider events, one row per event id, so a replay changes nothing (AC-22). No request body is stored (it carries the tourist''s email). An event matching no payment is not recorded, so a later delivery is processed.';

create index payment_events_payment_idx on public.payment_events (payment_id);

alter table public.payments enable row level security;
alter table public.refunds enable row level security;
alter table public.payment_events enable row level security;

revoke all on public.payments, public.refunds, public.payment_events from anon, authenticated, service_role;
grant select on public.payments, public.refunds, public.payment_events to authenticated;
grant select on public.payments, public.refunds, public.payment_events to service_role;

create policy payments_select_admin on public.payments
  for select to authenticated
  using ((select private.is_admin()));
create policy refunds_select_admin on public.refunds
  for select to authenticated
  using ((select private.is_admin()));
create policy payment_events_select_admin on public.payment_events
  for select to authenticated
  using ((select private.is_admin()));

-- ============================================================================ booking guard (rule 5)
-- Slice 04's guard plus the slice 05 moves, each only when its proof is in the database:
--   CHECKOUT_HOLD -> PAYMENT_PENDING   the hold is active, details are complete, a payment is open
--   PAYMENT_PENDING -> CHECKOUT_HOLD   no payment is open any more
--   hold -> CONFIRMED                  a PAID payment exists (verified by the caller, AC-22)
--   hold -> ADMIN_CANCELLED            by `system`, with a reason, for a paid payment it refunds
-- Confirmation and cancellation stamp their time and clear the address hash. Outcome columns never
-- change otherwise; the email marks are set once.
create or replace function private.guard_bookings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_departure public.departures;
begin
  if private.caller_kind() <> 'system' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Bookings change only through the checkout functions.';
  end if;

  if tg_op = 'DELETE' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Bookings are never deleted.';
  end if;

  if tg_op = 'INSERT' then
    if new.status is distinct from 'CHECKOUT_HOLD' then
      raise exception using message = 'invalid_transition', detail = 'A booking starts as a checkout hold.';
    end if;
    select d.* into v_departure from public.departures d where d.id = new.departure_id;
    select t.* into v_trip from public.trips t where t.id = new.trip_id;
    if v_departure.id is null or v_trip.id is null
      or v_departure.trip_id <> v_trip.id
      or v_trip.agency_id <> new.agency_id
      or new.departs_at is distinct from v_departure.departs_at
      or new.adult_price_piasters is distinct from v_trip.price_per_person_piasters
      or new.child_price_piasters is distinct from coalesce(v_trip.child_price_per_person_piasters, v_trip.price_per_person_piasters) then
      raise exception using message = 'invalid_snapshot', detail = 'A booking carries its trip''s prices and its departure''s time.';
    end if;
    new.hold_extended := false;
    new.token_version := 1;
    new.confirmed_at := null;
    new.cancelled_at := null;
    new.cancelled_by := null;
    new.cancellation_reason := null;
    new.confirmation_email_sent_at := null;
    new.ops_email_sent_at := null;
    new.refund_email_sent_at := null;
    new.details_erased_at := null;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE
  if new.id is distinct from old.id or new.reference is distinct from old.reference
    or new.trip_id is distinct from old.trip_id or new.departure_id is distinct from old.departure_id
    or new.agency_id is distinct from old.agency_id
    or new.adults is distinct from old.adults or new.children is distinct from old.children
    or new.adult_price_piasters is distinct from old.adult_price_piasters
    or new.child_price_piasters is distinct from old.child_price_piasters
    or new.total_piasters is distinct from old.total_piasters or new.currency is distinct from old.currency
    or new.commission_bps is distinct from old.commission_bps or new.departs_at is distinct from old.departs_at
    or new.mandatory_fees is distinct from old.mandatory_fees
    or new.free_cancellation_hours is distinct from old.free_cancellation_hours
    or new.locale is distinct from old.locale or new.analytics_id is distinct from old.analytics_id
    or new.token_version is distinct from old.token_version or new.created_at is distinct from old.created_at
    or (new.client_hash is distinct from old.client_hash and new.client_hash is not null)
    or (old.confirmation_email_sent_at is not null and new.confirmation_email_sent_at is distinct from old.confirmation_email_sent_at)
    or (old.ops_email_sent_at is not null and new.ops_email_sent_at is distinct from old.ops_email_sent_at)
    or (old.refund_email_sent_at is not null and new.refund_email_sent_at is distinct from old.refund_email_sent_at)
    or (old.details_erased_at is not null and new.details_erased_at is distinct from old.details_erased_at) then
    raise exception using message = 'immutable_column', detail = 'A booking''s snapshot and identity never change.';
  end if;

  if new.status is distinct from old.status then
    if old.status = 'CHECKOUT_HOLD' and new.status = 'PAYMENT_PENDING' then
      if new.hold_expires_at <= now()
        or new.lead_email is null or new.lead_phone is null or new.lead_nationality is null
        or (select count(*) from public.booking_travelers t where t.booking_id = new.id) <> new.adults + new.children
        or not exists (
          select 1 from public.payments p where p.booking_id = new.id and p.status in ('CREATED', 'PENDING')
        ) then
        raise exception using message = 'invalid_transition', detail = 'Payment starts during an active hold, with details, for an open payment.';
      end if;
    elsif old.status = 'PAYMENT_PENDING' and new.status = 'CHECKOUT_HOLD' then
      if exists (select 1 from public.payments p where p.booking_id = new.id and p.status in ('CREATED', 'PENDING')) then
        raise exception using message = 'invalid_transition', detail = 'A booking with an open payment stays PAYMENT_PENDING.';
      end if;
    elsif old.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') and new.status = 'CONFIRMED' then
      if not exists (select 1 from public.payments p where p.booking_id = new.id and p.status = 'PAID') then
        raise exception using message = 'invalid_transition', detail = 'A booking is confirmed only by a verified paid payment.';
      end if;
      new.confirmed_at := now();
      new.client_hash := null;
    elsif old.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') and new.status = 'ADMIN_CANCELLED' then
      if new.cancelled_by is distinct from 'system' or new.cancellation_reason is null
        or not exists (
          select 1 from public.payments p where p.booking_id = new.id and p.status in ('PAID', 'REFUND_PENDING', 'REFUNDED')
        ) then
        raise exception using message = 'invalid_transition', detail = 'In this spec only the system cancels, for a paid booking it refunds.';
      end if;
      new.cancelled_at := now();
      new.client_hash := null;
      new.confirmed_at := old.confirmed_at;
    else
      raise exception using message = 'invalid_transition', detail = 'That booking status change is not allowed.';
    end if;
  elsif new.confirmed_at is distinct from old.confirmed_at or new.cancelled_at is distinct from old.cancelled_at
    or new.cancelled_by is distinct from old.cancelled_by
    or new.cancellation_reason is distinct from old.cancellation_reason then
    raise exception using message = 'immutable_column', detail = 'Outcome columns change only with the status.';
  end if;

  if new.status = 'CONFIRMED' and old.status <> 'CONFIRMED'
    and (new.cancelled_at is not null or new.cancelled_by is not null or new.cancellation_reason is not null) then
    raise exception using message = 'invalid_transition', detail = 'A confirmed booking is not cancelled.';
  end if;

  if (new.hold_expires_at is distinct from old.hold_expires_at or new.hold_extended is distinct from old.hold_extended)
    and old.status not in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') then
    raise exception using message = 'invalid_transition', detail = 'Only a hold has a hold time.';
  end if;
  if old.hold_extended and not new.hold_extended then
    raise exception using message = 'invalid_transition', detail = 'A hold is extended once, for good.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- ============================================================================ payment guard (rule 5)
-- Only `system` writes. A payment starts CREATED for exactly the booking's total during an active
-- hold. Allowed moves: CREATED -> PENDING (with a session) or FAILED; PENDING -> PAID or FAILED;
-- FAILED -> PAID (a verified paid result racing an expire); PAID -> REFUND_PENDING -> REFUNDED.
-- Identity and amount never change; the provider ids are set once; what was captured is recorded
-- with PAID; the failure reason is recorded with FAILED.
create function private.guard_payments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  if private.caller_kind() <> 'system' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Payments change only through the checkout functions.';
  end if;

  if tg_op = 'DELETE' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Payments are never deleted.';
  end if;

  if tg_op = 'INSERT' then
    select b.* into v_booking from public.bookings b where b.id = new.booking_id;
    if new.status is distinct from 'CREATED' then
      raise exception using message = 'invalid_transition', detail = 'A payment starts CREATED.';
    end if;
    if v_booking.id is null or v_booking.status <> 'CHECKOUT_HOLD' or v_booking.hold_expires_at <= now() then
      raise exception using message = 'invalid_state', detail = 'A payment starts during an active hold.';
    end if;
    if new.amount_piasters is distinct from v_booking.total_piasters or new.currency is distinct from v_booking.currency then
      raise exception using message = 'invalid_snapshot', detail = 'A payment is for exactly the booking total (rule 2).';
    end if;
    new.provider_session_id := null;
    new.checkout_url := null;
    new.provider_payment_id := null;
    new.paid_amount_piasters := null;
    new.paid_currency := null;
    new.paid_at := null;
    new.failed_at := null;
    new.failure_reason := null;
    new.last_checked_at := null;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE
  if new.id is distinct from old.id or new.booking_id is distinct from old.booking_id
    or new.provider is distinct from old.provider
    or new.amount_piasters is distinct from old.amount_piasters or new.currency is distinct from old.currency
    or new.created_at is distinct from old.created_at
    or (old.provider_session_id is not null and new.provider_session_id is distinct from old.provider_session_id)
    or (old.checkout_url is not null and new.checkout_url is distinct from old.checkout_url)
    or (old.provider_payment_id is not null and new.provider_payment_id is distinct from old.provider_payment_id) then
    raise exception using message = 'immutable_column', detail = 'A payment''s identity, amount, and provider ids never change.';
  end if;

  if new.status is distinct from old.status then
    if not (
      (old.status = 'CREATED' and new.status in ('PENDING', 'FAILED'))
      or (old.status = 'PENDING' and new.status in ('PAID', 'FAILED'))
      or (old.status = 'FAILED' and new.status = 'PAID')
      or (old.status = 'PAID' and new.status = 'REFUND_PENDING')
      or (old.status = 'REFUND_PENDING' and new.status = 'REFUNDED')
    ) then
      raise exception using message = 'invalid_transition', detail = 'That payment status change is not allowed.';
    end if;
  end if;

  if new.status = 'PAID' and old.status <> 'PAID' then
    new.paid_at := now();
  elsif new.paid_amount_piasters is distinct from old.paid_amount_piasters
    or new.paid_currency is distinct from old.paid_currency or new.paid_at is distinct from old.paid_at then
    raise exception using message = 'immutable_column', detail = 'What was captured is recorded once, with PAID.';
  end if;

  if new.status = 'FAILED' and old.status <> 'FAILED' then
    if new.failure_reason is null then
      raise exception using message = 'invalid_transition', detail = 'A failed payment says why.';
    end if;
    new.failed_at := now();
  elsif new.failure_reason is distinct from old.failure_reason or new.failed_at is distinct from old.failed_at then
    raise exception using message = 'immutable_column', detail = 'The failure is recorded once, with FAILED.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- ============================================================================ refund guard (rule 5)
-- Only `system` writes. A refund is created REFUND_PENDING for exactly what its payment captured,
-- once the payment is REFUND_PENDING; REFUND_PENDING -> REFUNDED is the only move. The provider id
-- and the first request time are set once.
create function private.guard_refunds()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
begin
  if private.caller_kind() <> 'system' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Refunds change only through the checkout functions.';
  end if;

  if tg_op = 'DELETE' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Refunds are never deleted.';
  end if;

  if tg_op = 'INSERT' then
    select p.* into v_payment from public.payments p where p.id = new.payment_id;
    if new.status is distinct from 'REFUND_PENDING' then
      raise exception using message = 'invalid_transition', detail = 'A refund starts REFUND_PENDING.';
    end if;
    if v_payment.id is null or v_payment.status <> 'REFUND_PENDING' or v_payment.booking_id <> new.booking_id
      or new.amount_piasters is distinct from v_payment.paid_amount_piasters
      or new.currency is distinct from v_payment.paid_currency then
      raise exception using message = 'invalid_snapshot', detail = 'A refund returns exactly what its payment captured.';
    end if;
    new.refunded_at := null;
    new.last_error_at := null;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE
  if new.id is distinct from old.id or new.payment_id is distinct from old.payment_id
    or new.booking_id is distinct from old.booking_id
    or new.amount_piasters is distinct from old.amount_piasters or new.currency is distinct from old.currency
    or new.reason is distinct from old.reason
    or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by
    or (old.provider_refund_id is not null and new.provider_refund_id is distinct from old.provider_refund_id)
    or (old.requested_at is not null and new.requested_at is distinct from old.requested_at) then
    raise exception using message = 'immutable_column', detail = 'A refund''s identity, amount, and provider id never change.';
  end if;

  if new.status is distinct from old.status then
    if not (old.status = 'REFUND_PENDING' and new.status = 'REFUNDED') then
      raise exception using message = 'invalid_transition', detail = 'That refund status change is not allowed.';
    end if;
    new.refunded_at := now();
  elsif new.refunded_at is distinct from old.refunded_at then
    raise exception using message = 'immutable_column', detail = 'The refund time is set with REFUNDED.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- ============================================================================ helpers
-- PAYMENT_PENDING -> CHECKOUT_HOLD once no payment of the booking is open (AC-25). Callers hold the
-- booking lock.
create function private.reopen_hold(p_booking_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.bookings b set status = 'CHECKOUT_HOLD'
  where b.id = p_booking_id and b.status = 'PAYMENT_PENDING'
    and not exists (select 1 from public.payments p where p.booking_id = b.id and p.status in ('CREATED', 'PENDING'))
$$;

-- AC-17, replaced from slice 04: also skips any booking with a payment that is not FAILED, so the
-- details of a booking whose money is still moving are never erased.
create or replace function private.purge_abandoned_checkouts(p_retention_days integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_erased integer;
begin
  if p_retention_days is null or p_retention_days < 1 then
    raise exception using message = 'invalid_settings', detail = 'The retention is at least one day.';
  end if;

  with erased as (
    update public.bookings b
      set lead_email = null, lead_phone = null, lead_nationality = null, client_hash = null, details_erased_at = now()
      where b.details_erased_at is null
        and b.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING')
        and b.hold_expires_at < now() - make_interval(days => p_retention_days)
        and not exists (select 1 from public.payments p where p.booking_id = b.id and p.status <> 'FAILED')
      returning b.id
  ), removed as (
    delete from public.booking_travelers t using erased where t.booking_id = erased.id
  )
  select count(*)::integer into v_erased from erased;

  delete from public.rate_limits r where r.window_start < now() - interval '1 day';
  return v_erased;
end;
$$;

-- ============================================================================ checkout functions
-- AC-21: start one payment. Settings come from src/config/platform.ts through the server. First a
-- payment left CREATED for over 60 seconds (the server died between creating it and the session) is
-- failed as provider_error. Then: the hold is active, no payment is open, details are complete, the
-- minimum window once the extension is used, the attempts that reached the provider. The hold is
-- extended once, never shortened; the booking moves to PAYMENT_PENDING with a new CREATED payment
-- for exactly its total. Hold decisions use the clock after the lock (`clock_timestamp()`), not the
-- transaction start: a call that waited on the booking lock across the hold's end must see it ended.
create function api.checkout_start_payment(
  p_booking_id uuid,
  p_provider text,
  p_max_attempts integer,
  p_hold_minutes integer,
  p_min_window_minutes integer
)
returns table (payment_id uuid, amount_piasters integer, currency text, hold_expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_booking public.bookings;
  v_attempts integer;
  v_expires timestamptz;
  v_payment_id uuid;
  v_now timestamptz;
begin
  if p_provider is null or p_provider not in ('xpay', 'fake')
    or p_max_attempts is null or p_max_attempts not between 1 and 10
    or p_hold_minutes is null or p_hold_minutes not between 1 and 60
    or p_min_window_minutes is null or p_min_window_minutes not between 0 and 60 then
    raise exception using message = 'invalid_settings', detail = 'Payment settings out of range.';
  end if;

  select b.* into v_booking from public.bookings b where b.id = p_booking_id for update;
  if v_booking.id is null then
    raise exception using message = 'not_found', detail = 'No such booking.';
  end if;

  update public.payments p set status = 'FAILED', failure_reason = 'provider_error'
    where p.booking_id = p_booking_id and p.status = 'CREATED' and p.created_at < now() - interval '60 seconds';
  perform private.reopen_hold(p_booking_id);
  select b.* into v_booking from public.bookings b where b.id = p_booking_id;
  -- Lock order booking -> payment -> departure. Extending a hold must serialize with new holds on the
  -- same departure (rule 1, G1 review 2026-10-11): otherwise a hold created right at this hold's end
  -- could count its seats as free while the extension commits. The clock is read after this lock.
  perform 1 from public.departures d where d.id = v_booking.departure_id for update;
  v_now := clock_timestamp();

  if v_booking.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') and v_booking.hold_expires_at <= v_now then
    raise exception using message = 'hold_expired', detail = 'The seat reservation has ended.';
  end if;
  if v_booking.status <> 'CHECKOUT_HOLD' then
    raise exception using message = 'invalid_state', detail = 'Not a hold, or a payment is already open.';
  end if;
  if v_booking.lead_email is null or v_booking.lead_phone is null or v_booking.lead_nationality is null
    or (select count(*) from public.booking_travelers t where t.booking_id = p_booking_id) <> v_booking.adults + v_booking.children then
    raise exception using message = 'invalid_state', detail = 'Traveler details come first.';
  end if;
  if v_booking.hold_extended
    and v_booking.hold_expires_at < v_now + make_interval(mins => p_min_window_minutes) then
    raise exception using message = 'payment_window_too_short', detail = json_build_object('minutes', p_min_window_minutes)::text;
  end if;
  -- Only attempts that reached the provider count (an XPay outage never burns attempts).
  select count(*)::integer into v_attempts
  from public.payments p where p.booking_id = p_booking_id and p.provider_session_id is not null;
  if v_attempts >= p_max_attempts then
    raise exception using message = 'payment_attempts_exhausted', detail = json_build_object('max', p_max_attempts)::text;
  end if;

  v_expires := case
    when v_booking.hold_extended then v_booking.hold_expires_at
    else greatest(v_booking.hold_expires_at, v_now + make_interval(mins => p_hold_minutes))
  end;

  insert into public.payments (booking_id, provider, status, amount_piasters, currency)
    values (p_booking_id, p_provider, 'CREATED', v_booking.total_piasters, v_booking.currency)
    returning id into v_payment_id;
  update public.bookings b
    set status = 'PAYMENT_PENDING', hold_expires_at = v_expires, hold_extended = true
    where b.id = p_booking_id;

  return query select v_payment_id, v_booking.total_piasters, v_booking.currency, v_expires;
end;
$$;

-- AC-21: the provider created the session; CREATED -> PENDING with its id and URL. Returns the
-- payment's status afterwards: PENDING (send the tourist), PAID or later (an early webhook already
-- applied it), or FAILED (cleaned up meanwhile: the server expires the session; the id is kept so
-- the recheck can still find a payment made on it).
create function api.checkout_payment_session(p_payment_id uuid, p_session_id text, p_checkout_url text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking_id uuid;
  v_payment public.payments;
begin
  if p_session_id is null or char_length(p_session_id) not between 1 and 255
    or p_checkout_url is null or p_checkout_url !~ '^https?://' or char_length(p_checkout_url) > 2048 then
    raise exception using message = 'invalid_settings', detail = 'A session needs its id and URL.';
  end if;

  select p.booking_id into v_booking_id from public.payments p where p.id = p_payment_id;
  if v_booking_id is null then
    raise exception using message = 'not_found', detail = 'No such payment.';
  end if;
  perform 1 from public.bookings b where b.id = v_booking_id for update;
  select p.* into v_payment from public.payments p where p.id = p_payment_id for update;

  if v_payment.provider_session_id is not null and v_payment.provider_session_id <> p_session_id then
    raise exception using message = 'invalid_state', detail = 'This payment already has another session.';
  end if;

  update public.payments p
    set provider_session_id = p_session_id,
      checkout_url = coalesce(p.checkout_url, p_checkout_url),
      status = case when p.status = 'CREATED' then 'PENDING' else p.status end
    where p.id = p_payment_id
    returning * into v_payment;
  return v_payment.status;
end;
$$;

-- AC-21: the provider never created a session (unreachable, timed out twice): the payment fails and
-- the booking returns to its hold. Returns false when the payment was no longer open.
create function api.checkout_payment_failed(p_payment_id uuid, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking_id uuid;
  v_payment public.payments;
begin
  if p_reason is null or p_reason not in ('cancelled', 'expired', 'provider_failed', 'replaced', 'provider_error') then
    raise exception using message = 'invalid_settings', detail = 'Unknown failure reason.';
  end if;

  select p.booking_id into v_booking_id from public.payments p where p.id = p_payment_id;
  if v_booking_id is null then
    raise exception using message = 'not_found', detail = 'No such payment.';
  end if;
  perform 1 from public.bookings b where b.id = v_booking_id for update;
  select p.* into v_payment from public.payments p where p.id = p_payment_id for update;

  if v_payment.status not in ('CREATED', 'PENDING') then
    return false;
  end if;
  update public.payments p set status = 'FAILED', failure_reason = p_reason where p.id = p_payment_id;
  perform private.reopen_hold(v_booking_id);
  return true;
end;
$$;

-- AC-22 to AC-26: apply one verified result (a signed webhook or a server lookup). Finds the payment
-- by session id, else by the payment id XPay echoes from our metadata (an event can arrive before the
-- session id is stored); none found raises payment_not_found and records nothing, so a later delivery
-- is processed. An event id is recorded once: a replay changes nothing (it still reports emails due).
--
-- Paid, for exactly the booking total, while the hold is active, or after it ended with the seats
-- still free and the departure scheduled, not yet left, and at the held time (Q13): confirmed. Any
-- other paid result is refunded for exactly what was captured, and the booking (unless it was
-- already confirmed or cancelled: a duplicate) becomes ADMIN_CANCELLED by `system`. Failed or
-- expired: an open payment fails and the booking returns to its hold.
create function api.apply_payment_result(
  p_provider text,
  p_session_id text,
  p_payment_id uuid,
  p_paid boolean,
  p_failed_reason text,
  p_amount_piasters integer,
  p_currency text,
  p_payment_intent_id text,
  p_event_id text,
  p_event_type text,
  p_livemode boolean
)
returns table (
  outcome text,
  booking_id uuid,
  payment_id uuid,
  refund_id uuid,
  reason text,
  newly_confirmed boolean,
  trip_hidden boolean,
  email_confirmation_due boolean,
  email_ops_due boolean,
  email_refund_due boolean
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_payment_id uuid;
  v_booking_id uuid;
  v_booking public.bookings;
  v_payment public.payments;
  v_departure public.departures;
  v_event_row uuid;
  v_duplicate boolean := false;
  v_changed boolean := false;
  v_outcome text := 'noop';
  v_reason text;
  v_refund_id uuid;
  v_newly boolean := false;
  v_hidden boolean := false;
  v_available integer;
  v_unrequested_id uuid;
  v_unrequested_reason text;
  v_now timestamptz;
begin
  if p_provider is null or p_provider not in ('xpay', 'fake') or p_paid is null or p_session_id is null then
    raise exception using message = 'invalid_result', detail = 'A result names its provider, its session, and paid or not.';
  end if;
  if p_paid and (p_amount_piasters is null or p_amount_piasters <= 0 or p_currency is null or p_currency !~ '^[A-Z]{3}$') then
    raise exception using message = 'invalid_result', detail = 'A paid result without the captured amount never confirms.';
  end if;
  if not p_paid and (p_failed_reason is null or p_failed_reason not in ('cancelled', 'expired', 'provider_failed', 'replaced')) then
    raise exception using message = 'invalid_result', detail = 'A failed result says why.';
  end if;

  select p.id, p.booking_id into v_payment_id, v_booking_id
  from public.payments p where p.provider = p_provider and p.provider_session_id = p_session_id;
  if v_payment_id is null and p_payment_id is not null then
    select p.id, p.booking_id into v_payment_id, v_booking_id
    from public.payments p
    where p.id = p_payment_id and p.provider = p_provider and p.provider_session_id is null;
  end if;
  if v_payment_id is null then
    raise exception using message = 'payment_not_found', detail = 'No payment matches this session.';
  end if;

  if p_event_id is not null then
    insert into public.payment_events (provider, event_id, event_type, provider_session_id, payment_id, livemode, outcome)
      values (p_provider, p_event_id, coalesce(p_event_type, 'unknown'), p_session_id, v_payment_id, coalesce(p_livemode, false), 'applied')
      on conflict (provider, event_id) do nothing
      returning id into v_event_row;
    v_duplicate := v_event_row is null;
  end if;

  -- Lock order: booking, then payment (then departure, then refund).
  select b.* into v_booking from public.bookings b where b.id = v_booking_id for update;
  select p.* into v_payment from public.payments p where p.id = v_payment_id for update;

  if not v_duplicate then
    if v_payment.provider_session_id is null then
      update public.payments p
        set provider_session_id = p_session_id, status = case when p.status = 'CREATED' then 'PENDING' else p.status end
        where p.id = v_payment_id
        returning * into v_payment;
    end if;
    if p_payment_intent_id is not null and v_payment.provider_payment_id is null then
      update public.payments p set provider_payment_id = p_payment_intent_id where p.id = v_payment_id
        returning * into v_payment;
    end if;

    if p_paid and v_payment.status in ('PENDING', 'FAILED') then
      update public.payments p
        set status = 'PAID', paid_amount_piasters = p_amount_piasters, paid_currency = p_currency
        where p.id = v_payment_id
        returning * into v_payment;
      v_changed := true;

      if v_booking.status not in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') then
        v_reason := 'duplicate_payment';
      elsif p_amount_piasters <> v_booking.total_piasters or p_currency <> v_booking.currency then
        v_reason := 'amount_mismatch';
      else
        select d.* into v_departure from public.departures d where d.id = v_booking.departure_id for update;
        -- The clock after the locks, not the transaction start: a result that waited on a lock across
        -- the hold's end is late, and must pass the seat check like any late payment (rule 1).
        v_now := clock_timestamp();
        if v_departure.status <> 'scheduled' or v_departure.departs_at <= v_now
          or v_departure.departs_at <> v_booking.departs_at then
          v_reason := 'departure_unavailable';
        elsif v_booking.hold_expires_at <= v_now then
          -- Paid after the hold ended (Q13): only seats still free can be confirmed.
          select c.available into v_available from private.departure_seat_counts(v_departure.id) c;
          -- The count uses the transaction start, so it may still count this booking's own hold.
          if v_booking.hold_expires_at > now() then
            v_available := v_available + v_booking.seats;
          end if;
          if v_available < v_booking.seats then
            v_reason := 'seats_unavailable';
          end if;
        end if;
      end if;

      if v_reason is null then
        update public.bookings b set status = 'CONFIRMED' where b.id = v_booking_id returning * into v_booking;
        v_outcome := 'confirmed';
        v_newly := true;
        select t.status <> 'published' or a.disabled_at is not null into v_hidden
        from public.trips t join public.agencies a on a.id = t.agency_id
        where t.id = v_booking.trip_id;
      else
        update public.payments p set status = 'REFUND_PENDING' where p.id = v_payment_id returning * into v_payment;
        insert into public.refunds (payment_id, booking_id, amount_piasters, currency, status, reason)
          values (v_payment_id, v_booking_id, v_payment.paid_amount_piasters, v_payment.paid_currency, 'REFUND_PENDING', v_reason)
          returning id into v_refund_id;
        if v_reason <> 'duplicate_payment' then
          update public.bookings b
            set status = 'ADMIN_CANCELLED', cancelled_by = 'system', cancellation_reason = v_reason
            where b.id = v_booking_id
            returning * into v_booking;
        end if;
        v_outcome := 'refund_needed';
      end if;
    elsif not p_paid and v_payment.status in ('CREATED', 'PENDING') then
      update public.payments p set status = 'FAILED', failure_reason = p_failed_reason where p.id = v_payment_id
        returning * into v_payment;
      perform private.reopen_hold(v_booking_id);
      select b.* into v_booking from public.bookings b where b.id = v_booking_id;
      v_outcome := 'failed';
      v_reason := p_failed_reason;
      v_changed := true;
    end if;
  end if;

  -- A refund whose first request never ran (a crash after commit) is handed back on every delivery.
  if v_refund_id is null then
    select r.id, r.reason into v_unrequested_id, v_unrequested_reason
    from public.refunds r
    where r.payment_id = v_payment_id and r.status = 'REFUND_PENDING'
      and r.provider_refund_id is null and r.requested_at is null;
    if v_unrequested_id is not null then
      v_refund_id := v_unrequested_id;
      v_reason := v_unrequested_reason;
    end if;
  end if;

  if v_event_row is not null then
    update public.payment_events e
      set outcome = case
          when v_changed then 'applied'
          when (p_paid and v_payment.status in ('PAID', 'REFUND_PENDING', 'REFUNDED'))
            or (not p_paid and v_payment.status = 'FAILED') then 'duplicate'
          else 'ignored'
        end,
        processed_at = now()
      where e.id = v_event_row;
  end if;

  return query select
    v_outcome, v_booking_id, v_payment_id, v_refund_id, v_reason, v_newly, coalesce(v_hidden, false),
    v_booking.status = 'CONFIRMED' and v_booking.confirmation_email_sent_at is null,
    (v_booking.status = 'CONFIRMED' or (v_booking.status = 'ADMIN_CANCELLED' and v_booking.cancelled_by = 'system'))
      and v_booking.ops_email_sent_at is null,
    v_booking.status = 'ADMIN_CANCELLED' and v_booking.cancelled_by = 'system' and v_booking.refund_email_sent_at is null;
end;
$$;

-- AC-24: apply a verified refund result (a signed event or a lookup). Matches our refund by the
-- provider's refund id, else the payment by its payment intent. A refund made in the provider's
-- dashboard creates the missing refund record (created_by empty, reason from the booking). Success
-- moves refund and payment to REFUNDED. An event id is recorded once, like payments. There is no
-- amount here on purpose: we only ever refund in full, the adapter ignores partial `charge.refunded`
-- events, and the recheck only adopts a provider refund for exactly the captured amount.
create function api.apply_refund_result(
  p_provider text,
  p_provider_refund_id text,
  p_payment_intent_id text,
  p_succeeded boolean,
  p_event_id text,
  p_event_type text,
  p_livemode boolean
)
returns table (outcome text, booking_id uuid, refund_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_refund_id uuid;
  v_payment_id uuid;
  v_booking_id uuid;
  v_booking public.bookings;
  v_payment public.payments;
  v_refund public.refunds;
  v_event_row uuid;
  v_duplicate boolean := false;
  v_outcome text := 'noop';
begin
  if p_provider is null or p_provider not in ('xpay', 'fake') or p_succeeded is null
    or (p_provider_refund_id is null and p_payment_intent_id is null) then
    raise exception using message = 'invalid_result', detail = 'A refund result names its provider, a refund or payment, and success.';
  end if;

  if p_provider_refund_id is not null then
    select r.id, r.payment_id, r.booking_id into v_refund_id, v_payment_id, v_booking_id
    from public.refunds r join public.payments p on p.id = r.payment_id
    where r.provider_refund_id = p_provider_refund_id and p.provider = p_provider;
  end if;
  if v_payment_id is null and p_payment_intent_id is not null then
    select p.id, p.booking_id into v_payment_id, v_booking_id
    from public.payments p where p.provider = p_provider and p.provider_payment_id = p_payment_intent_id;
  end if;
  if v_payment_id is null then
    raise exception using message = 'payment_not_found', detail = 'No payment matches this refund.';
  end if;

  if p_event_id is not null then
    insert into public.payment_events (provider, event_id, event_type, payment_id, livemode, outcome)
      values (p_provider, p_event_id, coalesce(p_event_type, 'unknown'), v_payment_id, coalesce(p_livemode, false), 'applied')
      on conflict (provider, event_id) do nothing
      returning id into v_event_row;
    v_duplicate := v_event_row is null;
  end if;

  -- Lock order: booking, payment, refund.
  select b.* into v_booking from public.bookings b where b.id = v_booking_id for update;
  select p.* into v_payment from public.payments p where p.id = v_payment_id for update;
  if v_refund_id is null then
    select r.id into v_refund_id from public.refunds r
    where r.payment_id = v_payment_id and r.status = 'REFUND_PENDING'
      and (r.provider_refund_id is null or p_provider_refund_id is null or r.provider_refund_id = p_provider_refund_id);
  end if;
  if v_refund_id is not null then
    select r.* into v_refund from public.refunds r where r.id = v_refund_id for update;
  end if;

  if not v_duplicate then
    if v_refund.id is null and v_payment.status = 'PAID' then
      -- Not ours: a refund made in the provider's dashboard.
      update public.payments p set status = 'REFUND_PENDING' where p.id = v_payment_id returning * into v_payment;
      insert into public.refunds (payment_id, booking_id, amount_piasters, currency, status, reason, provider_refund_id, requested_at)
        values (
          v_payment_id, v_booking_id, v_payment.paid_amount_piasters, v_payment.paid_currency, 'REFUND_PENDING',
          case when v_booking.cancellation_reason in ('seats_unavailable', 'departure_unavailable', 'amount_mismatch', 'duplicate_payment')
            then v_booking.cancellation_reason end,
          p_provider_refund_id, now()
        )
        returning * into v_refund;
      v_outcome := 'recorded';
    elsif v_refund.id is not null and v_refund.provider_refund_id is null and p_provider_refund_id is not null then
      update public.refunds r
        set provider_refund_id = p_provider_refund_id, requested_at = coalesce(r.requested_at, now())
        where r.id = v_refund.id
        returning * into v_refund;
      v_outcome := 'recorded';
    end if;

    if p_succeeded and v_refund.id is not null and v_refund.status = 'REFUND_PENDING' then
      update public.refunds r set status = 'REFUNDED' where r.id = v_refund.id returning * into v_refund;
      update public.payments p set status = 'REFUNDED' where p.id = v_payment_id and p.status = 'REFUND_PENDING';
      v_outcome := 'refunded';
    end if;
  end if;

  if v_event_row is not null then
    update public.payment_events e
      set outcome = case when v_outcome <> 'noop' then 'applied' else 'duplicate' end, processed_at = now()
      where e.id = v_event_row;
  end if;

  return query select v_outcome, v_booking_id, v_refund.id;
end;
$$;

-- AC-24: the provider accepted our refund request; its id is kept, and the first request time stays
-- (the 24 hour idempotency window starts there).
create function api.refund_requested(p_refund_id uuid, p_provider_refund_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment_id uuid;
  v_booking_id uuid;
  v_refund public.refunds;
begin
  if p_provider_refund_id is null or char_length(p_provider_refund_id) not between 1 and 255 then
    raise exception using message = 'invalid_result', detail = 'A refund request answer carries the provider''s id.';
  end if;
  select r.payment_id, r.booking_id into v_payment_id, v_booking_id from public.refunds r where r.id = p_refund_id;
  if v_payment_id is null then
    raise exception using message = 'not_found', detail = 'No such refund.';
  end if;
  perform 1 from public.bookings b where b.id = v_booking_id for update;
  perform 1 from public.payments p where p.id = v_payment_id for update;
  select r.* into v_refund from public.refunds r where r.id = p_refund_id for update;

  if v_refund.provider_refund_id is not null and v_refund.provider_refund_id <> p_provider_refund_id then
    raise exception using message = 'invalid_state', detail = 'This refund already has another provider id.';
  end if;
  update public.refunds r
    set provider_refund_id = p_provider_refund_id, requested_at = coalesce(r.requested_at, now())
    where r.id = p_refund_id;
end;
$$;

-- AC-24: our refund request failed. Returns the first request time, which decides whether the
-- recheck may request again with the same key (within 24 hours) or must stop and alert.
create function api.refund_request_failed(p_refund_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment_id uuid;
  v_booking_id uuid;
  v_requested_at timestamptz;
begin
  select r.payment_id, r.booking_id into v_payment_id, v_booking_id from public.refunds r where r.id = p_refund_id;
  if v_payment_id is null then
    raise exception using message = 'not_found', detail = 'No such refund.';
  end if;
  perform 1 from public.bookings b where b.id = v_booking_id for update;
  perform 1 from public.payments p where p.id = v_payment_id for update;
  update public.refunds r
    set requested_at = coalesce(r.requested_at, now()), last_error_at = now()
    where r.id = p_refund_id
    returning r.requested_at into v_requested_at;
  return v_requested_at;
end;
$$;

-- AC-27: claim the right to ask the provider about one payment. True (and the time is stamped) only
-- when the previous lookup is older than the interval, so the return page's polling and a recheck
-- never hammer the provider.
create function api.checkout_claim_lookup(p_payment_id uuid, p_min_interval_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_min_interval_seconds is null or p_min_interval_seconds not between 1 and 3600 then
    raise exception using message = 'invalid_settings', detail = 'Lookup interval out of range.';
  end if;
  update public.payments p set last_checked_at = now()
    where p.id = p_payment_id
      and (p.last_checked_at is null or p.last_checked_at <= now() - make_interval(secs => p_min_interval_seconds));
  return found;
end;
$$;

-- AC-29: an email was accepted by Resend; mark it once so a retry only ever repeats an email Resend
-- drops by its idempotency key.
create function api.checkout_mark_email_sent(p_booking_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_kind is null or p_kind not in ('confirmation', 'ops', 'refund') then
    raise exception using message = 'invalid_settings', detail = 'Unknown email kind.';
  end if;
  update public.bookings b
    set confirmation_email_sent_at = case when p_kind = 'confirmation' then coalesce(b.confirmation_email_sent_at, now()) else b.confirmation_email_sent_at end,
      ops_email_sent_at = case when p_kind = 'ops' then coalesce(b.ops_email_sent_at, now()) else b.ops_email_sent_at end,
      refund_email_sent_at = case when p_kind = 'refund' then coalesce(b.refund_email_sent_at, now()) else b.refund_email_sent_at end
    where b.id = p_booking_id;
  if not found then
    raise exception using message = 'not_found', detail = 'No such booking.';
  end if;
end;
$$;

-- ============================================================================ rate limit peek (AC-28)
-- The booking page refuses to check tokens from an address that already failed too often in the
-- current window: 0 when another check is allowed, else the seconds left. Never counts; the page
-- counts failures with api.consume_rate_limit.
create function api.rate_limit_retry_after(p_key text, p_max integer, p_window_seconds integer)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_window_start timestamptz;
  v_count integer;
begin
  if p_key is null or char_length(p_key) not between 1 and 200
    or p_max is null or p_max < 1
    or p_window_seconds is null or p_window_seconds not between 1 and 86400 then
    raise exception using message = 'invalid_settings', detail = 'Rate limit settings out of range.';
  end if;

  v_window_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  select r.count into v_count from public.rate_limits r where r.key = p_key and r.window_start = v_window_start;
  if coalesce(v_count, 0) < p_max then
    return 0;
  end if;
  return greatest(1, ceil(extract(epoch from (v_window_start + make_interval(secs => p_window_seconds) - now())))::integer);
end;
$$;

-- ============================================================================ recheck (AC-30)
-- Every 10 minutes: POST our recheck route with the cron secret. Both the route URL and the secret
-- live in Supabase Vault (`reconcile_url`, `reconcile_secret`), set by the owner on the cloud project
-- only; without them this does nothing, so local and CI databases stay quiet. Returns the pg_net
-- request id, or null when nothing was sent.
create function private.reconcile_tick()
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
  return net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
    timeout_milliseconds := 60000
  );
end;
$$;

-- ============================================================================ triggers
create trigger payments_guard
  before insert or update or delete on public.payments
  for each row execute function private.guard_payments();
create trigger refunds_guard
  before insert or update or delete on public.refunds
  for each row execute function private.guard_refunds();
-- payment.created, payment.pending, payment.paid, payment.failed, payment.refund_pending,
-- payment.refunded; refund.created, refund.refunded (rule 7, AC-32). No personal data is audited.
create trigger payments_audit
  after insert or update on public.payments
  for each row execute function private.audit_row_change('payment', 'status,amount_piasters');
create trigger refunds_audit
  after insert or update on public.refunds
  for each row execute function private.audit_row_change('refund', 'status,amount_piasters,reason');

-- ============================================================================ function privileges
-- Supabase grants new functions to PUBLIC, anon, and authenticated by default: revoke everything,
-- then grant exactly what the spec lists (pgTAP 005 keeps the api list).
revoke all on function
  private.guard_payments(),
  private.guard_refunds(),
  private.reopen_hold(uuid),
  private.reconcile_tick(),
  api.checkout_start_payment(uuid, text, integer, integer, integer),
  api.checkout_payment_session(uuid, text, text),
  api.checkout_payment_failed(uuid, text),
  api.apply_payment_result(text, text, uuid, boolean, text, integer, text, text, text, text, boolean),
  api.apply_refund_result(text, text, text, boolean, text, text, boolean),
  api.refund_requested(uuid, text),
  api.refund_request_failed(uuid),
  api.checkout_claim_lookup(uuid, integer),
  api.checkout_mark_email_sent(uuid, text),
  api.rate_limit_retry_after(text, integer, integer)
  from public, anon, authenticated, service_role;

grant execute on function
  api.checkout_start_payment(uuid, text, integer, integer, integer),
  api.checkout_payment_session(uuid, text, text),
  api.checkout_payment_failed(uuid, text),
  api.apply_payment_result(text, text, uuid, boolean, text, integer, text, text, text, text, boolean),
  api.apply_refund_result(text, text, text, boolean, text, text, boolean),
  api.refund_requested(uuid, text),
  api.refund_request_failed(uuid),
  api.checkout_claim_lookup(uuid, integer),
  api.checkout_mark_email_sent(uuid, text),
  api.rate_limit_retry_after(text, integer, integer)
  to service_role;

-- ============================================================================ schedule
select cron.schedule('reconcile-payments', '*/10 * * * *', 'select private.reconcile_tick()');
