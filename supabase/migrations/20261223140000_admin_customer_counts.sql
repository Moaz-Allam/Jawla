-- Admin dashboard, "Customers" on the Overview (owner 2026-12-23: "How many customers we have ...
-- get this number inside the dashboard"). Accounts live in `auth.users`, which the app never reads,
-- and customers are matched by email, which never leaves the database here: one read only function
-- that returns three numbers. Admins only (`private.require_admin()`, aal2); no table, policy, or
-- other grant changes.
--
--   signed_up             tourist accounts the database counts (spec 0012): the tourist mark, a
--                         confirmed email, not banned or deleted, no staff row. Someone who asked
--                         for a code and never used it is not a customer yet.
--   paid                  people with a paid booking still standing, one per lead email: the same
--                         test as `api.admin_repeat_customers`, over all time.
--   paid_without_account  how many of `paid` booked as a guest, with no account on that email.
create function api.admin_customer_counts()
returns table (signed_up bigint, paid bigint, paid_without_account bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return query
  with accounts as (
    select lower(u.email)::text as email
    from auth.users u
    where u.email is not null
      and u.email_confirmed_at is not null
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
      and u.raw_app_meta_data ->> 'account' = 'tourist'
      and not exists (select 1 from public.staff_members s where s.user_id = u.id)
  ),
  payers as (
    select distinct b.lead_email as email
    from public.bookings b
    where b.status in ('CONFIRMED', 'COMPLETED')
      and b.confirmed_at is not null and b.lead_email is not null
  )
  select
    (select count(*) from accounts),
    (select count(*) from payers),
    (select count(*) from payers p
      where not exists (select 1 from accounts a where a.email = p.email));
end;
$$;

revoke all on function api.admin_customer_counts() from public, anon, authenticated, service_role;
grant execute on function api.admin_customer_counts() to authenticated;
