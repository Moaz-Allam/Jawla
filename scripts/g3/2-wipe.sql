-- Gate G3, step 2 (spec 0017 AC-8; owner decision 2026-12-06): WIPES PRODUCTION'S PRE-LAUNCH TEST
-- DATA. Paste into the Supabase SQL editor of the production project, read it, and run it ONCE, after
-- 1-count.sql shows 0 on both "rights" rows. All or nothing: one transaction; if any statement fails,
-- nothing changes.
--
-- Run it at a quiet minute such as hh:07 or hh:37 (database jobs run at :00, :10, :15, :25, ...).
-- The editor asks you to confirm a destructive query: confirm, with no text highlighted (otherwise
-- only the highlighted part runs). If it shows an error: run `rollback;` on its own, then 1-count.sql
-- to see that nothing changed, and send Claude the error.
--
-- Stays: every admin login (staff row, auth user, authenticator, sessions, identities), the admins'
-- own audit and auth log entries, destinations, the trip form's lists, site settings, exchange rates, database jobs, Vault
-- secrets, and the schema. Goes: every other auth user (agency logins and tourist accounts, with their
-- sessions and identities), agencies and everything under them, trips, departures, bookings,
-- payments, refunds, settlements, notes, cancellation requests, reviews and their replies and
-- requests, saved tourist details (with their
-- accounts), rate limits, and every other audit and auth log entry. One
-- audit entry records the wipe with its counts.
--
-- Files are not removed here: the media files live in Cloudflare R2 (spec 0027) and the verification
-- documents in Supabase Storage, which refuses SQL deletes; see docs/launch-checklist.md for the
-- dashboard steps. The media ledger's records of the trips/ and agencies/ files go here.
--
-- "(...) is not true" below means "not about an admin", also when a field is missing (a plain
-- "not (...)" would keep such a row).

begin;

-- Give up after 5 seconds instead of stalling the site if a table is busy; then just run it again.
set local lock_timeout = '5s';

-- Stop at once if there is no admin to keep (wrong project, or something already went wrong).
create temp table g3_admins on commit drop as
  select user_id, user_id::text as id from public.staff_members where role = 'admin';
do $$
begin
  if (select count(*) from g3_admins) = 0 then
    raise exception 'No admin found: nothing was changed.';
  end if;
end;
$$;

-- A result table left from an earlier run in the same editor session.
drop table if exists pg_temp.g3_counts;
create temp table g3_counts (name text primary key, before bigint, after bigint);

create temp view g3_now as
select 'admins kept' as name, (select count(*) from public.staff_members where role = 'admin') as n
union all select 'admin auth users', (select count(*) from auth.users where id in (select user_id from g3_admins))
union all select 'admin authenticators', (select count(*) from auth.mfa_factors where user_id in (select user_id from g3_admins))
union all select 'auth users (not admins)', (select count(*) from auth.users where id not in (select user_id from g3_admins))
union all select 'staff rows (not admins)', (select count(*) from public.staff_members where role <> 'admin')
union all select 'agencies', (select count(*) from public.agencies)
union all select 'trips', (select count(*) from public.trips)
union all select 'trip_drafts', (select count(*) from public.trip_drafts)
union all select 'trip_option_requests', (select count(*) from public.trip_option_requests)
union all select 'departures', (select count(*) from public.departures)
union all select 'bookings', (select count(*) from public.bookings)
union all select 'cancellation_requests', (select count(*) from public.cancellation_requests)
union all select 'custom_requests', (select count(*) from public.custom_requests)
union all select 'custom_offers', (select count(*) from public.custom_offers)
union all select 'custom_offer_media', (select count(*) from public.custom_offer_media)
union all select 'custom_media_trash', (select count(*) from private.custom_media_trash)
union all select 'custom_request_destinations', (select count(*) from public.custom_request_destinations)
union all select 'custom_request_agencies', (select count(*) from public.custom_request_agencies)
union all select 'agency_destinations', (select count(*) from public.agency_destinations)
union all select 'reviews', (select count(*) from public.reviews)
union all select 'review_replies', (select count(*) from public.review_replies)
union all select 'review_requests', (select count(*) from public.review_requests)
union all select 'booking_link_uses', (select count(*) from public.booking_link_uses)
union all select 'tourist_details', (select count(*) from public.tourist_details)
union all select 'payments', (select count(*) from public.payments)
union all select 'refunds', (select count(*) from public.refunds)
union all select 'settlements', (select count(*) from public.settlements)
union all select 'audit_log entries not kept', (select count(*) from public.audit_log a
  where ((a.entity_type = 'staff' and a.entity_id in (select id from g3_admins))
         or a.entity_type in ('destination', 'site_settings', 'trip_option')
         or a.action = 'system.prelaunch_wipe') is not true)
