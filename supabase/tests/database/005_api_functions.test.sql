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
    'checkout_cancel_hold(p_booking_id uuid): service_role',
    'checkout_create_hold(p_departure_id uuid, p_adults integer, p_children integer, p_client_hash text, p_locale text, p_hold_minutes integer, p_cutoff_hours integer, p_max_travelers integer, p_max_active_holds integer, p_commission_bps integer, p_free_cancellation_hours integer, p_analytics_id text): service_role',
    'checkout_save_details(p_booking_id uuid, p_email text, p_phone text, p_nationality text, p_travelers jsonb): service_role',
    'consume_rate_limit(p_key text, p_max integer, p_window_seconds integer): service_role',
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
