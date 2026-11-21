-- Position 11 (spec 0009): admin operations. Settlement records (one per booking that reaches
-- CONFIRMED, made by a trigger, held by a payments trigger on any refund of the confirming payment,
-- moved by the clock in a database job, and by admins by hand), append only booking notes, the admin
-- cancel with a refund by the brief's policy, CONFIRMED -> COMPLETED by the same job, the booking
-- search and payment counts for the admin pages, and the cancellation email mark.
--
-- Who sees what (rule 3): admins only. Agency logins and anon read and write nothing new here; the
-- secret key gets nothing (the cancel is called with the admin's own session so the audit names the
-- admin, rule 7). Admins hold no write grant on bookings, payments, or refunds: the guards' new admin
-- branches are reachable only through api.admin_cancel_booking.
--
-- Lock order: booking -> payment -> settlement (the payments trigger). The settlement guard never
-- locks a booking; batch settlement updates and the job lock rows in id order.
--
-- Guard codes (P0001, the code as message): invalid_transition, immutable_column, invalid_snapshot,
-- settlement_refunded, invalid_reference, invalid_paid_on, invalid_reason, invalid_action, too_many,
-- not_found, mixed_agencies, booking_not_cancellable, invalid_initiator, outcome_changed, forbidden.

-- ============================================================================ bookings and refunds
alter table public.bookings add column cancellation_email_sent_at timestamptz;

comment on column public.bookings.cancellation_email_sent_at is
  'Spec 0009 AC-13: the cancellation email for a customer, agency, or admin cancel was accepted by Resend. Set once.';

alter table public.refunds drop constraint refunds_reason;
alter table public.refunds add constraint refunds_reason
  check (reason in ('seats_unavailable', 'departure_unavailable', 'amount_mismatch', 'duplicate_payment', 'booking_cancelled'));

-- ============================================================================ settlements (AC-5 to AC-9)
create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings (id) on delete restrict,
  agency_id uuid not null references public.agencies (id) on delete restrict,
  gross_piasters integer not null constraint settlements_gross_min check (gross_piasters >= 0),
  commission_piasters integer not null constraint settlements_commission_min check (commission_piasters >= 0),
  amount_piasters integer not null,
  currency text not null default 'EGP' constraint settlements_currency check (currency = 'EGP'),
  status text not null
    constraint settlements_status check (status in ('NOT_ELIGIBLE', 'ELIGIBLE', 'PROCESSING', 'SETTLED', 'HELD')),
  eligible_at timestamptz not null,
  hold_reason text constraint settlements_hold_reason_length check (char_length(hold_reason) between 1 and 500),
  booking_refunded_at timestamptz,
  payout_reference text
    constraint settlements_payout_reference_length check (char_length(payout_reference) between 1 and 120),
  paid_on date,
  processing_at timestamptz,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint settlements_amount check (amount_piasters = gross_piasters - commission_piasters),
  constraint settlements_held_reason check ((status = 'HELD') = (hold_reason is not null)),
  constraint settlements_settled_record check (
    (status = 'SETTLED' and payout_reference is not null and paid_on is not null and settled_at is not null)
    or (status <> 'SETTLED' and payout_reference is null and paid_on is null)
  )
);

comment on table public.settlements is
  'Spec 0009: what Leal owes an agency for one confirmed booking (brief section 18). Records an admin''s manual payout; never moves money (rule 6). Never deleted.';

create index settlements_status_eligible_idx on public.settlements (status, eligible_at);
create index settlements_agency_status_idx on public.settlements (agency_id, status);

alter table public.settlements enable row level security;

-- ============================================================================ booking notes (AC-10)
create table public.booking_notes (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete restrict,
  body text not null constraint booking_notes_body_length check (btrim(body) <> '' and char_length(body) <= 1000),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);

comment on table public.booking_notes is
  'Spec 0009 AC-10: internal admin notes on a booking (brief section 39). Append only; never shown to agencies or tourists.';

create index booking_notes_booking_created_idx on public.booking_notes (booking_id, created_at);

alter table public.booking_notes enable row level security;

-- ============================================================================ grants
revoke all on public.settlements, public.booking_notes from anon, authenticated, service_role;

-- authenticated: RLS (admins only) and the guards decide. booking_refunded_at is never in the
-- update grant: only the payments trigger sets it (AC-8). processing_at and settled_at belong to the
-- guard too (security review 11): an admin's own times could never forge a payout date.
grant select on public.settlements to authenticated;
grant update (status, hold_reason, payout_reference, paid_on) on public.settlements to authenticated;
grant select, insert on public.booking_notes to authenticated;

