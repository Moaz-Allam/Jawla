-- Spec 0019: the owner's customer feedback round (2026-12-10).
--   1. AC-9: what a signed in tourist's checkout fills in next time. `public.tourist_details`, one row
--      per tourist, deleted with the account; reached only through `api.my_details()` and
--      `api.save_my_details()`, for a caller `private.tourist_email()` accepts (the My bookings test).
--   2. AC-12: tourist cancellation requests. `public.cancellation_requests`; writers
--      `api.request_cancellation_by_token()` (service role, after the server checked the link or
--      checkout token), `api.request_cancellation_by_account()` (service role, for a signed in
--      tourist whose proved email is the booking's, checked again here), and
--      `api.admin_decline_cancellation_request()` (admins). Both request writers are service role
--      only so every request goes through the server action that alerts the team (security review
--      2026-12-10). A trigger closes an open request when its booking is cancelled any way or
--      completed. Confirming is the existing `api.admin_cancel_booking` with the customer as
--      initiator (spec 0009), so refunds follow brief section 19 unchanged.
--   3. `api.admin_cancel_booking` replaced with one change: a customer cancel that confirms an open
--      request counts from the request's arrival (Terms 16.5), not from the admin's click.
-- Owner decision 2026-12-10: anyone who can open the booking page may ask to cancel (rule 9 becomes
-- "view, and ask to cancel"); nothing changes on the booking until an admin confirms.

-- ============================================================================ saved details (AC-9)
create table public.tourist_details (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- The same rules as checkout (booking_travelers_full_name_format, bookings_lead_*_format).
  full_name text not null constraint tourist_details_full_name_format check (
    char_length(full_name) between 1 and 120
    and full_name !~ '^[[:space:]]|[[:space:]]$'
    and full_name !~ '[[:cntrl:]]'
  ),
  phone text not null constraint tourist_details_phone_format check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  nationality text not null constraint tourist_details_nationality_format check (nationality ~ '^[A-Z]{2}$'),
  updated_at timestamptz not null default now()
);

comment on table public.tourist_details is
  'A signed in tourist''s saved checkout details (spec 0019 AC-9). PII. Read and written only through api.my_details() and api.save_my_details(); deleted with the auth user.';

alter table public.tourist_details enable row level security;
revoke all on public.tourist_details from anon, authenticated, service_role;

create function api.my_details()
returns table (full_name text, phone text, nationality text)
language sql
stable
security definer
set search_path = ''
as $$
  select d.full_name, d.phone, d.nationality
  from public.tourist_details d
  where d.user_id = (select auth.uid())
    and (select private.tourist_email()) is not null
$$;

create function api.save_my_details(p_full_name text, p_phone text, p_nationality text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(p_full_name, E' \t\r\n');
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\s+', '', 'g');
  v_nationality text := upper(btrim(p_nationality));
begin
  if v_uid is null or private.tourist_email() is null then
    raise exception using message = 'not_allowed',
      detail = 'Only a signed in tourist saves their own details.';
  end if;
  if v_name is null or char_length(v_name) not between 1 and 120 or v_name ~ '[[:cntrl:]]' then
    raise exception using message = 'invalid_name';
  end if;
  if v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception using message = 'invalid_phone';
  end if;
  if v_nationality is null or v_nationality !~ '^[A-Z]{2}$' then
    raise exception using message = 'invalid_nationality';
  end if;

  insert into public.tourist_details as d (user_id, full_name, phone, nationality)
  values (v_uid, v_name, v_phone, v_nationality)
  on conflict (user_id) do update
    set full_name = excluded.full_name,
      phone = excluded.phone,
      nationality = excluded.nationality,
      updated_at = now();
end;
$$;

-- ============================================================================ cancellation requests (AC-12)
-- Characters a reason or note may not hold: control characters except the line break, and the bidi
-- overrides and isolates (U+202A to U+202E, U+2066 to U+2069) that could make the admin view read
-- differently from what was sent (security review 2026-12-10). Built with chr() so this file holds
-- no invisible character itself.
create function private.has_hidden_characters(p_text text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_text ~ (
    '[' || chr(1) || '-' || chr(9) || chr(11) || '-' || chr(31) || chr(127) || '-' || chr(159)
    || chr(8234) || '-' || chr(8238) || chr(8294) || '-' || chr(8297) || ']'
  )
$$;

create table public.cancellation_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  -- Plain text (private.has_hidden_characters above).
  reason text not null constraint cancellation_requests_reason_format check (
    char_length(reason) between 1 and 500 and reason = btrim(reason)
    and not private.has_hidden_characters(reason)
  ),
  via text not null constraint cancellation_requests_via check (via in ('link', 'browser', 'account')),
  -- The signed in tourist who asked; empty for a request from the email link or the booking browser.
  requester_user_id uuid references auth.users (id) on delete set null,
  status text not null default 'PENDING'
    constraint cancellation_requests_status check (status in ('PENDING', 'APPROVED', 'DECLINED', 'CLOSED')),
  decline_note text constraint cancellation_requests_decline_note check (
    decline_note is null or (
      char_length(decline_note) between 1 and 500 and decline_note = btrim(decline_note)
      and not private.has_hidden_characters(decline_note)
    )
  ),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users (id) on delete set null,
  constraint cancellation_requests_decided check ((status = 'PENDING') = (decided_at is null)),
  constraint cancellation_requests_note_when_declined check ((status = 'DECLINED') = (decline_note is not null)),
  constraint cancellation_requests_account_user check (via = 'account' or requester_user_id is null)
);

comment on table public.cancellation_requests is
  'A tourist''s request to cancel a confirmed booking (spec 0019 AC-12). The reason is the tourist''s own words. Admins read; written only by the api request and decline functions and the bookings trigger.';

create unique index cancellation_requests_one_pending
  on public.cancellation_requests (booking_id) where status = 'PENDING';
create index cancellation_requests_booking_idx on public.cancellation_requests (booking_id, created_at desc);
create index cancellation_requests_pending_idx
  on public.cancellation_requests (created_at) where status = 'PENDING';

alter table public.cancellation_requests enable row level security;
revoke all on public.cancellation_requests from anon, authenticated, service_role;
-- Admins read through their own session (RLS below); the booking page loader reads with the secret
-- key (status, dates, and the decline note only; never the reason).
grant select on public.cancellation_requests to authenticated, service_role;

create policy cancellation_requests_select_admin on public.cancellation_requests
  for select to authenticated
  using ((select private.is_admin()));

-- Line breaks as a browser sends them (CRLF) become LF and tabs become spaces, then the text is
-- trimmed; what is left must be plain text (the table checks again).
create function private.plain_request_text(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(replace(regexp_replace(p_text, E'\r\n?', E'\n', 'g'), E'\t', ' '), E' \n')
$$;

-- The one writer of a request: the booking locked, then the state, the open request, and the count
-- checked in the same transaction as the insert and its audit entry (rule 7). No reason text in the
-- audit log: it is the tourist's own words, kept on the request only (the admin's cancel no longer
-- copies it either).
create function private.create_cancellation_request(
  p_booking_id uuid,
  p_reason text,
  p_via text,
  p_requester uuid
)
returns table (request_id uuid, booking_id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_reason text := private.plain_request_text(p_reason);
  v_booking public.bookings;
  v_id uuid;
  v_created timestamptz;
begin
  if v_reason is null or char_length(v_reason) not between 1 and 500
    or private.has_hidden_characters(v_reason)
    -- A system code is never a reason (refund reasons use them; spec 0009).
    or lower(v_reason) in ('seats_unavailable', 'departure_unavailable', 'amount_mismatch', 'duplicate_payment', 'booking_cancelled') then
    raise exception using message = 'invalid_reason', detail = 'A reason has 1 to 500 characters of your own words.';
  end if;

  select b.* into v_booking from public.bookings b where b.id = p_booking_id for update;
  if v_booking.id is null then
    raise exception using message = 'not_found', detail = 'No such booking.';
  end if;
  if v_booking.status <> 'CONFIRMED' or v_booking.departs_at <= clock_timestamp() then
    raise exception using message = 'booking_not_cancellable', detail = 'Only a confirmed booking before departure.';
  end if;
  if exists (
    select 1 from public.cancellation_requests r
    where r.booking_id = v_booking.id and r.status = 'PENDING'
  ) then
    raise exception using message = 'request_pending', detail = 'This booking already has an open request.';
  end if;
  if (select count(*) from public.cancellation_requests r where r.booking_id = v_booking.id) >= 3 then
    raise exception using message = 'too_many_requests', detail = 'At most 3 requests per booking.';
  end if;

  insert into public.cancellation_requests (booking_id, reason, via, requester_user_id)
  values (v_booking.id, v_reason, p_via, p_requester)
  returning id, cancellation_requests.created_at into v_id, v_created;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (p_requester, 'tourist', 'booking.cancellation_requested', 'booking', v_booking.id::text, null,
    jsonb_build_object('request_id', v_id, 'via', p_via));

  return query select v_id, v_booking.id, v_created;
end;
$$;

-- AC-12: the email link (`link`: anyone it was forwarded to) or the checkout cookie of the browser
-- that booked (`browser`), kept apart so the admin can tell them apart. The server proved the token
-- (and counted a failed one) before calling; this takes the booking id it loaded. Service role only.
create function api.request_cancellation_by_token(p_booking_id uuid, p_via text, p_reason text)
returns table (request_id uuid, booking_id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_via is null or p_via not in ('link', 'browser') then
    raise exception using message = 'invalid_via', detail = 'The email link or the booking browser.';
  end if;
  return query select * from private.create_cancellation_request(p_booking_id, p_reason, p_via, null);
end;
$$;

-- `private.tourist_email()` for a given user instead of the caller: the same proof (confirmed email,
-- the tourist mark, not banned or deleted, no staff row).
create function private.tourist_email_of(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(u.email)::text
  from auth.users u
  where u.id = p_user_id
    and u.email is not null
    and u.email_confirmed_at is not null
    and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now())
    and u.raw_app_meta_data ->> 'account' = 'tourist'
    and u.raw_app_meta_data ->> 'tourist_email' = lower(u.email)
    and not exists (select 1 from public.staff_members s where s.user_id = u.id)
$$;

-- AC-12: a signed in tourist. The server read the user from the verified session and passed the My
-- bookings access test under it; this checks the same test again for that user (the booking's lead
-- email is their proved email, in a state My bookings shows). Anything else reads as no such
-- booking, so a reference alone reveals nothing. Service role only, so the team is always alerted.
create function api.request_cancellation_by_account(p_user_id uuid, p_reference text, p_reason text)
returns table (request_id uuid, booking_id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_email text := private.tourist_email_of(p_user_id);
  v_booking_id uuid;
begin
  if p_user_id is null or v_email is null then
    raise exception using message = 'not_allowed',
      detail = 'Only a signed in tourist asks from their account.';
  end if;
  select b.id into v_booking_id from public.bookings b
  where b.reference = p_reference
    and b.lead_email = v_email
    and b.status in ('CONFIRMED', 'COMPLETED', 'CUSTOMER_CANCELLED', 'AGENCY_CANCELLED', 'ADMIN_CANCELLED');
  if v_booking_id is null then
    raise exception using message = 'not_found', detail = 'No such booking.';
  end if;
  return query select * from private.create_cancellation_request(v_booking_id, p_reason, 'account', p_user_id);
end;
$$;

-- AC-12: an admin declines an open request with a note shown on the booking page. The booking is
-- locked first, in the same order as the admin's cancel (booking, then request through the closing
-- trigger), so a decline and a cancel run one after the other: whichever comes second sees the first.
create function api.admin_decline_cancellation_request(p_request_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := private.plain_request_text(p_note);
  v_booking_id uuid;
  v_request public.cancellation_requests;
begin
  if not private.is_admin() then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins decline requests.';
  end if;
  if v_note is null or char_length(v_note) not between 1 and 500
    or private.has_hidden_characters(v_note) then
    raise exception using message = 'invalid_reason', detail = 'A note has 1 to 500 characters of plain text.';
  end if;

  select r.booking_id into v_booking_id from public.cancellation_requests r where r.id = p_request_id;
  if v_booking_id is null then
    raise exception using message = 'not_found', detail = 'No such request.';
  end if;
  perform 1 from public.bookings b where b.id = v_booking_id for update;
  select r.* into v_request from public.cancellation_requests r where r.id = p_request_id for update;
  if v_request.status <> 'PENDING' then
    raise exception using message = 'invalid_state', detail = 'The request is no longer open.';
  end if;

  update public.cancellation_requests r
  set status = 'DECLINED', decline_note = v_note, decided_at = now(), decided_by = auth.uid()
  where r.id = v_request.id;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (auth.uid(), 'admin', 'booking.cancellation_declined', 'booking', v_request.booking_id::text,
    jsonb_build_object('request_id', v_request.id, 'status', 'PENDING'),
    jsonb_build_object('request_id', v_request.id, 'status', 'DECLINED'));
end;
$$;

-- AC-12: a booking cancelled any way closes its open request in the same transaction: confirmed for a
-- customer cancel (the admin accepted it), otherwise closed (the agency or Leal cancelled first, or the
-- trip took place and the operations job completed the booking; security review 2026-12-10).
create function private.close_cancellation_requests()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.cancellation_requests r
  set status = case when new.status = 'CUSTOMER_CANCELLED' then 'APPROVED' else 'CLOSED' end,
    decided_at = now(),
    decided_by = auth.uid()
  where r.booking_id = new.id and r.status = 'PENDING';
  return null;
end;
$$;

create trigger bookings_close_cancellation_requests
  after update of status on public.bookings
  for each row
  when (new.status in ('CUSTOMER_CANCELLED', 'AGENCY_CANCELLED', 'ADMIN_CANCELLED', 'COMPLETED')
    and old.status is distinct from new.status)
  execute function private.close_cancellation_requests();

-- ============================================================================ admin cancel: the request's time
-- Terms 16.5: "The cancellation time is the time Leal receives the request through the designated
-- channel, not when support later reviews it." A customer cancel that confirms an open request
-- therefore counts from the request's arrival, not from the admin's click (slice review 2026-12-10).
-- The same function as `admin_operations` (spec 0009 AC-11, AC-12) but for `v_at`; grants are kept.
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

-- ============================================================================ function privileges
revoke all on function
  api.my_details(),
  api.save_my_details(text, text, text),
  private.has_hidden_characters(text),
  private.plain_request_text(text),
  private.create_cancellation_request(uuid, text, text, uuid),
  private.tourist_email_of(uuid),
  api.request_cancellation_by_token(uuid, text, text),
  api.request_cancellation_by_account(uuid, text, text),
  api.admin_decline_cancellation_request(uuid, text),
  private.close_cancellation_requests()
  from public, anon, authenticated, service_role;

grant execute on function
  api.my_details(),
  api.save_my_details(text, text, text),
  api.admin_decline_cancellation_request(uuid, text)
  to authenticated;

grant execute on function
  api.request_cancellation_by_token(uuid, text, text),
  api.request_cancellation_by_account(uuid, text, text)
  to service_role;
