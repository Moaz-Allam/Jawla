-- Admin dashboard, phase 4 (owner 2026-12-22): two read only counts for the Analytics page that the
-- app can't work out from the admin's own reads. Reviews are readable only through `api` functions,
-- and repeat customers need the lead email, which never leaves the database here: both functions
-- return numbers only. Admins only (`private.require_admin()`, aal2); no table, policy, or grant
-- changes besides executing these two.

-- Published reviews by the Cairo month they were written, one row per month and star rating.
create function api.admin_review_stats(
  p_from date,
  p_to date,
  p_agency_id uuid default null,
  p_destination_id uuid default null,
  p_trip_id uuid default null
)
returns table (month date, rating smallint, reviews bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 1200 then
    raise exception 'invalid range' using errcode = '22023';
  end if;
  return query
  select date_trunc('month', r.created_at at time zone 'Africa/Cairo')::date, r.rating, count(*)
  from public.reviews r
  join public.trips t on t.id = r.trip_id
  where r.status = 'PUBLISHED'
    and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
    and (p_agency_id is null or r.agency_id = p_agency_id)
    and (p_destination_id is null or t.destination_id = p_destination_id)
    and (p_trip_id is null or r.trip_id = p_trip_id)
  group by 1, 2
  order by 1, 2;
end;
$$;

-- Customers (one per lead email) with a paid booking confirmed in the range, and how many of them
-- have two or more paid bookings in total up to the range's end. Counts only, never an email.
create function api.admin_repeat_customers(
  p_from date,
  p_to date,
  p_agency_id uuid default null,
  p_destination_id uuid default null,
  p_trip_id uuid default null
)
returns table (customers bigint, repeat_customers bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 1200 then
    raise exception 'invalid range' using errcode = '22023';
  end if;
  return query
  with in_range as (
    select distinct b.lead_email as email
    from public.bookings b
    join public.trips t on t.id = b.trip_id
    where b.status in ('CONFIRMED', 'COMPLETED')
      and b.confirmed_at is not null and b.lead_email is not null
      and (b.confirmed_at at time zone 'Africa/Cairo')::date between p_from and p_to
      and (p_agency_id is null or b.agency_id = p_agency_id)
      and (p_destination_id is null or t.destination_id = p_destination_id)
      and (p_trip_id is null or b.trip_id = p_trip_id)
  ),
  totals as (
    select b.lead_email as email, count(*) as paid
    from public.bookings b
    where b.status in ('CONFIRMED', 'COMPLETED')
      and b.confirmed_at is not null and b.lead_email is not null
      and (b.confirmed_at at time zone 'Africa/Cairo')::date <= p_to
      and b.lead_email in (select email from in_range)
    group by 1
  )
  select count(*), count(*) filter (where paid >= 2) from totals;
end;
$$;

revoke all on function
  api.admin_review_stats(date, date, uuid, uuid, uuid),
  api.admin_repeat_customers(date, date, uuid, uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  api.admin_review_stats(date, date, uuid, uuid, uuid),
  api.admin_repeat_customers(date, date, uuid, uuid, uuid)
  to authenticated;
