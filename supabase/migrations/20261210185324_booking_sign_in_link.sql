-- Spec 0020: the confirmation email's "Sign in and save my details" link (owner 2026-12-10).
-- The link carries an HMAC of the booking id, the booking's lead email, and an expiry, made and
-- checked by the server only (APP_HMAC_SECRET never reaches the database). The database records
-- that a link was used, so each works once (AC-3): `public.booking_link_uses`, written only by
-- `api.use_booking_sign_in_link()`, service role only, which the server calls after checking the
-- HMAC. It accepts only a confirmed booking and an expiry ahead of now and at most a day away (plus
-- five minutes for clocks that differ between the app and the database). A row holds no personal
-- data, goes with its booking, and is dropped a day after its expiry.

create table public.booking_link_uses (
  booking_id uuid not null references public.bookings (id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz not null default now(),
  primary key (booking_id, expires_at)
);

comment on table public.booking_link_uses is
  'Confirmation email sign in links already used (spec 0020 AC-3): one row per booking and link expiry. Written only by api.use_booking_sign_in_link(); no personal data.';

create index booking_link_uses_expires_at_idx on public.booking_link_uses (expires_at);

alter table public.booking_link_uses enable row level security;
revoke all on public.booking_link_uses from anon, authenticated, service_role;

-- True exactly once per booking and link expiry: the first call records the use, every later call
-- (or one for an unconfirmed booking, or an expiry that passed or lies more than a day ahead) is
-- false. Concurrent first calls are settled by the primary key, so only one of them is true.
create function api.use_booking_sign_in_link(p_booking_id uuid, p_expires_at timestamptz)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_booking_id is null or p_expires_at is null
    or p_expires_at <= now() or p_expires_at > now() + interval '1 day 5 minutes' then
    return false;
  end if;
  if not exists (
    select 1 from public.bookings b where b.id = p_booking_id and b.confirmed_at is not null
  ) then
    return false;
  end if;

  delete from public.booking_link_uses u where u.expires_at < now() - interval '1 day';

  insert into public.booking_link_uses (booking_id, expires_at)
  values (p_booking_id, p_expires_at)
  on conflict (booking_id, expires_at) do nothing;
  return found;
end;
$$;

revoke all on function api.use_booking_sign_in_link(uuid, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function api.use_booking_sign_in_link(uuid, timestamptz) to service_role;
