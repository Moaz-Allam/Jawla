-- Spec 0032 (promo codes, owner 2026-12-30). Admins create promo codes: a label, the code, a whole
-- percent off (1 to 90), start and optional end, an optional largest discount, first booking only,
-- and where the code applies (all trips, chosen agencies, or chosen trips). A tourist applies one
-- code to a hold on the checkout page; the database computes the discount and keeps it on the booking
-- (rule 2). One use per customer: the lead email with Gmail dots and "+tags" folded, checked under a
-- lock when Pay starts the payment. No limit on total uses and no minimum spend (owner 2026-12-30).
-- Leal pays the discount: the agency's settlement gross is the full price (decision 1).
--
-- Uses are never stored (like seats, rule 1): "used" = CONFIRMED and COMPLETED bookings with the
-- code; a tourist's own cancel keeps the use spent, an agency's or Leal's cancel gives it back
-- (decision 4).
--
-- Lock order grows by one step: booking -> payment -> promo code -> departure.

-- ============================================================================ tables
create table public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  label text not null
    constraint promo_codes_label_length check (btrim(label) <> '' and char_length(label) <= 80),
  code text not null unique
    constraint promo_codes_code_format check (code ~ '^[A-Z0-9](?:[A-Z0-9-]{2,18})[A-Z0-9]$'),
  percent integer not null constraint promo_codes_percent_range check (percent between 1 and 90),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  max_discount_piasters integer
    constraint promo_codes_max_discount_range check (
      max_discount_piasters between 100 and 100000000 and max_discount_piasters % 100 = 0
    ),
  first_booking_only boolean not null default false,
  scope text not null default 'all' constraint promo_codes_scope check (scope in ('all', 'agencies', 'trips')),
  status text not null default 'active' constraint promo_codes_status check (status in ('active', 'paused', 'archived')),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint promo_codes_dates check (ends_at is null or ends_at > starts_at)
);

comment on table public.promo_codes is
  'Spec 0032: admin promo codes. Never deleted; code and percent lock once a booking paid with the code.';

