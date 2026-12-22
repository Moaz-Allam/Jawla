-- Spec 0018 AC-10, rule 7: the optional Arabic trip title, summary, description, and destination
-- name. Anonymous visitors read them (column grants) only on rows they can already see; only admins
-- write them; each is null or non blank within its limit; the Arabic destination name is unique;
-- an Arabic title change is a trip.updated entry and an Arabic name change a destination.renamed
-- entry, while summaries and descriptions stay unaudited like their English fields.
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

create function pg_temp.error_message(q text) returns text language plpgsql as $$
declare
  m text;
begin
  execute q;
  return null;
exception when others then
  get stacked diagnostics m = message_text;
  return m;
end;
$$;

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000140a1', 'admin140@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000140b1', 'agency140@test.local', 'authenticated', 'authenticated');
-- A tourist account (spec 0012): signed in, no staff row (slice and security reviews 0018).
insert into auth.users (id, email, aud, role, raw_app_meta_data, email_confirmed_at) values
  ('00000000-0000-4000-8000-0000000140c1', 'tourist140@test.local', 'authenticated', 'authenticated',
   '{"account":"tourist","tourist_email":"tourist140@test.local","provider":"email"}', now());

insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000000140', 'agency-140', 'Agency 140');

insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000140a1', 'admin', null, 'admin140@test.local', 'Admin 140', false),
  ('00000000-0000-4000-8000-0000000140b1', 'agency', 'a0000000-0000-4000-8000-000000000140', 'agency140@test.local', 'Agency 140', false);

-- One published trip (c1) and one draft (c2), both with a photo.
insert into public.trips (id, agency_id, destination_id, slug, title, summary, description,
  price_per_person_piasters, duration_hours, pickup_area)
select v.id::uuid, 'a0000000-0000-4000-8000-000000000140', d.id, v.slug, v.title, 'Summary', 'Description', 150000, 8, 'Center'
from (values
  ('c0000000-0000-4000-8000-000000000141', 'arabic-published', 'Published 140'),
  ('c0000000-0000-4000-8000-000000000142', 'arabic-draft', 'Draft 140')
) as v(id, slug, title)
join public.destinations d on d.slug = 'luxor';

insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select f.name, f.metadata::jsonb ->> 'mimetype', (f.metadata::jsonb ->> 'size')::bigint, now()
from (
  select 'media', format('trips/c0000000-0000-4000-8000-00000000014%s/e0000000-0000-4000-8000-00000000014%s.jpg', n, n),
    '{"mimetype": "image/jpeg", "size": 2000}'
  from generate_series(1, 2) n
) as f(bucket_id, name, metadata);
insert into public.trip_media (trip_id, kind, storage_path, width, height)
select format('c0000000-0000-4000-8000-00000000014%s', n)::uuid, 'photo',
  format('trips/c0000000-0000-4000-8000-00000000014%s/e0000000-0000-4000-8000-00000000014%s.jpg', n, n), 1600, 1200
from generate_series(1, 2) n;
update public.trips set status = 'published' where id = 'c0000000-0000-4000-8000-000000000141';

-- ---------------------------------------------------------------- privileges
select ok(has_column_privilege('anon', 'public.trips', 'title_ar', 'select'), 'anon may read the Arabic title');
select ok(has_column_privilege('anon', 'public.trips', 'summary_ar', 'select'), 'anon may read the Arabic summary');
select ok(has_column_privilege('anon', 'public.trips', 'description_ar', 'select'), 'anon may read the Arabic description');
select ok(has_column_privilege('anon', 'public.destinations', 'name_ar', 'select'), 'anon may read the Arabic destination name');
select ok(not has_column_privilege('anon', 'public.trips', 'title_ar', 'update'), 'anon cannot write the Arabic title');
select ok(not has_column_privilege('anon', 'public.destinations', 'name_ar', 'update'), 'anon cannot write the Arabic destination name');

-- ---------------------------------------------------------------- rules (system context)
select throws_ok(
  $$ update public.trips set title_ar = '   ' where id = 'c0000000-0000-4000-8000-000000000142' $$,
  '23514', null, 'a blank Arabic title is refused'
);
select throws_ok(
  $$ update public.trips set title_ar = repeat('ر', 121) where id = 'c0000000-0000-4000-8000-000000000142' $$,
  '23514', null, 'an Arabic title over 120 characters is refused'
);
select throws_ok(
  $$ update public.trips set summary_ar = repeat('ر', 161) where id = 'c0000000-0000-4000-8000-000000000142' $$,
  '23514', null, 'an Arabic summary over 160 characters is refused'
);
select throws_ok(
  $$ update public.trips set description_ar = repeat('ر', 5001) where id = 'c0000000-0000-4000-8000-000000000142' $$,
  '23514', null, 'an Arabic description over 5,000 characters is refused'
);
select throws_ok(
  $$ update public.destinations set name_ar = '' where slug = 'aswan' $$,
  '23514', null, 'a blank Arabic destination name is refused'
);
select lives_ok(
  $$ update public.trips set title_ar = repeat('ر', 120), summary_ar = repeat('ر', 160),
       description_ar = repeat('ر', 5000) where id = 'c0000000-0000-4000-8000-000000000142' $$,
  'Arabic text at each limit is accepted'
);
select lives_ok(
  $$ update public.trips set title_ar = null, summary_ar = null, description_ar = null
       where id = 'c0000000-0000-4000-8000-000000000142' $$,
  'each Arabic field may go back to empty'
);

-- Every audit entry after this marker comes from the sessions below, not from the fixtures.
create temp table audit_marker on commit drop as
  select coalesce(max(id), 0) as last_id from public.audit_log;

