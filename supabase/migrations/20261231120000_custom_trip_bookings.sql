-- Spec 0033 slice C (owner 2026-12-30): custom trips, "book and pay". The traveler books one offer; what
-- they pay for is a frozen copy of the version they read.
--   1. `private` trips: written once by `api.custom_offer_checkout`, never edited, never public, for no role.
--      Only the functions here write one (`leal.custom_trip`), and only to end it: the copy of an offer that
--      changed, was withdrawn, or was not chosen is cancelled and emptied (its booking record needs the row).
--      A late payment for it finds its date off sale and is refunded, as for any trip.
--   2. One price for the group on trips and bookings. `private.booking_subtotal` knows it, so promo codes
--      and settlements need nothing else.
--   3. Paying (`api.apply_payment_result`) also turns the request `BOOKED`, in the same transaction, and only
--      while it is `OPEN`: one request never ends in two confirmed bookings (AC-15).
--   4. `api.custom_request_finish` then deletes every offer; the hourly job does it again if that failed.
-- Order of locks: the request's advisory lock, the dates of its copies, the request, the offer. A checkout
-- takes its address lock first. Confirming takes booking, payment, date, request. Nobody who holds a request
-- ever waits for a date.
-- Codes: offer_changed, offer_gone, other_checkout_open (detail: booking_id, reference), offer_in_checkout,
-- payment_open, request_closed, departure_closed, too_many_holds, feature_off.
-- Emails, the admin's list and removal, and the entry points come with slice D.

-- ============================================================================ private trips
alter table public.trips
  add column custom_request_id uuid references public.custom_requests (id) on delete set null,
  add column custom_offer_id uuid,
  add column custom_offer_version integer,
  add column group_price_piasters integer
    constraint trips_group_price check (group_price_piasters between 100 and 1000000000),
  drop constraint trips_status,
  add constraint trips_status check (status in ('draft', 'published', 'unpublished', 'private')),
  drop constraint trips_publish_times,
  add constraint trips_publish_times check (
    (status in ('draft', 'private')) = (first_published_at is null) and (first_published_at is null) = (published_at is null)
  ),
  drop constraint trips_group_max_range,
  add constraint trips_group_max_range check (group_max between case when status = 'private' then 1 else 2 end and 60),
  add constraint trips_custom check (
    case status
      when 'private' then standard and num_nulls(custom_offer_id, custom_offer_version) = 0
        and not is_featured and not unlimited_seats
        and num_nonnulls(group_price_piasters, price_per_person_piasters) = case when answers is null then 0 else 1 end
      else num_nonnulls(custom_request_id, custom_offer_id, custom_offer_version, group_price_piasters) = 0
    end
  ),
  add constraint trips_custom_offer_key unique (custom_offer_id, custom_offer_version);

create index trips_custom_request_idx on public.trips (custom_request_id) where custom_request_id is not null;

comment on column public.trips.custom_offer_id is
  'Spec 0033: only on a private trip, the frozen copy of one version of an offer. The offer itself is deleted once its request is booked.';

