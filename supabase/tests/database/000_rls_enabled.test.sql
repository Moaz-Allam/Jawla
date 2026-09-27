-- Rule 3 (project-overview §4): RLS is enabled on every table in an exposed schema, default deny.
-- Fails the moment any migration creates a public table without RLS (spec 0001, AC-5).
begin;
create extension if not exists pgtap with schema extensions;
select plan(2);

create temporary view tables_without_rls as
  select n.nspname as schema_name, c.relname as table_name
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p')
    and not c.relrowsecurity;

select is_empty(
  'select schema_name, table_name from tables_without_rls',
  'every table in public has row level security enabled'
);

-- Prove the detector works: a table without RLS must be caught (rolled back below).
create table public.__rls_probe (id int);
select isnt_empty(
  $$ select 1 from tables_without_rls where table_name = '__rls_probe' $$,
  'detector catches a public table created without RLS'
);

select * from finish();
rollback;