-- ---------------------------------------------------------------- admin writes
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000140a1', '00000000-0000-4000-8000-0000000140a1', now(), now(), 'aal2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000140a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000140a1"}', true);
set local role authenticated;

select lives_ok(
  $$ update public.trips set title_ar = 'رحلة الأقصر', summary_ar = 'يوم في الأقصر',
       description_ar = 'وصف الرحلة' where id = 'c0000000-0000-4000-8000-000000000141' $$,
  'an admin sets the Arabic title, summary, and description of a published trip'
);
select lives_ok(
  $$ update public.trips set summary_ar = 'يوم كامل في الأقصر' where id = 'c0000000-0000-4000-8000-000000000141' $$,
  'an admin changes only the Arabic summary'
);
select lives_ok(
  $$ update public.destinations set name_ar = 'الأقصر' where slug = 'luxor' $$,
  'an admin sets an Arabic destination name'
);
select is(
  pg_temp.error_message($$ update public.destinations set name_ar = 'الأقصر' where slug = 'aswan' $$),
  'duplicate key value violates unique constraint "destinations_name_ar_key"',
  'two destinations cannot share an Arabic name'
);

-- ---------------------------------------------------------------- an agency login
-- Owner 2026-12-11: an agency now edits its own trips, Arabic text included; the update runs in a
-- block that raises afterwards, so it rolls back and the checks below still see the admin's text.
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000140b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal1","session_id":"00000000-0000-4000-8000-0000000140b1"}', true);
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000140b1', '00000000-0000-4000-8000-0000000140b1', now(), now(), 'aal1');
set local role authenticated;

select is(
  pg_temp.error_message($$ do $b$ begin
       update public.trips set title_ar = 'عنوان آخر' where id = 'c0000000-0000-4000-8000-000000000141';
       raise exception 'rolled_back';
     end $b$ $$),
  'rolled_back',
  'an agency updates its own trip''s Arabic title'
);
select is(
  pg_temp.error_message($$ update public.destinations set name_ar = 'أسوان' where slug = 'aswan' $$),
  null,
  'an agency update of an Arabic destination name runs (row level security matches no row)'
);

-- ---------------------------------------------------------------- a tourist login cannot write
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000140c1","role":"authenticated","aal":"aal1","amr":[{"method":"otp","timestamp":1764460800}],"app_metadata":{"account":"tourist"}}', true);
set local role authenticated;

select is(
  pg_temp.error_message($$ update public.trips set title_ar = 'عنوان سائح', summary_ar = 'ملخص'
       where id = 'c0000000-0000-4000-8000-000000000141' $$),
  null,
  'a tourist update of a trip''s Arabic text runs (row level security matches no row)'
);
select is(
  pg_temp.error_message($$ update public.destinations set name_ar = 'أسوان' where slug = 'aswan' $$),
  null,
  'a tourist update of an Arabic destination name runs (row level security matches no row)'
);

reset role;
select set_config('request.jwt.claims', '', true);
select results_eq(
  $$ select title_ar, summary_ar from public.trips where id = 'c0000000-0000-4000-8000-000000000141' $$,
  $$ values ('رحلة الأقصر'::text, 'يوم كامل في الأقصر'::text) $$,
  'the agency and tourist logins changed no Arabic trip text'
);
select results_eq(
  $$ select name_ar from public.destinations where slug = 'aswan' $$,
  $$ values (null::text) $$,
  'the agency and tourist logins changed no Arabic destination name'
);

-- ---------------------------------------------------------------- anonymous reads
set local role anon;
select results_eq(
  $$ select title_ar, summary_ar, description_ar from public.trips where id = 'c0000000-0000-4000-8000-000000000141' $$,
  $$ values ('رحلة الأقصر'::text, 'يوم كامل في الأقصر'::text, 'وصف الرحلة'::text) $$,
  'anon reads the Arabic text of a published trip'
);
select is_empty(
  $$ select title_ar from public.trips where id = 'c0000000-0000-4000-8000-000000000142' $$,
  'anon still sees no draft trip'
);
select results_eq(
  $$ select name_ar from public.destinations where slug = 'luxor' $$,
  $$ values ('الأقصر'::text) $$,
  'anon reads the Arabic destination name'
);
reset role;

-- ---------------------------------------------------------------- audit (rule 7)
-- Every trip entry after the marker: exactly one, so the summary only change wrote none.
select results_eq(
  $$ select action, old_value ? 'title_ar', old_value ->> 'title_ar', new_value ->> 'title_ar',
            actor_user_id, actor_role
     from public.audit_log
     where entity_type = 'trip' and id > (select last_id from audit_marker) $$,
  $$ values ('trip.updated', true, null::text, 'رحلة الأقصر'::text,
             '00000000-0000-4000-8000-0000000140a1'::uuid, 'admin'::text) $$,
  'the Arabic title change is the only trip entry: old and new title, the admin as actor'
);
select results_eq(
  $$ select l.action, l.old_value ? 'name_ar', l.old_value ->> 'name_ar', l.new_value ->> 'name_ar',
            l.actor_user_id, l.actor_role
     from public.audit_log l
     where l.entity_type = 'destination' and l.id > (select last_id from audit_marker) $$,
  $$ values ('destination.renamed', true, null::text, 'الأقصر'::text,
             '00000000-0000-4000-8000-0000000140a1'::uuid, 'admin'::text) $$,
  'setting an Arabic destination name is the only destination entry: old and new name, the admin as actor'
);

select * from finish();
rollback;