-- ============================================================================ settlement guard
-- Inserts come only from the bookings trigger (and the backfill), and every amount comes from the
-- booking: gross = total, commission = floor(total x commission_bps / 10000) from its snapshot,
-- eligible_at = departs_at - 24 hours (mirrored by platform.settlementEligibleHoursBeforeDeparture).
-- A booking whose confirming payment is already refunded starts HELD ("Booking refunded").
--
-- Updates, by who makes them:
--   the payments trigger (trigger depth 2)  sets booking_refunded_at once; NOT_ELIGIBLE, ELIGIBLE,
--                                           or HELD becomes HELD "Booking refunded"; PROCESSING and
--                                           SETTLED keep their state ("Refunded after payout")
--   the job (system)                        NOT_ELIGIBLE -> ELIGIBLE once eligible_at has passed
--   an admin                                ELIGIBLE -> PROCESSING; ELIGIBLE or PROCESSING -> SETTLED
--                                           (reference, paid on date); NOT_ELIGIBLE, ELIGIBLE, or
--                                           PROCESSING -> HELD (reason); HELD -> released by the clock.
--                                           Process, settle, and release are refused once refunded.
-- SETTLED is final. Amounts, booking, agency, and eligible_at never change.
create function private.guard_settlements()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller text := private.caller_kind();
  v_booking public.bookings;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
begin
  if v_caller = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins change settlements.';
  end if;
  if tg_op = 'DELETE' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Settlements are never deleted.';
  end if;

  if tg_op = 'INSERT' then
    if v_caller = 'admin' and pg_trigger_depth() < 2 then
      raise exception using message = 'forbidden', errcode = '42501', detail = 'Settlements are created by the database.';
    end if;
    select b.* into v_booking from public.bookings b where b.id = new.booking_id;
    if v_booking.id is null or v_booking.confirmed_at is null then
      raise exception using message = 'invalid_snapshot', detail = 'A settlement belongs to a booking that reached CONFIRMED.';
    end if;
    new.agency_id := v_booking.agency_id;
    new.gross_piasters := v_booking.total_piasters;
    new.commission_piasters := floor(v_booking.total_piasters::numeric * v_booking.commission_bps / 10000)::integer;
    new.amount_piasters := new.gross_piasters - new.commission_piasters;
    new.currency := 'EGP';
    new.eligible_at := v_booking.departs_at - interval '24 hours';
    new.payout_reference := null;
    new.paid_on := null;
    new.processing_at := null;
    new.settled_at := null;
    new.created_at := now();
    new.updated_at := now();
    if private.confirming_payment_refunded(new.booking_id) then
      new.status := 'HELD';
      new.hold_reason := 'Booking refunded';
      new.booking_refunded_at := now();
    else
      new.status := case when new.eligible_at <= now() then 'ELIGIBLE' else 'NOT_ELIGIBLE' end;
      new.hold_reason := null;
      new.booking_refunded_at := null;
    end if;
    return new;
  end if;

  -- UPDATE
  if new.id is distinct from old.id or new.booking_id is distinct from old.booking_id
    or new.agency_id is distinct from old.agency_id or new.gross_piasters is distinct from old.gross_piasters
    or new.commission_piasters is distinct from old.commission_piasters
    or new.amount_piasters is distinct from old.amount_piasters or new.currency is distinct from old.currency
    or new.eligible_at is distinct from old.eligible_at or new.created_at is distinct from old.created_at then
    raise exception using message = 'immutable_column', detail = 'A settlement''s booking and amounts never change.';
  end if;

  if new.booking_refunded_at is distinct from old.booking_refunded_at then
    if old.booking_refunded_at is not null or pg_trigger_depth() < 2 then
      raise exception using message = 'immutable_column', detail = 'Only a refund of the booking marks its settlement.';
    end if;
    -- The payments trigger: hold the money, or flag a payout already made.
    if (old.status in ('NOT_ELIGIBLE', 'ELIGIBLE', 'HELD')
          and (new.status <> 'HELD' or new.hold_reason is distinct from 'Booking refunded'))
      or (old.status in ('PROCESSING', 'SETTLED') and new.status <> old.status)
      or new.payout_reference is distinct from old.payout_reference or new.paid_on is distinct from old.paid_on
      or new.processing_at is distinct from old.processing_at or new.settled_at is distinct from old.settled_at then
      raise exception using message = 'invalid_transition', detail = 'A refund holds a settlement or flags its payout.';
    end if;
    new.updated_at := now();
    return new;
  end if;

  if new.status is distinct from old.status then
    -- The guard owns these times: each move below sets only its own.
    new.processing_at := old.processing_at;
    new.settled_at := old.settled_at;
    if v_caller = 'system' then
      if not (old.status = 'NOT_ELIGIBLE' and new.status = 'ELIGIBLE' and old.eligible_at <= now()) then
        raise exception using message = 'invalid_transition', detail = 'The job only makes a settlement eligible, on time.';
      end if;
    elsif old.status = 'SETTLED' then
      raise exception using message = 'invalid_transition', detail = 'A settled payout is final.';
    elsif new.status = 'PROCESSING' then
      if old.status <> 'ELIGIBLE' then
        raise exception using message = 'invalid_transition', detail = 'Only an eligible settlement is processed.';
      end if;
      if old.booking_refunded_at is not null then
        raise exception using message = 'settlement_refunded', detail = 'The booking was refunded.';
      end if;
      new.processing_at := now();
    elsif new.status = 'SETTLED' then
      if old.status not in ('ELIGIBLE', 'PROCESSING') then
        raise exception using message = 'invalid_transition', detail = 'Nothing is settled before it is eligible (brief section 18).';
      end if;
      if old.booking_refunded_at is not null then
        raise exception using message = 'settlement_refunded', detail = 'The booking was refunded.';
      end if;
      if new.payout_reference is null or btrim(new.payout_reference) = '' or char_length(new.payout_reference) > 120 then
        raise exception using message = 'invalid_reference', detail = 'A payout reference has 1 to 120 characters.';
      end if;
      select b.* into v_booking from public.bookings b where b.id = old.booking_id;
      if new.paid_on is null or new.paid_on > v_today
        or new.paid_on < (v_booking.created_at at time zone 'Africa/Cairo')::date then
        raise exception using message = 'invalid_paid_on', detail = 'The payout date is between the booking date and today.';
      end if;
      new.payout_reference := btrim(new.payout_reference);
      new.settled_at := now();
    elsif new.status = 'HELD' then
      if old.status not in ('NOT_ELIGIBLE', 'ELIGIBLE', 'PROCESSING') then
        raise exception using message = 'invalid_transition', detail = 'That settlement cannot be held.';
      end if;
      if new.hold_reason is null or btrim(new.hold_reason) = '' or char_length(new.hold_reason) > 500 then
        raise exception using message = 'invalid_reason', detail = 'A hold reason has 1 to 500 characters.';
      end if;
      new.hold_reason := btrim(new.hold_reason);
    elsif new.status in ('NOT_ELIGIBLE', 'ELIGIBLE') then
      if old.status <> 'HELD' then
        raise exception using message = 'invalid_transition', detail = 'Only a held settlement is released.';
      end if;
      if old.booking_refunded_at is not null then
        raise exception using message = 'settlement_refunded', detail = 'The booking was refunded.';
      end if;
      if new.status <> (case when old.eligible_at <= now() then 'ELIGIBLE' else 'NOT_ELIGIBLE' end) then
        raise exception using message = 'invalid_transition', detail = 'A release follows the clock.';
      end if;
      new.hold_reason := null;
      new.processing_at := null;
    else
      raise exception using message = 'invalid_transition', detail = 'That settlement status change is not allowed.';
    end if;
  elsif new.hold_reason is distinct from old.hold_reason or new.payout_reference is distinct from old.payout_reference
    or new.paid_on is distinct from old.paid_on or new.processing_at is distinct from old.processing_at
    or new.settled_at is distinct from old.settled_at then
    raise exception using message = 'immutable_column', detail = 'These change only with the status.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- ============================================================================ booking notes guard
