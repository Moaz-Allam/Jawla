-- Spec 0009 (position 11), AC-2, AC-5 to AC-8, AC-10 to AC-12, AC-15, rules 1, 3, 5, 6, 7: settlements
-- (created on every confirm, amounts from the booking snapshot, held by any refund of the confirming
-- payment, moved by the job and by admins), the operations job (eligibility and COMPLETED), notes,
-- the booking search and its expiry rule, payment counts, the admin cancel with every refund branch,
-- the guards' admin branches, the backfill, and who may read or call what. Races live in 101.
begin;
create extension if not exists pgtap with schema extensions;
select plan(112);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000011a1', 'admin.ops@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000011b1', 'agency.ops@test.local', 'authenticated', 'authenticated');

insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000111', 'ops-agency', 'Ops Agency'),
  ('a0000000-0000-4000-8000-000000000112', 'ops-agency-two', 'Ops Agency Two');

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000011a1', 'admin', null, 'admin.ops@test.local', 'Admin Ops', false),
  ('00000000-0000-4000-8000-0000000011b1', 'agency', 'a0000000-0000-4000-8000-000000000111', 'agency.ops@test.local', 'Agency Ops', false);

insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area, extra_costs)
select t.id, t.agency, d.id, t.slug, t.title, 'Summary', 'Description', 150000, 8, 'Dahab center', '[]'
from public.destinations d,
  (values ('c0000000-0000-4000-8000-000000000111'::uuid, 'a0000000-0000-4000-8000-000000000111'::uuid, 'ops-trip', 'Ops trip'),
          ('c0000000-0000-4000-8000-000000000112'::uuid, 'a0000000-0000-4000-8000-000000000112'::uuid, 'ops-trip-two', 'Ops trip two')) t(id, agency, slug, title)
where d.slug = 'dahab';

insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  values
    ('media', 'trips/c0000000-0000-4000-8000-000000000111/e0000000-0000-4000-8000-000000000111.jpg', '{"mimetype": "image/jpeg", "size": 2000}'),
    ('media', 'trips/c0000000-0000-4000-8000-000000000112/e0000000-0000-4000-8000-000000000112.jpg', '{"mimetype": "image/jpeg", "size": 2000}')
) as f(bucket_id, name, metadata);
insert into public.trip_media (trip_id, kind, storage_path, width, height) values
  ('c0000000-0000-4000-8000-000000000111', 'photo', 'trips/c0000000-0000-4000-8000-000000000111/e0000000-0000-4000-8000-000000000111.jpg', 1600, 1200),
  ('c0000000-0000-4000-8000-000000000112', 'photo', 'trips/c0000000-0000-4000-8000-000000000112/e0000000-0000-4000-8000-000000000112.jpg', 1600, 1200);
update public.trips set status = 'published'
  where id in ('c0000000-0000-4000-8000-000000000111', 'c0000000-0000-4000-8000-000000000112');

insert into public.departures (id, trip_id, departs_at, allocated_seats) values
  ('f0000000-0000-4000-8000-000000000111', 'c0000000-0000-4000-8000-000000000111', now() + interval '10 days', 40),
  ('f0000000-0000-4000-8000-000000000112', 'c0000000-0000-4000-8000-000000000112', now() + interval '10 days', 10);

create temporary table ids (name text primary key, id uuid);
create temporary table cancel_result (outcome text, refund_id uuid, refund_percent integer, already_refunded boolean, refunded_after_payout boolean);
grant all on ids, cancel_result to authenticated;

-- A confirmed booking: hold, details, payment, paid in full. Each from its own address.
create function pg_temp.confirmed(p_dep uuid, p_adults integer, p_client text, p_commission integer)
returns uuid language plpgsql as $$
declare
  v_booking uuid;
  v_payment uuid;
begin
  select h.booking_id into v_booking
  from api.checkout_create_hold(p_dep, p_adults, 0, encode(sha256(convert_to(p_client, 'UTF8')), 'hex'), 'en', 10, 24, 10, 2, p_commission, 24, null) h;
  perform api.checkout_save_details(v_booking, 'lead.' || p_client || '@example.com', '+20100123' || lpad(p_client, 4, '0'), 'EG',
    (select jsonb_agg(jsonb_build_object('full_name', 'Traveler ' || p_client || ' ' || n, 'type', 'adult'))
     from generate_series(1, p_adults) n));
  select s.payment_id into v_payment from api.checkout_start_payment(v_booking, 'fake', 3, 10, 3) s;
  perform api.checkout_payment_session(v_payment, 's-' || p_client, 'https://pay.example/s-' || p_client);
  perform api.apply_payment_result('fake', 's-' || p_client, null, true, null,
    (select b.total_piasters from public.bookings b where b.id = v_booking), 'EGP', 'pi_s-' || p_client,
    'ev-' || p_client, 'checkout.session.completed', false);
  return v_booking;
end;
$$;

-- Time passing, written directly (replica mode skips the guards and the audit trigger).
create function pg_temp.move_departure(p_booking uuid, p_departs timestamptz)
returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  update public.bookings set departs_at = p_departs where id = p_booking;
  set local session_replication_role = origin;
end;
$$;
create function pg_temp.backdate_eligibility(p_booking uuid)
returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  update public.settlements set eligible_at = now() - interval '1 hour' where booking_id = p_booking;
  set local session_replication_role = origin;
end;
$$;

-- The DETAIL of the error a statement raises, or null when it succeeds.
create function pg_temp.error_detail_json(q text) returns text language plpgsql as $$
declare
  d text;
begin
  execute q;
  return null;
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return d;
end;
$$;

