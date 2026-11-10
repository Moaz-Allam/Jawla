-- Spec 0005 slice 06b, AC-22, AC-23, AC-26: the stored exchange rates (`fx_rates`), the only writer
-- (`api.apply_fx_rates`: allowlist, every configured code, whole positive values, the plausibility
-- band, older answers ignored, future times clamped, all or nothing), and the hourly refresh job.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- ---------------------------------------------------------------- table and access
select has_table('public', 'fx_rates', 'fx_rates exists');
select ok(
  (select c.relrowsecurity from pg_class c where c.oid = 'public.fx_rates'::regclass),
  'fx_rates has row level security'
);
select ok(
  has_table_privilege('anon', 'public.fx_rates', 'select')
    and has_table_privilege('authenticated', 'public.fx_rates', 'select'),
  'anyone may read the rates'
);
select ok(
  not has_table_privilege('anon', 'public.fx_rates', 'insert')
    and not has_table_privilege('anon', 'public.fx_rates', 'update')
    and not has_table_privilege('anon', 'public.fx_rates', 'delete')
    and not has_table_privilege('authenticated', 'public.fx_rates', 'insert')
    and not has_table_privilege('authenticated', 'public.fx_rates', 'update')
    and not has_table_privilege('authenticated', 'public.fx_rates', 'delete')
    and not has_table_privilege('service_role', 'public.fx_rates', 'insert')
    and not has_table_privilege('service_role', 'public.fx_rates', 'update')
    and not has_table_privilege('service_role', 'public.fx_rates', 'delete'),
  'nobody writes the table directly: only api.apply_fx_rates does'
);
select throws_ok(
  $$ insert into public.fx_rates (currency, per_egp_e10, source_updated_at, source_next_update_at)
     values ('JPY', 100000000, now(), now()) $$,
  '23514', null,
  'only the configured currencies can be stored'
);

-- Start from no stored rates (a local database may hold rates from db:seed or earlier runs).
delete from public.fx_rates;

-- ---------------------------------------------------------------- refusals with nothing stored
set local role service_role;

select throws_ok(
  $$ select api.apply_fx_rates('{"USD": 10000000, "EUR": 175000000, "GBP": 150000000}',
       now() - interval '2 hours', now() + interval '22 hours') $$,
  'P0001', 'rate_out_of_range',
  'with nothing stored, a rate below 0.002 units per EGP is refused'
);
select throws_ok(
  $$ select api.apply_fx_rates('{"USD": 2100000000, "EUR": 175000000, "GBP": 150000000}',
       now() - interval '2 hours', now() + interval '22 hours') $$,
  'P0001', 'rate_out_of_range',
  'with nothing stored, a rate above 0.2 units per EGP is refused'
);
select throws_ok(
  $$ select api.apply_fx_rates('{"USD": 190470000, "EUR": 175000000}',
       now() - interval '2 hours', now() + interval '22 hours') $$,
  'P0001', 'invalid_rates',
  'a missing configured currency is refused'
);
select throws_ok(
  $$ select api.apply_fx_rates('{"USD": 190470000, "EUR": 175000000, "GBP": 150000000, "JPY": 300000000}',
       now() - interval '2 hours', now() + interval '22 hours') $$,
  'P0001', 'invalid_rates',
  'a currency outside the allowlist is refused'
);
select throws_ok(
  $$ select api.apply_fx_rates('{"USD": 0, "EUR": 175000000, "GBP": 150000000}',
       now() - interval '2 hours', now() + interval '22 hours') $$,
  'P0001', 'invalid_rates',
  'a zero rate is refused'
);
select throws_ok(
  $$ select api.apply_fx_rates('{"USD": 190470000.5, "EUR": 175000000, "GBP": 150000000}',
       now() - interval '2 hours', now() + interval '22 hours') $$,
  'P0001', 'invalid_rates',
  'a rate that is not a whole number is refused'
);
select throws_ok(
  $$ select api.apply_fx_rates('{"USD": "190470000", "EUR": 175000000, "GBP": 150000000}',
       now() - interval '2 hours', now() + interval '22 hours') $$,
  'P0001', 'invalid_rates',
  'a rate sent as text is refused'
);
select throws_ok(
  $$ select api.apply_fx_rates('{"USD": 190470000, "EUR": 175000000, "GBP": 150000000}',
       null, now() + interval '22 hours') $$,
  'P0001', 'invalid_rates',
  'a missing update time is refused'
);

reset role;
select is((select count(*)::int from public.fx_rates), 0, 'refused answers stored nothing');

