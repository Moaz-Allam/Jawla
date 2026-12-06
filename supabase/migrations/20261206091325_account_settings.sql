-- Spec 0016: the customer account menu, Settings page, and currency window.
--   1. AC-11, AC-12: 31 display currencies instead of 3. `fx_rates` and `api.apply_fx_rates` take the
--      new list (still all or nothing); a first rate must lie within one tenth to ten times that
--      currency's rate in the 2026-12-06 feed, instead of the old 0.002 to 0.2 units per EGP that fit
--      only USD, EUR, and GBP. The 0.2 to 5 times rule against a stored rate is unchanged.
--   2. AC-13: the audit log gains the actor role `tourist`.
--   3. AC-9, AC-14: `api.delete_my_account()`, a tourist deleting their own account (bookings stay).

-- ============================================================================ currencies (AC-11)
alter table public.fx_rates drop constraint fx_rates_currency;
alter table public.fx_rates add constraint fx_rates_currency check (currency in (
  'AED', 'AUD', 'BHD', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK', 'EUR', 'GBP', 'HUF', 'INR', 'JOD',
  'JPY', 'KRW', 'KWD', 'KZT', 'MAD', 'NOK', 'OMR', 'PLN', 'QAR', 'RON', 'RUB', 'SAR', 'SEK', 'TRY',
  'UAH', 'USD', 'ZAR'
));

comment on table public.fx_rates is
  'Display only exchange rates from EGP (spec 0005 slice 06b, spec 0016). Written only by api.apply_fx_rates; read by anyone. Adding a currency is a migration (this check and the bounds in apply_fx_rates) and a platform.displayCurrencies change.';

-- ============================================================================ the only writer (AC-12)
create or replace function api.apply_fx_rates(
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
  -- The configured currencies and, for a first rate, its plausible band in units per EGP times
  -- 10^10: one tenth to ten times the rate in the 2026-12-06 feed (spec 0016 AC-12).
  v_bounds constant jsonb := '{
    "AED": [68108000, 6810800000],
    "AUD": [28159000, 2815900000],
    "BHD": [6973000, 697300000],
    "BRL": [105212000, 10521200000],
    "CAD": [26450000, 2645000000],
    "CHF": [15828000, 1582800000],
    "CNY": [123993000, 12399300000],
    "CZK": [417703000, 41770300000],
    "DKK": [128121000, 12812100000],
    "EUR": [17162000, 1716200000],
    "GBP": [14301000, 1430100000],
    "HUF": [6339353000, 633935300000],
    "INR": [1724539000, 172453900000],
    "JOD": [13149000, 1314900000],
    "JPY": [2984360000, 298436000000],
    "KRW": [24484802000, 2448480200000],
    "KWD": [5799000, 579900000],
    "KZT": [8505469000, 850546900000],
    "MAD": [187409000, 18740900000],
    "NOK": [183939000, 18393900000],
    "OMR": [7131000, 713100000],
    "PLN": [76262000, 7626200000],
    "QAR": [67505000, 6750500000],
    "RON": [91687000, 9168700000],
    "RUB": [1538022000, 153802200000],
    "SAR": [69545000, 6954500000],
    "SEK": [192444000, 19244400000],
    "TRY": [945193000, 94519300000],
    "UAH": [839036000, 83903600000],
    "USD": [18545000, 1854500000],
    "ZAR": [322712000, 32271200000]
  }';
  v_codes text[];
  v_code text;
  v_value jsonb;
  v_rate numeric;
  v_stored bigint;
  v_updated timestamptz;
  v_latest timestamptz;
begin
  select array_agg(k order by k) into v_codes from jsonb_object_keys(v_bounds) k;

  if p_rates is null or jsonb_typeof(p_rates) <> 'object'
    or p_source_updated_at is null or p_source_next_update_at is null then
    raise exception using message = 'invalid_rates', detail = 'Rates are an object; both feed times are required.';
  end if;
  if (select array_agg(k order by k) from jsonb_object_keys(p_rates) k) is distinct from v_codes then
    raise exception using message = 'invalid_rates', detail = 'Exactly the configured currencies are required.';
  end if;

  -- One lock for all writers, so two refreshes never interleave.
  perform pg_advisory_xact_lock(hashtextextended('public.fx_rates:apply', 0));

  -- An answer older than the newest stored one changes nothing; so does one no newer, once every
  -- configured currency is stored. While some are missing (the first refresh after this migration
  -- adds 28 currencies, with the feed still on the time of the 3 stored ones), an answer as new as
  -- the stored one is applied, so the new currencies arrive within the hour (spec 0016 AC-12).
  v_updated := least(p_source_updated_at, now());
  select max(r.source_updated_at) into v_latest from public.fx_rates r;
  if v_latest is not null and (
    v_updated < v_latest
    or (v_updated = v_latest
        and (select count(*) from public.fx_rates r where r.currency = any (v_codes)) = cardinality(v_codes))
  ) then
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
      if v_rate < (v_bounds -> v_code ->> 0)::numeric or v_rate > (v_bounds -> v_code ->> 1)::numeric then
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

-- ============================================================================ audit actor (AC-13)
alter table public.audit_log drop constraint audit_log_actor_role;
alter table public.audit_log add constraint audit_log_actor_role
  check (actor_role in ('admin', 'agency', 'system', 'tourist'));

-- ============================================================================ delete account (AC-9, AC-14)
-- A tourist deletes their own account, from their own session: only `auth.uid()`, no argument. The
-- caller must be a tourist the database still counts, by the same test My bookings uses
-- (`private.tourist_email()`: the stored mark, written only with the secret key, a confirmed email
-- equal to the pinned one, not banned, not deleted, no staff row), so a banned tourist cannot delete
-- the account and start again clean (spec 0016 review).
-- One transaction writes the audit entry (no email, rule 3) and deletes the auth user; sessions,
-- refresh tokens, and identities go with it. Bookings never reference auth users, so they stay, and a
-- later account with the same proved email sees them again (spec 0012 matching).
-- It then clears Supabase Auth's own log of the account (`auth.audit_log_entries` names it by email
-- and, on the cloud, network address; no foreign key, so nothing cascades), so no sign in records
-- stay, as the privacy policy says. Best effort: if the migration role may not delete those rows,
-- the account still goes and the function returns false, which the app reports. A full scan of the
-- log, which is small for the pilot.
-- Owned by the migration role, which may delete auth users (spec 0012 AC-0 probe).
create function api.delete_my_account()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or private.tourist_email() is null then
    raise exception using message = 'not_allowed', errcode = '42501',
      detail = 'Only a tourist deletes their own account.';
  end if;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (v_uid, 'tourist', 'tourist.account_deleted', 'tourist', v_uid::text, null, null);

  delete from auth.users where id = v_uid;

  begin
    delete from auth.audit_log_entries a
    where a.payload ->> 'actor_id' = v_uid::text
       or a.payload -> 'traits' ->> 'user_id' = v_uid::text;
  exception when insufficient_privilege then
    return false;
  end;
  return true;
end;
$$;

revoke all on function api.delete_my_account() from public, anon, service_role;
grant execute on function api.delete_my_account() to authenticated;
