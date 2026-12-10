-- Spec 0019: the owner's customer feedback round (2026-12-10).
--   1. AC-9: what a signed in tourist's checkout fills in next time. `public.tourist_details`, one row
--      per tourist, deleted with the account; reached only through `api.my_details()` and
--      `api.save_my_details()`, for a caller `private.tourist_email()` accepts (the My bookings test).
--   2. AC-12: tourist cancellation requests. `public.cancellation_requests`; writers
--      `api.request_cancellation_by_link()` (service role, after the server checked the link or
--      checkout token), `api.request_my_cancellation()` (a signed in tourist with the booking's email),
--      and `api.admin_decline_cancellation_request()` (admins); a trigger closes an open request when
--      its booking is cancelled any way. Confirming is the existing `api.admin_cancel_booking` with
--      the customer as initiator (spec 0009), so refunds follow brief section 19 unchanged.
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
    raise exception using message = 'not_allowed', errcode = '42501',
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
create table public.cancellation_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  reason text not null constraint cancellation_requests_reason_format check (
    char_length(reason) between 1 and 500 and reason = btrim(reason)
  ),
  via text not null constraint cancellation_requests_via check (via in ('link', 'account')),
  -- The signed in tourist who asked; empty for a request from the email link or the booking browser.
  requester_user_id uuid references auth.users (id) on delete set null,
  status text not null default 'PENDING'
    constraint cancellation_requests_status check (status in ('PENDING', 'APPROVED', 'DECLINED', 'CLOSED')),
  decline_note text constraint cancellation_requests_decline_note check (
    decline_note is null or (char_length(decline_note) between 1 and 500 and decline_note = btrim(decline_note))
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

-- The one writer of a request: the booking locked, then the state, the open request, and the count
-- checked in the same transaction as the insert and its audit entry (rule 7). No reason text in the
-- audit log: it is the tourist's own words, kept on the request only.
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
  v_reason text := btrim(p_reason, E' \t\r\n');
  v_booking public.bookings;
  v_id uuid;
  v_created timestamptz;
begin
  if v_reason is null or char_length(v_reason) not between 1 and 500
    -- The admin's cancel copies this reason; a system code would be read as one (spec 0009).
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

-- AC-12: the email link or the booking browser. The server proved the token (and counted a failed
-- one) before calling; this takes the booking id it loaded. Service role only.
create function api.request_cancellation_by_link(p_booking_id uuid, p_reason text)
returns table (request_id uuid, booking_id uuid, created_at timestamptz)
language sql
security definer
set search_path = ''
as $$
  select * from private.create_cancellation_request(p_booking_id, p_reason, 'link', null)
$$;

-- AC-12: a signed in tourist, decided here under their own session by the My bookings test (the
-- booking's lead email is the caller's proved email, in a state My bookings shows). Anything else
-- reads as no such booking, so a reference alone reveals nothing.
create function api.request_my_cancellation(p_reference text, p_reason text)
returns table (request_id uuid, booking_id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_email text := private.tourist_email();
  v_booking_id uuid;
begin
  if v_uid is null or v_email is null then
    raise exception using message = 'not_allowed', errcode = '42501',
      detail = 'Only a signed in tourist asks from their account.';
  end if;
  select b.id into v_booking_id from public.bookings b
  where b.reference = p_reference
    and b.lead_email = v_email
    and b.status in ('CONFIRMED', 'COMPLETED', 'CUSTOMER_CANCELLED', 'AGENCY_CANCELLED', 'ADMIN_CANCELLED');
  if v_booking_id is null then
    raise exception using message = 'not_found', detail = 'No such booking.';
  end if;
  return query select * from private.create_cancellation_request(v_booking_id, p_reason, 'account', v_uid);
end;
$$;

-- AC-12: an admin declines an open request with a note the tourist sees on the booking page.
create function api.admin_decline_cancellation_request(p_request_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := btrim(p_note, E' \t\r\n');
  v_request public.cancellation_requests;
begin
  if not private.is_admin() then
    raise exception using message = 'forbidden', errcode = '42501', detail = 'Only admins decline requests.';
  end if;
  if v_note is null or char_length(v_note) not between 1 and 500 then
    raise exception using message = 'invalid_reason', detail = 'A note has 1 to 500 characters.';
  end if;

  select r.* into v_request from public.cancellation_requests r where r.id = p_request_id for update;
  if v_request.id is null then
    raise exception using message = 'not_found', detail = 'No such request.';
  end if;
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
-- customer cancel (the admin accepted it), otherwise closed (the agency or Leal cancelled first).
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
  when (new.status in ('CUSTOMER_CANCELLED', 'AGENCY_CANCELLED', 'ADMIN_CANCELLED')
    and old.status is distinct from new.status)
  execute function private.close_cancellation_requests();

-- ============================================================================ function privileges
revoke all on function
  api.my_details(),
  api.save_my_details(text, text, text),
  private.create_cancellation_request(uuid, text, text, uuid),
  api.request_cancellation_by_link(uuid, text),
  api.request_my_cancellation(text, text),
  api.admin_decline_cancellation_request(uuid, text),
  private.close_cancellation_requests()
  from public, anon, authenticated, service_role;

grant execute on function
  api.my_details(),
  api.save_my_details(text, text, text),
  api.request_my_cancellation(text, text),
  api.admin_decline_cancellation_request(uuid, text)
  to authenticated;

grant execute on function api.request_cancellation_by_link(uuid, text) to service_role;
