-- Agency self service: fixes from the security and slice reviews of 2026-12-11
-- (docs/reviews/2026-12-11-agency-self-service-*.md). The owner merged `agency_self_service` before
-- the reviews; this follows it.
--
-- 1. Rule 3: trip text never carries contact details (agencies now write it, live at once). Every
--    caller, on insert and on every changed public text field, with the element lengths the editor
--    already enforces.
-- 2. A departure cancelled with confirmed bookings never strands a paid tourist, whichever way it
--    was cancelled (the server action's alert, or the Data API with no alert): its bookings never
--    complete and their settlements never become payable or paid while they wait, an admin may
--    cancel and refund them at any time, and the admin bookings page lists them.
-- 3. An agency keeps at most 20 drafts (storage: each draft may hold its photos and videos).

-- ============================================================================ helpers
create function private.departure_cancelled(p_departure_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.departures d where d.id = p_departure_id and d.status = 'cancelled'
  );
$$;

comment on function private.departure_cancelled(uuid) is
  'True when the departure was cancelled (owner 2026-12-11: cancelling with bookings is allowed).';

-- A confirmed booking on a cancelled departure: waiting for an admin to cancel and refund it.
create function private.booking_needs_refund_review(p_booking_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.bookings b
    join public.departures d on d.id = b.departure_id
    where b.id = p_booking_id and b.status = 'CONFIRMED' and d.status = 'cancelled'
  );
$$;

comment on function private.booking_needs_refund_review(uuid) is
  'A confirmed booking whose departure was cancelled: an admin cancels and refunds it.';

-- ============================================================================ 1. trip text
create function private.trip_text_fields(t public.trips)
returns text[]
language sql
immutable
set search_path = ''
as $$
  -- Each public string on its own (joined lists would read numbered items as a phone number).
  select array(
    select v from unnest(array[
      t.title, t.title_ar, t.summary, t.summary_ar, t.description, t.description_ar,
      t.pickup_area, t.pickup_instructions
    ] || t.included_other || t.not_included_other
      || array(select e->>'title' from jsonb_array_elements(t.itinerary) e)
      || array(select e->>'details' from jsonb_array_elements(t.itinerary) e)
      || array(select e->>'label' from jsonb_array_elements(t.extra_costs) e)) v
    where v is not null
  );
$$;

create function private.guard_trip_text()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_text text;
begin
  -- Element lengths (the editor's limits; arrays and json are not covered by column checks).
  if exists (select 1 from unnest(new.included_other || new.not_included_other) v where char_length(v) > 100)
    or exists (
      select 1 from jsonb_array_elements(new.itinerary) e
      where char_length(e->>'title') > 100 or char_length(coalesce(e->>'details', '')) > 500)
    or exists (
      select 1 from jsonb_array_elements(new.extra_costs) e where char_length(e->>'label') > 100) then
    raise exception using message = 'invalid_input', detail = 'A list item is too long.';
  end if;

  -- Every string that is new or changed (text already there is not checked again).
  for v_text in
    select unnest(private.trip_text_fields(new))
    except
    select unnest(case when tg_op = 'UPDATE' then private.trip_text_fields(old) else '{}'::text[] end)
  loop
    if private.contact_in_text(v_text) then
      raise exception using message = 'contact_in_text',
        detail = 'Trip text never carries phone numbers, emails, or web addresses.';
    end if;
  end loop;
  return new;
end;
$$;

create trigger trips_text_guard
  before insert or update on public.trips
  for each row execute function private.guard_trip_text();

-- ============================================================================ 3. draft cap
create function private.guard_agency_draft_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.caller_kind() = 'user' then
    -- One agency's inserts wait for each other, so two cannot both pass at 19.
    perform pg_advisory_xact_lock(hashtextextended('leal.agency_drafts:' || new.agency_id::text, 0));
    if (select count(*) from public.trips t where t.agency_id = new.agency_id and t.status = 'draft') >= 20 then
      raise exception using message = 'too_many_drafts', detail = 'An agency keeps at most 20 drafts.';
    end if;
  end if;
  return new;
end;
$$;

create trigger trips_agency_draft_cap
  before insert on public.trips
  for each row execute function private.guard_agency_draft_count();

-- ============================================================================ 2. cancelled departures
-- Settlements of bookings waiting for a refund are never processed or settled (the operations job
-- skips them below; this catches an admin's click while one is ELIGIBLE).
create function private.guard_settlement_refund_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status in ('PROCESSING', 'SETTLED') and new.status is distinct from old.status
    and private.booking_needs_refund_review(new.booking_id) then
    raise exception using message = 'refund_review_pending',
      detail = 'Its departure was cancelled: cancel and refund the booking first.';
  end if;
  return new;
end;
$$;

create trigger settlements_refund_review_guard
  before update of status on public.settlements
  for each row execute function private.guard_settlement_refund_review();

-- Admins list the bookings waiting (admins only).
create function api.admin_bookings_on_cancelled_departures()
returns table (id uuid, reference text, departs_at timestamptz, trip_title text, agency_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Admins only.';
  end if;
  return query
  select b.id, b.reference, b.departs_at, t.title, a.name
  from public.bookings b
  join public.departures d on d.id = b.departure_id
  join public.trips t on t.id = b.trip_id
  join public.agencies a on a.id = b.agency_id
  where b.status = 'CONFIRMED' and d.status = 'cancelled'
  order by b.departs_at, b.reference;
end;
$$;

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
      or (old.departs_at + interval '24 hours' <= clock_timestamp()
        and not private.departure_cancelled(old.departure_id))
      -- Set only by api.admin_cancel_booking for this booking (security review 11): a future write
      -- grant on bookings could never reach this branch.
      or current_setting('leal.admin_cancel', true) is distinct from new.id::text then
      raise exception using message = 'invalid_transition', detail = 'An admin only cancels a confirmed booking before departure + 24 hours, or any time once its departure was cancelled.';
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

create or replace function api.admin_cancel_booking(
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
  v_at timestamptz;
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
  if v_booking.status <> 'CONFIRMED'
    or (v_booking.departs_at + interval '24 hours' <= v_now
      and not private.departure_cancelled(v_booking.departure_id)) then
    raise exception using message = 'booking_not_cancellable', detail = 'Only a confirmed booking until departure + 24 hours, or any time once its departure was cancelled.';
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

  -- The booking row lock keeps the open request stable here (its writers lock the booking first).
  v_at := least(v_now, coalesce(
    (select r.created_at from public.cancellation_requests r
     where r.booking_id = v_booking.id and r.status = 'PENDING'),
    v_now));
  v_percent := case
    when p_initiator <> 'customer' then 100
    when v_at < v_booking.departs_at - make_interval(hours => v_booking.free_cancellation_hours) then 100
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

create or replace function private.operations_tick()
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
      and not private.booking_needs_refund_review(s.booking_id)
    order by s.id
    for update skip locked
  )
  update public.settlements s set status = 'ELIGIBLE' from due where s.id = due.id;
  get diagnostics v_settlements = row_count;

  with due as (
    select b.id from public.bookings b
    where b.status = 'CONFIRMED' and b.departs_at + interval '24 hours' <= now()
      and not private.departure_cancelled(b.departure_id)
    order by b.id
    for update skip locked
  )
  update public.bookings b set status = 'COMPLETED' from due where b.id = due.id;
  get diagnostics v_bookings = row_count;

  return query select v_settlements, v_bookings;
end;
$$;

-- ============================================================================ privileges
revoke all on function
  private.departure_cancelled(uuid),
  private.booking_needs_refund_review(uuid),
  private.trip_text_fields(public.trips),
  private.guard_trip_text(),
  private.guard_agency_draft_count(),
  private.guard_settlement_refund_review(),
  api.admin_bookings_on_cancelled_departures()
  from public, anon, authenticated, service_role;

grant execute on function api.admin_bookings_on_cancelled_departures() to authenticated;