-- Spec 0011: an admin session passed the authenticator (aal2) and still exists in auth.sessions.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000011a1', '00000000-0000-4000-8000-0000000011a1', now(), now(), 'aal2');

create function pg_temp.as_admin() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000011a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000011a1"}', true);
$$;

insert into ids select 'b1', pg_temp.confirmed('f0000000-0000-4000-8000-000000000111', 2, '101', 1000);
insert into ids select 'b2', pg_temp.confirmed('f0000000-0000-4000-8000-000000000111', 1, '102', 0);
insert into ids select 'b3', pg_temp.confirmed('f0000000-0000-4000-8000-000000000111', 1, '103', 0);
insert into ids select 'b4', pg_temp.confirmed('f0000000-0000-4000-8000-000000000111', 1, '104', 0);
insert into ids select 'b5', pg_temp.confirmed('f0000000-0000-4000-8000-000000000111', 1, '105', 0);
insert into ids select 'b6', pg_temp.confirmed('f0000000-0000-4000-8000-000000000111', 1, '106', 0);
insert into ids select 'b7', pg_temp.confirmed('f0000000-0000-4000-8000-000000000111', 1, '107', 0);
insert into ids select 'b8', pg_temp.confirmed('f0000000-0000-4000-8000-000000000111', 1, '108', 0);
insert into ids select 'b10', pg_temp.confirmed('f0000000-0000-4000-8000-000000000111', 1, '110', 0);
insert into ids select 'b11', pg_temp.confirmed('f0000000-0000-4000-8000-000000000112', 1, '111', 0);

-- b9: a duplicate payment. The first payment fails, a second starts, then the first is paid late
-- (confirms) and the second is paid too (refunded as a duplicate).
insert into ids select 'b9', h.booking_id
from api.checkout_create_hold('f0000000-0000-4000-8000-000000000111', 1, 0, encode(sha256(convert_to('109', 'UTF8')), 'hex'), 'en', 10, 24, 10, 2, 0, 24, null) h;
select api.checkout_save_details((select id from ids where name = 'b9'), 'lead.109@example.com', '+201001230109', 'EG',
  '[{"full_name": "Traveler 109 1", "type": "adult"}]');
insert into ids select 'b9p1', s.payment_id from api.checkout_start_payment((select id from ids where name = 'b9'), 'fake', 3, 10, 3) s;
select api.checkout_payment_session((select id from ids where name = 'b9p1'), 's-109a', 'https://pay.example/s-109a');
select api.apply_payment_result('fake', 's-109a', null, false, 'expired', null, null, null, 'ev-109a', 'checkout.session.expired', false);
insert into ids select 'b9p2', s.payment_id from api.checkout_start_payment((select id from ids where name = 'b9'), 'fake', 3, 10, 3) s;
select api.checkout_payment_session((select id from ids where name = 'b9p2'), 's-109b', 'https://pay.example/s-109b');
select api.apply_payment_result('fake', 's-109a', null, true, null, 150000, 'EGP', 'pi_s-109a', 'ev-109c', 'checkout.session.completed', false);
select api.apply_payment_result('fake', 's-109b', null, true, null, 150000, 'EGP', 'pi_s-109b', 'ev-109d', 'checkout.session.completed', false);

-- An open hold (h1) and an expired one (h2) for the search.
insert into ids select 'h1', h.booking_id
from api.checkout_create_hold('f0000000-0000-4000-8000-000000000111', 1, 0, encode(sha256(convert_to('121', 'UTF8')), 'hex'), 'en', 10, 24, 10, 2, 0, 24, null) h;
insert into ids select 'h2', h.booking_id
from api.checkout_create_hold('f0000000-0000-4000-8000-000000000111', 1, 0, encode(sha256(convert_to('122', 'UTF8')), 'hex'), 'en', 10, 24, 10, 2, 0, 24, null) h;
insert into ids select 'h3', h.booking_id
from api.checkout_create_hold('f0000000-0000-4000-8000-000000000111', 1, 0, encode(sha256(convert_to('123', 'UTF8')), 'hex'), 'en', 10, 24, 10, 2, 0, 24, null) h;
select api.checkout_save_details((select id from ids where name = 'h3'), 'lead.123@example.com', '+201001230123', 'EG',
  '[{"full_name": "Traveler 123 1", "type": "adult"}]');
insert into ids select 'h3p', s.payment_id from api.checkout_start_payment((select id from ids where name = 'h3'), 'fake', 3, 10, 3) s;
select api.checkout_payment_session((select id from ids where name = 'h3p'), 's-123', 'https://pay.example/s-123');
set local session_replication_role = replica;
update public.bookings set hold_expires_at = now() - interval '1 minute'
  where id in ((select id from ids where name = 'h2'), (select id from ids where name = 'h3'));
set local session_replication_role = origin;