create function private.guard_booking_notes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.caller_kind() <> 'admin' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins write booking notes.';
  end if;
  if tg_op <> 'INSERT' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Notes are never edited or deleted.';
  end if;
  new.created_by := auth.uid();
  new.created_at := now();
  return new;
end;
$$;

-- ============================================================================ confirming payment
-- AC-11: a booking's confirming payment is its PAID payment, else its REFUND_PENDING or REFUNDED one
-- whose refund is not a duplicate payment refund. True when that payment exists and is refunded.
create function private.confirming_payment_refunded(p_booking_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from public.payments p where p.booking_id = p_booking_id and p.status = 'PAID')
    and exists (
      select 1 from public.payments p
      where p.booking_id = p_booking_id and p.status in ('REFUND_PENDING', 'REFUNDED')
        and not exists (select 1 from public.refunds r where r.payment_id = p.id and r.reason = 'duplicate_payment')
    )
$$;

-- ============================================================================ booking guard
-- `payments`'s guard_bookings, every rule kept, plus the admin cancel branch (AC-12), the job's
-- CONFIRMED -> COMPLETED (AC-6), and the cancellation email mark (set once, null on insert).
create or replace function private.guard_bookings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_departure public.departures;
  v_caller text := private.caller_kind();
  -- `seats` is generated (not yet computed in a BEFORE trigger) and can never be written anyway.
  v_fixed text[] := array['status', 'cancelled_by', 'cancelled_at', 'cancellation_reason', 'updated_at', 'seats'];
begin
  if v_caller = 'user' or (v_caller = 'admin' and tg_op <> 'UPDATE') then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Bookings change only through the checkout and admin functions.';
  end if;

  -- Admin cancel (spec 0009 AC-12): reachable only through api.admin_cancel_booking, since admins hold
  -- no write grant on bookings. A confirmed booking whose departure + 24 hours has not passed moves to
  -- the cancelled state of its initiator; nothing else on the row changes; confirmed_at stays.
  if v_caller = 'admin' then
    if old.status <> 'CONFIRMED'
      or (new.status, new.cancelled_by) not in (
        ('CUSTOMER_CANCELLED', 'customer'), ('AGENCY_CANCELLED', 'agency'), ('ADMIN_CANCELLED', 'admin'))
      or new.cancelled_by is null
      or new.cancellation_reason is null
      or old.departs_at + interval '24 hours' <= clock_timestamp()
      -- Set only by api.admin_cancel_booking for this booking (security review 11): a future write
      -- grant on bookings could never reach this branch.
      or current_setting('leal.admin_cancel', true) is distinct from new.id::text then
      raise exception using message = 'invalid_transition', detail = 'An admin only cancels a confirmed booking before departure + 24 hours.';
    end if;
    if (to_jsonb(new) - v_fixed) is distinct from (to_jsonb(old) - v_fixed) then
      raise exception using message = 'immutable_column', detail = 'An admin cancel changes only the status and the cancellation.';
    end if;
    new.cancelled_at := now();
    new.confirmed_at := old.confirmed_at;
    new.updated_at := now();
    return new;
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
    new.cancellation_email_sent_at := null;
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
    or (old.cancellation_email_sent_at is not null and new.cancellation_email_sent_at is distinct from old.cancellation_email_sent_at)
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
    elsif old.status = 'CONFIRMED' and new.status = 'COMPLETED' then
      -- Spec 0009 AC-6: the operations job, once departure + 24 hours has passed.
      if old.departs_at + interval '24 hours' > now() then
        raise exception using message = 'invalid_transition', detail = 'A booking completes 24 hours after departure.';
      end if;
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

