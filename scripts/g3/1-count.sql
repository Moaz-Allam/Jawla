-- Gate G3, steps 1 and 5 (spec 0017 AC-8): READ ONLY. Paste into the Supabase SQL editor of the
-- production project and run. It changes nothing. Run it before the wipe (to see what will go and to
-- check the wipe has the rights it needs) and after the wipe and the storage cleanup.
--
-- rights = must read 0 before you run 2-wipe.sql (otherwise the wipe would stop with an error)
-- admin  = each admin login the wipe keeps: check every one is yours
-- kept   = stays through the wipe
-- wiped  = removed by 2-wipe.sql: every row reads 0 afterwards
-- files  = removed by 2-wipe.sql (media ledger) and by hand in the dashboards (Cloudflare R2 for
--          media, Supabase Storage for verification), see docs/launch-checklist.md: 0 afterwards
--
-- Each "is not true" below counts a row as "not about an admin" even when a field is missing.

with admins as (
  select user_id from public.staff_members where role = 'admin'
),
admin_ids as (
  select user_id::text as id from admins
)
select kind, name, rows from (
  select 'rights' as kind, 'public tables you do not own (TRUNCATE and ALTER need it)' as name,
    (select count(*) from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and not pg_has_role(c.relowner, 'USAGE')) as rows
  union all select 'rights', 'auth tables you cannot delete from',
    (select count(*) from (values ('auth.users'), ('auth.flow_state'), ('auth.audit_log_entries')) t(name)
     where not has_table_privilege(t.name, 'DELETE'))
  union all select 'admin', 'admin: ' || s.email,
    1 from public.staff_members s where s.role = 'admin' and s.disabled_at is null
  union all select 'admin', 'admin: ' || s.email || ' (disabled)',
    1 from public.staff_members s where s.role = 'admin' and s.disabled_at is not null
  union all select 'kept', 'admins (staff_members)', (select count(*) from admins)
  union all select 'kept', 'admin auth users', (select count(*) from auth.users where id in (select user_id from admins))
  union all select 'kept', 'admin authenticators (auth.mfa_factors)',
    (select count(*) from auth.mfa_factors f where f.user_id in (select user_id from admins))
  union all select 'kept', 'destinations', (select count(*) from public.destinations)
  union all select 'kept', 'site_settings', (select count(*) from public.site_settings)
  union all select 'kept', 'fx_rates', (select count(*) from public.fx_rates)
  union all select 'kept', 'database jobs (cron.job)', (select count(*) from cron.job)
  union all select 'kept', 'vault secrets', (select count(*) from vault.secrets)
  union all select 'kept', 'media/destinations and media/site files (R2, media ledger)',
    (select count(*) from private.media_objects
     where name like 'destinations/%' or name like 'site/%')
  union all select 'wiped', 'other auth users (agency logins, tourists)',
    (select count(*) from auth.users u where u.id not in (select user_id from admins))
  union all select 'wiped', 'their sessions',
    (select count(*) from auth.sessions s where s.user_id not in (select user_id from admins))
  union all select 'wiped', 'their identities',
    (select count(*) from auth.identities i where i.user_id not in (select user_id from admins))
  union all select 'wiped', 'their authenticators',
    (select count(*) from auth.mfa_factors f where f.user_id not in (select user_id from admins))
  union all select 'wiped', 'their one time tokens',
    (select count(*) from auth.one_time_tokens o where o.user_id not in (select user_id from admins))
  union all select 'wiped', 'their refresh tokens',
    (select count(*) from auth.refresh_tokens r where (r.user_id in (select id from admin_ids)) is not true)
  union all select 'wiped', 'pending auth flows not about admins',
    (select count(*) from auth.flow_state f where (f.user_id in (select user_id from admins)) is not true)
  union all select 'wiped', 'agency staff rows', (select count(*) from public.staff_members where role <> 'admin')
  union all select 'wiped', 'agencies', (select count(*) from public.agencies)
  union all select 'wiped', 'agency_contacts', (select count(*) from public.agency_contacts)
  union all select 'wiped', 'agency_payout_details', (select count(*) from public.agency_payout_details)
  union all select 'wiped', 'agency_media', (select count(*) from public.agency_media)
  union all select 'wiped', 'agency_verifications', (select count(*) from public.agency_verifications)
  union all select 'wiped', 'agency_verification_items', (select count(*) from public.agency_verification_items)
  union all select 'wiped', 'trips', (select count(*) from public.trips)
  union all select 'wiped', 'trip_media', (select count(*) from public.trip_media)
  union all select 'wiped', 'trip_drafts (spec 0031)', (select count(*) from public.trip_drafts)
  union all select 'wiped', 'trip_option_requests', (select count(*) from public.trip_option_requests)
  union all select 'wiped', 'departures', (select count(*) from public.departures)
  union all select 'wiped', 'bookings', (select count(*) from public.bookings)
  union all select 'wiped', 'booking_travelers', (select count(*) from public.booking_travelers)
  union all select 'wiped', 'booking_notes', (select count(*) from public.booking_notes)
  union all select 'wiped', 'cancellation_requests', (select count(*) from public.cancellation_requests)
  union all select 'wiped', 'custom_requests (spec 0033)', (select count(*) from public.custom_requests)
  union all select 'wiped', 'custom_offers', (select count(*) from public.custom_offers)
  union all select 'wiped', 'custom_offer_media', (select count(*) from public.custom_offer_media)
  union all select 'wiped', 'custom_media_trash', (select count(*) from private.custom_media_trash)
  union all select 'wiped', 'custom_request_destinations', (select count(*) from public.custom_request_destinations)
  union all select 'wiped', 'custom_request_agencies', (select count(*) from public.custom_request_agencies)
  union all select 'wiped', 'agency_destinations', (select count(*) from public.agency_destinations)
  union all select 'wiped', 'reviews (spec 0022)', (select count(*) from public.reviews)
  union all select 'wiped', 'review_replies', (select count(*) from public.review_replies)
  union all select 'wiped', 'review_requests', (select count(*) from public.review_requests)
  union all select 'wiped', 'booking_link_uses', (select count(*) from public.booking_link_uses)
  union all select 'wiped', 'tourist_details (go with the tourist accounts)',
    (select count(*) from public.tourist_details)
  union all select 'wiped', 'payments', (select count(*) from public.payments)
  union all select 'wiped', 'payment_events', (select count(*) from public.payment_events)
  union all select 'wiped', 'refunds', (select count(*) from public.refunds)
  union all select 'wiped', 'settlements', (select count(*) from public.settlements)
  union all select 'wiped', 'rate_limits', (select count(*) from public.rate_limits)
  union all select 'wiped', 'audit_log entries not about kept things',
    (select count(*) from public.audit_log a
     where (
       (a.entity_type = 'staff' and a.entity_id in (select id from admin_ids))
       or a.entity_type in ('destination', 'site_settings', 'trip_option')
       or a.action = 'system.prelaunch_wipe') is not true)
  union all select 'wiped', 'auth log entries not about admins',
    (select count(*) from auth.audit_log_entries e
     where (
       e.payload ->> 'actor_id' in (select id from admin_ids)
       or e.payload -> 'traits' ->> 'user_id' in (select id from admin_ids)) is not true)
  union all select 'files', 'media/trips/... (R2, media ledger)',
    (select count(*) from private.media_objects where name like 'trips/%')
  union all select 'files', 'media/agencies/... (R2, media ledger)',
    (select count(*) from private.media_objects where name like 'agencies/%')
  union all select 'files', 'old copies in the Supabase media bucket (empty it after the move, spec 0027)',
    (select count(*) from storage.objects where bucket_id = 'media')
  union all select 'files', 'verification (whole bucket)',
    (select count(*) from storage.objects where bucket_id = 'verification')
) counts
order by case kind when 'rights' then 1 when 'admin' then 2 when 'kept' then 3 when 'wiped' then 4 else 5 end, name;
