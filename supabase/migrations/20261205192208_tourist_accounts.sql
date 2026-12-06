-- Position 14: tourist accounts (spec 0012). Owner addition beyond brief §40 (2026-11-29).
--
-- Tourists are auth.users rows marked `raw_app_meta_data.account = 'tourist'` (only the service role
-- writes app metadata) with `raw_user_meta_data.locale`. No new table. What this adds:
--   private.current_login()            AC-17: staff rights need a password sign in. The row comes back
--                                      only when the caller's signed `amr` claim lists the `password`
--                                      method, so a session made from an emailed code or link
--                                      (`amr` = otp, proved in AC-0) gets no staff row anywhere.
--                                      current_staff(), is_admin(), my_agency_id(), my_user_id(),
--                                      my_login_id() and every policy and `api` function build on it.
--   private.tourist_email()            the caller's lowercased Auth email when it is confirmed, the
--                                      user carries the tourist mark, is not banned or deleted, has
--                                      no staff row, and the email is still the one our server
--                                      proved (`raw_app_meta_data.tourist_email`, written only with
--                                      the secret key at sign up); else null. A tourist cannot move
--                                      their account onto another address (security review H1).
--   api.my_tourist_email()             AC-7: "Signed in as".
--   api.my_bookings()                  AC-7: the My bookings list (list columns only).
--   api.my_booking_access(text)        AC-8: view only access to one booking page.
--   api.is_tourist_email(text)         AC-11: the staff creation message (service role only).
--   staff_members_tourist_guard        AC-11: a tourist marked user never gets a staff row.
--   private.purge_unconfirmed_tourists() + daily job   AC-14.
--   bookings_lead_email_idx            the list's lookup.
--
-- `amr` is not user editable data: Supabase Auth signs it into the access token from the session's
-- recorded sign in methods (kept on refresh, AC-0). Tourists hold an `authenticated` session with no
-- staff row, so every existing staff policy and function already refuses them (pgTAP 120).

-- ============================================================================ staff need a password (AC-17)
create or replace function private.current_login()
returns public.staff_members
language sql
stable
security definer
set search_path = ''
as $$
  select s.*
  from public.staff_members s
  left join public.agencies a on a.id = s.agency_id
  where s.user_id = (select auth.uid())
    and s.disabled_at is null
    and (s.role = 'admin' or a.disabled_at is null)
    and coalesce((select auth.jwt() -> 'amr'), '[]'::jsonb) @> '[{"method": "password"}]'::jsonb
$$;

comment on function private.current_login() is
  'The caller''s active staff row (mark ignored), only for a session signed in with a password (spec 0012 AC-17). current_staff() adds the password mark check.';

-- ============================================================================ tourist identity (AC-7, AC-8)
create function private.tourist_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(u.email)::text
  from auth.users u
  where u.id = (select auth.uid())
    and u.email is not null
    and u.email_confirmed_at is not null
    and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now())
    and u.raw_app_meta_data ->> 'account' = 'tourist'
    and u.raw_app_meta_data ->> 'tourist_email' = lower(u.email)
    and not exists (select 1 from public.staff_members s where s.user_id = u.id)
$$;

create function api.my_tourist_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select private.tourist_email()
$$;