union all select 'auth log entries not about admins', (select count(*) from auth.audit_log_entries e
  where (e.payload ->> 'actor_id' in (select id from g3_admins)
         or e.payload -> 'traits' ->> 'user_id' in (select id from g3_admins)) is not true)
union all select 'pending auth flows not about admins', (select count(*) from auth.flow_state f
  where (f.user_id in (select user_id from g3_admins)) is not true)
union all select 'media ledger: trips/ and agencies/ files', (select count(*) from private.media_objects
  where name like 'trips/%' or name like 'agencies/%');

insert into g3_counts (name, before) select name, n from g3_now;

-- 1. Listings, bookings, money, and limits. TRUNCATE runs no row triggers, so the guards that make
--    these records permanent in normal use do not apply; every table that references one of these is
--    in the same list.
truncate table
  public.payment_events,
  public.refunds,
  public.settlements,
  public.cancellation_requests,
  public.review_replies,
  public.reviews,
  public.review_requests,
  public.booking_link_uses,
  public.booking_notes,
  public.booking_travelers,
  public.custom_offer_media,
  public.custom_offers,
  public.custom_request_agencies,
  public.custom_request_destinations,
  public.custom_requests,
  public.agency_destinations,
  public.payments,
  public.bookings,
  public.promo_code_targets,
  public.departures,
  public.trip_media,
  public.trip_drafts,
  public.trip_option_requests,
  public.trips,
  public.agency_media,
  public.agency_contacts,
  public.agency_payout_details,
  public.agency_verification_items,
  public.agency_verifications,
  public.rate_limits;

-- 2. Every auth user but the admins. Sessions, refresh tokens, identities, authenticators, and agency
--    staff rows go with them (foreign keys). The staff guards and audit trigger are off for this one
--    statement only, so removing agency logins writes no new audit entries.
alter table public.staff_members disable trigger user;
delete from auth.users where id not in (select user_id from g3_admins);
alter table public.staff_members enable trigger user;
delete from auth.flow_state f where (f.user_id in (select user_id from g3_admins)) is not true;

-- 3. Agencies (nothing references them any more). Their guard and audit triggers are off for this
--    statement only.
alter table public.agencies disable trigger user;
delete from public.agencies;
alter table public.agencies enable trigger user;

-- 3b. The media ledger (spec 0027): the records of the trip and agency files in Cloudflare R2. The
--     files themselves are deleted in the Cloudflare dashboard (docs/launch-checklist.md). Destination
--     and site images stay.
delete from private.media_objects where name like 'trips/%' or name like 'agencies/%';
delete from private.custom_media_trash;

-- 4. Logs. Supabase Auth's log keeps only rows about the admins. Our audit log keeps entries about the
--    admins' own logins, destinations, the trip form's lists, site settings, and any earlier wipe; its append only guard is
--    off for this statement only. Then one entry records the wipe.
delete from auth.audit_log_entries e
where (
  e.payload ->> 'actor_id' in (select id from g3_admins)
  or e.payload -> 'traits' ->> 'user_id' in (select id from g3_admins)
) is not true;

alter table public.audit_log disable trigger audit_log_immutable;
delete from public.audit_log a
where (
  (a.entity_type = 'staff' and a.entity_id in (select id from g3_admins))
  or a.entity_type in ('destination', 'site_settings', 'trip_option')
  or a.action = 'system.prelaunch_wipe'
) is not true;
alter table public.audit_log enable trigger audit_log_immutable;

update g3_counts c set after = v.n from g3_now v where v.name = c.name;

insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
select null, 'system', 'system.prelaunch_wipe', 'system', 'g3',
  jsonb_object_agg(name, before),
  jsonb_object_agg(name, after)
    || jsonb_build_object('run_by', session_user, 'decision', 'owner 2026-12-06, spec 0017 AC-8')
from g3_counts;

-- Before committing: every trigger switched off above is on again, every admin and authenticator is
-- still there, and everything else is gone.
do $$
begin
  if exists (
    select 1 from pg_trigger t
    where t.tgrelid in ('public.staff_members'::regclass, 'public.agencies'::regclass, 'public.audit_log'::regclass)
      and not t.tgisinternal and t.tgenabled = 'D'
  ) then
    raise exception 'A trigger is still off: nothing was changed.';
  end if;
  if exists (
    select 1 from g3_counts
    where name in ('admins kept', 'admin auth users', 'admin authenticators') and after is distinct from before
  ) then
    raise exception 'An admin login or authenticator would be lost: nothing was changed.';
  end if;
  if exists (
    select 1 from g3_counts
    where name not in ('admins kept', 'admin auth users', 'admin authenticators') and after <> 0
  ) then
    raise exception 'Something that should be wiped is still there: nothing was changed.';
  end if;
end;
$$;

drop view g3_now;

commit;

select name, before, after from g3_counts order by name;