-- The photos of a copy stay where the agency uploaded them, in the offer's folder.
alter table public.trip_media
  add column custom_offer_id uuid,
  drop constraint trip_media_paths,
  add constraint trip_media_paths check (
    case kind
      when 'photo' then poster_path is null
        and storage_path ~ ('^trips/' || coalesce(custom_offer_id, trip_id)::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$')
      when 'video' then custom_offer_id is null
        and storage_path ~ ('^trips/' || trip_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.mp4$')
        and poster_path is not null
        and poster_path ~ ('^trips/' || trip_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-poster\.jpg$')
      else false
    end
  );

-- The first trigger on everything that hangs on a trip: nobody changes a private one, whatever their role,
-- and the flag that lets the functions below through opens nothing else.
create function private.guard_private_trips()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_system boolean := current_setting('leal.custom_trip', true) is not distinct from 'on';
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_private boolean;
  v_public boolean;
begin
  if tg_table_name = 'trips' then
    v_private := coalesce(v_old ->> 'status' = 'private', false) or coalesce(v_new ->> 'status' = 'private', false);
    v_public := coalesce(v_old ->> 'status' <> 'private', false) or coalesce(v_new ->> 'status' <> 'private', false);
    -- Without the flag an insert becomes a draft, as always (private.guard_trips).
    if tg_op = 'INSERT' and not v_system then
      v_private := false;
    end if;
  else
    -- A trip that is already gone took its rows with it.
    select coalesce(bool_or(t.status = 'private'), false), coalesce(bool_or(t.status <> 'private'), false)
      into v_private, v_public
    from public.trips t
    where t.id in ((v_old ->> 'trip_id')::uuid, (v_new ->> 'trip_id')::uuid);
    -- AC-10: a photo of an offer never reaches a public trip.
    v_private := v_private or v_new ->> 'custom_offer_id' is not null;
  end if;
  if (v_private and not v_system) or (v_public and v_system) then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'A booked custom trip never changes.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger trips_a_private before insert or update or delete on public.trips
  for each row execute function private.guard_private_trips();
create trigger departures_a_private before insert or update or delete on public.departures
  for each row execute function private.guard_private_trips();
create trigger trip_media_a_private before insert or update or delete on public.trip_media
  for each row execute function private.guard_private_trips();
create trigger trip_drafts_a_private before insert or update on public.trip_drafts
  for each row execute function private.guard_private_trips();

-- The guards of public trips step aside for the functions below, which run in the session of an agency, a
-- traveler, or the job. Their audit does too: it would copy the traveler's own words into the log (rule 7),
-- so `private.audit_custom_trip` writes one line with status and date instead.
drop trigger trips_agency_draft_cap on public.trips;
create trigger trips_agency_draft_cap before insert on public.trips
  for each row when (current_setting('leal.custom_trip', true) is distinct from 'on')
  execute function private.guard_agency_draft_count();
drop trigger trips_assign_id on public.trips;
create trigger trips_assign_id before insert on public.trips
  for each row when (current_setting('leal.custom_trip', true) is distinct from 'on')
  execute function private.assign_trip_id();
drop trigger trips_guard on public.trips;
create trigger trips_guard before insert or delete or update on public.trips
  for each row when (current_setting('leal.custom_trip', true) is distinct from 'on')
  execute function private.guard_trips();
drop trigger trips_standard_form on public.trips;
create trigger trips_standard_form before insert or update on public.trips
  for each row when (current_setting('leal.custom_trip', true) is distinct from 'on')
  execute function private.guard_standard_trips();
drop trigger trips_text_guard on public.trips;
create trigger trips_text_guard before insert or update on public.trips
  for each row when (current_setting('leal.custom_trip', true) is distinct from 'on')
  execute function private.guard_trip_text();
drop trigger trips_audit on public.trips;
create trigger trips_audit after insert or delete or update on public.trips
  for each row when (current_setting('leal.custom_trip', true) is distinct from 'on')
  execute function private.audit_row_change('trip', 'status,title,slug,price_per_person_piasters,duration_hours,duration_days,duration_nights,destination_id,extra_costs,child_price_per_person_piasters,child_max_age,is_featured,title_ar,unlimited_seats,hidden_by_admin,itinerary,notes');
drop trigger trips_form_audit on public.trips;
create trigger trips_form_audit after update on public.trips
  for each row when (new.answers is distinct from old.answers and current_setting('leal.custom_trip', true) is distinct from 'on')
  execute function private.audit_row_change('trip', 'standard,group_max,group_min,answers');
drop trigger departures_guard on public.departures;
create trigger departures_guard before insert or delete or update on public.departures
  for each row when (current_setting('leal.custom_trip', true) is distinct from 'on')
  execute function private.guard_departures();
drop trigger departures_payout_details_required on public.departures;
create trigger departures_payout_details_required before insert on public.departures
  for each row when (current_setting('leal.custom_trip', true) is distinct from 'on')
  execute function private.require_payout_details();
drop trigger departures_audit on public.departures;
create trigger departures_audit after insert or delete or update on public.departures
  for each row when (current_setting('leal.custom_trip', true) is distinct from 'on')
  execute function private.audit_row_change('departure', 'departs_at,allocated_seats,status,adult_price_piasters,child_price_piasters');
drop trigger trip_media_guard on public.trip_media;
create trigger trip_media_guard before insert or delete or update on public.trip_media
  for each row when (current_setting('leal.custom_trip', true) is distinct from 'on')
  execute function private.guard_trip_media();
drop trigger trip_media_photo_check on public.trip_media;
create trigger trip_media_photo_check before insert or delete or update on public.trip_media
  for each row when (current_setting('leal.custom_trip', true) is distinct from 'on')
  execute function private.guard_trip_photo_check();
drop trigger trip_media_audit on public.trip_media;
create trigger trip_media_audit after insert or delete or update on public.trip_media
  for each row when (current_setting('leal.custom_trip', true) is distinct from 'on')
  execute function private.audit_row_change('trip_media', 'trip_id,kind,storage_path');

-- A photo that leaves a private trip waits to be deleted, unless its offer still shows it.
create trigger trip_media_custom_trash
  after delete on public.trip_media
  for each row when (old.custom_offer_id is not null)
  execute function private.queue_custom_offer_file();

-- An agency reads its private trips through the portal functions only, once they are booked: a copy without
-- a booking would tell it that the traveler is paying right now.
alter policy trips_select_own on public.trips
  using (agency_id = (select private.my_agency_id()) and status <> 'private');

create or replace function private.owns_trip(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trips t
    where t.id = p_trip_id and t.agency_id = (select private.my_agency_id()) and t.status <> 'private'
  )
$$;

-- ============================================================================ bookings: one price for the group
alter table public.bookings
  add column group_price_piasters integer
    constraint bookings_group_price check (group_price_piasters between 100 and 1000000000),
  alter column adult_price_piasters drop not null,
  alter column child_price_piasters drop not null,
  add constraint bookings_price_basis check (
    num_nonnulls(adult_price_piasters, child_price_piasters) = case when group_price_piasters is null then 2 else 0 end
  ),
  drop constraint bookings_total_matches,
  add constraint bookings_total_matches check (
    total_piasters = coalesce(group_price_piasters, adults * adult_price_piasters + children * child_price_piasters)
      - discount_piasters
  );

comment on column public.bookings.group_price_piasters is
  'Spec 0033 AC-9: one price for everyone; the adult and child prices are then empty. Fixed when the hold is made.';

create or replace function private.booking_subtotal(p_booking public.bookings)
returns integer
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_booking.group_price_piasters,
    p_booking.adults * p_booking.adult_price_piasters + p_booking.children * p_booking.child_price_piasters);
$$;

-- A checkout that may still end in a payment: seats held now, or a payment nobody settled yet.
create function private.booking_in_checkout(p_booking public.bookings)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_booking.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') and (
    p_booking.hold_expires_at > now() or exists (
      select 1 from public.payments p where p.booking_id = p_booking.id and p.status in ('CREATED', 'PENDING')
    )
  )
$$;

-- As before, with the group price: a private trip has the prices of its offer, never those of a date.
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

-- ============================================================================ copies of an offer
-- `p_actor` is who the server acts for; without one it is the caller, or the system.
create function private.audit_custom_trip(p_entity text, p_id uuid, p_verb text, p_old jsonb, p_new jsonb, p_actor uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  select u.id, case when u.id is null then 'system' else coalesce(
      (select s.role from public.staff_members s where s.user_id = u.id), 'tourist') end,
    p_entity || '.' || p_verb, p_entity, p_id::text, p_old, p_new
  from (select coalesce(p_actor, auth.uid()) as id) u
$$;

-- Every custom trip function takes this first: the request, then the dates of its copies. `api.apply_payment_result`
-- holds a date before it asks for the request row, so a date is never waited for with the request in hand.
create or replace function private.lock_custom_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('custom_request:' || p_request_id::text, 0));
  perform 1 from public.departures d
  where d.trip_id in (select t.id from public.trips t where t.custom_request_id = p_request_id)
  order by d.id
  for update;
end;
$$;

-- The private trip of an offer as it stands: its content as it is, its photos, and one date with exactly
-- this group's seats. Never edited afterwards.
create function private.write_custom_trip(p_offer public.custom_offers, p_actor uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.trips := jsonb_populate_record(null::public.trips, p_offer.fields);
  v_id uuid := gen_random_uuid();
  v_departure uuid;
  v_seats integer := (p_offer.answers ->> 'groupMax')::integer;
  v_departs timestamptz := private.cairo_instant(p_offer.offer_date, (p_offer.answers ->> 'start')::time);
begin
  perform set_config('leal.custom_trip', 'on', true);
  insert into public.trips (
    id, agency_id, status, slug, custom_request_id, custom_offer_id, custom_offer_version, destination_id,
    standard, answers, page, group_max, group_min, unlimited_seats,
    group_price_piasters, price_per_person_piasters, child_price_per_person_piasters, child_max_age,
    title, title_ar, summary, summary_ar, description, description_ar,
    duration_hours, duration_days, duration_nights,
    incl_transport, incl_guide, incl_meals, incl_accommodation, incl_equipment, incl_entry_tickets,
    itinerary, extra_costs, pickup_area, departure_location, transport_to_destination,
    meeting_point_map_url, audience, min_age
  )
  select v_id, p_offer.agency_id, 'private', 'custom-' || v_id, p_offer.request_id, p_offer.id, p_offer.version, (
      -- The place of the stop marked main, else of the first one.
      select o.destination_id
      from jsonb_array_elements(p_offer.answers -> 'stops') with ordinality s(stop, n)
      join public.trip_options o on o.kind = 'place' and o.code = s.stop ->> 'place'
      order by coalesce(s.stop -> 'main' = 'true'::jsonb, false) desc, s.n
      limit 1
    ),
    true, p_offer.answers, p_offer.page, v_seats, v_seats, false,
    p_offer.group_price_piasters, p_offer.adult_price_piasters, p_offer.child_price_piasters, p_offer.child_max_age,
    v.title, v.title_ar, v.summary, v.summary_ar, v.description, v.description_ar,
    v.duration_hours, v.duration_days, v.duration_nights,
    v.incl_transport, v.incl_guide, v.incl_meals, v.incl_accommodation, v.incl_equipment, v.incl_entry_tickets,
    coalesce(v.itinerary, '[]'), coalesce(v.extra_costs, '[]'), v.pickup_area, v.departure_location,
    v.transport_to_destination, v.meeting_point_map_url, coalesce(v.audience, '{}'), v.min_age;

  insert into public.trip_media (trip_id, custom_offer_id, kind, slot, storage_path, position, width, height,
    byte_size, review, reviewed_at, on_page)
  select v_id, p_offer.id, 'photo', case when m.n = 1 then 'cover' else 'more' end, m.storage_path, m.n - 1,
    m.width, m.height, f.byte_size, 'approved', now(), true
  from (
    select c.*, row_number() over (order by c.position, c.created_at, c.id) as n
    from public.custom_offer_media c where c.offer_id = p_offer.id
  ) m
  join private.media_objects f on f.name = m.storage_path;

  insert into public.departures (trip_id, departs_at, allocated_seats, status)
  values (v_id, v_departs, v_seats, 'scheduled') returning id into v_departure;
  perform set_config('leal.custom_trip', '', true);

  perform private.audit_custom_trip('trip', v_id, 'created', null,
    jsonb_build_object('status', 'private', 'custom_offer_id', p_offer.id, 'version', p_offer.version,
      'total_piasters', p_offer.total_piasters), p_actor);
  perform private.audit_custom_trip('departure', v_departure, 'created', null,
    jsonb_build_object('departs_at', v_departs, 'allocated_seats', v_seats, 'status', 'scheduled'), p_actor);
  return v_id;
end;
$$;

-- Takes a copy off sale for good. Its date is cancelled, so a payment that still arrives is refunded. A copy
-- always has a booking record (they are written together), and those are never deleted, so the row stays with
-- its date and nothing else. The caller decided that it may end, and holds `private.lock_custom_request`; a
-- trip that was ever paid for stays, whoever asks (AC-18).
create function private.end_custom_trip(p_trip_id uuid, p_actor uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_date uuid;
begin
  if exists (select 1 from public.bookings b where b.trip_id = p_trip_id and b.confirmed_at is not null) then
    raise exception using message = 'request_closed', detail = 'This custom trip is booked.';
  end if;
  perform set_config('leal.custom_trip', 'on', true);
  update public.departures d set status = 'cancelled', cancelled_at = now(), updated_at = now()
  where d.trip_id = p_trip_id and d.status = 'scheduled' returning d.id into v_date;
  delete from public.trip_media m where m.trip_id = p_trip_id;
  update public.trips t set
    custom_request_id = null, answers = null, page = null, group_max = null, group_min = null,
    group_price_piasters = null, price_per_person_piasters = null, child_price_per_person_piasters = null,
    child_max_age = null, title = 'Custom trip (no longer offered)', title_ar = 'رحلة حسب الطلب (لم تعد معروضة)',
    summary = null, summary_ar = null, description = null, description_ar = null,
    duration_hours = null, duration_days = null, duration_nights = null,
    incl_transport = null, incl_guide = null, incl_meals = null, incl_accommodation = null,
    incl_equipment = null, incl_entry_tickets = null, itinerary = '[]', extra_costs = '[]',
    pickup_area = null, departure_location = null, transport_to_destination = null,
    meeting_point_map_url = null, audience = '{}', min_age = null, updated_at = now()
  where t.id = p_trip_id;
  perform set_config('leal.custom_trip', '', true);
  perform private.audit_custom_trip('trip', p_trip_id, 'emptied', null, null, p_actor);
  if v_date is not null then
    perform private.audit_custom_trip('departure', v_date, 'cancelled',
      jsonb_build_object('status', 'scheduled'), jsonb_build_object('status', 'cancelled'), p_actor);
  end if;
end;
$$;

-- AC-11: before an agency changes or takes back a sent offer. Not while the traveler holds it in checkout.
create function private.end_custom_offer_copy(p_offer_id uuid, p_actor uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip uuid;
begin
  if exists (
    select 1 from public.trips t join public.bookings b on b.trip_id = t.id
    where t.custom_offer_id = p_offer_id and b.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') and b.hold_expires_at > now()
  ) then
    raise exception using message = 'offer_in_checkout', detail = 'The traveler is booking this offer right now.';
  end if;
  for v_trip in
    select t.id from public.trips t where t.custom_offer_id = p_offer_id and t.custom_request_id is not null
  loop
    perform private.end_custom_trip(v_trip, p_actor);
  end loop;
end;
$$;

-- Every copy of a request, except the one that was booked.
create function private.end_custom_request_copies(p_request_id uuid, p_keep uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip uuid;
begin
  for v_trip in
    select t.id from public.trips t where t.custom_request_id = p_request_id and t.id is distinct from p_keep order by t.id
  loop
    perform private.end_custom_trip(v_trip);
  end loop;
end;
$$;

-- A request that is deleted unbooked (a login removed outside the app, or 10 days after closing) leaves no copy.
create function private.drop_custom_request_copies()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.end_custom_request_copies(old.id);
  return old;
end;
$$;

create trigger custom_requests_drop_copies
  before delete on public.custom_requests
  for each row when (old.status <> 'BOOKED')
  execute function private.drop_custom_request_copies();

-- ============================================================================ offers: changing and taking back
-- As before, and an offer that changes ends its copy first. What is sent is also written once as the private
-- trip it would become, and taken back: an offer that could not be booked is refused here, not at checkout.
create or replace function api.apply_custom_offer(
  p_user_id uuid, p_offer_id uuid, p_answers jsonb, p_page jsonb, p_fields jsonb, p_draft_version integer
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agency uuid;
  v_request public.custom_requests;
  v_old public.custom_offers;
  v public.custom_offers;
  v_missing text[];
  v_photos integer;
  v_people record;
begin
  select s.agency_id into v_agency
  from public.staff_members s join public.agencies a on a.id = s.agency_id and a.disabled_at is null
  where s.user_id = p_user_id and s.role = 'agency' and s.disabled_at is null and not s.must_change_password;
  select o.* into v_old from public.custom_offers o where o.id = p_offer_id and o.agency_id = v_agency;
  if v_old.id is null then
    raise exception using message = 'not_found', detail = 'No such offer for this login.';
  end if;
  v_request := private.agency_open_custom_request(v_old.request_id, v_agency);
  select o.* into v_old from public.custom_offers o where o.id = p_offer_id for update;
  if v_old.id is null then
    raise exception using message = 'not_found', detail = 'The offer is gone.';
  end if;
  if p_draft_version is distinct from v_old.draft_version then
    raise exception using message = 'draft_changed', detail = 'The answers changed after the server read them.';
  end if;
  if not exists (select 1 from public.agency_payout_details d where d.agency_id = v_agency) then
    raise exception using message = 'payout_details_required', detail = 'Add how Leal pays the agency before selling.';
  end if;

  v_missing := private.custom_offer_missing(p_answers, v_request, v_agency);
  if cardinality(v_missing) > 0 then
    raise exception using message = 'trip_form_incomplete', detail = array_to_string(v_missing, ', ');
  end if;
  select count(*) into v_photos from public.custom_offer_media m where m.offer_id = v_old.id;
  if v_photos not between 3 and 8 then
    raise exception using message = 'photos_needed', detail = 'An offer has 3 to 8 photos.';
  end if;

  v := v_old;
  begin
    v.offer_date := (p_answers ->> 'date')::date;
    v.price_basis := p_answers ->> 'priceBasis';
    v.group_price_piasters := case v.price_basis when 'group' then (p_answers ->> 'groupPrice')::integer * 100 end;
    v.adult_price_piasters := case v.price_basis when 'person' then (p_answers ->> 'price')::integer * 100 end;
    if v.price_basis = 'person' and p_answers ->> 'children' = 'less' then
      v.child_price_piasters := (p_answers ->> 'childPrice')::integer * 100;
      v.child_max_age := (p_answers ->> 'childMaxAge')::smallint;
    else
      v.child_price_piasters := null;
      v.child_max_age := null;
    end if;
  exception when data_exception then
    raise exception using message = 'invalid_input', detail = 'A date or a price cannot be read.';
  end;
  if v.offer_date <> all (private.custom_offer_dates(v_request)) then
    raise exception using message = 'date_out_of_range', detail = 'The request does not allow this date.';
  end if;
  -- An hour that does not exist, or exists twice, on the night the clock changes.
  perform private.cairo_instant(v.offer_date, (p_answers ->> 'start')::time);

  -- What the page says and what is charged come from the same answers (rule 2).
  if p_fields -> 'price_per_person_piasters' is distinct from coalesce(to_jsonb(v.adult_price_piasters), 'null')
    or p_fields -> 'child_price_per_person_piasters' is distinct from coalesce(to_jsonb(v.child_price_piasters), 'null') then
    raise exception using message = 'invalid_input', detail = 'The fields do not carry the price of the answers.';
  end if;
  select * into v_people from private.custom_offer_people(v_request.adults, v_request.child_ages, v.child_max_age);
  v.total_piasters := coalesce(v.group_price_piasters,
    v_people.adults * v.adult_price_piasters + v_people.children * coalesce(v.child_price_piasters, v.adult_price_piasters));

  v.answers := p_answers - 'own' - 'date';
  v.own_answers := coalesce((
    select jsonb_agg(o order by (o ->> 'n')::integer) from jsonb_array_elements(p_answers -> 'own') o
  ), '[]');
  v.page := p_page;
  v.fields := p_fields;
  if v_old.status = 'SENT' and (v.offer_date, v.answers, v.own_answers, v.page, v.fields, v.total_piasters)
    is not distinct from (v_old.offer_date, v_old.answers, v_old.own_answers, v_old.page, v_old.fields, v_old.total_piasters) then
    return v_old.version;
  end if;
  if v_old.status = 'SENT' then
    perform private.end_custom_offer_copy(v_old.id, p_user_id);
  end if;

  begin
    update public.custom_offers o set
      status = 'SENT', offer_date = v.offer_date, answers = v.answers, own_answers = v.own_answers, page = v.page,
      fields = v.fields, price_basis = v.price_basis, group_price_piasters = v.group_price_piasters,
      adult_price_piasters = v.adult_price_piasters, child_price_piasters = v.child_price_piasters,
      child_max_age = v.child_max_age, total_piasters = v.total_piasters, version = o.version + 1,
      sent_at = coalesce(o.sent_at, now()), changed_at = case when o.status = 'SENT' then now() end
    where o.id = v_old.id returning o.* into v;
    begin
      perform private.write_custom_trip(v, p_user_id);
      raise exception using errcode = 'LT001', message = 'taken back';
    exception when sqlstate 'LT001' then
      null;
    end;
  exception when check_violation or not_null_violation or string_data_right_truncation then
    raise exception using message = 'invalid_input', detail = 'A part of the offer is missing or outside its limits.';
  end;
  perform private.audit_custom_offer(v.id, p_user_id, 'agency',
    case v_old.status when 'SENT' then 'changed' else 'sent' end,
    case v_old.status when 'SENT' then private.custom_offer_audit_value(v_old) end,
    private.custom_offer_audit_value(v));
  return v.version;
end;
$$;

-- As before, but not while the traveler holds it in checkout, nor once they paid: until the offers are deleted,
-- the booked trip is still found by its offer (AC-18).
create or replace function api.withdraw_custom_offer(p_offer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agency uuid := private.my_agency_id();
  v_offer public.custom_offers;
begin
  select o.* into v_offer from public.custom_offers o where o.id = p_offer_id and o.agency_id = v_agency;
  if v_offer.id is null then
    raise exception using message = 'not_found', detail = 'No such offer for this agency.';
  end if;
  perform private.lock_custom_request(v_offer.request_id);
  if not exists (select 1 from public.custom_requests r where r.id = v_offer.request_id and r.status = 'OPEN') then
    raise exception using message = 'request_closed', detail = 'This request is closed.';
  end if;
  perform private.end_custom_offer_copy(p_offer_id);
  delete from public.custom_offers o where o.id = p_offer_id returning o.* into v_offer;
  if v_offer.id is null then
    raise exception using message = 'not_found', detail = 'The offer is gone.';
  end if;
  if v_offer.status = 'SENT' then
    perform private.audit_custom_offer(v_offer.id, auth.uid(), 'agency', 'withdrawn',
      private.custom_offer_audit_value(v_offer), null);
  end if;
end;
$$;

-- As before: a photo change ends the copy too.
create or replace function private.touch_custom_offer(p_offer public.custom_offers)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.custom_offers;
begin
  if p_offer.status <> 'SENT' then
    return;
  end if;
  perform private.end_custom_offer_copy(p_offer.id);
  update public.custom_offers o set version = o.version + 1, changed_at = now()
  where o.id = p_offer.id returning o.* into v;
  perform private.audit_custom_offer(v.id, auth.uid(), 'agency', 'changed',
    private.custom_offer_audit_value(p_offer), private.custom_offer_audit_value(v));
end;
$$;

-- As before, and the copies go with the offers. Refused while a payment for one of them runs; a hold without
-- a payment only loses its date.
create or replace function private.close_custom_request(p_request_id uuid, p_status text, p_actor uuid)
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
  perform private.audit_custom_request(p_request_id, p_actor, lower(p_status),
    jsonb_build_object('status', 'OPEN'), jsonb_build_object('status', p_status));
  return true;
end;
$$;

-- ============================================================================ Book (AC-14)
-- One transaction: this request, this version, one private trip, one hold. Server only: the action proved who
-- is signed in, and the request must be theirs. The same offer again returns the hold it already has.
create function api.custom_offer_checkout(
  p_user_id uuid,
  p_offer_id uuid,
  p_version integer,
  p_client_hash text,
  p_locale text,
  p_hold_minutes integer,
  p_cutoff_hours integer,
  p_max_active_holds integer,
  p_commission_bps integer,
  p_free_cancellation_hours integer,
  p_analytics_id text default null
)
returns table (booking_id uuid, booking_reference text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- The alphabet of api.checkout_create_hold.
  alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_request_id uuid;
  v_request public.custom_requests;
  v_offer public.custom_offers;
  v_trip public.trips;
  v_departure public.departures;
  v_booking public.bookings;
  v_people record;
  v_active integer;
  v_retry_at timestamptz;
  v_available integer;
  v_bytes bytea;
  v_reference text;
begin
  if p_client_hash is null or p_client_hash !~ '^[0-9a-f]{64}$' then
    raise exception using message = 'invalid_client_hash', detail = 'A hold needs the keyed hash of the network address.';
  end if;
  if p_user_id is null or p_version is null or p_locale is null or p_locale not in ('en', 'ar')
    or p_hold_minutes is null or p_hold_minutes not between 1 and 60
    or p_cutoff_hours is null or p_cutoff_hours not between 0 and 168
    or p_max_active_holds is null or p_max_active_holds < 1
    or p_commission_bps is null or p_commission_bps not between 0 and 10000
    or p_free_cancellation_hours is null or p_free_cancellation_hours not between 0 and 720
    or (p_analytics_id is not null and char_length(p_analytics_id) not between 1 and 200) then
    raise exception using message = 'invalid_settings', detail = 'Checkout settings out of range.';
  end if;

  -- The offers of somebody else's request do not exist for this traveler.
  select o.request_id into v_request_id
  from public.custom_offers o join public.custom_requests r on r.id = o.request_id
  where o.id = p_offer_id and r.user_id = p_user_id;
  if v_request_id is null then
    raise exception using message = 'offer_gone', detail = 'No such offer on this account''s request.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('checkout-hold:' || p_client_hash, 0));
  perform private.lock_custom_request(v_request_id);
  select r.* into v_request from public.custom_requests r where r.id = v_request_id for update;
  if v_request.id is null or v_request.status <> 'OPEN' then
    raise exception using message = 'request_closed', detail = 'This request is closed.';
  end if;
  select o.* into v_offer from public.custom_offers o where o.id = p_offer_id for update;
  if v_offer.id is null or v_offer.status <> 'SENT' then
    raise exception using message = 'offer_gone', detail = 'The agency took this offer back.';
  end if;

  -- Two taps, another tab, another device: the same checkout.
  select b.* into v_booking
  from public.trips t join public.bookings b on b.trip_id = t.id
  where t.custom_offer_id = p_offer_id and t.custom_offer_version = p_version
    and b.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') and b.hold_expires_at > now()
  order by b.created_at desc
  limit 1;
  if v_booking.id is not null then
    return query select v_booking.id, v_booking.reference, v_booking.hold_expires_at;
    return;
  end if;

  if not exists (
    select 1 from public.site_settings s
    where s.id and (s.custom_trips = 'on' or (s.custom_trips = 'test' and s.custom_trips_test_agency_id = v_offer.agency_id))
  ) then
    raise exception using message = 'feature_off', detail = 'Custom trips are switched off.';
  end if;
  if v_request.closes_at <= now() then
    raise exception using message = 'request_closed', detail = 'This request is closed.';
  end if;
  if v_offer.version <> p_version then
    raise exception using message = 'offer_changed', detail = 'The offer changed after the traveler opened it.';
  end if;
  if exists (select 1 from public.agencies a where a.id = v_offer.agency_id and a.disabled_at is not null) then
    raise exception using message = 'offer_gone', detail = 'The agency is disabled.';
  end if;
  if private.cairo_instant(v_offer.offer_date, (v_offer.answers ->> 'start')::time) <= now() + make_interval(hours => p_cutoff_hours) then
    raise exception using message = 'departure_closed', detail = 'This trip leaves too soon to book.';
  end if;

  -- AC-15: one checkout at a time. The server settles that one and asks again.
  select b.* into v_booking
  from public.trips t join public.bookings b on b.trip_id = t.id
  where t.custom_request_id = v_request.id and private.booking_in_checkout(b)
  order by b.created_at desc
  limit 1;
  if v_booking.id is not null then
    raise exception using message = 'other_checkout_open',
      detail = json_build_object('booking_id', v_booking.id, 'reference', v_booking.reference)::text;
  end if;

  select count(*)::integer, min(b.hold_expires_at) into v_active, v_retry_at
  from public.bookings b
  where b.client_hash = p_client_hash
    and b.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING')
    and b.hold_expires_at > now();
  if v_active >= p_max_active_holds then
    raise exception using message = 'too_many_holds', detail = json_build_object('retry_at', v_retry_at)::text;
  end if;

  -- An earlier checkout of this version ran out: the same copy is held again.
  select t.* into v_trip from public.trips t
  where t.custom_offer_id = v_offer.id and t.custom_offer_version = v_offer.version;
  if v_trip.id is null then
    v_trip.id := private.write_custom_trip(v_offer, p_user_id);
    select t.* into v_trip from public.trips t where t.id = v_trip.id;
  end if;
  select d.* into v_departure from public.departures d
  where d.trip_id = v_trip.id and d.status = 'scheduled' for update;
  if v_departure.id is null then
    raise exception using message = 'offer_gone', detail = 'This offer is not on sale.';
  end if;
  select * into v_people from private.custom_offer_people(v_request.adults, v_request.child_ages, v_offer.child_max_age);
  -- Rule 1, though nobody else can hold a seat here.
  select c.available into v_available from private.departure_seat_counts(v_departure.id) c;
  if v_available < v_people.adults + v_people.children then
    raise exception using message = 'seats_unavailable', detail = json_build_object('available', greatest(v_available, 0))::text;
  end if;

  loop
    v_bytes := extensions.gen_random_bytes(6);
    v_reference := 'BK-';
    for i in 0..5 loop
      v_reference := v_reference || substr(alphabet, get_byte(v_bytes, i) % 32 + 1, 1);
    end loop;
    exit when not exists (select 1 from public.bookings b where b.reference = v_reference);
  end loop;

  insert into public.bookings as b (
    reference, trip_id, departure_id, agency_id, status, adults, children,
    group_price_piasters, adult_price_piasters, child_price_piasters, total_piasters, currency, commission_bps,
    departs_at, mandatory_fees, free_cancellation_hours, hold_expires_at, locale, client_hash, analytics_id, lead_email
  ) values (
    v_reference, v_trip.id, v_departure.id, v_trip.agency_id, 'CHECKOUT_HOLD', v_people.adults, v_people.children,
    v_offer.group_price_piasters, v_offer.adult_price_piasters,
    case when v_offer.group_price_piasters is null then coalesce(v_offer.child_price_piasters, v_offer.adult_price_piasters) end,
    v_offer.total_piasters, 'EGP', p_commission_bps, v_departure.departs_at,
    -- The costs nobody can skip, paid on the day, as the traveler saw them.
    (
      select coalesce(jsonb_agg(jsonb_build_object('label', e.item ->> 'label', 'per', e.item ->> 'per',
        'amount_piasters', e.item -> 'amount_piasters') order by e.ordinality), '[]')
      from jsonb_array_elements(v_trip.extra_costs) with ordinality as e (item, ordinality)
      where (e.item ->> 'mandatory')::boolean
    ),
    p_free_cancellation_hours, now() + make_interval(mins => p_hold_minutes), p_locale, p_client_hash, p_analytics_id,
    -- The account's own, so the booking lands in My bookings (AC-14).
    (select lower(u.email) from auth.users u where u.id = p_user_id and u.email_confirmed_at is not null)
  )
  returning b.* into v_booking;
  return query select v_booking.id, v_booking.reference, v_booking.hold_expires_at;
end;
$$;

-- ============================================================================ checkout and payment
-- As before, and a custom trip is booked with the account's own email, whatever was sent (AC-14).
create or replace function api.checkout_save_details(
  p_booking_id uuid,
  p_email text,
  p_phone text,
  p_nationality text,
  p_travelers jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  select b.* into v_booking from public.bookings b where b.id = p_booking_id for update;
  if v_booking.id is null then
    raise exception using message = 'not_found', detail = 'No such booking.';
  end if;
  if v_booking.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') and v_booking.hold_expires_at <= now() then
    raise exception using message = 'hold_expired', detail = 'The seat reservation has ended.';
  end if;
  if v_booking.status <> 'CHECKOUT_HOLD' then
    raise exception using message = 'invalid_state', detail = 'Details change only during the hold.';
  end if;

  if exists (select 1 from public.trips t where t.id = v_booking.trip_id and t.status = 'private') then
    p_email := (
      select lower(u.email) from public.trips t
      join public.custom_requests r on r.id = t.custom_request_id
      join auth.users u on u.id = r.user_id and u.email_confirmed_at is not null
      where t.id = v_booking.trip_id
    );
    if p_email is null then
      raise exception using message = 'offer_gone', detail = 'This offer is not on sale any more.';
    end if;
  end if;
  if p_email is null or p_email <> lower(p_email) or char_length(p_email) > 254
    or p_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' then
    raise exception using message = 'invalid_email', detail = 'The email is not valid.';
  end if;
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception using message = 'invalid_phone', detail = 'The phone needs + and the country code.';
  end if;
  if p_nationality is null or p_nationality !~ '^[A-Z]{2}$' then
    raise exception using message = 'invalid_nationality', detail = 'The nationality is a 2 letter code.';
  end if;

  if p_travelers is null or jsonb_typeof(p_travelers) <> 'array'
    or jsonb_array_length(p_travelers) <> v_booking.adults + v_booking.children
    or exists (
      select 1 from jsonb_array_elements(p_travelers) e (item)
      where jsonb_typeof(e.item) <> 'object' or jsonb_typeof(e.item -> 'full_name') is distinct from 'string'
        or coalesce(e.item ->> 'type', '') not in ('adult', 'child')
    ) then
    raise exception using message = 'invalid_travelers', detail = 'One traveler per seat, each named and typed.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_travelers) e (item)
    where char_length(btrim(e.item ->> 'full_name', E' \t\r\n')) not between 1 and 120
      or (e.item ->> 'full_name') ~ '[[:cntrl:]]'
  ) then
    raise exception using message = 'invalid_name', detail = 'Every traveler needs a full name of 1 to 120 characters.';
  end if;
  if p_travelers -> 0 ->> 'type' <> 'adult'
    or (select count(*) from jsonb_array_elements(p_travelers) e (item) where e.item ->> 'type' = 'adult') <> v_booking.adults then
    raise exception using message = 'invalid_travelers', detail = 'The lead is an adult; the adults and children match the counts.';
  end if;

  update public.bookings b
    set lead_email = p_email, lead_phone = p_phone, lead_nationality = p_nationality
    where b.id = p_booking_id;

  delete from public.booking_travelers t where t.booking_id = p_booking_id;
  insert into public.booking_travelers (booking_id, position, full_name, type)
  select p_booking_id,
    row_number() over (
      order by case when e.ordinality = 1 then 0 when e.item ->> 'type' = 'adult' then 1 else 2 end, e.ordinality
    )::smallint,
    btrim(e.item ->> 'full_name', E' \t\r\n'),
    e.item ->> 'type'
  from jsonb_array_elements(p_travelers) with ordinality as e (item, ordinality);
end;
$$;

-- As before, and an offer that ended while the traveler typed is not paid for. Only the state counts: a
-- request whose closing time passes during the hold may still be paid (AC-20).
create or replace function api.checkout_start_payment(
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
  v_promo public.promo_codes;
  v_refusal text;
  v_key text;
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
  -- Spec 0032: lock order booking -> payment -> promo code -> departure.
  if v_booking.promo_code_id is not null then
    select pc.* into v_promo from public.promo_codes pc where pc.id = v_booking.promo_code_id for share;
  end if;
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
  if exists (select 1 from public.trips t where t.id = v_booking.trip_id and t.status = 'private') then
    perform 1 from public.custom_requests r
    where r.status = 'OPEN' and r.id = (select t.custom_request_id from public.trips t where t.id = v_booking.trip_id)
    for share;
    if not found or not exists (
      select 1 from public.departures d where d.id = v_booking.departure_id and d.status = 'scheduled'
    ) then
      raise exception using message = 'offer_gone', detail = 'This offer is not on sale any more.';
    end if;
  end if;
  -- Only attempts that reached the provider count (an XPay outage never burns attempts).
  select count(*)::integer into v_attempts
  from public.payments p where p.booking_id = p_booking_id and p.provider_session_id is not null;
  if v_attempts >= p_max_attempts then
    raise exception using message = 'payment_attempts_exhausted', detail = json_build_object('max', p_max_attempts)::text;
  end if;

  -- Spec 0032 AC-3, AC-4: the code must still work for this trip now, once per customer (the lead
  -- email, aliases folded), and for a first booking only when the code says so. Two tabs with one email
  -- wait for each other on the advisory lock, so only one of them reaches a payment.
  if v_promo.id is not null then
    v_refusal := private.promo_refusal(v_promo, v_booking.trip_id, v_booking.agency_id, v_now);
    if v_refusal is not null then
      raise exception using message = v_refusal, detail = 'The promo code no longer applies to this booking.';
    end if;
    v_key := private.promo_customer_key(v_booking.lead_email);
    perform pg_advisory_xact_lock(hashtextextended('promo-customer:' || v_promo.id::text || ':' || v_key, 0));
    if private.promo_used_by(v_promo.id, v_key, p_booking_id) then
      raise exception using message = 'promo_not_eligible', detail = 'This email cannot use the promo code.';
    end if;
    if v_promo.first_booking_only then
      -- One lock per customer across codes, so two first booking codes cannot both pay.
      perform pg_advisory_xact_lock(hashtextextended('promo-first:' || v_key, 0));
      if private.promo_has_paid_booking(v_key, p_booking_id) then
        raise exception using message = 'promo_not_eligible', detail = 'This email cannot use the promo code.';
      end if;
    end if;
    -- An admin may have changed an unused code since it was applied: the booking pays only the
    -- discount the code gives now (review 2026-12-30), so the tourist applies it again.
    if v_promo.code is distinct from v_booking.promo_code
      or private.promo_discount(
        private.booking_subtotal(v_booking),
        v_promo.percent, v_promo.max_discount_piasters) is distinct from v_booking.discount_piasters then
      raise exception using message = 'promo_changed', detail = 'The promo code changed since it was applied.';
    end if;
    perform set_config('leal.promo_change', p_booking_id::text, true);
  end if;

  v_expires := case
    when v_booking.hold_extended then v_booking.hold_expires_at
    else greatest(v_booking.hold_expires_at, v_now + make_interval(mins => p_hold_minutes))
  end;

  insert into public.payments (booking_id, provider, status, amount_piasters, currency)
    values (p_booking_id, p_provider, 'CREATED', v_booking.total_piasters, v_booking.currency)
    returning id into v_payment_id;
  update public.bookings b
    set status = 'PAYMENT_PENDING', hold_expires_at = v_expires, hold_extended = true,
      promo_customer_key = case when v_promo.id is null then b.promo_customer_key else v_key end
    where b.id = p_booking_id;
  perform set_config('leal.promo_change', '', true);

  return query select v_payment_id, v_booking.total_piasters, v_booking.currency, v_expires;
end;
$$;

-- As before. For a private trip the request is locked after the date and must still be open; when in doubt,
-- the money goes back. The request is booked in the same transaction (AC-15, AC-17).
create or replace function api.apply_payment_result(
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
  v_trip public.trips;
  v_request public.custom_requests;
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
        select t.* into v_trip from public.trips t where t.id = v_booking.trip_id;
        if v_reason is null and v_trip.status = 'private' then
          select r.* into v_request from public.custom_requests r where r.id = v_trip.custom_request_id for update;
          if v_request.status is distinct from 'OPEN' then
            v_reason := 'departure_unavailable';
          end if;
        end if;
      end if;

      if v_reason is null then
        update public.bookings b set status = 'CONFIRMED' where b.id = v_booking_id returning * into v_booking;
        v_outcome := 'confirmed';
        v_newly := true;
        if v_trip.status = 'private' then
          update public.custom_requests r set status = 'BOOKED', closed_at = now(), booking_id = v_booking_id
          where r.id = v_request.id;
          perform private.audit_custom_request(v_request.id, null, 'booked',
            jsonb_build_object('status', 'OPEN'), jsonb_build_object('status', 'BOOKED'));
        end if;
        select v_trip.status not in ('published', 'private') or a.disabled_at is not null into v_hidden
        from public.agencies a where a.id = v_trip.agency_id;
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

-- ============================================================================ after the payment (AC-17)
-- Every offer of a booked request goes, the winner's too: its content is on the private trip. Safe to run again.
create function private.finish_custom_request(p_request_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip uuid;
  v_agency uuid;
begin
  perform private.lock_custom_request(p_request_id);
  select b.trip_id, b.agency_id into v_trip, v_agency
  from public.custom_requests r join public.bookings b on b.id = r.booking_id
  where r.id = p_request_id and r.status = 'BOOKED' for update of r;
  if v_trip is null then
    return false;
  end if;
  update public.custom_request_agencies a
    set outcome = case when a.agency_id = v_agency then 'won' else 'chosen_other' end
  where a.request_id = p_request_id and a.outcome is null and exists (
    select 1 from public.custom_offers o
    where o.request_id = a.request_id and o.agency_id = a.agency_id and o.status = 'SENT'
  );
  perform private.end_custom_request_copies(p_request_id, v_trip);
  delete from public.custom_offers o where o.request_id = p_request_id;
  return true;
end;
$$;

-- The step after every confirmed payment. False for a booking that is no custom trip.
create function api.custom_request_finish(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request uuid;
begin
  select r.id into v_request from public.custom_requests r where r.booking_id = p_booking_id;
  return v_request is not null and private.finish_custom_request(v_request);
end;
$$;

-- ============================================================================ reading a booked trip (AC-18)
-- The same shape as an offer (`private.custom_offers_sent`), from the private trip and its booking.
create function private.custom_trip_booked(p_booking public.bookings)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', t.id, 'version', 1, 'sent_at', p_booking.confirmed_at, 'changed_at', null,
    'agency', jsonb_build_object('id', g.id, 'slug', g.slug, 'name', g.name, 'name_ar', g.name_ar,
      'logo_path', g.logo_path, 'verified', g.verified_at is not null),
    'date', (p_booking.departs_at at time zone 'Africa/Cairo')::date, 'departs_at', p_booking.departs_at,
    'answers', t.answers, 'own', '[]'::jsonb, 'page', t.page,
    'extra_costs', t.extra_costs, 'map_url', t.meeting_point_map_url,
    'price_basis', case when p_booking.group_price_piasters is null then 'person' else 'group' end,
    'group_price_piasters', p_booking.group_price_piasters,
    'adult_price_piasters', p_booking.adult_price_piasters,
    'child_price_piasters', t.child_price_per_person_piasters, 'child_max_age', t.child_max_age,
    'total_piasters', private.booking_subtotal(p_booking),
    'adults', p_booking.adults, 'children', p_booking.children,
    'photos', (
      select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'path', m.storage_path, 'width', m.width, 'height', m.height)
        order by m.position), '[]')
      from public.trip_media m where m.trip_id = t.id
    )
  )
  from public.trips t join public.agencies g on g.id = t.agency_id
  where t.id = p_booking.trip_id and t.status = 'private' and t.page is not null
$$;

-- Server only, after the booking page checked who is asking. Null for a booking of a public trip.
create function api.custom_trip_of_booking(p_booking_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.custom_trip_booked(b) from public.bookings b where b.id = p_booking_id
$$;

-- The agency's booked custom trips, latest day first; with an id, that one with everything on its page. It
-- does not ask whether custom trips are on: a booked trip stays (AC-25). Name and phone are in Bookings.
create function api.agency_custom_booked(p_request_id uuid default null)
returns table (
  request_id uuid, reference text, status text, departs_at timestamptz, title text, title_ar text,
  adults smallint, children smallint, total_piasters integer, trip jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, b.reference, b.status, b.departs_at, t.title, t.title_ar, b.adults, b.children,
    private.booking_subtotal(b), case when p_request_id is not null then private.custom_trip_booked(b) end
  from public.custom_requests r
  join public.bookings b on b.id = r.booking_id
  join public.trips t on t.id = b.trip_id
  where b.agency_id = (select private.my_agency_id())
    and (p_request_id is null or r.id = p_request_id)
  order by b.departs_at desc, b.reference
  limit 100
$$;

-- As before, with booked custom trips: `custom_request_id` is set on theirs, and leads to the trip's page. A
-- date without a paid booking is left out, since it only says that the traveler is in checkout.
drop function api.agency_bookings(text, uuid, uuid, text, integer, integer);
create function api.agency_bookings(
  p_view text default 'upcoming',
  p_trip_id uuid default null,
  p_departure_id uuid default null,
  p_reference text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  reference text, trip_id uuid, trip_title text, departure_id uuid, departs_at timestamptz,
  adults smallint, children smallint, status text, confirmed_at timestamptz, cancelled_at timestamptz,
  lead_name text, lead_phone text, custom_request_id uuid, total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_view is null or p_view not in ('upcoming', 'past', 'recent') then
    raise exception using message = 'invalid_view', detail = 'The view is upcoming, past, or recent.';
  end if;

  return query
  select b.reference, b.trip_id, t.title, b.departure_id, dp.departs_at, b.adults, b.children, b.status,
    b.confirmed_at, b.cancelled_at,
    case when p_view <> 'recent' and b.status in ('CONFIRMED', 'COMPLETED')
           and dp.departs_at > now() - interval '168 hours'
      then (select bt.full_name from public.booking_travelers bt where bt.booking_id = b.id and bt.position = 1)
    end,
    case when p_view <> 'recent' and b.status in ('CONFIRMED', 'COMPLETED')
           and dp.departs_at > now() - interval '168 hours'
      then b.lead_phone
    end,
    t.custom_request_id,
    count(*) over ()
  from public.bookings b
  join public.trips t on t.id = b.trip_id
  join public.departures dp on dp.id = b.departure_id
  where b.agency_id = (select private.my_agency_id())
    and t.status in ('published', 'unpublished', 'private')
    and b.confirmed_at is not null
    and (p_reference is null or b.reference = p_reference)
    and case
      when p_departure_id is not null then b.departure_id = p_departure_id
      -- A reference is unique: found whether its departure is upcoming or past, on any trip.
      when p_reference is not null then true
      when p_view = 'recent' then p_trip_id is null or b.trip_id = p_trip_id
      else (p_trip_id is null or b.trip_id = p_trip_id)
        and case when p_view = 'upcoming' then dp.departs_at > now() else dp.departs_at <= now() end
    end
  order by
    case when p_view = 'recent' then b.confirmed_at end desc,
    case when p_view = 'past' then dp.departs_at end desc,
    case when p_view = 'upcoming' then dp.departs_at end asc,
    b.reference
  limit least(greatest(coalesce(p_limit, 25), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

drop function api.agency_departures(uuid, boolean, uuid, integer, integer);
create function api.agency_departures(
  p_trip_id uuid default null,
  p_past boolean default false,
  p_departure_id uuid default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  id uuid, trip_id uuid, trip_title text, departs_at timestamptz, status text, allocated_seats integer,
  confirmed_seats integer, held_seats integer, available_seats integer, departed boolean,
  booking_count integer, custom_request_id uuid, total_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with own as (
    select dp.id, dp.trip_id, t.title as trip_title, dp.departs_at, dp.status, t.custom_request_id
    from public.departures dp
    join public.trips t on t.id = dp.trip_id
    where t.agency_id = (select private.my_agency_id())
      and (t.status <> 'private' or exists (
        select 1 from public.bookings b where b.departure_id = dp.id and b.confirmed_at is not null
          -- One that was cancelled has nothing left to run.
          and (b.status in ('CONFIRMED', 'COMPLETED') or p_departure_id is not null or coalesce(p_past, false))
      ))
      and case
        when p_departure_id is not null then dp.id = p_departure_id
        else (p_trip_id is null or dp.trip_id = p_trip_id)
          and case
            when coalesce(p_past, false) then dp.status = 'cancelled' or dp.departs_at <= now()
            else dp.status = 'scheduled' and dp.departs_at > now()
          end
      end
  ),
  newest_first as (select coalesce(p_past, false) and p_departure_id is null as yes)
  select o.id, o.trip_id, o.trip_title, o.departs_at, o.status, c.allocated, c.confirmed, c.held,
    greatest(c.available, 0), o.departs_at <= now(),
    (select count(*)::integer from public.bookings b where b.departure_id = o.id and b.confirmed_at is not null),
    o.custom_request_id,
    count(*) over ()
  from own o
  cross join lateral private.departure_seat_counts(o.id) c
  cross join newest_first n
  order by
    case when n.yes then o.departs_at end desc,
    case when n.yes then o.trip_title end desc,
    case when n.yes then o.id end desc,
    o.departs_at, o.trip_title, o.id
  limit least(greatest(coalesce(p_limit, 25), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

-- As before, without private trips.
create or replace function api.agency_trips()
returns table (
  id uuid, title text, slug text, status text, destination_name text, price_per_person_piasters integer,
  child_price_per_person_piasters integer, child_max_age smallint, next_departs_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.title, t.slug, t.status, d.name, t.price_per_person_piasters,
    t.child_price_per_person_piasters, t.child_max_age,
    (select min(dp.departs_at) from public.departures dp
     where dp.trip_id = t.id and dp.status = 'scheduled' and dp.departs_at > now())
  from public.trips t
  join public.destinations d on d.id = t.destination_id
  where t.agency_id = (select private.my_agency_id()) and t.status <> 'private'
  order by t.title, t.id
$$;

-- As before; a review of a custom trip does not say what the traveler asked for (AC-19).
create or replace function api.reviews_of_agency(p_agency_id uuid, p_limit integer, p_offset integer)
returns table (
  id uuid,
  rating smallint,
  comment text,
  reviewer_name text,
  trip_month date,
  locale text,
  created_at timestamptz,
  edited_at timestamptz,
  reply_body text,
  reply_created_at timestamptz,
  reply_edited_at timestamptz,
  trip_title text,
  trip_title_ar text,
  trip_slug text,
  trip_public boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.rating, r.comment, r.reviewer_name, r.trip_month, r.locale, r.created_at, r.edited_at,
    p.body, p.created_at, p.edited_at,
    case t.status when 'private' then 'Custom trip' else t.title end,
    case t.status when 'private' then 'رحلة حسب الطلب' else t.title_ar end,
    case when t.status = 'published' then t.slug end, t.status = 'published'
  from public.reviews r
  join public.agencies a on a.id = r.agency_id and a.disabled_at is null
  join public.trips t on t.id = r.trip_id
  left join public.review_replies p on p.review_id = r.id and p.status = 'PUBLISHED'
  where private.reviews_enabled() and r.status = 'PUBLISHED' and r.agency_id = p_agency_id
  order by r.created_at desc, r.id desc
  limit least(greatest(coalesce(p_limit, 6), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

-- ============================================================================ the hourly job
-- The files that left an offer, deleted from R2 by the app. Asked for only when one waits, with the secrets
-- of the hourly payment check.
create function private.custom_media_tick()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  if not exists (
    select 1 from private.custom_media_trash q join private.media_objects o on o.name = q.name
    where o.reserved_at < now() - private.media_release_hold() and not private.media_file_in_use(q.name)
  ) then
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

-- Finishes booked requests whose offers are still there, closes requests past their time, and deletes unbooked
-- ones 10 days after closing. A request whose traveler is paying waits (AC-20), two days at most.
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
  perform private.custom_media_tick();
  return v_closed;
end;
$$;

-- ============================================================================ grants
revoke all on function
  private.guard_private_trips(), private.audit_custom_trip(text, uuid, text, jsonb, jsonb, uuid),
  private.booking_in_checkout(public.bookings), private.write_custom_trip(public.custom_offers, uuid),
  private.end_custom_trip(uuid, uuid), private.end_custom_offer_copy(uuid, uuid),
  private.end_custom_request_copies(uuid, uuid), private.drop_custom_request_copies(),
  private.finish_custom_request(uuid), private.custom_trip_booked(public.bookings), private.custom_media_tick(),
  api.custom_offer_checkout(uuid, uuid, integer, text, text, integer, integer, integer, integer, integer, text),
  api.custom_request_finish(uuid), api.custom_trip_of_booking(uuid), api.agency_custom_booked(uuid),
  api.agency_bookings(text, uuid, uuid, text, integer, integer),
  api.agency_departures(uuid, boolean, uuid, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function
  api.agency_custom_booked(uuid), api.agency_bookings(text, uuid, uuid, text, integer, integer),
  api.agency_departures(uuid, boolean, uuid, integer, integer)
  to authenticated;
grant execute on function
  api.custom_offer_checkout(uuid, uuid, integer, text, text, integer, integer, integer, integer, integer, text),
  api.custom_request_finish(uuid), api.custom_trip_of_booking(uuid)
  to service_role;
