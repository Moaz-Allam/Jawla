-- Spec 0005 slice 06b: the guest display currency. Stored exchange rates (`fx_rates`), their only
-- writer (`api.apply_fx_rates`, called by `/api/cron/refresh-rates` with the secret key), and the
-- hourly job that calls that route (`private.fx_refresh_tick`, Vault secrets, cloud only). Rates are
-- display only: no booking, payment, or email ever carries a converted amount (AC-21).

-- ============================================================================ table (AC-22, AC-26)
create table public.fx_rates (
  currency text primary key
    constraint fx_rates_currency check (currency in ('USD', 'EUR', 'GBP')),
  -- Units of the currency for 1 EGP times 10,000,000,000 (0.019047 is stored as 190470000), so no
  -- float is ever multiplied (AC-21).
  per_egp_e10 bigint not null constraint fx_rates_rate_positive check (per_egp_e10 > 0),
  source_updated_at timestamptz not null,
  source_next_update_at timestamptz not null,
  fetched_at timestamptz not null default now()
);

comment on table public.fx_rates is
  'Display only exchange rates from EGP (spec 0005 slice 06b). Written only by api.apply_fx_rates; read by anyone. Adding a currency is a migration and a platform.displayCurrencies change.';

alter table public.fx_rates enable row level security;

revoke all on public.fx_rates from anon, authenticated, service_role;
grant select on public.fx_rates to anon, authenticated;

create policy fx_rates_select_all on public.fx_rates
  for select to anon, authenticated
  using (true);

-- ============================================================================ the only writer
-- AC-22: all or nothing. Refuses `invalid_rates` (a code outside the allowlist, a missing configured
-- code, a value that is not a whole positive number, a missing time) and `rate_out_of_range`
-- (outside 0.2 to 5 times the stored rate, or 0.002 to 0.2 units per EGP with none stored). An
-- answer whose update time is not newer than the stored one is ignored; a future time is clamped
-- to now. Returns 'applied' or 'ignored'.
create function api.apply_fx_rates(
  p_rates jsonb,
  p_source_updated_at timestamptz,
  p_source_next_update_at timestamptz
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_codes constant text[] := array['EUR', 'GBP', 'USD'];
  v_code text;
  v_value jsonb;
  v_rate numeric;
  v_stored bigint;
  v_updated timestamptz;
  v_latest timestamptz;
begin
  if p_rates is null or jsonb_typeof(p_rates) <> 'object'
    or p_source_updated_at is null or p_source_next_update_at is null then
    raise exception using message = 'invalid_rates', detail = 'Rates are an object; both feed times are required.';
  end if;
  if (select array_agg(k order by k) from jsonb_object_keys(p_rates) k) is distinct from v_codes then
    raise exception using message = 'invalid_rates', detail = 'Exactly the configured currencies are required.';
  end if;

  -- One lock for all writers, so two refreshes never interleave.
  perform pg_advisory_xact_lock(hashtextextended('public.fx_rates:apply', 0));

  v_updated := least(p_source_updated_at, now());
  select max(r.source_updated_at) into v_latest from public.fx_rates r;
  if v_latest is not null and v_updated <= v_latest then
    return 'ignored';
  end if;

  foreach v_code in array v_codes loop
    v_value := p_rates -> v_code;
    if jsonb_typeof(v_value) <> 'number' then
      raise exception using message = 'invalid_rates', detail = json_build_object('currency', v_code)::text;
    end if;
    v_rate := (v_value #>> '{}')::numeric;
    if v_rate <= 0 or v_rate <> trunc(v_rate) or v_rate > 9223372036854775807 then
      raise exception using message = 'invalid_rates', detail = json_build_object('currency', v_code)::text;
    end if;
    select r.per_egp_e10 into v_stored from public.fx_rates r where r.currency = v_code;
    if v_stored is null then
      if v_rate < 20000000 or v_rate > 2000000000 then
        raise exception using message = 'rate_out_of_range', detail = json_build_object('currency', v_code)::text;
      end if;
    elsif v_rate * 5 < v_stored or v_rate > v_stored * 5 then
      raise exception using message = 'rate_out_of_range', detail = json_build_object('currency', v_code)::text;
    end if;
  end loop;

  insert into public.fx_rates (currency, per_egp_e10, source_updated_at, source_next_update_at, fetched_at)
  select k, (p_rates ->> k)::bigint, v_updated, p_source_next_update_at, now()
  from unnest(v_codes) k
  on conflict (currency) do update
    set per_egp_e10 = excluded.per_egp_e10,
        source_updated_at = excluded.source_updated_at,
        source_next_update_at = excluded.source_next_update_at,
        fetched_at = excluded.fetched_at;

  return 'applied';
end;
$$;

-- ============================================================================ hourly refresh (AC-22, AC-26)
-- Posts `/api/cron/refresh-rates` with the same bearer secret as the payment recheck. Returns quietly
-- (null) until the owner adds the Vault secret `fx_refresh_url` (cloud only; never set locally).
create function private.fx_refresh_tick()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'fx_refresh_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'reconcile_secret';
  if v_url is null or v_secret is null or v_url !~ '^https://' then
    return null;
  end if;
  return net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
    timeout_milliseconds := 30000
  );
end;
$$;

-- ============================================================================ function privileges
revoke all on function
  api.apply_fx_rates(jsonb, timestamptz, timestamptz),
  private.fx_refresh_tick()
  from public, anon, authenticated, service_role;

grant execute on function api.apply_fx_rates(jsonb, timestamptz, timestamptz) to service_role;

-- ============================================================================ schedule
select cron.schedule('refresh-fx-rates', '25 * * * *', 'select private.fx_refresh_tick()');
