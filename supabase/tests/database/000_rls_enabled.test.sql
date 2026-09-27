-- Rule 3 (project-overview §4): RLS is enabled on every table in an exposed schema, default deny.
-- Fails the moment any migration creates an exposed table without RLS (spec 0001, AC-5).
-- Materialized views can't have RLS at all, so none may live in an exposed schema.
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

create temporary view exposed_relations_without_rls as
  select n.nspname as schema_name, c.relname as relation_name, c.relkind as kind
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'graphql_public')
    and (
      (c.relkind in ('r', 'p') and not c.relrowsecurity)
      or c.relkind = 'm'
    );

select is_empty(
  'select schema_name, relation_name, kind from exposed_relations_without_rls',
  'every exposed table has row level security enabled, and no materialized views are exposed'
);

-- Prove the detector works (both probes are rolled back below).
create table public.__rls_probe (id int);
select isnt_empty(
  $$ select 1 from exposed_relations_without_rls where relation_name = '__rls_probe' $$,
  'detector catches an exposed table created without RLS'
);

create materialized view public.__matview_probe as select 1 as id;
select isnt_empty(
  $$ select 1 from exposed_relations_without_rls where relation_name = '__matview_probe' $$,
  'detector catches an exposed materialized view'
);

select * from finish();
rollback;