-- Bookings made with the tourist's confirmed email, in the states a tourist may see (holds, pending
-- payments, and expired holds stay out). Live trip title and agency names; the booking's own snapshot
-- for time, travelers, and total (rule 2). The latest refund by time labels the row; a refunded
-- duplicate payment never does, since its booking stays confirmed (as on the booking page).
create function api.my_bookings()
returns table (
  reference text,
  trip_title text,
  agency_name text,
  agency_name_ar text,
  departs_at timestamptz,
  adults integer,
  children integer,
  total_piasters integer,
  status text,
  latest_refund_status text
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.reference, t.title, a.name, a.name_ar, b.departs_at, b.adults::integer, b.children::integer,
    b.total_piasters, b.status,
    (select r.status from public.refunds r
      where r.booking_id = b.id and r.reason is distinct from 'duplicate_payment'
      order by r.created_at desc, r.id desc
      limit 1)
  from public.bookings b
  join public.trips t on t.id = b.trip_id
  join public.agencies a on a.id = b.agency_id
  where b.lead_email = (select private.tourist_email())
    and b.status in ('CONFIRMED', 'COMPLETED', 'CUSTOMER_CANCELLED', 'AGENCY_CANCELLED', 'ADMIN_CANCELLED')
  order by (b.status = 'CONFIRMED' and b.departs_at > now()) desc,
    case when b.status = 'CONFIRMED' and b.departs_at > now() then b.departs_at end asc,
    b.departs_at desc,
    b.reference
  limit 100
$$;

create function api.my_booking_access(p_reference text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.bookings b
    where b.reference = p_reference
      and b.lead_email = (select private.tourist_email())
      and b.status in ('CONFIRMED', 'COMPLETED', 'CUSTOMER_CANCELLED', 'AGENCY_CANCELLED', 'ADMIN_CANCELLED')
  )
$$;

-- AC-11: staff creation (the app and `npm run admin:create`) asks this when Supabase Auth says the
-- email exists, to show "This email already has a tourist account." Auth stores emails lowercased.
create function api.is_tourist_email(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    where u.email = lower(btrim(p_email))
      and u.raw_app_meta_data ->> 'account' = 'tourist'
  )
$$;

-- ============================================================================ staff or tourist, never both (AC-11)
create function private.guard_staff_tourist()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from auth.users u
    where u.id = new.user_id and u.raw_app_meta_data ->> 'account' = 'tourist'
  ) then
    raise exception using message = 'tourist_account', detail = 'This email already has a tourist account.';
  end if;
  return new;
end;
$$;

create trigger staff_members_tourist_guard
  before insert on public.staff_members
  for each row execute function private.guard_staff_tourist();

-- ============================================================================ purge (AC-14)
-- Unconfirmed tourists (asked for a code, never used one) are removed once their creation and their
-- last code (`recovery_sent_at` for our admin generated codes, AC-0; `confirmation_sent_at` too, in
-- case Supabase itself sent one) are both more than 24 hours old, so nobody is removed mid sign in.
-- Confirmed tourists are kept; their bookings are never touched. One audit entry per run (rule 7),
-- with the count only.
create function private.purge_unconfirmed_tourists()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  with removed as (
    delete from auth.users u
    where u.raw_app_meta_data ->> 'account' = 'tourist'
      and u.email_confirmed_at is null
      and u.created_at < now() - interval '24 hours'
      and coalesce(greatest(u.recovery_sent_at, u.confirmation_sent_at), u.created_at) < now() - interval '24 hours'
      and not exists (select 1 from public.staff_members s where s.user_id = u.id)
    returning u.id
  )
  select count(*)::integer into v_count from removed;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (null, 'system', 'tourist.purged_unconfirmed', 'tourist', 'unconfirmed', null,
    jsonb_build_object('count', v_count));
  return v_count;
end;
$$;

-- ============================================================================ index
create index bookings_lead_email_idx on public.bookings (lead_email) where lead_email is not null;

-- ============================================================================ function privileges
revoke all on function
  private.tourist_email(),
  private.guard_staff_tourist(),
  private.purge_unconfirmed_tourists(),
  api.my_tourist_email(),
  api.my_bookings(),
  api.my_booking_access(text),
  api.is_tourist_email(text)
  from public, anon, authenticated, service_role;

grant execute on function
  api.my_tourist_email(),
  api.my_bookings(),
  api.my_booking_access(text)
  to authenticated;

grant execute on function api.is_tourist_email(text) to service_role;

-- ============================================================================ schedule
-- Daily at 00:41 UTC (after the abandoned checkout purge at 00:17).
select cron.schedule('purge-unconfirmed-tourists', '41 0 * * *', 'select private.purge_unconfirmed_tourists()');