-- ---------------------------------------------------------------- privileges (AC-15, rule 3)
select is_empty(
  $$ select t, p from unnest(array['public.settlements', 'public.booking_notes']) t,
       unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege('anon', t, p) or has_table_privilege('service_role', t, p)
        or (p in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
            and (has_any_column_privilege('anon', t, p) or has_any_column_privilege('service_role', t, p))) $$,
  'anon and the secret key hold no right on settlements or notes'
);
select is(
  array(
    select c.column_name::text from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'settlements'
      and has_column_privilege('authenticated', 'public.settlements', c.column_name, 'UPDATE')
    order by 1
  ),
  array['hold_reason', 'paid_on', 'payout_reference', 'status'],
  'admins update only the settlement workflow columns, never booking_refunded_at, times, or amounts'
);
select ok(
  not has_table_privilege('authenticated', 'public.settlements', 'INSERT')
  and not has_table_privilege('authenticated', 'public.settlements', 'DELETE')
  and not has_table_privilege('authenticated', 'public.booking_notes', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.booking_notes', 'DELETE'),
  'settlements are created by the database; notes are never edited or deleted'
);
select ok(
  not has_table_privilege('authenticated', 'public.bookings', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.payments', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.refunds', 'INSERT'),
  'admins still hold no write grant on bookings, payments, or refunds (the cancel is the only door)'
);
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.oid in ('public.admin_search_bookings(text, text, uuid, uuid, date, date, text, integer, integer)'::regprocedure,
                     'public.admin_payment_counts()'::regprocedure,
                     'public.admin_list_settlements(text, uuid, date, date, integer, integer)'::regprocedure,
                     'public.update_settlements(uuid[], text, text, date, text)'::regprocedure)
       and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute')) $$,
  'the new public functions are not executable by PUBLIC or anon'
);
select ok(
  not has_function_privilege('authenticated', 'private.operations_tick()', 'execute')
  and not has_function_privilege('service_role', 'private.operations_tick()', 'execute')
  and not has_function_privilege('authenticated', 'private.backfill_settlements()', 'execute'),
  'the job and the backfill are not callable through the API'
);
select ok(
  (select count(*) from cron.job where jobname = 'operations-tick' and schedule = '*/15 * * * *') = 1,
  'the operations job runs every 15 minutes'
);

-- ---------------------------------------------------------------- settlements on confirm (AC-5)
select is(
  (select count(*)::int from public.settlements s join ids on ids.id = s.booking_id and ids.name like 'b%' and ids.name not like 'b9p%'),
  11,
  'every confirmed booking has exactly one settlement'
);
select results_eq(
  $$ select s.gross_piasters, s.commission_piasters, s.amount_piasters, s.status, s.eligible_at = b.departs_at - interval '24 hours', s.agency_id
     from public.settlements s join public.bookings b on b.id = s.booking_id
     where s.booking_id = (select id from ids where name = 'b1') $$,
  $$ values (300000, 30000, 270000, 'NOT_ELIGIBLE', true, 'a0000000-0000-4000-8000-000000000111'::uuid) $$,
  'gross is the total, commission floor(total x bps / 10000) from the snapshot, eligible 24 hours before departure'
);
select is(
  (select s.gross_piasters from public.settlements s where s.booking_id = (select id from ids where name = 'b1')),
  (select p.paid_amount_piasters from public.payments p where p.booking_id = (select id from ids where name = 'b1') and p.status = 'PAID'),
  'gross equals the confirming payment''s paid amount'
);
select is(
  (select count(*)::int from public.audit_log where entity_type = 'settlement' and action = 'settlement.created'
     and new_value ->> 'booking_id' = (select id::text from ids where name = 'b1')),
  1,
  'creating a settlement is audited'
);

-- A duplicate payment's refund leaves the settlement alone (AC-7).
select results_eq(
  $$ select s.status, s.booking_refunded_at from public.settlements s where s.booking_id = (select id from ids where name = 'b9') $$,
  $$ values ('NOT_ELIGIBLE', null::timestamptz) $$,
  'a duplicate payment refund does not hold the settlement'
);
select is(
  (select r.reason from public.refunds r where r.payment_id = (select id from ids where name = 'b9p2')),
  'duplicate_payment',
  'the duplicate payment was refunded as one'
);

-- ---------------------------------------------------------------- the job (AC-6)
select pg_temp.backdate_eligibility((select id from ids where name = 'b7'));
select pg_temp.backdate_eligibility((select id from ids where name = 'b8'));
select pg_temp.move_departure((select id from ids where name = 'b10'), now() - interval '25 hours');
select results_eq(
  $$ select * from private.operations_tick() $$,
  $$ values (2, 1) $$,
  'the job makes due settlements eligible and completes bookings 24 hours after departure'
);
select is(
  (select status from public.settlements where booking_id = (select id from ids where name = 'b7')),
  'ELIGIBLE',
  'a settlement becomes eligible once eligible_at has passed'
);
select results_eq(
  $$ select actor_role, actor_user_id from public.audit_log
     where action = 'settlement.eligible' and entity_type = 'settlement'
       and entity_id = (select id::text from public.settlements where booking_id = (select id from ids where name = 'b7')) $$,
  $$ values ('system', null::uuid) $$,
  'the eligibility move is audited as system'
);
select results_eq(
  $$ select b.status, (select a.actor_role from public.audit_log a where a.entity_type = 'booking'
       and a.entity_id = b.id::text and a.action = 'booking.completed')
     from public.bookings b where b.id = (select id from ids where name = 'b10') $$,
  $$ values ('COMPLETED', 'system') $$,
  'a booking completes 24 hours after departure, audited as system'
);
select results_eq(
  $$ select * from private.operations_tick() $$,
  $$ values (0, 0) $$,
  'a second run moves nothing'
);
select throws_ok(
  $$ update public.bookings set status = 'COMPLETED' where id = (select id from ids where name = 'b1') $$,
  'P0001', 'invalid_transition',
  'a booking never completes before departure + 24 hours'
);
select throws_ok(
  $$ update public.settlements set status = 'ELIGIBLE' where booking_id = (select id from ids where name = 'b1') $$,
  'P0001', 'invalid_transition',
  'not even the system makes a settlement eligible early'
);

-- ---------------------------------------------------------------- admin session
select pg_temp.as_admin();
set local role authenticated;

