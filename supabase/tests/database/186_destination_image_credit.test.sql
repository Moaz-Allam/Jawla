-- Spec 0026 (destination photo credits, owner 2026-12-22): the credit and its link, their checks,
-- the guard clearing a credit when its image changes or goes, admins only, the audit entry, and
-- anon's read.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

create temp table audit_baseline on commit drop as
  select coalesce(max(id), 0) as last_id from public.audit_log;
grant select on audit_baseline to authenticated;

-- ---------------------------------------------------------------- fixtures (system context)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000186a1', 'credit.admin@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000186b1', 'credit.agency@test.local', 'authenticated', 'authenticated');
insert into public.agencies (id, slug, name) values
  ('a0000000-0000-4000-8000-000000001861', 'credit-agency', 'Credit Agency');
insert into public.staff_members (user_id, role, agency_id, email, display_name, must_change_password) values
  ('00000000-0000-4000-8000-0000000186a1', 'admin', null, 'credit.admin@test.local', 'Admin', false),
  ('00000000-0000-4000-8000-0000000186b1', 'agency', 'a0000000-0000-4000-8000-000000001861', 'credit.agency@test.local', 'Agency', false);
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('00000000-0000-4000-8000-0000000186a1', '00000000-0000-4000-8000-0000000186a1', now(), now(), 'aal2');

-- Spec 0027: the guard checks the confirmed file in the media ledger.
insert into private.media_objects (name, content_type, byte_size, confirmed_at)
select 'destinations/' || d.id || '/' || f.name || '.jpg', 'image/jpeg', 2000, now()
from public.destinations d
cross join (values ('e0000000-0000-4000-8000-000000001861'), ('e0000000-0000-4000-8000-000000001862')) f(name)
where d.slug = 'luxor';

create temp table luxor on commit drop as
  select id, 'destinations/' || id || '/e0000000-0000-4000-8000-000000001861.jpg' as first_path,
    'destinations/' || id || '/e0000000-0000-4000-8000-000000001862.jpg' as second_path
  from public.destinations where slug = 'luxor';
grant select on luxor to authenticated, anon;

-- ---------------------------------------------------------------- checks (system context)
-- On a destination with an image: without one the guard drops any credit before the checks run.
update public.destinations set image_path = (select first_path from luxor) where id = (select id from luxor);
select throws_ok(
  $$ update public.destinations set image_credit = '   ' where slug = 'luxor' $$,
  '23514', null, 'a credit is not blank'
);
select throws_ok(
  $$ update public.destinations set image_credit = repeat('a', 161) where slug = 'luxor' $$,
  '23514', null, 'a credit is at most 160 characters'
);
select throws_ok(
  $$ update public.destinations set image_credit = E'Jane\nDoe' where slug = 'luxor' $$,
  '23514', null, 'a credit is one line'
);
select throws_ok(
  $$ update public.destinations set image_credit = 'Jane', image_credit_url = 'http://example.com/a' where slug = 'luxor' $$,
  '23514', null, 'a credit link is https'
);
select throws_ok(
  $$ update public.destinations set image_credit = 'Jane', image_credit_url = 'javascript:alert(1)' where slug = 'luxor' $$,
  '23514', null, 'and never a script'
);
select throws_ok(
  $$ update public.destinations set image_credit_url = 'https://example.com/a' where slug = 'luxor' $$,
  '23514', null, 'a link needs a credit'
);

-- ---------------------------------------------------------------- admin writes
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000186a1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}],"aal":"aal2","session_id":"00000000-0000-4000-8000-0000000186a1"}', true);
set local role authenticated;

select lives_ok(
  $$ update public.destinations set image_path = (select first_path from luxor),
       image_credit = 'Jane Doe, CC BY-SA 4.0',
       image_credit_url = 'https://commons.wikimedia.org/wiki/File:Luxor.jpg'
     where id = (select id from luxor) $$,
  'an admin sets an image with its credit in one write'
);
select is(
  (select image_credit from public.destinations where id = (select id from luxor)),
  'Jane Doe, CC BY-SA 4.0', 'the credit is kept'
);
select lives_ok(
  $$ update public.destinations set image_credit = 'Jane Doe, CC BY 4.0' where id = (select id from luxor) $$,
  'an admin edits the credit alone'
);
select lives_ok(
  $$ update public.destinations set image_path = (select second_path from luxor) where id = (select id from luxor) $$,
  'an admin replaces the image without a credit'
);
select is(
  (select row(image_credit, image_credit_url)::text from public.destinations where id = (select id from luxor)),
  row(null::text, null::text)::text, 'the old credit goes with the old image'
);
select lives_ok(
  $$ update public.destinations set image_credit = 'John Roe, CC0', image_credit_url = null where id = (select id from luxor) $$,
  'a credit without a link'
);
select lives_ok(
  $$ update public.destinations set image_path = null where id = (select id from luxor) $$,
  'an admin removes the image'
);
select is(
  (select image_credit from public.destinations where id = (select id from luxor)),
  null, 'no image, no credit'
);
select lives_ok(
  $$ update public.destinations set image_credit = 'Orphan' where id = (select id from luxor) $$,
  'a credit without an image is accepted'
);
select is(
  (select image_credit from public.destinations where id = (select id from luxor)),
  null, 'and dropped'
);

-- ---------------------------------------------------------------- agency refused
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000186b1","role":"authenticated","amr":[{"method":"password","timestamp":1764460800}]}', true);
set local role authenticated;
update public.destinations set image_credit = 'Agency' where slug = 'luxor';
reset role;
select is(
  (select image_credit from public.destinations where slug = 'luxor'),
  null, 'an agency cannot set a credit (RLS updates no row)'
);

-- ---------------------------------------------------------------- audit
select set_config('request.jwt.claims', '', true);
select is(
  (select count(*)::int from public.audit_log
    where id > (select last_id from audit_baseline) and entity_type = 'destination'
      and entity_id = (select id::text from luxor) and action = 'destination.updated'
      and (old_value ? 'image_credit' or new_value ? 'image_credit')),
  5, 'each credit change, a cleared one included, writes a destination.updated entry'
);

-- ---------------------------------------------------------------- anon read
update public.destinations set image_path = (select first_path from luxor),
  image_credit = 'Jane Doe, CC BY-SA 4.0', image_credit_url = 'https://commons.wikimedia.org/wiki/File:Luxor.jpg'
  where id = (select id from luxor);
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select is(
  (select image_credit_url from public.destinations where slug = 'luxor'),
  'https://commons.wikimedia.org/wiki/File:Luxor.jpg', 'anyone reads the credit with the image'
);

select * from finish();
rollback;
