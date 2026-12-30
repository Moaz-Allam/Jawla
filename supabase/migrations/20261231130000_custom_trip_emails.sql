-- Spec 0033 slice D: custom trips tell people. What is waiting to be emailed and who gets it (AC-22, AC-23),
-- the email to the agency that was booked, and what an admin sees and removes (AC-24).
--
-- The app sends the emails; the database says which one is next. Every "next" function counts one email of the
-- day's cap, which the server passes in (`platform.customTrips.emails`), and answers nothing once it is used up.
-- A row is marked only after the email was accepted. The app then says how it went: `sent`, `refused` (this
-- address or email, for good), or `failed` (the provider, try again). What was not sent does not count.

-- ============================================================================ marks
-- Which version of an offer its traveler was told about. A time could miss an offer sent in the same moment.
alter table public.custom_offers
  add column emailed_version integer not null default 0
    constraint custom_offers_emailed_version check (emailed_version >= 0);
comment on column public.custom_offers.emailed_version is
  'Spec 0033 AC-23: the version the traveler was emailed about; 0 for none yet.';

-- An address the provider refused must not stand before the other agencies every hour: it is tried once a day.
alter table public.custom_request_agencies add column email_refused_at timestamptz;
comment on column public.custom_request_agencies.email_refused_at is
  'Spec 0033 AC-22: the provider refused the email to this agency; asked again after 20 hours.';

-- The "booked and paid" email of a custom trip. Other bookings never have one.
alter table public.bookings add column agency_email_sent_at timestamptz;

-- ============================================================================ who is emailed
-- The private contact email, else the agency's own login while it is active.
create function private.agency_email(p_agency_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select c.email from public.agency_contacts c where c.agency_id = p_agency_id),
    (select s.email from public.staff_members s
     where s.agency_id = p_agency_id and s.role = 'agency' and s.disabled_at is null
     order by s.created_at limit 1)
  )
$$;