-- The expiry rule (AC-2), read from the search itself: a hold past its time with an open payment is not
-- expired (exactly holdEndedWithoutPayment; the same cases as operations.test.ts).
select results_eq(
  $$ select ids.name, s.expired from ids join public.admin_search_bookings(p_limit => 100) s on s.id = ids.id
     where ids.name in ('b1', 'h1', 'h3') order by ids.name $$,
  $$ values ('b1', false), ('h1', false), ('h3', false) $$,
  'a hold past its time with an open payment is not expired; listed by default'
);

-- The search (AC-1).
select is(
  (select array_agg(s.reference) from public.admin_search_bookings(
     p_reference => lower(substr((select reference from public.bookings where id = (select id from ids where name = 'b1')), 4))) s),
  array[(select reference from public.bookings where id = (select id from ids where name = 'b1'))],
  'a reference matches in any case, with or without BK-'
);
select is(
  (select array_agg(s.id) from public.admin_search_bookings(p_customer => 'Lead.102@Example.com') s),
  array[(select id from ids where name = 'b2')],
  'a value with @ matches the lead email exactly, lowercased'
);
select is(
  (select array_agg(s.id) from public.admin_search_bookings(p_customer => '010 0123-0103') s),
  array[(select id from ids where name = 'b3')],
  'phone digits match the end of the lead phone (010... finds +2010...)'
);
select is(
  (select array_agg(s.id) from public.admin_search_bookings(p_customer => 'traveler 104') s),
  array[(select id from ids where name = 'b4')],
  'other text matches the lead traveler''s name, any case'
);
select is_empty(
  $$ select 1 from public.admin_search_bookings(p_customer => 'Traveler 1_4') $$,
  'an underscore in a name search is a literal, not a wildcard'
);
select ok(
  not exists (select 1 from public.admin_search_bookings(p_limit => 100) s where s.id = (select id from ids where name = 'h2'))
  and exists (select 1 from public.admin_search_bookings(p_limit => 100) s where s.id = (select id from ids where name = 'h1')),
  'with no status picked, expired holds are left out and open ones listed'
);
select is(
  (select array_agg(s.id) from public.admin_search_bookings(p_status => 'EXPIRED', p_agency_id => 'a0000000-0000-4000-8000-000000000111') s),
  array[(select id from ids where name = 'h2')],
  '"Expired" lists only expired holds'
);
select is_empty(
  $$ select 1 from public.admin_search_bookings(p_status => 'CHECKOUT_HOLD') s where s.id = (select id from ids where name = 'h2') $$,
  'a hold status lists only holds that are not expired'
);
select is(
  (select array_agg(s.id) from public.admin_search_bookings(p_agency_id => 'a0000000-0000-4000-8000-000000000112') s),
  array[(select id from ids where name = 'b11')],
  'the agency filter'
);
select is(
  (select count(*)::int from public.admin_search_bookings(
     p_from => ((now() + interval '10 days') at time zone 'Africa/Cairo')::date,
     p_to => ((now() + interval '10 days') at time zone 'Africa/Cairo')::date,
     p_trip_id => 'c0000000-0000-4000-8000-000000000112') s),
  1,
  'the departure date range compares Cairo calendar dates'
);
select is(
  (select count(*)::int from public.admin_search_bookings(p_from => '2027-03-26', p_to => '2027-03-26') s),
  0,
  'a spring clock change date is a plain date, never an error'
);
select is(
  (select max(s.total_count)::int from public.admin_search_bookings(p_agency_id => 'a0000000-0000-4000-8000-000000000111', p_limit => 2) s),
  (select count(*)::int from public.admin_search_bookings(p_agency_id => 'a0000000-0000-4000-8000-000000000111', p_limit => 100) s),
  'total_count counts every match, not just the page'
);
select results_eq(
  $$ select s.latest_payment_status from public.admin_search_bookings(p_reference => (select reference from public.bookings where id = (select id from ids where name = 'b1'))) s $$,
  $$ values ('PAID') $$,
  'each row carries its latest payment''s status'
);

-- Payment counts (AC-4).
select ok(
  (select c.all_count = c.pending + c.paid + c.failed + c.refund_pending + c.refunded and c.paid >= 11 and c.failed = 0
   from public.admin_payment_counts() c),
  'payment counts add up, per status'
);

-- Settlements list (AC-9): totals over the filtered rows, in SQL.
select results_eq(
  $$ select max(s.total_count)::int, max(s.total_amount_piasters)::bigint
     from public.admin_list_settlements(p_status => 'NOT_ELIGIBLE', p_agency_id => 'a0000000-0000-4000-8000-000000000111', p_limit => 1) s $$,
  $$ select count(*)::int, sum(amount_piasters)::bigint from public.settlements
     where status = 'NOT_ELIGIBLE' and agency_id = 'a0000000-0000-4000-8000-000000000111' $$,
  'the settlements list carries the filtered count and total, not just the page''s'
);
select is(
  (select array_agg(s.reference) from public.admin_list_settlements(p_agency_id => 'a0000000-0000-4000-8000-000000000112') s),
  array[(select reference from public.bookings where id = (select id from ids where name = 'b11'))],
  'the settlements list filters by agency'
);

-- Notes (AC-10).
insert into public.booking_notes (booking_id, body, created_by)
  values ((select id from ids where name = 'b1'), 'Called the agency <b>twice</b>.', '00000000-0000-4000-8000-0000000011b1');