-- ---------------------------------------------------------------- a good first answer
set local role service_role;
select is(
  api.apply_fx_rates('{"USD": 190470000, "EUR": 175000000, "GBP": 150000000}',
    now() - interval '2 hours', now() + interval '22 hours'),
  'applied',
  'a good first answer is applied'
);
reset role;
select results_eq(
  $$ select currency, per_egp_e10, source_updated_at, source_next_update_at
     from public.fx_rates order by currency $$,
  $$ values
       ('EUR', 175000000::bigint, now() - interval '2 hours', now() + interval '22 hours'),
       ('GBP', 150000000::bigint, now() - interval '2 hours', now() + interval '22 hours'),
       ('USD', 190470000::bigint, now() - interval '2 hours', now() + interval '22 hours') $$,
  'every configured currency is stored with the feed times'
);

-- ---------------------------------------------------------------- older answers and the band
set local role service_role;
select is(
  api.apply_fx_rates('{"USD": 200000000, "EUR": 175000000, "GBP": 150000000}',
    now() - interval '2 hours', now() + interval '22 hours'),
  'ignored',
  'an answer that is not newer than the stored one is ignored'
);
select is(
  api.apply_fx_rates('{"USD": 200000000, "EUR": 175000000, "GBP": 150000000}',
    now() - interval '3 hours', now() + interval '21 hours'),
  'ignored',
  'an older answer is ignored'
);
select throws_ok(
  $$ select api.apply_fx_rates('{"USD": 1142820000, "EUR": 175000000, "GBP": 150000000}',
       now() - interval '1 hour', now() + interval '23 hours') $$,
  'P0001', 'rate_out_of_range',
  'a jump above 5 times the stored rate is refused'
);
select throws_ok(
  $$ select api.apply_fx_rates('{"USD": 30000000, "EUR": 175000000, "GBP": 150000000}',
       now() - interval '1 hour', now() + interval '23 hours') $$,
  'P0001', 'rate_out_of_range',
  'a drop below 0.2 times the stored rate is refused'
);
select throws_ok(
  $$ select api.apply_fx_rates('{"USD": 200000000, "EUR": 0, "GBP": 150000000}',
       now() - interval '1 hour', now() + interval '23 hours') $$,
  'P0001', 'invalid_rates',
  'one bad currency refuses the whole answer'
);
reset role;
select is(
  (select per_egp_e10 from public.fx_rates where currency = 'USD'),
  190470000::bigint,
  'refused and ignored answers change nothing (all or nothing)'
);

-- ---------------------------------------------------------------- future times are clamped
set local role service_role;
select is(
  api.apply_fx_rates('{"USD": 200000000, "EUR": 176000000, "GBP": 151000000}',
    now() + interval '1 day', now() + interval '2 days'),
  'applied',
  'a newer answer within the band is applied'
);
reset role;
select ok(
  (select bool_and(source_updated_at = now() and per_egp_e10 > 0) from public.fx_rates)
    and (select per_egp_e10 from public.fx_rates where currency = 'USD') = 200000000,
  'an update time in the future is stored as now'
);

-- ---------------------------------------------------------------- who may call what
set local role anon;
select throws_ok(
  $$ select api.apply_fx_rates('{"USD": 200000000, "EUR": 176000000, "GBP": 151000000}', now(), now()) $$,
  '42501', null,
  'anonymous callers cannot write rates'
);
select is((select count(*)::int from public.fx_rates), 3, 'anonymous callers read every rate');
reset role;

-- ---------------------------------------------------------------- the hourly refresh job
select ok(
  not has_function_privilege('anon', 'private.fx_refresh_tick()', 'execute')
    and not has_function_privilege('authenticated', 'private.fx_refresh_tick()', 'execute')
    and not has_function_privilege('service_role', 'private.fx_refresh_tick()', 'execute'),
  'the refresh tick is not callable through the API'
);
select results_eq(
  $$ select schedule, command from cron.job where jobname = 'refresh-fx-rates' $$,
  $$ values ('25 * * * *', 'select private.fx_refresh_tick()') $$,
  'the rates refresh runs hourly at minute 25'
);

-- AC-26: without the Vault secret `fx_refresh_url` (never set locally) the tick does nothing.
select ok(
  not exists (select 1 from vault.decrypted_secrets where name = 'fx_refresh_url')
    and private.fx_refresh_tick() is null,
  'without its Vault secret the refresh tick returns null and posts nothing'
);

select * from finish();
rollback;
