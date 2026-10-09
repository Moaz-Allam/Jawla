-- Spec 0004 (`api` schema, owner decision 2026-10-09): every function in the exposed `api` schema is
-- on this list with exactly the roles that may execute it. A new function, or a grant to one more
-- role, fails here until the list is changed on purpose. `api` holds functions only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

select is(
  array(
    select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '): '
      || array_to_string(array(
        select r from unnest(array['anon', 'authenticated', 'service_role']) r
        where has_function_privilege(r, p.oid, 'execute')
      ), ',')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'api'
    order by 1
  ),
  array[
    'admin_trip_departures(p_trip_id uuid): authenticated',
    'trip_departures(p_trip_id uuid, p_cutoff_hours integer): anon,authenticated'
  ],
  'every api function and who may execute it is on the reviewed list'
);

select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'api' and has_function_privilege('public', p.oid, 'execute') $$,
  'no api function is executable by PUBLIC'
);

select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'api' and not coalesce(p.proconfig, '{}') @> array['search_path=""'] $$,
  'every api function pins an empty search_path'
);

select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'api' and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S') $$,
  'the api schema holds no tables, views, or sequences'
);

select ok(
  has_schema_privilege('anon', 'api', 'usage') and not has_schema_privilege('anon', 'api', 'create'),
  'anon may use the api schema but never create in it'
);

select * from finish();
rollback;