select results_eq(
  $$ select body, created_by from public.booking_notes where booking_id = (select id from ids where name = 'b1') $$,
  $$ values ('Called the agency <b>twice</b>.', '00000000-0000-4000-8000-0000000011a1'::uuid) $$,
  'a note keeps its text and records the real author, whatever the insert says'
);
select throws_ok(
  $$ update public.booking_notes set body = 'changed' $$,
  '42501', null,
  'notes are never edited'
);
select throws_ok(
  $$ delete from public.booking_notes $$,
  '42501', null,
  'notes are never deleted'
);
select throws_ok(
  $$ insert into public.booking_notes (booking_id, body) values ((select id from ids where name = 'b1'), repeat('n', 1001)) $$,
  '23514', null,
  'a note has at most 1000 characters'
);

-- Settlement moves by an admin (AC-8).
select throws_ok(
  $$ update public.settlements set status = 'SETTLED', payout_reference = 'TX-1', paid_on = current_date
     where booking_id = (select id from ids where name = 'b1') $$,
  'P0001', 'invalid_transition',
  'nothing is settled before it is eligible'
);
select throws_ok(
  $$ update public.settlements set booking_refunded_at = now() where booking_id = (select id from ids where name = 'b1') $$,
  '42501', null,
  'an admin cannot mark a settlement refunded'
);
select throws_ok(
  $$ insert into public.settlements (booking_id) values ((select id from ids where name = 'h1')) $$,
  '42501', null,
  'an admin cannot create a settlement'
);
select throws_ok(
  $$ select public.update_settlements(array[(select id from public.settlements where booking_id = (select id from ids where name = 'b7'))], 'pay') $$,
  'P0001', 'invalid_action',
  'an unknown action is refused'
);
select throws_ok(
  $$ select public.update_settlements(array[(select id from public.settlements where booking_id = (select id from ids where name = 'b7')),
       (select id from public.settlements where booking_id = (select id from ids where name = 'b11'))], 'hold', p_reason => 'check') $$,
  'P0001', 'mixed_agencies',
  'a batch covers one agency only'
);
select throws_ok(
  $$ select public.update_settlements(array[(select id from public.settlements where booking_id = (select id from ids where name = 'b7')),
       (select id from public.settlements where booking_id = (select id from ids where name = 'b7'))], 'process') $$,
  'P0001', 'not_found',
  'a repeated id refuses the batch'
);
select throws_ok(
  $$ select public.update_settlements(array['00000000-0000-4000-8000-000000000999'::uuid], 'process') $$,
  'P0001', 'not_found',
  'an unknown id refuses the batch'
);
select throws_ok(
  $$ select public.update_settlements(array(select gen_random_uuid() from generate_series(1, 101)), 'process') $$,
  'P0001', 'too_many',
  'at most 100 settlements at a time'
);
select throws_ok(
  $$ select public.update_settlements(array[(select id from public.settlements where booking_id = (select id from ids where name = 'b7')),
       (select id from public.settlements where booking_id = (select id from ids where name = 'b1'))], 'process') $$,
  'P0001', 'invalid_transition',
  'the whole batch fails when one row cannot move'
);
select is(
  (select status from public.settlements where booking_id = (select id from ids where name = 'b7')),
  'ELIGIBLE',
  'and nothing changed'
);
select results_eq(
  $$ select status from public.update_settlements(array[(select id from public.settlements where booking_id = (select id from ids where name = 'b7'))], 'process') $$,
  $$ values ('PROCESSING') $$,
  'Eligible -> Processing'
);
select throws_ok(
  $$ select public.update_settlements(array[(select id from public.settlements where booking_id = (select id from ids where name = 'b7'))], 'settle', p_reference => '  ', p_paid_on => current_date) $$,
  'P0001', 'invalid_reference',
  'settling needs a payout reference'
);
select throws_ok(
  $$ select public.update_settlements(array[(select id from public.settlements where booking_id = (select id from ids where name = 'b7'))], 'settle', p_reference => 'TX-7', p_paid_on => current_date + 3) $$,
  'P0001', 'invalid_paid_on',
  'the paid on date is never in the future'
);
select results_eq(
  $$ select status from public.update_settlements(array[(select id from public.settlements where booking_id = (select id from ids where name = 'b7'))],
       'settle', p_reference => ' TX-7 ', p_paid_on => (now() at time zone 'Africa/Cairo')::date) $$,
  $$ values ('SETTLED') $$,
  'Processing -> Settled with a reference and date'
);
select results_eq(
  $$ select payout_reference, settled_at is not null, processing_at is not null from public.settlements where booking_id = (select id from ids where name = 'b7') $$,
  $$ values ('TX-7', true, true) $$,
  'the payout reference is stored trimmed with its times'
);
select throws_ok(
  $$ select public.update_settlements(array[(select id from public.settlements where booking_id = (select id from ids where name = 'b7'))], 'hold', p_reason => 'late') $$,
  'P0001', 'invalid_transition',
  'Settled is final'
);
select results_eq(
  $$ select action, new_value ->> 'payout_reference' from public.audit_log
     where entity_type = 'settlement' and actor_user_id = '00000000-0000-4000-8000-0000000011a1'
       and entity_id = (select id::text from public.settlements where booking_id = (select id from ids where name = 'b7'))
     order by id $$,
  $$ values ('settlement.processing', null), ('settlement.settled', 'TX-7') $$,
  'each admin move is audited with its columns, naming the admin'
);
select public.update_settlements(array[(select id from public.settlements where booking_id = (select id from ids where name = 'b1'))], 'hold', p_reason => 'Waiting for documents');
select results_eq(
  $$ select s.status, s.hold_reason from public.settlements s where s.booking_id = (select id from ids where name = 'b1') $$,
  $$ values ('HELD', 'Waiting for documents') $$,
  'Not eligible -> Held with a reason'
);
select public.update_settlements(array[(select id from public.settlements where booking_id = (select id from ids where name = 'b1'))], 'release');
select results_eq(
  $$ select s.status, s.hold_reason from public.settlements s where s.booking_id = (select id from ids where name = 'b1') $$,
  $$ values ('NOT_ELIGIBLE', null) $$,
  'a release follows the clock and clears the reason'
);

