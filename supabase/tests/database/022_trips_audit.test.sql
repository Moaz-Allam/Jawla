-- Spec 0003 AC-16, rule 7: each audited change writes exactly one entry in the same transaction.
-- Publishing and unpublishing come from the generic lowercased `status` rule; contacts record only
-- that they changed, never their values; moves, captions, and unaudited fields write nothing.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin.a@test.local', 'authenticated', 'authenticated');
insert into public.staff_members (user_id, role, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin', 'admin.a@test.local', 'Admin A', false);
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000001', 'agency-one', 'Agency One');
insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  values
    ('media', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000001.jpg', '{"mimetype": "image/jpeg", "size": 2000}'),
    ('media', 'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000002.jpg', '{"mimetype": "image/jpeg", "size": 2000}'),
    ('media', 'trips/c0000000-0000-4000-8000-000000000002/e0000000-0000-4000-8000-000000000003.jpg', '{"mimetype": "image/jpeg", "size": 2000}'),
    ('media', 'trips/c0000000-0000-4000-8000-000000000002/e0000000-0000-4000-8000-000000000004.jpg', '{"mimetype": "image/jpeg", "size": 2000}')
) as f(bucket_id, name, metadata);

select results_eq(
  $$ select count(*)::int from public.audit_log
     where action = 'destination.created' and actor_role = 'system'
       and new_value ->> 'slug' in ('dahab', 'siwa', 'marsa-alam', 'hurghada', 'luxor', 'aswan') $$,
  'values (6)',
  'the seeded destinations were each audited as created by system'
);

-- ---------------------------------------------------------------- admin changes
-- Spec 0011: an admin session passed the authenticator (aal2) and still exists in auth.sessions.
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', now(), now(), 'aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;

insert into public.trips (id, agency_id, destination_id, slug, title, summary, description, price_per_person_piasters,
  duration_hours, pickup_area)
values ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
  (select id from public.destinations where slug = 'dahab'), 'audit-trip', 'Audit trip', 'Summary', 'Description', 150000, 8, 'Center');
insert into public.trip_media (id, trip_id, kind, storage_path, width, height) values
  ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'photo',
   'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000001.jpg', 1600, 1200),
  ('d0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'photo',
   'trips/c0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000002.jpg', 1600, 1200);
update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000000001';
update public.trips set summary = 'New summary', description = 'New description' where id = 'c0000000-0000-4000-8000-000000000001';
update public.trips set price_per_person_piasters = 175000 where id = 'c0000000-0000-4000-8000-000000000001';
update public.trip_media set caption = 'Reef', position = 5 where id = 'd0000000-0000-4000-8000-000000000001';
delete from public.trip_media where id = 'd0000000-0000-4000-8000-000000000002';
update public.trips set status = 'unpublished' where id = 'c0000000-0000-4000-8000-000000000001';

-- a draft with two media rows, then deleted
insert into public.trips (id, agency_id, destination_id, slug, title)
values ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001',
  (select id from public.destinations where slug = 'siwa'), 'audit-draft', 'Audit draft');
insert into public.trip_media (id, trip_id, kind, storage_path, width, height) values
  ('d0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000002', 'photo',
   'trips/c0000000-0000-4000-8000-000000000002/e0000000-0000-4000-8000-000000000003.jpg', 1600, 1200),
  ('d0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000002', 'photo',
   'trips/c0000000-0000-4000-8000-000000000002/e0000000-0000-4000-8000-000000000004.jpg', 1600, 1200);
delete from public.trips where id = 'c0000000-0000-4000-8000-000000000002';

-- contacts, agency profile, destinations
insert into public.agency_contacts (agency_id, phone, email) values
  ('a0000000-0000-4000-8000-000000000001', '+20 100 000 0001', 'one@agency.test');
update public.agency_contacts set phone = '+20 100 000 0001' where agency_id = 'a0000000-0000-4000-8000-000000000001';
update public.agencies set about = 'Family run.', office_area = 'Dahab', founded_year = 2001
  where id = 'a0000000-0000-4000-8000-000000000001';
insert into public.destinations (id, slug, name) values ('f0000000-0000-4000-8000-000000000001', 'fayoum', 'Fayoum');
update public.destinations set name = 'Faiyum' where id = 'f0000000-0000-4000-8000-000000000001';