create table public.promo_code_targets (
  id uuid primary key default gen_random_uuid(),
  promo_code_id uuid not null references public.promo_codes (id) on delete restrict,
  agency_id uuid references public.agencies (id) on delete restrict,
  trip_id uuid references public.trips (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint promo_code_targets_one check ((agency_id is null) <> (trip_id is null))
);

comment on table public.promo_code_targets is
  'Spec 0032: the agencies or trips a promo code with scope agencies or trips applies to.';

create unique index promo_code_targets_agency_key on public.promo_code_targets (promo_code_id, agency_id) where agency_id is not null;
create unique index promo_code_targets_trip_key on public.promo_code_targets (promo_code_id, trip_id) where trip_id is not null;
create index promo_code_targets_agency_idx on public.promo_code_targets (agency_id) where agency_id is not null;
create index promo_code_targets_trip_idx on public.promo_code_targets (trip_id) where trip_id is not null;

-- ============================================================================ the booking snapshot
alter table public.bookings
  add column promo_code_id uuid references public.promo_codes (id) on delete restrict,
  add column promo_code text,
  add column promo_percent integer,
  add column discount_piasters integer not null default 0,
  add column promo_customer_key text;

alter table public.bookings drop constraint bookings_total_matches;
alter table public.bookings
  add constraint bookings_total_matches check (
    total_piasters = adults * adult_price_piasters + children * child_price_piasters - discount_piasters
  ),
  add constraint bookings_promo_snapshot check (
    (promo_code_id is null and promo_code is null and promo_percent is null and discount_piasters = 0)
    or (promo_code_id is not null and promo_code is not null and promo_percent between 1 and 90
      and discount_piasters > 0 and discount_piasters % 100 = 0)
  ),
  add constraint bookings_promo_customer_key check (
    promo_customer_key is null or (promo_code_id is not null and promo_customer_key ~ '^[0-9a-f]{64}$')
  );

create index bookings_promo_code_idx on public.bookings (promo_code_id, promo_customer_key) where promo_code_id is not null;

comment on column public.bookings.discount_piasters is
  'Spec 0032: the promo discount taken off the subtotal (adults x adult price + children x child price); total = subtotal - discount. Leal pays it to the agency.';

-- ============================================================================ helpers
-- The same rule as normalizeCode() in src/lib/promo/code.ts.
create function private.promo_normal_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(upper(btrim(coalesce(p_code, ''))), '')
$$;

-- One customer: the lead email, lower case, without a "+tag", and for Gmail without dots
-- (googlemail.com is gmail.com). Hashed, so the key carries no address of its own.
create function private.promo_customer_key(p_email text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_local text;
  v_domain text;
begin
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' then
    return null;
  end if;
  v_local := split_part(v_email, '@', 1);
  v_domain := split_part(v_email, '@', 2);
  v_local := split_part(v_local, '+', 1);
  if v_domain in ('gmail.com', 'googlemail.com') then
    v_local := replace(v_local, '.', '');
    v_domain := 'gmail.com';
  end if;
  return encode(extensions.digest(convert_to(v_local || '@' || v_domain, 'UTF8'), 'sha256'), 'hex');
end;
$$;

-- The discount in piasters: the subtotal x percent, rounded down to a whole pound, then capped.
-- The same rule as promoDiscount() in src/lib/promo/discount.ts.
create function private.promo_discount(p_subtotal integer, p_percent integer, p_max integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select least(
    (floor(p_subtotal::numeric * p_percent / 100 / 100) * 100)::integer,
    coalesce(p_max, 2147483647)
  )
$$;

-- Why a code does not apply to a booking of this trip at this time, or null when it does.
-- Unknown and paused codes share one answer, so nobody can tell which codes exist.
create function private.promo_refusal(p_promo public.promo_codes, p_trip uuid, p_agency uuid, p_at timestamptz)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_promo.id is null or p_promo.status <> 'active' then 'promo_invalid'
    when p_at < p_promo.starts_at then 'promo_not_started'
    when p_promo.ends_at is not null and p_at >= p_promo.ends_at then 'promo_ended'
    when p_promo.scope = 'agencies' and not exists (
      select 1 from public.promo_code_targets t where t.promo_code_id = p_promo.id and t.agency_id = p_agency
    ) then 'promo_not_for_trip'
    when p_promo.scope = 'trips' and not exists (
      select 1 from public.promo_code_targets t where t.promo_code_id = p_promo.id and t.trip_id = p_trip
    ) then 'promo_not_for_trip'
    else null
  end
$$;

-- A payment of this booking that XPay may still take: open, and created less than 35 minutes ago
-- (XPay sessions last 30 minutes, src/lib/payments/xpay.ts SESSION_EXPIRY_MINUTES).
create function private.promo_payment_open(p_booking uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.payments p
    where p.booking_id = p_booking and p.status in ('CREATED', 'PENDING')
      and p.created_at > now() - interval '35 minutes'
  )
$$;

-- One use per customer (decision 3): another booking with the code and the same customer key is paid,
-- completed, cancelled by the tourist (decision 4 keeps that use spent), a live hold that already
-- reached Pay, or a booking whose open payment can still be paid: XPay keeps a session payable for 30
-- minutes, longer than the hold, and a late payment still confirms (security review 2026-12-30).
-- `now()` is the transaction's start, as for seats.
create function private.promo_used_by(p_promo uuid, p_key text, p_booking uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_key is not null and exists (
    select 1 from public.bookings b
    where b.promo_code_id = p_promo and b.promo_customer_key = p_key and b.id <> p_booking
      and (
        b.status in ('CONFIRMED', 'COMPLETED', 'CUSTOMER_CANCELLED')
        or (b.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') and b.hold_expires_at > now())
        or private.promo_payment_open(b.id)
      )
  )
$$;

-- First booking only: no other booking of this customer was ever confirmed, or may still be paid.
create function private.promo_has_paid_booking(p_key text, p_booking uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_key is not null and exists (
    select 1 from public.bookings b
    where b.id <> p_booking and b.lead_email is not null
      and (b.confirmed_at is not null or private.promo_payment_open(b.id))
      and private.promo_customer_key(b.lead_email) = p_key
  )
$$;

-- Whether a booking ever paid with this code: then its percent is locked (the code text locks as soon
-- as any booking carries it, so every booking names the code it was sold with).
create function private.promo_code_used(p_promo uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.bookings b where b.promo_code_id = p_promo and b.confirmed_at is not null
  )
$$;

-- ============================================================================ guards
create function private.guard_promo_codes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller text := private.caller_kind();
begin
  if v_caller = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins manage promo codes.';
  end if;
  if tg_op = 'DELETE' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Promo codes are never deleted; archive them.';
  end if;

  new.code := private.promo_normal_code(new.code);
  new.label := btrim(new.label);

  if tg_op = 'INSERT' then
    if exists (select 1 from public.promo_codes p where p.code = new.code) then
      raise exception using message = 'promo_code_taken', detail = 'That code was used before.';
    end if;
    new.created_by := (select auth.uid());
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  if new.id is distinct from old.id or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at then
    raise exception using message = 'immutable_column', detail = 'A promo code''s identity never changes.';
  end if;
  if new.percent is distinct from old.percent and private.promo_code_used(old.id) then
    raise exception using message = 'promo_code_locked', detail = 'A paid booking used this code: make a new code instead.';
  end if;
  if new.code is distinct from old.code
    and exists (select 1 from public.bookings b where b.promo_code_id = old.id) then
    raise exception using message = 'promo_code_locked', detail = 'A booking carries this code: make a new code instead.';
  end if;
  if new.code is distinct from old.code
    and exists (select 1 from public.promo_codes p where p.code = new.code and p.id <> old.id) then
    raise exception using message = 'promo_code_taken', detail = 'That code was used before.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create function private.guard_promo_code_targets()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.caller_kind() = 'user' then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins manage promo codes.';
  end if;
  if tg_op = 'UPDATE' then
    raise exception using message = 'immutable_column', detail = 'A target is removed and added again, never changed.';
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    return new;
  end if;
  return old;
end;
$$;

create trigger promo_codes_guard
  before insert or update or delete on public.promo_codes
  for each row execute function private.guard_promo_codes();
create trigger promo_codes_audit
  after insert or update on public.promo_codes
  for each row execute function private.audit_row_change(
    'promo_code', 'label,code,percent,starts_at,ends_at,max_discount_piasters,first_booking_only,scope,status');
create trigger promo_code_targets_guard
  before insert or update or delete on public.promo_code_targets
  for each row execute function private.guard_promo_code_targets();
create trigger promo_code_targets_audit
  after insert or delete on public.promo_code_targets
  for each row execute function private.audit_row_change('promo_code_target', 'promo_code_id,agency_id,trip_id');
-- A code applied to or removed from a hold (rule 7); actor `system`, the tourist's path.
create trigger bookings_audit_promo
  after update of promo_code_id, discount_piasters on public.bookings
  for each row execute function private.audit_row_change('booking_promo', 'promo_code,promo_percent,discount_piasters');

-- ============================================================================ RLS and grants
alter table public.promo_codes enable row level security;
alter table public.promo_code_targets enable row level security;

revoke all on public.promo_codes, public.promo_code_targets from anon, authenticated, service_role;
grant select, insert on public.promo_codes to authenticated;
grant update (label, code, percent, starts_at, ends_at, max_discount_piasters, first_booking_only, scope, status)
  on public.promo_codes to authenticated;
grant select, insert, delete on public.promo_code_targets to authenticated;
-- The checkout reads the applied code's end date with the secret key.
grant select on public.promo_codes to service_role;

create policy promo_codes_select_admin on public.promo_codes
  for select to authenticated using ((select private.is_admin()));
create policy promo_codes_insert_admin on public.promo_codes
  for insert to authenticated with check ((select private.is_admin()));
create policy promo_codes_update_admin on public.promo_codes
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy promo_code_targets_select_admin on public.promo_code_targets
  for select to authenticated using ((select private.is_admin()));
create policy promo_code_targets_insert_admin on public.promo_code_targets
  for insert to authenticated with check ((select private.is_admin()));
create policy promo_code_targets_delete_admin on public.promo_code_targets
  for delete to authenticated using ((select private.is_admin()));

-- The price before any code: the one place the promo functions read it, so a booking priced another
-- way (the custom trips group price) changes this function and the bookings_total_matches check only.
create function private.booking_subtotal(p_booking public.bookings)
returns integer
language sql
immutable
set search_path = ''
as $$
  select p_booking.adults * p_booking.adult_price_piasters
    + p_booking.children * p_booking.child_price_piasters;
$$;

-- ============================================================================ checkout functions
-- AC-2: apply one code to a live hold that has no open payment. Replaces a code applied before.
-- Lock order booking -> promo code (FOR SHARE, so an admin edit waits); no departure lock.
create function api.checkout_apply_promo(p_booking_id uuid, p_code text)
returns table (promo_code text, promo_percent integer, discount_piasters integer, total_piasters integer, ends_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_code text := private.promo_normal_code(p_code);
  v_booking public.bookings;
  v_promo public.promo_codes;
  v_refusal text;
  v_key text;
  v_subtotal integer;
  v_discount integer;
begin
  select b.* into v_booking from public.bookings b where b.id = p_booking_id for update;
  if v_booking.id is null then
    raise exception using message = 'not_found', detail = 'No such booking.';
  end if;
  if v_booking.status = 'CHECKOUT_HOLD' and v_booking.hold_expires_at <= clock_timestamp() then
    raise exception using message = 'hold_expired', detail = 'The seat reservation has ended.';
  end if;
  if v_booking.status <> 'CHECKOUT_HOLD' then
    raise exception using message = 'invalid_state', detail = 'A code is applied before payment starts.';
  end if;

  if v_code is not null and v_code ~ '^[A-Z0-9](?:[A-Z0-9-]{2,18})[A-Z0-9]$' then
    select pc.* into v_promo from public.promo_codes pc where pc.code = v_code for share;
  end if;
  v_refusal := private.promo_refusal(v_promo, v_booking.trip_id, v_booking.agency_id, clock_timestamp());
  if v_refusal is not null then
    raise exception using message = v_refusal, detail = 'The promo code does not apply to this booking.';
  end if;
  -- Early answers when the email is already saved; Pay checks both again under the customer lock.
  v_key := private.promo_customer_key(v_booking.lead_email);
  if private.promo_used_by(v_promo.id, v_key, p_booking_id) then
    raise exception using message = 'promo_not_eligible', detail = 'This email cannot use the promo code.';
  end if;
  if v_promo.first_booking_only and private.promo_has_paid_booking(v_key, p_booking_id) then
    raise exception using message = 'promo_not_eligible', detail = 'This email cannot use the promo code.';
  end if;

  v_subtotal := private.booking_subtotal(v_booking);
  v_discount := private.promo_discount(v_subtotal, v_promo.percent, v_promo.max_discount_piasters);
  if v_discount < 100 then
    raise exception using message = 'promo_too_small', detail = 'The discount on this booking would be under one pound.';
  end if;

  perform set_config('leal.promo_change', p_booking_id::text, true);
  update public.bookings b
    set promo_code_id = v_promo.id, promo_code = v_promo.code, promo_percent = v_promo.percent,
      discount_piasters = v_discount, total_piasters = v_subtotal - v_discount, promo_customer_key = null
    where b.id = p_booking_id;
  perform set_config('leal.promo_change', '', true);

  return query select v_promo.code, v_promo.percent, v_discount, v_subtotal - v_discount, v_promo.ends_at;
end;
$$;

-- AC-2: take the code off a hold before payment. Returns false when there was none.
create function api.checkout_remove_promo(p_booking_id uuid)
returns boolean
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
  if v_booking.status = 'CHECKOUT_HOLD' and v_booking.hold_expires_at <= clock_timestamp() then
    raise exception using message = 'hold_expired', detail = 'The seat reservation has ended.';
  end if;
  if v_booking.status <> 'CHECKOUT_HOLD' then
    raise exception using message = 'invalid_state', detail = 'A code is removed before payment starts.';
  end if;
  if v_booking.promo_code_id is null then
    return false;
  end if;
  perform set_config('leal.promo_change', p_booking_id::text, true);
  update public.bookings b
    set promo_code_id = null, promo_code = null, promo_percent = null, discount_piasters = 0,
      total_piasters = private.booking_subtotal(b),
      promo_customer_key = null
    where b.id = p_booking_id;
  perform set_config('leal.promo_change', '', true);
  return true;
end;
$$;

-- ============================================================================ admin reads
-- AC-1: per code, paid uses (CONFIRMED and COMPLETED), live holds, and the discount Leal paid on
-- those uses, plus whether any paid booking ever used it (then its percent is locked) and whether any
-- booking carries it (then its code text is locked). Admins only.
create function api.admin_promo_code_usage()
returns table (promo_code_id uuid, used bigint, held bigint, discount_piasters bigint, ever_paid boolean, carried boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return query
  select
    b.promo_code_id,
    count(*) filter (where b.status in ('CONFIRMED', 'COMPLETED')),
    count(*) filter (where b.status in ('CHECKOUT_HOLD', 'PAYMENT_PENDING') and b.hold_expires_at > now()),
    coalesce(sum(b.discount_piasters) filter (where b.status in ('CONFIRMED', 'COMPLETED')), 0)::bigint,
    bool_or(b.confirmed_at is not null),
    true
  from public.bookings b
  where b.promo_code_id is not null
  group by b.promo_code_id;
end;
$$;

-- ============================================================================ booking guard (latest: date_prices) with the promo snapshot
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
    select p.adult, p.child into v_adult, v_child from private.date_prices(v_trip, v_departure) p;
    if v_departure.id is null or v_trip.id is null
      or v_departure.trip_id <> v_trip.id
      or v_trip.agency_id <> new.agency_id
      or new.departs_at is distinct from v_departure.departs_at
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

-- ============================================================================ start payment with the promo checks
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

-- ============================================================================ settlements: Leal pays the discount
create or replace function private.guard_settlements()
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
    -- Spec 0032 (owner 2026-12-30): Leal pays a promo code's discount, so the agency is owed the full
    -- price, before the discount, and commission is taken from that.
    new.gross_piasters := v_booking.total_piasters + v_booking.discount_piasters;
    new.commission_piasters := floor(new.gross_piasters::numeric * v_booking.commission_bps / 10000)::integer;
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

-- ============================================================================ function privileges
-- Supabase grants new functions to PUBLIC, anon, and authenticated by default: revoke everything,
-- then grant exactly what the spec lists (pgTAP 005 keeps the api list).
revoke all on function
  private.booking_subtotal(public.bookings),
  private.promo_normal_code(text),
  private.promo_customer_key(text),
  private.promo_discount(integer, integer, integer),
  private.promo_refusal(public.promo_codes, uuid, uuid, timestamptz),
  private.promo_used_by(uuid, text, uuid),
  private.promo_payment_open(uuid),
  private.promo_has_paid_booking(text, uuid),
  private.promo_code_used(uuid),
  private.guard_promo_codes(),
  private.guard_promo_code_targets(),
  api.checkout_apply_promo(uuid, text),
  api.checkout_remove_promo(uuid),
  api.admin_promo_code_usage()
  from public, anon, authenticated, service_role;

grant execute on function
  api.checkout_apply_promo(uuid, text),
  api.checkout_remove_promo(uuid)
  to service_role;
grant execute on function api.admin_promo_code_usage() to authenticated;