create function api.custom_agency_email(p_agency_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select private.agency_email(p_agency_id)
$$;

-- As before, and the new mark is set once, never at the start.
create or replace function private.guard_bookings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_departure public.departures;
  v_adult integer;
  v_child integer;
  v_caller text := private.caller_kind();
  -- `seats` is generated (not yet computed in a BEFORE trigger) and can never be written anyway.
  v_fixed text[] := array['status', 'cancelled_by', 'cancelled_at', 'cancellation_reason', 'updated_at', 'seats'];
  -- Spec 0032: the promo snapshot changes only on a hold, inside api.checkout_apply_promo,
  -- api.checkout_remove_promo, or api.checkout_start_payment (the customer key), which name the booking.
  v_promo_change boolean := tg_op = 'UPDATE'
    and current_setting('leal.promo_change', true) is not distinct from new.id::text
    and old.status = 'CHECKOUT_HOLD';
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
    if v_trip.status = 'private' then
      v_adult := v_trip.price_per_person_piasters;
      v_child := coalesce(v_trip.child_price_per_person_piasters, v_adult);
    else
      select p.adult, p.child into v_adult, v_child from private.date_prices(v_trip, v_departure) p;
    end if;
    if v_departure.id is null or v_trip.id is null
      or v_departure.trip_id <> v_trip.id
      or v_trip.agency_id <> new.agency_id
      or new.departs_at is distinct from v_departure.departs_at
      or new.group_price_piasters is distinct from v_trip.group_price_piasters
      or new.adult_price_piasters is distinct from v_adult
      or new.child_price_piasters is distinct from v_child then
      raise exception using message = 'invalid_snapshot', detail = 'A booking carries its date''s prices and its departure''s time.';
    end if;
    -- Spec 0032: a hold starts without a promo code; the total is the subtotal.
    new.promo_code_id := null;
    new.promo_code := null;
    new.promo_percent := null;
    new.discount_piasters := 0;
    new.promo_customer_key := null;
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
    new.agency_email_sent_at := null;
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
    or new.group_price_piasters is distinct from old.group_price_piasters
    or new.adult_price_piasters is distinct from old.adult_price_piasters
    or new.child_price_piasters is distinct from old.child_price_piasters
    or (new.total_piasters is distinct from old.total_piasters and not v_promo_change)
    or (not v_promo_change and (
      new.promo_code_id is distinct from old.promo_code_id or new.promo_code is distinct from old.promo_code
      or new.promo_percent is distinct from old.promo_percent or new.discount_piasters is distinct from old.discount_piasters
      or new.promo_customer_key is distinct from old.promo_customer_key))
    or new.currency is distinct from old.currency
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
    or (old.agency_email_sent_at is not null and new.agency_email_sent_at is distinct from old.agency_email_sent_at)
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

-- As before, plus the `agency` kind.
create or replace function api.checkout_mark_email_sent(p_booking_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_kind is null or p_kind not in ('confirmation', 'ops', 'refund', 'cancellation', 'agency') then
    raise exception using message = 'invalid_settings', detail = 'Unknown email kind.';
  end if;
  update public.bookings b
    set confirmation_email_sent_at = case when p_kind = 'confirmation' then coalesce(b.confirmation_email_sent_at, now()) else b.confirmation_email_sent_at end,
      ops_email_sent_at = case when p_kind = 'ops' then coalesce(b.ops_email_sent_at, now()) else b.ops_email_sent_at end,
      refund_email_sent_at = case when p_kind = 'refund' then coalesce(b.refund_email_sent_at, now()) else b.refund_email_sent_at end,
      cancellation_email_sent_at = case when p_kind = 'cancellation' then coalesce(b.cancellation_email_sent_at, now()) else b.cancellation_email_sent_at end,
      agency_email_sent_at = case when p_kind = 'agency' then coalesce(b.agency_email_sent_at, now()) else b.agency_email_sent_at end
    where b.id = p_booking_id;
  if not found then
    raise exception using message = 'not_found', detail = 'No such booking.';
  end if;
end;
$$;

-- As before, and a booked custom trip whose agency was not told.
create or replace function private.recheck_has_work()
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
    or exists (
      select 1 from public.bookings b join public.trips t on t.id = b.trip_id and t.status = 'private'
      where b.status = 'CONFIRMED'
        and b.confirmed_at >= now() - interval '3 days'
        and b.agency_email_sent_at is null
        and private.agency_email(b.agency_id) is not null
    )
$$;

-- ============================================================================ what an email says
-- What an agency reads in an email about a request. Nothing says who asked, and what the traveler typed is only
-- counted: it is read in the portal.
create function private.custom_request_brief(p_request public.custom_requests)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_request.id, 'trip_date', p_request.trip_date, 'flexible', p_request.flexible, 'nights', p_request.nights,
    'group_type', p_request.group_type, 'adults', p_request.adults, 'child_ages', to_jsonb(p_request.child_ages),
    'places', private.custom_request_place_names(p_request.id),
    'activities', private.custom_activity_names(p_request.activities),
    'own_count', cardinality(p_request.own_activities), 'closes_at', p_request.closes_at)
$$;

-- Summaries go out from 08:00 in Egypt.
create function private.custom_summary_time(p_now timestamptz default now())
returns boolean
language sql
stable
set search_path = ''
as $$
  select (p_now at time zone 'Africa/Cairo')::time >= time '08:00'
$$;

-- The requests an agency was not told about and has not answered. With a request: that one, at once. Without:
-- those left over from an earlier day. Days are those of the caps, in UTC.
create function private.custom_requests_waiting(p_request_id uuid)
returns table (agency_id uuid, request_id uuid, sent_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.agency_id, r.id, r.created_at
  from public.custom_request_agencies a
  join public.custom_requests r on r.id = a.request_id
  join public.agencies g on g.id = a.agency_id and g.disabled_at is null
  cross join public.site_settings s
  where s.id
    and (s.custom_trips = 'on' or (s.custom_trips = 'test' and s.custom_trips_test_agency_id = a.agency_id))
    and a.emailed_at is null and a.outcome is null
    and (a.email_refused_at is null or a.email_refused_at < now() - interval '20 hours')
    and r.status = 'OPEN' and r.closes_at > now()
    and case
      when p_request_id is not null then r.id = p_request_id
      else r.created_at < date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
        and private.custom_summary_time()
    end
    and not exists (select 1 from public.custom_offers o where o.request_id = r.id and o.agency_id = a.agency_id)
    and private.agency_email(a.agency_id) is not null
$$;

-- An email that was not sent gives its place in the day's cap back. Also the one check of the three results.
create function private.custom_email_uncount(p_key text, p_result text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today timestamptz;
begin
  if p_result is null or p_result not in ('sent', 'refused', 'failed') then
    raise exception using message = 'invalid_settings', detail = 'Unknown result of an email.';
  end if;
  if p_result <> 'sent' then
    v_today := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
    delete from public.rate_limits l where l.key = p_key and l.window_start = v_today and l.count = 1;
    if not found then
      update public.rate_limits l set count = l.count - 1 where l.key = p_key and l.window_start = v_today;
    end if;
  end if;
end;
$$;

-- AC-22: the next agency to email, with one request (p_request_id) or with everything it still waits for. Which
-- agencies are told at once when the cap is near is chance, never a fixed order.
create function api.custom_agency_email_next(p_request_id uuid, p_daily integer)
returns table (agency_id uuid, email text, requests jsonb)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agency uuid;
begin
  select w.agency_id into v_agency from private.custom_requests_waiting(p_request_id) w
  group by w.agency_id order by min(w.sent_at), random() limit 1;
  if v_agency is null or api.consume_rate_limit('ctmail:agency:day', p_daily, 86400) > 0 then
    return;
  end if;
  return query
  select v_agency, private.agency_email(v_agency), jsonb_agg(private.custom_request_brief(r) order by r.closes_at, r.id)
  from private.custom_requests_waiting(p_request_id) w
  join public.custom_requests r on r.id = w.request_id
  where w.agency_id = v_agency;
end;
$$;

create function api.custom_agency_emailed(p_agency_id uuid, p_request_ids uuid[], p_result text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.custom_email_uncount('ctmail:agency:day', p_result);
  update public.custom_request_agencies a
  set emailed_at = case when p_result = 'sent' then now() end,
    email_refused_at = case when p_result = 'refused' then now() end
  where a.agency_id = p_agency_id and a.request_id = any (p_request_ids) and a.emailed_at is null
    and p_result <> 'failed';
end;
$$;

-- AC-23: a request with a new or changed offer nobody told its traveler about, 3 hours after the last email.
create function private.custom_offers_email_due(p_request public.custom_requests)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_request.status = 'OPEN' and p_request.closes_at > now()
    and (p_request.offers_emailed_at is null or p_request.offers_emailed_at <= now() - interval '3 hours')
    and private.custom_trips_mode() <> 'off'
    and exists (
      select 1 from public.custom_offers o join public.agencies g on g.id = o.agency_id and g.disabled_at is null
      where o.request_id = p_request.id and o.status = 'SENT' and o.version > o.emailed_version
    )
    and exists (select 1 from auth.users u where u.id = p_request.user_id and u.email_confirmed_at is not null and u.email <> '')
$$;

-- Whether an offer on this request was never told to its traveler, or only changes of offers they know.
create function private.custom_offers_untold(p_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.custom_offers o join public.agencies g on g.id = o.agency_id and g.disabled_at is null
    where o.request_id = p_request_id and o.status = 'SENT' and o.emailed_version = 0
  )
$$;

-- The next traveler to email, of one request or of any. It takes the 3 hours at once, so two agencies that send
-- in the same moment lead to one email. New offers go before changes, and changes alone may use half of the day's
-- cap, so an agency that keeps changing its offers never uses up what announces the others'.
create function api.custom_offers_email_next(p_request_id uuid, p_daily integer)
returns table (request_id uuid, email text, locale text, offers jsonb)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.custom_requests;
begin
  select r.* into v from public.custom_requests r
  where r.status = 'OPEN' and (p_request_id is null or r.id = p_request_id) and private.custom_offers_email_due(r)
  order by private.custom_offers_untold(r.id) desc, r.offers_emailed_at nulls first, r.created_at, r.id
  limit 1
  for update skip locked;
  if v.id is null then
    return;
  end if;
  if not private.custom_offers_untold(v.id)
    and api.consume_rate_limit('ctmail:customer:changes', greatest(p_daily / 2, 1), 86400) > 0 then
    return;
  end if;
  if api.consume_rate_limit('ctmail:customer:day', p_daily, 86400) > 0 then
    return;
  end if;
  update public.custom_requests r set offers_emailed_at = now() where r.id = v.id;
  return query
  select v.id, (select lower(u.email)::text from auth.users u where u.id = v.user_id), v.locale, (
    select jsonb_agg(x.offer || jsonb_build_object('changed', o.emailed_version > 0) order by x.place)
    from jsonb_array_elements(private.custom_offers_sent(v)) with ordinality x (offer, place)
    join public.custom_offers o on o.id = (x.offer ->> 'id')::uuid
    where o.version > o.emailed_version
  );
end;
$$;

-- How it went, with the versions it named: [{"id": …, "version": …}]. A refused address is told nothing more about
-- them (the offers are on the page). A failed one is due again for the next hourly run, which may start some
-- seconds earlier in its hour than this one did.
create function api.custom_offers_emailed(p_request_id uuid, p_offers jsonb, p_result text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.custom_email_uncount('ctmail:customer:day', p_result);
  if p_result = 'failed' then
    if not private.custom_offers_untold(p_request_id) then
      perform private.custom_email_uncount('ctmail:customer:changes', p_result);
    end if;
    update public.custom_requests r set offers_emailed_at = now() - interval '2 hours 10 minutes'
    where r.id = p_request_id and r.status = 'OPEN';
  else
    update public.custom_offers o set emailed_version = greatest(o.emailed_version, (x ->> 'version')::integer)
    from jsonb_array_elements(p_offers) x
    where o.request_id = p_request_id and o.id = (x ->> 'id')::uuid;
  end if;
end;
$$;

-- ============================================================================ the hourly job
-- The app is called only with work: an email that is due, or a file that left an offer.
create function private.custom_app_has_work()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
      select 1 from private.custom_media_trash q join private.media_objects o on o.name = q.name
      where o.reserved_at < now() - private.media_release_hold() and not private.media_file_in_use(q.name)
    )
    or exists (select 1 from private.custom_requests_waiting(null))
    or exists (select 1 from public.custom_requests r where r.status = 'OPEN' and private.custom_offers_email_due(r))
$$;

-- As `private.custom_media_tick` was, for emails too.
drop function private.custom_media_tick();
create function private.custom_app_tick()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  if not private.custom_app_has_work() then
    return null;
  end if;
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'reconcile_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'reconcile_secret';
  if v_url is null or v_secret is null or v_url !~ '^https://[^/]+/api/cron/reconcile-payments$' then
    return null;
  end if;
  return net.http_post(
    url := regexp_replace(v_url, '/api/cron/reconcile-payments$', '/api/cron/custom-trips'),
    body := '{}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
    timeout_milliseconds := 30000
  );
end;
$$;

-- As before, with the new name.
create or replace function private.custom_trips_tick()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_closed integer := 0;
begin
  for v_id in
    select r.id from public.custom_requests r join public.bookings b on b.id = r.booking_id
    where r.status = 'BOOKED' and (
      exists (select 1 from public.custom_offers o where o.request_id = r.id)
      or exists (select 1 from public.trips t where t.custom_request_id = r.id and t.id <> b.trip_id)
    )
  loop
    -- One that fails (a deadlock, say) waits for the next hour and stops none of the others.
    begin
      perform private.finish_custom_request(v_id);
    exception when others then
      raise warning 'custom_trips_tick: finishing % failed (%)', v_id, sqlstate;
    end;
  end loop;

  for v_id in select r.id from public.custom_requests r where r.status = 'OPEN' and r.closes_at <= now() loop
    begin
      perform private.lock_custom_request(v_id);
      -- It may have been extended, closed, or paid while this waited.
      if exists (
        select 1 from public.custom_requests r
        where r.id = v_id and r.status = 'OPEN' and r.closes_at <= now()
          and (r.closes_at <= now() - interval '2 days' or not exists (
            select 1 from public.trips t join public.bookings b on b.trip_id = t.id
            where t.custom_request_id = r.id and private.booking_in_checkout(b)
          ))
      ) and private.close_custom_request(v_id, 'EXPIRED', null) then
        v_closed := v_closed + 1;
      end if;
    exception when others then
      raise warning 'custom_trips_tick: closing % failed (%)', v_id, sqlstate;
    end;
  end loop;
  delete from public.custom_requests r
  where r.status in ('CANCELLED', 'EXPIRED') and r.closed_at < now() - interval '10 days';
  perform private.custom_app_tick();
  return v_closed;
end;
$$;

-- ============================================================================ the admin (AC-24)
-- As before, and an admin's change says so.
create or replace function private.audit_custom_request(
  p_request_id uuid, p_actor uuid, p_verb text, p_old jsonb, p_new jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (p_actor, case when p_actor is null then 'system' else coalesce(
      (select s.role from public.staff_members s where s.user_id = p_actor), 'tourist') end,
    'custom_request.' || p_verb, 'custom_request', p_request_id::text, p_old, p_new)
$$;

-- As before; with a reason it is an admin's removal and is recorded as one.
drop function private.close_custom_request(uuid, text, uuid);
create function private.close_custom_request(p_request_id uuid, p_status text, p_actor uuid, p_reason text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  if p_status is null or p_status not in ('CANCELLED', 'EXPIRED') then
    raise exception using message = 'invalid_input', detail = 'A request closes as cancelled or expired.';
  end if;
  select b.* into v_booking from public.trips t join public.bookings b on b.trip_id = t.id
  where t.custom_request_id = p_request_id and private.booking_in_checkout(b)
    and (b.status = 'PAYMENT_PENDING' or b.hold_expires_at <= now())
    -- The job gives up on a payment nobody could settle; one that still arrives is refunded.
    and not (p_status = 'EXPIRED' and exists (
      select 1 from public.custom_requests r where r.id = p_request_id and r.closes_at <= now() - interval '2 days'
    ))
  order by b.created_at desc
  limit 1;
  if v_booking.id is not null then
    raise exception using message = 'payment_open',
      detail = json_build_object('booking_id', v_booking.id, 'reference', v_booking.reference)::text;
  end if;
  update public.custom_requests r
    set status = p_status, closed_at = now(), child_ages = '{}'
    where r.id = p_request_id and r.status = 'OPEN';
  if not found then
    return false;
  end if;
  update public.custom_request_agencies a set outcome = 'closed'
  where a.request_id = p_request_id and a.outcome is null and exists (
    select 1 from public.custom_offers o
    where o.request_id = a.request_id and o.agency_id = a.agency_id and o.status = 'SENT'
  );
  perform private.end_custom_request_copies(p_request_id);
  delete from public.custom_offers o where o.request_id = p_request_id;
  perform private.audit_custom_request(p_request_id, p_actor, case when p_reason is null then lower(p_status) else 'removed' end,
    jsonb_build_object('status', 'OPEN'), jsonb_strip_nulls(jsonb_build_object('status', p_status, 'reason', p_reason)));
  return true;
end;
$$;

-- Why an admin removes something: read in the audit log only.
create function private.custom_removal_reason(p_reason text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then
    raise exception using message = 'invalid_reason', detail = 'A reason has 1 to 500 characters.';
  end if;
  return btrim(p_reason);
end;
$$;

-- Requests, newest first, 50 a page as every admin list, with how many offers each has.
create function api.admin_custom_requests(p_status text default null, p_page integer default 1)
returns table (
  request_id uuid, status text, created_at timestamptz, closes_at timestamptz, closed_at timestamptz,
  trip_date date, nights smallint, adults smallint, children integer, group_type text, places jsonb,
  customer_email text, agency_count integer, sent_count integer, draft_count integer, booking_reference text,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return query
  select r.id, r.status, r.created_at, r.closes_at, r.closed_at, r.trip_date, r.nights, r.adults,
    cardinality(r.child_ages), r.group_type, private.custom_request_place_names(r.id), u.email::text,
    (select count(*)::integer from public.custom_request_agencies a where a.request_id = r.id),
    (select count(*)::integer from public.custom_offers o where o.request_id = r.id and o.status = 'SENT'),
    (select count(*)::integer from public.custom_offers o where o.request_id = r.id and o.status = 'DRAFT'),
    b.reference, count(*) over ()
  from public.custom_requests r
  left join auth.users u on u.id = r.user_id
  left join public.bookings b on b.id = r.booking_id
  where p_status is null or r.status = p_status
  order by r.created_at desc, r.id
  limit 50 offset (greatest(coalesce(p_page, 1), 1) - 1)::bigint * 50;
end;
$$;

-- One request with its offers as the traveler reads them, and who received it. A draft is only named: nobody
-- but its agency reads it.
create function api.admin_custom_request(p_request_id uuid)
returns table (
  request_id uuid, status text, created_at timestamptz, closed_at timestamptz, customer_email text, booking_reference text,
  trip_date date, flexible boolean, city text, nights smallint, group_type text,
  adults smallint, child_ages smallint[], places jsonb, activities jsonb, own_activities text[], stay text,
  budget_amount integer, budget_currency text, closes_at timestamptz, offers jsonb, agencies jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return query
  select r.id, r.status, r.created_at, r.closed_at, u.email::text, b.reference,
    r.trip_date, r.flexible, r.city, r.nights, r.group_type, r.adults, r.child_ages,
    private.custom_request_place_names(r.id), private.custom_activity_names(r.activities), r.own_activities,
    r.stay, r.budget_amount, r.budget_currency, r.closes_at, private.custom_offers_sent(r),
    (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'outcome', a.outcome,
        'emailed_at', a.emailed_at, 'offer_id', o.id, 'offer_status', o.status) order by g.name), '[]'::jsonb)
     from public.custom_request_agencies a
     join public.agencies g on g.id = a.agency_id
     left join public.custom_offers o on o.request_id = a.request_id and o.agency_id = a.agency_id
     where a.request_id = r.id)
  from public.custom_requests r
  left join auth.users u on u.id = r.user_id
  left join public.bookings b on b.id = r.booking_id
  where r.id = p_request_id;
end;
$$;

-- Removes an open request with its offers. `payment_open` names the booking whose payment the app settles first.
create function api.admin_remove_custom_request(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
begin
  perform private.require_admin();
  v_reason := private.custom_removal_reason(p_reason);
  if not exists (select 1 from public.custom_requests r where r.id = p_id) then
    raise exception using message = 'not_found', detail = 'No such request.';
  end if;
  perform private.lock_custom_request(p_id);
  if not private.close_custom_request(p_id, 'CANCELLED', auth.uid(), v_reason) then
    raise exception using message = 'request_closed', detail = 'This request is closed.';
  end if;
end;
$$;

-- Removes one offer that was sent; a draft nobody else reads stays its agency's. Its agency reads "Leal removed this offer" and cannot answer this request again. A checkout
-- for it, running or not yet settled, is ended by the app first.
create function api.admin_remove_custom_offer(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_offer public.custom_offers;
  v_booking public.bookings;
begin
  perform private.require_admin();
  v_reason := private.custom_removal_reason(p_reason);
  select o.* into v_offer from public.custom_offers o where o.id = p_id and o.status = 'SENT';
  if v_offer.id is null then
    raise exception using message = 'not_found', detail = 'No such offer.';
  end if;
  perform private.lock_custom_request(v_offer.request_id);
  if not exists (select 1 from public.custom_requests r where r.id = v_offer.request_id and r.status = 'OPEN') then
    raise exception using message = 'request_closed', detail = 'This request is closed.';
  end if;
  select b.* into v_booking from public.trips t join public.bookings b on b.trip_id = t.id
  where t.custom_offer_id = p_id and private.booking_in_checkout(b)
  order by b.created_at desc limit 1;
  if v_booking.id is not null then
    raise exception using message = 'payment_open',
      detail = json_build_object('booking_id', v_booking.id, 'reference', v_booking.reference)::text;
  end if;
  perform private.end_custom_offer_copy(p_id, auth.uid());
  delete from public.custom_offers o where o.id = p_id returning o.* into v_offer;
  if v_offer.id is null then
    raise exception using message = 'not_found', detail = 'The offer is gone.';
  end if;
  update public.custom_request_agencies a set outcome = 'removed'
  where a.request_id = v_offer.request_id and a.agency_id = v_offer.agency_id;
  perform private.audit_custom_offer(v_offer.id, auth.uid(), 'admin', 'removed',
    private.custom_offer_audit_value(v_offer), jsonb_build_object('reason', v_reason));
end;
$$;

-- ============================================================================ grants
revoke all on function
  private.agency_email(uuid), private.custom_request_brief(public.custom_requests), private.custom_requests_waiting(uuid),
  private.custom_offers_email_due(public.custom_requests), private.custom_offers_untold(uuid), private.custom_app_has_work(), private.custom_app_tick(),
  private.custom_summary_time(timestamptz), private.custom_email_uncount(text, text),
  private.close_custom_request(uuid, text, uuid, text), private.custom_removal_reason(text),
  api.custom_agency_email(uuid), api.custom_agency_email_next(uuid, integer), api.custom_agency_emailed(uuid, uuid[], text),
  api.custom_offers_email_next(uuid, integer), api.custom_offers_emailed(uuid, jsonb, text),
  api.admin_custom_requests(text, integer), api.admin_custom_request(uuid),
  api.admin_remove_custom_request(uuid, text), api.admin_remove_custom_offer(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function
  api.admin_custom_requests(text, integer), api.admin_custom_request(uuid),
  api.admin_remove_custom_request(uuid, text), api.admin_remove_custom_offer(uuid, text)
  to authenticated;
grant execute on function
  api.custom_agency_email(uuid), api.custom_agency_email_next(uuid, integer), api.custom_agency_emailed(uuid, uuid[], text),
  api.custom_offers_email_next(uuid, integer), api.custom_offers_emailed(uuid, jsonb, text)
  to service_role;