reset role;
select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------- what was recorded
select results_eq(
  $$ select action, actor_role from public.audit_log
     where entity_type = 'trip' and entity_id = 'c0000000-0000-4000-8000-000000000001' order by id $$,
  $$ values ('trip.created'::text, 'admin'::text), ('trip.published', 'admin'), ('trip.updated', 'admin'), ('trip.unpublished', 'admin') $$,
  'create, publish, price change, unpublish: one entry each; a summary and description edit writes none'
);
select results_eq(
  $$ select old_value, new_value from public.audit_log
     where entity_type = 'trip' and entity_id = 'c0000000-0000-4000-8000-000000000001' and action = 'trip.published' $$,
  $$ values ('{"status": "draft"}'::jsonb, '{"status": "published"}'::jsonb) $$,
  'the publish entry holds the status change'
);
select results_eq(
  $$ select old_value, new_value from public.audit_log
     where entity_type = 'trip' and entity_id = 'c0000000-0000-4000-8000-000000000001' and action = 'trip.updated' $$,
  $$ values ('{"price_per_person_piasters": 150000}'::jsonb, '{"price_per_person_piasters": 175000}'::jsonb) $$,
  'the update entry holds only the changed audited field'
);
select results_eq(
  $$ select new_value - 'title' - 'destination_id' from public.audit_log
     where entity_type = 'trip' and entity_id = 'c0000000-0000-4000-8000-000000000001' and action = 'trip.created' $$,
  $$ values ('{"kind": "trip", "slug": "audit-trip", "status": "draft", "duration_hours": 8.0, "price_per_person_piasters": 150000, "extra_costs": [], "itinerary": [], "notes": [], "is_featured": false, "hidden_by_admin": false, "unlimited_seats": false}'::jsonb) $$,
  'the create entry holds the audited fields that were set'
);
select results_eq(
  $$ select action, entity_id from public.audit_log
     where entity_type = 'trip_media' and entity_id in ('d0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002')
     order by id $$,
  $$ values ('trip_media.created'::text, 'd0000000-0000-4000-8000-000000000001'::text),
            ('trip_media.created', 'd0000000-0000-4000-8000-000000000002'),
            ('trip_media.deleted', 'd0000000-0000-4000-8000-000000000002') $$,
  'media uploads and deletes write one entry each; a caption edit and a move write none'
);
select results_eq(
  $$ select action, count(*)::int from public.audit_log
     where (entity_type = 'trip' and entity_id = 'c0000000-0000-4000-8000-000000000002')
        or (entity_type = 'trip_media' and entity_id in ('d0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000004'))
     group by action order by action collate "C" $$,
  $$ values ('trip.created'::text, 1), ('trip.deleted', 1), ('trip_media.created', 2), ('trip_media.deleted', 2) $$,
  'deleting a draft writes trip.deleted plus one trip_media.deleted per media row (AC-7)'
);
select results_eq(
  $$ select action, actor_role from public.audit_log
     where entity_type = 'agency_contact' and entity_id = 'a0000000-0000-4000-8000-000000000001' order by id $$,
  $$ values ('agency_contact.created'::text, 'admin'::text) $$,
  'contacts creation is audited once; a save without changes writes nothing'
);
select is_empty(
  $$ select 1 from public.audit_log
     where entity_type = 'agency_contact'
       and (coalesce(old_value, '{}') || coalesce(new_value, '{}')) ?| array['phone', 'whatsapp', 'email', 'contact_person', 'notes'] $$,
  'contact entries never hold contact values (rule 3)'
);
select results_eq(
  $$ select action, new_value from public.audit_log
     where entity_type = 'agency' and entity_id = 'a0000000-0000-4000-8000-000000000001' and action = 'agency.updated' $$,
  $$ values ('agency.updated'::text, '{"about": "Family run.", "office_area": "Dahab", "founded_year": 2001}'::jsonb) $$,
  'agency profile fields are audited as agency.updated'
);
select results_eq(
  $$ select action, old_value, new_value from public.audit_log
     where entity_type = 'destination' and entity_id = 'f0000000-0000-4000-8000-000000000001' order by id $$,
  $$ values ('destination.created'::text, null::jsonb, '{"name": "Fayoum", "slug": "fayoum"}'::jsonb),
            ('destination.renamed', '{"name": "Fayoum"}', '{"name": "Faiyum"}') $$,
  'destinations are audited as created and renamed'
);

-- contacts update after a real change
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000000a1"}', true);
set local role authenticated;
-- updated_at moves only once per transaction (now()), so backdate it first to see the change.
reset role;
alter table public.agency_contacts disable trigger agency_contacts_guard;
alter table public.agency_contacts disable trigger agency_contacts_audit;
update public.agency_contacts set updated_at = '2026-01-01 10:00+00' where agency_id = 'a0000000-0000-4000-8000-000000000001';
alter table public.agency_contacts enable trigger agency_contacts_audit;
alter table public.agency_contacts enable trigger agency_contacts_guard;
set local role authenticated;
update public.agency_contacts set whatsapp = '+20 100 000 0009' where agency_id = 'a0000000-0000-4000-8000-000000000001';
reset role;

select results_eq(
  $$ select action, old_value from public.audit_log
     where entity_type = 'agency_contact' and entity_id = 'a0000000-0000-4000-8000-000000000001' and action = 'agency_contact.updated' $$,
  $$ values ('agency_contact.updated'::text, '{"updated_at": "2026-01-01T10:00:00+00:00"}'::jsonb) $$,
  'a contacts change is audited as agency_contact.updated with only the time'
);

select * from finish();
rollback;