-- ---------------------------------------------------------------- admin cancel (AC-11, AC-12)
select throws_ok(
  $$ select api.admin_cancel_booking((select id from ids where name = 'b2'), 'tourist', 'Asked to cancel', false, 100) $$,
  'P0001', 'invalid_initiator',
  'the initiator is customer, agency, or admin'
);
select throws_ok(
  $$ select api.admin_cancel_booking((select id from ids where name = 'b2'), 'customer', '   ', false, 100) $$,
  'P0001', 'invalid_reason',
  'a cancel needs a reason'
);
select throws_ok(
  $$ select api.admin_cancel_booking((select id from ids where name = 'b2'), 'agency', 'Duplicate_Payment', false, 100) $$,
  'P0001', 'invalid_reason',
  'a system code is never accepted as an admin''s reason'
);
select throws_ok(
  $$ select api.admin_cancel_booking((select id from ids where name = 'b10'), 'customer', 'Too late', false, 0) $$,
  'P0001', 'booking_not_cancellable',
  'a completed booking cannot be cancelled'
);
select throws_ok(
  $$ select api.admin_cancel_booking((select id from ids where name = 'b2'), 'customer', 'Asked to cancel', false, 0) $$,
  'P0001', 'outcome_changed',
  'the outcome is recomputed: a different expected percent is refused'
);

-- b2: customer, more than 24 hours ahead: full refund.
insert into cancel_result select * from api.admin_cancel_booking((select id from ids where name = 'b2'), 'customer', 'Asked to cancel', false, 100);
select results_eq(
  $$ select outcome, refund_id is not null, refund_percent, already_refunded, refunded_after_payout from cancel_result $$,
  $$ values ('cancelled', true, 100, false, false) $$,
  'a customer cancel more than 24 hours ahead refunds in full'
);
select results_eq(
  $$ select b.status, b.cancelled_by, b.cancellation_reason, b.confirmed_at is not null, b.cancelled_at is not null
     from public.bookings b where b.id = (select id from ids where name = 'b2') $$,
  $$ values ('CUSTOMER_CANCELLED', 'customer', 'Asked to cancel', true, true) $$,
  'the booking is cancelled by the customer, keeping confirmed_at'
);
select results_eq(
  $$ select p.status, r.status, r.reason, r.amount_piasters, r.created_by
     from public.payments p join public.refunds r on r.payment_id = p.id
     where p.booking_id = (select id from ids where name = 'b2') $$,
  $$ values ('REFUND_PENDING', 'REFUND_PENDING', 'booking_cancelled', 150000, '00000000-0000-4000-8000-0000000011a1'::uuid) $$,
  'one refund of the whole captured amount, by the admin'
);
select results_eq(
  $$ select status, hold_reason, booking_refunded_at is not null from public.settlements where booking_id = (select id from ids where name = 'b2') $$,
  $$ values ('HELD', 'Booking refunded', true) $$,
  'the settlement is held as "Booking refunded"'
);
select results_eq(
  $$ select actor_role, actor_user_id from public.audit_log
     where entity_type = 'booking' and action = 'booking.customer_cancelled' and entity_id = (select id::text from ids where name = 'b2') $$,
  $$ values ('admin', '00000000-0000-4000-8000-0000000011a1'::uuid) $$,
  'the audit names the admin'
);
select throws_ok(
  $$ select public.update_settlements(array[(select id from public.settlements where booking_id = (select id from ids where name = 'b2'))], 'release') $$,
  'P0001', 'settlement_refunded',
  'a refunded settlement is never released'
);
select is(
  pg_temp.error_detail_json($$ select public.update_settlements(array[(select id from public.settlements where booking_id = (select id from ids where name = 'b2'))], 'release') $$),
  json_build_object('reference', (select reference from public.bookings where id = (select id from ids where name = 'b2')))::text,
  'a refusal names the booking by reference'
);

-- The server then completes that refund as for any other (rule 8: REFUNDED only from a verified result).
reset role;
select set_config('request.jwt.claims', '', true);
select api.refund_requested((select refund_id from cancel_result), 're_admin_102');
select is(
  (select r.outcome from api.apply_refund_result('fake', 're_admin_102', null, true, 'ev-r102', 'charge.refunded', false) r),
  'refunded',
  'the server records the provider''s answer and the verified refund on an admin cancel refund'
);
select results_eq(
  $$ select r.status, p.status from public.refunds r join public.payments p on p.id = r.payment_id
     where r.booking_id = (select id from ids where name = 'b2') $$,
  $$ values ('REFUNDED', 'REFUNDED') $$,
  'refund and payment end REFUNDED'
);
select throws_ok(
  $$ insert into public.refunds (payment_id, booking_id, amount_piasters, currency, status, reason)
     select p.id, p.booking_id, p.paid_amount_piasters, p.paid_currency, 'REFUND_PENDING', 'booking_cancelled'
     from public.payments p where p.booking_id = (select id from ids where name = 'b1') $$,
  'P0001', 'invalid_transition',
  'only an admin cancel creates a booking_cancelled refund'
);
select pg_temp.as_admin();
set local role authenticated;