-- ============================================================================ payment guard
-- `payments`'s guard_payments, every rule kept, plus the admin branch (AC-12).
create or replace function private.guard_payments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
  v_caller text := private.caller_kind();
begin
  if v_caller = 'user' or (v_caller = 'admin' and tg_op <> 'UPDATE') then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Payments change only through the checkout and admin functions.';
  end if;

  -- Admin cancel (spec 0009 AC-12): PAID -> REFUND_PENDING and nothing else, only while this same
  -- transaction cancels the booking (its cancelled_at is this transaction's now()).
  if v_caller = 'admin' then
    if not (old.status = 'PAID' and new.status = 'REFUND_PENDING')
      or current_setting('leal.admin_cancel', true) is distinct from new.booking_id::text
      or (to_jsonb(new) - array['status', 'updated_at']) is distinct from (to_jsonb(old) - array['status', 'updated_at'])
      or not exists (
        select 1 from public.bookings b
        where b.id = new.booking_id
          and b.status in ('CUSTOMER_CANCELLED', 'AGENCY_CANCELLED', 'ADMIN_CANCELLED')
          and b.cancelled_by in ('customer', 'agency', 'admin')
          and b.cancelled_at = now()
      ) then
      raise exception using message = 'invalid_transition', detail = 'An admin refunds a payment only while cancelling its booking.';
    end if;
    new.updated_at := now();
    return new;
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

-- ============================================================================ refund guard
-- `payments`'s guard_refunds, every rule kept, plus the admin insert branch (AC-12).
create or replace function private.guard_refunds()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
  v_caller text := private.caller_kind();
begin
  if v_caller = 'user' or (v_caller = 'admin' and tg_op <> 'INSERT') then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Refunds change only through the checkout and admin functions.';
  end if;

  -- Admin cancel (spec 0009 AC-12): one refund with reason booking_cancelled, by this admin, only while
  -- this same transaction cancels the booking. The snapshot checks below still apply.
  if v_caller = 'admin' and (
    new.reason is distinct from 'booking_cancelled' or new.created_by is distinct from auth.uid()
    or current_setting('leal.admin_cancel', true) is distinct from new.booking_id::text
    or not exists (
      select 1 from public.bookings b
      where b.id = new.booking_id
        and b.status in ('CUSTOMER_CANCELLED', 'AGENCY_CANCELLED', 'ADMIN_CANCELLED')
        and b.cancelled_by in ('customer', 'agency', 'admin')
        and b.cancelled_at = now()
    )
  ) then
    raise exception using message = 'invalid_transition', detail = 'An admin refund belongs to the booking it cancels.';
  end if;
  -- Inserts only: the system completes these refunds later (provider id, REFUNDED).
  if v_caller = 'system' and tg_op = 'INSERT' and new.reason = 'booking_cancelled' then
    raise exception using message = 'invalid_transition', detail = 'Only an admin cancel refunds with booking_cancelled.';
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

-- ============================================================================ refund results
-- `payments`'s apply_refund_result, unchanged except one rule: a dashboard refund copies the
-- booking's cancellation reason only for a system cancel. An admin's cancel reason is free text
-- and must never be read as a system code (security review 11).
create or replace function api.apply_refund_result(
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
          case when v_booking.cancelled_by = 'system'
              and v_booking.cancellation_reason in ('seats_unavailable', 'departure_unavailable', 'amount_mismatch', 'duplicate_payment')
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

-- ============================================================================ settlement triggers
-- AC-5: every booking that reaches CONFIRMED, by any path, gets its settlement in the same
-- transaction. The guard fills in every value from the booking.
create function private.create_settlement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.settlements (booking_id) values (new.id)
  on conflict (booking_id) do nothing;
  return null;
end;
$$;

-- AC-7: the booking's confirming payment moved to REFUND_PENDING (an admin cancel, or a refund made
-- in the XPay dashboard and adopted by the recheck): hold the settlement, or flag a payout already
-- made. A duplicate payment's refund leaves it alone: that payment is refunded while the booking's
-- confirming payment is still PAID (its refund row is written right after this update).
create function private.hold_refunded_settlement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.payments q where q.booking_id = new.booking_id and q.id <> new.id and q.status = 'PAID'
  ) then
    return null;
  end if;
  update public.settlements s
  set status = case when s.status in ('NOT_ELIGIBLE', 'ELIGIBLE', 'HELD') then 'HELD' else s.status end,
    hold_reason = case when s.status in ('NOT_ELIGIBLE', 'ELIGIBLE', 'HELD') then 'Booking refunded' else s.hold_reason end,
    booking_refunded_at = now()
  where s.booking_id = new.booking_id and s.booking_refunded_at is null;
  return null;