-- The settlement guard refuses on its own, without update_settlements (admins can write the table).
select throws_ok(
  $$ update public.settlements set status = 'NOT_ELIGIBLE' where booking_id = (select id from ids where name = 'b2') $$,
  'P0001', 'settlement_refunded',
  'the guard itself never releases a refunded settlement'
);
select throws_ok(
  $$ update public.settlements set status = 'SETTLED', payout_reference = 'TX-H', paid_on = current_date
     where booking_id = (select id from ids where name = 'b2') $$,
  'P0001', 'invalid_transition',
  'the guard itself never settles a held settlement'
);
update public.settlements set status = 'HELD', hold_reason = 'Direct hold' where booking_id = (select id from ids where name = 'b1');
select throws_ok(
  $$ update public.settlements set status = 'ELIGIBLE' where booking_id = (select id from ids where name = 'b1') $$,
  'P0001', 'invalid_transition',
  'the guard itself releases only to the state the clock gives'
);
update public.settlements set status = 'NOT_ELIGIBLE' where booking_id = (select id from ids where name = 'b1');
select results_eq(
  $$ select status, hold_reason, processing_at, settled_at from public.settlements where booking_id = (select id from ids where name = 'b1') $$,
  $$ values ('NOT_ELIGIBLE', null::text, null::timestamptz, null::timestamptz) $$,
  'a direct release clears the hold and leaves no payout times'
);

-- b3: customer, within 24 hours: no refund; the settlement is unchanged.
reset role;
select pg_temp.move_departure((select id from ids where name = 'b3'), now() + interval '12 hours');
select pg_temp.move_departure((select id from ids where name = 'b4'), now() + interval '12 hours');
select pg_temp.move_departure((select id from ids where name = 'b5'), now() + interval '12 hours');
select pg_temp.as_admin();
set local role authenticated;
delete from cancel_result;
insert into cancel_result select * from api.admin_cancel_booking((select id from ids where name = 'b3'), 'customer', 'Changed plans', false, 0);
select results_eq(
  $$ select refund_id, refund_percent from cancel_result $$,
  $$ values (null::uuid, 0) $$,
  'a customer cancel within 24 hours refunds nothing'
);
select results_eq(
  $$ select (select p.status from public.payments p where p.booking_id = s.booking_id), s.status, s.booking_refunded_at
     from public.settlements s where s.booking_id = (select id from ids where name = 'b3') $$,
  $$ values ('PAID', 'NOT_ELIGIBLE', null::timestamptz) $$,
  'the payment stays paid and the agency is still owed'
);

-- b4: late, with "refund in full anyway".
delete from cancel_result;
insert into cancel_result select * from api.admin_cancel_booking((select id from ids where name = 'b4'), 'customer', 'Goodwill', true, 100);
select is((select refund_percent from cancel_result), 100, 'a late customer cancel can be refunded in full anyway');

-- b5: the agency cancels inside 24 hours: full refund all the same.
delete from cancel_result;
insert into cancel_result select * from api.admin_cancel_booking((select id from ids where name = 'b5'), 'agency', 'Boat broke down', false, 100);
select results_eq(
  $$ select b.status, b.cancelled_by, c.refund_percent from public.bookings b, cancel_result c where b.id = (select id from ids where name = 'b5') $$,
  $$ values ('AGENCY_CANCELLED', 'agency', 100) $$,
  'an agency cancel refunds in full, inside 24 hours too (brief test 9)'
);
select results_eq(
  $$ select p.status, r.status, r.reason, r.amount_piasters, s.status, s.hold_reason
     from public.payments p join public.refunds r on r.payment_id = p.id
     join public.settlements s on s.booking_id = p.booking_id
     where p.booking_id = (select id from ids where name = 'b5') $$,
  $$ values ('REFUND_PENDING', 'REFUND_PENDING', 'booking_cancelled', 150000, 'HELD', 'Booking refunded') $$,
  'the agency cancel inside 24 hours requests one full refund and holds the settlement'
);

-- Seats return at once (rule 1).
reset role;
select is(
  (select c.confirmed from private.departure_seat_counts('f0000000-0000-4000-8000-000000000111') c),
  (select sum(b.seats)::int from public.bookings b where b.departure_id = 'f0000000-0000-4000-8000-000000000111' and b.status in ('CONFIRMED', 'COMPLETED')),
  'cancelled bookings stop counting against the departure'
);

-- b6: a refund made in the XPay dashboard holds the settlement; the cancel then makes no second refund.
select set_config('request.jwt.claims', '', true);
select api.apply_refund_result('fake', 're_dash_106', 'pi_s-106', false, 'ev-r106', 'charge.refunded', false);
select results_eq(
  $$ select b.status, s.status, s.hold_reason from public.bookings b join public.settlements s on s.booking_id = b.id
     where b.id = (select id from ids where name = 'b6') $$,
  $$ values ('CONFIRMED', 'HELD', 'Booking refunded') $$,
  'a dashboard refund holds the settlement while the booking stays confirmed'
);
select pg_temp.as_admin();
set local role authenticated;
delete from cancel_result;
insert into cancel_result select * from api.admin_cancel_booking((select id from ids where name = 'b6'), 'admin', 'Refunded in XPay', false, 100);
select results_eq(
  $$ select refund_id, already_refunded from cancel_result $$,
  $$ values (null::uuid, true) $$,
  'a payment already refunded outside the app gets no second refund'
);
select is(
  (select count(*)::int from public.refunds r where r.booking_id = (select id from ids where name = 'b6')),
  1,
  'still one refund for that payment'
);

-- b8: refunded after payout: the settlement stays settled and is flagged.
select public.update_settlements(array[(select id from public.settlements where booking_id = (select id from ids where name = 'b8'))],
  'settle', p_reference => 'TX-8', p_paid_on => (now() at time zone 'Africa/Cairo')::date);
delete from cancel_result;
insert into cancel_result select * from api.admin_cancel_booking((select id from ids where name = 'b8'), 'agency', 'Agency closed', false, 100);
select results_eq(
  $$ select c.refunded_after_payout, s.status, s.booking_refunded_at is not null
     from cancel_result c, public.settlements s where s.booking_id = (select id from ids where name = 'b8') $$,
  $$ values (true, 'SETTLED', true) $$,
  'a refund after payout keeps the settlement settled and flags it'
);

-- b9: the duplicate payment booking cancels against its confirming (first) payment.
delete from cancel_result;
insert into cancel_result select * from api.admin_cancel_booking((select id from ids where name = 'b9'), 'agency', 'Duplicate check', false, 100);
select results_eq(
  $$ select r.payment_id, r.reason from public.refunds r join cancel_result c on c.refund_id = r.id $$,
  $$ values ((select id from ids where name = 'b9p1'), 'booking_cancelled') $$,
  'the refund goes to the confirming payment, never the duplicate'
);
select is(
  (select status from public.settlements where booking_id = (select id from ids where name = 'b9')),
  'HELD',
  'and its settlement is held'
);

-- The guards' admin branches are reachable only through the cancel.
select throws_ok(
  $$ update public.bookings set status = 'ADMIN_CANCELLED' where id = (select id from ids where name = 'b1') $$,
  '42501', null,
  'an admin cannot cancel by writing the booking'
);
select throws_ok(
  $$ update public.payments set status = 'REFUND_PENDING' where booking_id = (select id from ids where name = 'b1') $$,
  '42501', null,
  'an admin cannot refund by writing the payment'
);
select throws_ok(
  $$ insert into public.refunds (payment_id, booking_id, amount_piasters, currency, status, reason, created_by)
     select p.id, p.booking_id, p.paid_amount_piasters, p.paid_currency, 'REFUND_PENDING', 'booking_cancelled', '00000000-0000-4000-8000-0000000011a1'
     from public.payments p where p.booking_id = (select id from ids where name = 'b1') $$,
  '42501', null,
  'an admin cannot write a refund directly'
);

-- ---------------------------------------------------------------- agency login and anon (AC-15)
reset role;
create temporary table b5_ref as select reference from public.bookings where id = (select id from ids where name = 'b5');
grant select on b5_ref to authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000011b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
select is((select count(*)::int from public.settlements), 0, 'an agency login reads no settlement');
select is((select count(*)::int from public.booking_notes), 0, 'an agency login reads no note');
select is((select count(*)::int from public.admin_search_bookings() s), 0, 'an agency login finds nothing in the admin search');
select is((select count(*)::int from public.admin_list_settlements() s), 0, 'an agency login lists no settlement');
select is((select c.all_count::int from public.admin_payment_counts() c), 0, 'an agency login counts no payment');
select throws_ok(
  $$ select public.update_settlements(array[(select id from ids where name = 'b1')], 'hold', p_reason => 'x') $$,
  'P0001', 'not_found',
  'an agency login cannot move a settlement'
);
select throws_ok(
  $$ select api.admin_cancel_booking((select id from ids where name = 'b1'), 'agency', 'We cancel', false, 100) $$,
  '42501', 'forbidden',
  'an agency login cannot cancel'
);
select throws_ok(
  $$ insert into public.booking_notes (booking_id, body) values ((select id from ids where name = 'b1'), 'hi') $$,
  '42501', null,
  'an agency login cannot add a note'
);
select is(
  (select array_agg(b.status order by b.reference) from api.agency_bookings('past', null, null, (select reference from b5_ref), 25, 0) b),
  array['AGENCY_CANCELLED'],
  'the agency portal still shows a cancelled booking with its status'
);

reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok(
  $$ select api.admin_cancel_booking('00000000-0000-4000-8000-000000000999', 'agency', 'x', false, 100) $$,
  '42501', null,
  'anon cannot call the cancel'
);
select throws_ok(
  $$ select public.admin_search_bookings() $$,
  '42501', null,
  'anon cannot call the search'
);
select throws_ok(
  $$ select public.admin_list_settlements() $$,
  '42501', null,
  'anon cannot list settlements'
);
select throws_ok(
  $$ select public.admin_payment_counts() $$,
  '42501', null,
  'anon cannot count payments'
);
select throws_ok(
  $$ select public.update_settlements(array['00000000-0000-4000-8000-000000000999'::uuid], 'process') $$,
  '42501', null,
  'anon cannot move settlements'
);

-- ---------------------------------------------------------------- email mark and backfill
reset role;
select set_config('request.jwt.claims', '', true);
select api.checkout_mark_email_sent((select id from ids where name = 'b2'), 'cancellation');
select isnt(
  (select cancellation_email_sent_at from public.bookings where id = (select id from ids where name = 'b2')),
  null,
  'the cancellation email is marked once sent'
);

set local session_replication_role = replica;
delete from public.settlements where booking_id in ((select id from ids where name = 'b1'), (select id from ids where name = 'b2'));
set local session_replication_role = origin;
select is(private.backfill_settlements(), 2, 'the backfill recreates missing settlements only');
select results_eq(
  $$ select ids.name, s.status, s.hold_reason from public.settlements s join ids on ids.id = s.booking_id
     where ids.name in ('b1', 'b2') order by ids.name $$,
  $$ values ('b1', 'NOT_ELIGIBLE', null), ('b2', 'HELD', 'Booking refunded') $$,
  'with the same rules: a booking already refunded starts held'
);
select is(private.backfill_settlements(), 0, 'running it again adds nothing');

select * from finish();
rollback;