end;
$$;

-- ============================================================================ backfill (AC-5)
-- One settlement for every booking that reached CONFIRMED and has a confirming payment, with the
-- same rules (HELD "Booking refunded" when that payment is already refunded). Bookings cancelled by
-- the system before confirming never reached CONFIRMED, so they get none. Safe to run again.
create function private.backfill_settlements()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.settlements (booking_id)
  select b.id
  from public.bookings b
  where b.confirmed_at is not null
    and not exists (select 1 from public.settlements s where s.booking_id = b.id)
    and exists (
      select 1 from public.payments p
      where p.booking_id = b.id
        and (p.status = 'PAID' or (
          p.status in ('REFUND_PENDING', 'REFUNDED')
          and not exists (select 1 from public.refunds r where r.payment_id = p.id and r.reason = 'duplicate_payment')
        ))
    )
  order by b.id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ============================================================================ operations job (AC-6)
-- Every 15 minutes, no network: settlements become ELIGIBLE once eligible_at has passed (whatever the
-- booking's status: a customer cancel without refund still owes the agency), and CONFIRMED bookings
-- become COMPLETED once departure + 24 hours has passed. Rows are locked in id order; rows another
-- session holds are skipped until the next run. Audited as `system`.
create function private.operations_tick()
returns table (settlements_eligible integer, bookings_completed integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settlements integer;
  v_bookings integer;
begin
  with due as (
    select s.id from public.settlements s
    where s.status = 'NOT_ELIGIBLE' and s.eligible_at <= now()
    order by s.id
    for update skip locked
  )
  update public.settlements s set status = 'ELIGIBLE' from due where s.id = due.id;
  get diagnostics v_settlements = row_count;

  with due as (
    select b.id from public.bookings b
    where b.status = 'CONFIRMED' and b.departs_at + interval '24 hours' <= now()
    order by b.id
    for update skip locked
  )
  update public.bookings b set status = 'COMPLETED' from due where b.id = due.id;
  get diagnostics v_bookings = row_count;

  return query select v_settlements, v_bookings;
end;
$$;

-- ============================================================================ booking search (AC-1, AC-2)
-- Security invoker: row level security decides (admins read everything; anyone else gets no rows).
-- "Expired" is spec 0004's rule, exactly `holdEndedWithoutPayment`: a hold whose time has passed with
-- no open payment (PENDING, or CREATED younger than 60 seconds). Departure dates are Cairo calendar
-- dates (never cairo_instant, which refuses the missing midnight of the spring clock change).
create function public.admin_search_bookings(
  p_reference text default null,
  p_customer text default null,
  p_agency_id uuid default null,
  p_trip_id uuid default null,
  p_from date default null,
  p_to date default null,
  p_status text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  reference text,
  status text,
  expired boolean,
  trip_id uuid,
  trip_title text,
  agency_id uuid,
  agency_name text,
  departs_at timestamptz,
  adults smallint,
  children smallint,
  total_piasters integer,
  latest_payment_status text,
  created_at timestamptz,
  total_count bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with input as (
    select
      case
        when nullif(btrim(p_reference), '') is null then null
        when upper(btrim(p_reference)) like 'BK-%' then upper(btrim(p_reference))
        else 'BK-' || upper(btrim(p_reference))
      end as reference,
      nullif(btrim(p_customer), '') as customer,
      regexp_replace(coalesce(p_customer, ''), '[[:space:]+()-]', '', 'g') as digits
  ),
  matched as (
    select
      b.*,
      (b.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') and b.hold_expires_at <= now()
        and not exists (
          select 1 from public.payments p
          where p.booking_id = b.id
            and (p.status = 'PENDING' or (p.status = 'CREATED' and p.created_at > now() - interval '60 seconds'))
        )) as is_expired
    from public.bookings b, input i
    where (i.reference is null or b.reference = i.reference)
      and (p_agency_id is null or b.agency_id = p_agency_id)
      and (p_trip_id is null or b.trip_id = p_trip_id)
      and (p_from is null or (b.departs_at at time zone 'Africa/Cairo')::date >= p_from)
      and (p_to is null or (b.departs_at at time zone 'Africa/Cairo')::date <= p_to)
      and (
        i.customer is null
        or (position('@' in i.customer) > 0 and b.lead_email = lower(i.customer))
        or (position('@' in i.customer) = 0 and i.digits ~ '^[0-9]{7,}$'
          and regexp_replace(coalesce(b.lead_phone, ''), '[^0-9]', '', 'g') like '%' || right(i.digits, 9))
        or (position('@' in i.customer) = 0 and i.digits !~ '^[0-9]{7,}$' and exists (
          select 1 from public.booking_travelers t
          where t.booking_id = b.id and t.position = 1
            and t.full_name ilike '%' || replace(replace(replace(i.customer, '!', '!!'), '%', '!%'), '_', '!_') || '%' escape '!'
        ))
      )
  )
  select
    m.id, m.reference, m.status, m.is_expired, m.trip_id, t.title, m.agency_id, a.name, m.departs_at,
    m.adults, m.children, m.total_piasters,
    (select p.status from public.payments p where p.booking_id = m.id order by p.created_at desc, p.id desc limit 1),
    m.created_at,
    count(*) over ()
  from matched m
  join public.trips t on t.id = m.trip_id
  join public.agencies a on a.id = m.agency_id
  where case
      when p_status is null then not m.is_expired
      when p_status = 'EXPIRED' then m.is_expired
      when p_status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') then m.status = p_status and not m.is_expired
      else m.status = p_status
    end
  order by m.created_at desc, m.reference
  limit greatest(1, least(coalesce(p_limit, 50), 100))
  offset greatest(coalesce(p_offset, 0), 0)
$$;

-- ============================================================================ payment counts (AC-4)
create function public.admin_payment_counts()
returns table (all_count bigint, pending bigint, paid bigint, failed bigint, refund_pending bigint, refunded bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    count(*),
    count(*) filter (where p.status in ('CREATED', 'PENDING')),
    count(*) filter (where p.status = 'PAID'),
    count(*) filter (where p.status = 'FAILED'),
    count(*) filter (where p.status = 'REFUND_PENDING'),
    count(*) filter (where p.status = 'REFUNDED')
  from public.payments p
$$;

-- ============================================================================ settlements list (AC-9)
-- Security invoker (admins only through RLS). Ordered by eligible_at, then reference; filters status,
-- agency, and departure date range (Cairo calendar dates, as the search); each row carries the
-- filtered list's count and its total amount (SQL, never summed page by page).
create function public.admin_list_settlements(
  p_status text default null,
  p_agency_id uuid default null,
  p_from date default null,
  p_to date default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  booking_id uuid,
  reference text,
  agency_id uuid,
  agency_name text,
  trip_title text,
  departs_at timestamptz,
  gross_piasters integer,
  commission_piasters integer,
  amount_piasters integer,
  status text,
  eligible_at timestamptz,
  hold_reason text,
  booking_refunded_at timestamptz,
  payout_reference text,
  paid_on date,
  total_count bigint,
  total_amount_piasters bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.id, s.booking_id, b.reference, s.agency_id, a.name, t.title, b.departs_at,
    s.gross_piasters, s.commission_piasters, s.amount_piasters, s.status, s.eligible_at, s.hold_reason,
    s.booking_refunded_at, s.payout_reference, s.paid_on,
    count(*) over (), sum(s.amount_piasters) over ()
  from public.settlements s
  join public.bookings b on b.id = s.booking_id
  join public.trips t on t.id = b.trip_id
  join public.agencies a on a.id = s.agency_id
  where (p_status is null or s.status = p_status)
    and (p_agency_id is null or s.agency_id = p_agency_id)
    and (p_from is null or (b.departs_at at time zone 'Africa/Cairo')::date >= p_from)
    and (p_to is null or (b.departs_at at time zone 'Africa/Cairo')::date <= p_to)
  order by s.eligible_at, b.reference
  limit greatest(1, least(coalesce(p_limit, 50), 100))
  offset greatest(coalesce(p_offset, 0), 0)
$$;

-- ============================================================================ settlement batches (AC-8, AC-9)
-- Security invoker: the admin's own session (RLS update policy, column grant, the guard). 1 to 100
-- settlements of one agency; the rows are locked in id order first; the whole batch succeeds or
-- nothing changes; a refusal names the first failing booking by reference order ({"reference"}).
create function public.update_settlements(
  p_ids uuid[],
  p_action text,
  p_reference text default null,
  p_paid_on date default null,
  p_reason text default null
)
returns table (id uuid, status text)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_count integer := coalesce(cardinality(p_ids), 0);
  v_locked integer;
  v_row record;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_reference text := btrim(p_reference);
  v_reason text := btrim(p_reason);
begin
  if p_action is null or p_action not in ('process', 'settle', 'hold', 'release') then
    raise exception using message = 'invalid_action', detail = 'Unknown settlement action.';
  end if;
  if v_count > 100 then
    raise exception using message = 'too_many', detail = 'At most 100 settlements at a time.';
  end if;
  if v_count = 0 or (select count(distinct x) from unnest(p_ids) x) <> v_count then
    raise exception using message = 'not_found', detail = 'Each settlement once.';
  end if;

  perform 1 from public.settlements s where s.id = any(p_ids) order by s.id for update;
  get diagnostics v_locked = row_count;
  if v_locked <> v_count then
    raise exception using message = 'not_found', detail = 'A settlement does not exist.';
  end if;
  if (select count(distinct s.agency_id) from public.settlements s where s.id = any(p_ids)) > 1 then
    raise exception using message = 'mixed_agencies', detail = 'One agency at a time.';
  end if;

  if p_action = 'settle' and (v_reference is null or v_reference = '' or char_length(v_reference) > 120) then
    raise exception using message = 'invalid_reference', detail = 'A payout reference has 1 to 120 characters.';
  end if;
  if p_action = 'settle' and (p_paid_on is null or p_paid_on > v_today) then
    raise exception using message = 'invalid_paid_on', detail = 'The payout date is between the booking date and today.';
  end if;
  if p_action = 'hold' and (v_reason is null or v_reason = '' or char_length(v_reason) > 500) then
    raise exception using message = 'invalid_reason', detail = 'A hold reason has 1 to 500 characters.';
  end if;

  for v_row in
    select s.status, s.booking_refunded_at, b.reference, b.created_at as booking_created_at
    from public.settlements s join public.bookings b on b.id = s.booking_id
    where s.id = any(p_ids)
    order by b.reference
  loop
    if p_action in ('process', 'settle', 'release') and v_row.booking_refunded_at is not null then
      raise exception using message = 'settlement_refunded', detail = json_build_object('reference', v_row.reference)::text;
    end if;
    if (p_action = 'process' and v_row.status <> 'ELIGIBLE')
      or (p_action = 'settle' and v_row.status not in ('ELIGIBLE', 'PROCESSING'))
      or (p_action = 'hold' and v_row.status not in ('NOT_ELIGIBLE', 'ELIGIBLE', 'PROCESSING'))
      or (p_action = 'release' and v_row.status <> 'HELD') then
      raise exception using message = 'invalid_transition', detail = json_build_object('reference', v_row.reference)::text;
    end if;
    if p_action = 'settle' and p_paid_on < (v_row.booking_created_at at time zone 'Africa/Cairo')::date then
      raise exception using message = 'invalid_paid_on', detail = json_build_object('reference', v_row.reference)::text;
    end if;
  end loop;

  if p_action = 'process' then
    update public.settlements s set status = 'PROCESSING' where s.id = any(p_ids);
  elsif p_action = 'settle' then
    update public.settlements s set status = 'SETTLED', payout_reference = v_reference, paid_on = p_paid_on
    where s.id = any(p_ids);
  elsif p_action = 'hold' then
    update public.settlements s set status = 'HELD', hold_reason = v_reason where s.id = any(p_ids);
  else
    update public.settlements s
    set status = case when s.eligible_at <= now() then 'ELIGIBLE' else 'NOT_ELIGIBLE' end
    where s.id = any(p_ids);
  end if;

  return query select s.id, s.status from public.settlements s where s.id = any(p_ids) order by s.id;
end;
$$;

-- ============================================================================ admin cancel (AC-11, AC-12)
-- One transaction with the admin's own session (so the audit names the admin): lock the booking,
-- then its confirming payment (no departure lock: freeing seats cannot oversell); recompute the
-- refund percent with clock_timestamp() and refuse `outcome_changed` when the page showed another;
-- cancel with the initiator's state; for a full refund of a PAID payment, payment -> REFUND_PENDING
-- and one refund of the whole captured amount (reason booking_cancelled). A payment already refunded
-- outside the app gets no second refund. The settlement follows through the payments trigger. The
-- provider is asked after commit, by the server (requestRefund).
--
-- Refund percent (brief section 19): customer strictly earlier than departs_at - free_cancellation_hours
-- (booking snapshot) -> 100, else 0 unless p_full_refund; agency or Leal -> 100.
create function api.admin_cancel_booking(
  p_booking_id uuid,
  p_initiator text,
  p_reason text,
  p_full_refund boolean,
  p_expected_percent integer
)
returns table (
  outcome text,
  refund_id uuid,
  refund_percent integer,
  already_refunded boolean,
  refunded_after_payout boolean
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_reason text := btrim(p_reason);
  v_booking public.bookings;
  v_payment public.payments;
  v_now timestamptz;
  v_percent integer;
  v_refund_id uuid;
  v_after boolean := false;
begin
  if not private.is_admin() then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins cancel bookings here.';
  end if;
  if p_initiator is null or p_initiator not in ('customer', 'agency', 'admin') then
    raise exception using message = 'invalid_initiator', detail = 'Customer, agency, or admin.';
  end if;
  if v_reason is null or char_length(v_reason) not between 1 and 500
    -- A system code would be read as one (refund labels, dashboard refund adoption).
    or lower(v_reason) in ('seats_unavailable', 'departure_unavailable', 'amount_mismatch', 'duplicate_payment', 'booking_cancelled') then
    raise exception using message = 'invalid_reason', detail = 'A reason has 1 to 500 characters of your own words.';
  end if;

  select b.* into v_booking from public.bookings b where b.id = p_booking_id for update;
  if v_booking.id is null then
    raise exception using message = 'not_found', detail = 'No such booking.';
  end if;
  v_now := clock_timestamp();
  if v_booking.status <> 'CONFIRMED' or v_booking.departs_at + interval '24 hours' <= v_now then
    raise exception using message = 'booking_not_cancellable', detail = 'Only a confirmed booking until departure + 24 hours.';
  end if;

  select p.* into v_payment from public.payments p
  where p.booking_id = v_booking.id and p.status = 'PAID'
  order by p.paid_at, p.id limit 1
  for update;
  if v_payment.id is null then
    select p.* into v_payment from public.payments p
    where p.booking_id = v_booking.id and p.status in ('REFUND_PENDING', 'REFUNDED')
      and not exists (select 1 from public.refunds r where r.payment_id = p.id and r.reason = 'duplicate_payment')
    order by p.paid_at, p.id limit 1
    for update;
  end if;

  v_percent := case
    when p_initiator <> 'customer' then 100
    when v_now < v_booking.departs_at - make_interval(hours => v_booking.free_cancellation_hours) then 100
    when coalesce(p_full_refund, false) then 100
    else 0
  end;
  if p_expected_percent is distinct from v_percent then
    raise exception using message = 'outcome_changed', detail = json_build_object('percent', v_percent)::text;
  end if;

  -- The guards' admin branches accept this booking only while this marker names it.
  perform set_config('leal.admin_cancel', v_booking.id::text, true);

  update public.bookings b
  set status = case p_initiator
      when 'customer' then 'CUSTOMER_CANCELLED'
      when 'agency' then 'AGENCY_CANCELLED'
      else 'ADMIN_CANCELLED'
    end,
    cancelled_by = p_initiator,
    cancellation_reason = v_reason
  where b.id = v_booking.id;

  if v_percent = 100 and v_payment.status = 'PAID' then
    update public.payments p set status = 'REFUND_PENDING' where p.id = v_payment.id;
    insert into public.refunds (payment_id, booking_id, amount_piasters, currency, status, reason, created_by)
    values (v_payment.id, v_booking.id, v_payment.paid_amount_piasters, v_payment.paid_currency,
      'REFUND_PENDING', 'booking_cancelled', auth.uid())
    returning id into v_refund_id;
    select s.status in ('PROCESSING', 'SETTLED') into v_after
    from public.settlements s where s.booking_id = v_booking.id;
  end if;
  perform set_config('leal.admin_cancel', '', true);

  return query select
    'cancelled'::text, v_refund_id, v_percent,
    coalesce(v_payment.status in ('REFUND_PENDING', 'REFUNDED'), false),
    coalesce(v_after, false);
end;
$$;

-- ============================================================================ email mark (AC-13)
-- `payments`'s checkout_mark_email_sent plus the `cancellation` kind.
create or replace function api.checkout_mark_email_sent(p_booking_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_kind is null or p_kind not in ('confirmation', 'ops', 'refund', 'cancellation') then
    raise exception using message = 'invalid_settings', detail = 'Unknown email kind.';
  end if;
  update public.bookings b
    set confirmation_email_sent_at = case when p_kind = 'confirmation' then coalesce(b.confirmation_email_sent_at, now()) else b.confirmation_email_sent_at end,
      ops_email_sent_at = case when p_kind = 'ops' then coalesce(b.ops_email_sent_at, now()) else b.ops_email_sent_at end,
      refund_email_sent_at = case when p_kind = 'refund' then coalesce(b.refund_email_sent_at, now()) else b.refund_email_sent_at end,
      cancellation_email_sent_at = case when p_kind = 'cancellation' then coalesce(b.cancellation_email_sent_at, now()) else b.cancellation_email_sent_at end
    where b.id = p_booking_id;
  if not found then
    raise exception using message = 'not_found', detail = 'No such booking.';
  end if;
end;
$$;

-- ============================================================================ triggers
create trigger settlements_guard
  before insert or update or delete on public.settlements
  for each row execute function private.guard_settlements();
-- settlement.created, settlement.<status>, settlement.updated (booking_refunded_at alone).
create trigger settlements_audit
  after insert or update on public.settlements
  for each row execute function private.audit_row_change(
    'settlement', 'booking_id,status,hold_reason,payout_reference,paid_on,booking_refunded_at,amount_piasters'
  );
create trigger booking_notes_guard
  before insert or update or delete on public.booking_notes
  for each row execute function private.guard_booking_notes();
create trigger bookings_create_settlement
  after update of status on public.bookings
  for each row when (new.status = 'CONFIRMED' and old.status is distinct from 'CONFIRMED')
  execute function private.create_settlement();
create trigger payments_hold_settlement
  after update of status on public.payments
  for each row when (old.status = 'PAID' and new.status = 'REFUND_PENDING')
  execute function private.hold_refunded_settlement();

-- ============================================================================ policies
create policy settlements_select_admin on public.settlements
  for select to authenticated
  using ((select private.is_admin()));
create policy settlements_update_admin on public.settlements
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy booking_notes_select_admin on public.booking_notes
  for select to authenticated
  using ((select private.is_admin()));
create policy booking_notes_insert_admin on public.booking_notes
  for insert to authenticated
  with check ((select private.is_admin()));

-- ============================================================================ function privileges
revoke all on function
  private.guard_settlements(),
  private.guard_booking_notes(),
  private.confirming_payment_refunded(uuid),
  private.create_settlement(),
  private.hold_refunded_settlement(),
  private.backfill_settlements(),
  private.operations_tick(),
  public.admin_search_bookings(text, text, uuid, uuid, date, date, text, integer, integer),
  public.admin_payment_counts(),
  public.admin_list_settlements(text, uuid, date, date, integer, integer),
  public.update_settlements(uuid[], text, text, date, text),
  api.admin_cancel_booking(uuid, text, text, boolean, integer)
  from public, anon, authenticated, service_role;

grant execute on function
  public.admin_search_bookings(text, text, uuid, uuid, date, date, text, integer, integer),
  public.admin_payment_counts(),
  public.admin_list_settlements(text, uuid, date, date, integer, integer),
  public.update_settlements(uuid[], text, text, date, text),
  api.admin_cancel_booking(uuid, text, text, boolean, integer)
  to authenticated;

-- ============================================================================ backfill and schedule
select private.backfill_settlements();

select cron.schedule('operations-tick', '*/15 * * * *', 'select private.operations_tick()');
