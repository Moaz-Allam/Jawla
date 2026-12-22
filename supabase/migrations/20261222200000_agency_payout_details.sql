-- Spec 0028 (owner, 2026-12-22): how Leal pays each agency. A required step in the agency portal.
--
--   public.agency_payout_details   append only: every save is a new row and the newest row is the one
--                                  in use, so an earlier number is never lost (a swapped payout number
--                                  is how settlement money gets stolen). No role has any grant on it.
--   api.payout_details()           the row in use: admins see every agency (and, for one agency, its
--                                  earlier rows); an agency login sees only its own.
--   api.save_agency_payout_details() service role only, called by the portal's server action after it
--                                  checked the login's password again: a copied session alone can
--                                  never change where the money goes.
--   private.require_payout_details() an agency login cannot publish a trip or add a date before its
--                                  payout details exist. Admins and trips already live are not touched.
--
-- Nothing here moves money (rule 6): an admin still pays by hand and records it.
-- Codes: invalid_payout_method, invalid_payout_name, invalid_payout_provider, invalid_payout_account,
-- payout_details_required.

-- ============================================================================ helpers
-- An Egyptian IBAN: EG, 2 check digits, 25 digits, and the ISO 13616 mod 97 check ("EG" is 1416).
create function private.is_egypt_iban(p_iban text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_iban ~ '^EG[0-9]{27}$'
      then (substr(p_iban, 5) || '1416' || substr(p_iban, 3, 2))::numeric % 97 = 1
    else false
  end
$$;

create function private.payout_account_valid(p_method text, p_account text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(case p_method
    when 'instapay' then p_account ~ '^01[0125][0-9]{8}$'
      or p_account ~ '^[a-z0-9][a-z0-9._-]{1,48}@instapay$'
    when 'vodafone_cash' then p_account ~ '^01[0125][0-9]{8}$'
    when 'wallet' then p_account ~ '^01[0125][0-9]{8}$'
    when 'bank' then private.is_egypt_iban(p_account)
    else false
  end, false)
$$;

-- ============================================================================ table
create table public.agency_payout_details (
  id bigint generated always as identity primary key,
  -- Agencies are never deleted by the app; the owner's wipe and showcase scripts take these with them.
  agency_id uuid not null references public.agencies (id) on delete cascade,
  method text not null
    constraint agency_payout_details_method check (method in ('instapay', 'vodafone_cash', 'wallet', 'bank')),
  provider text
    constraint agency_payout_details_provider_length check (btrim(provider) <> '' and char_length(provider) <= 80),
  account_name text not null
    constraint agency_payout_details_name_length check (char_length(btrim(account_name)) between 2 and 120),
  account text not null,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  constraint agency_payout_details_account check (private.payout_account_valid(method, account)),
  constraint agency_payout_details_provider check ((method in ('wallet', 'bank')) = (provider is not null))
);

comment on table public.agency_payout_details is
  'Spec 0028: where Leal pays an agency. Append only, the newest row per agency is in use. Private: admins and the agency''s own login, through api.payout_details() only. Audited masked.';
comment on column public.agency_payout_details.provider is 'The wallet''s or bank''s name; null for InstaPay and Vodafone Cash.';

create index agency_payout_details_agency_idx on public.agency_payout_details (agency_id, id desc);

alter table public.agency_payout_details enable row level security;
revoke all on public.agency_payout_details from public, anon, authenticated, service_role;

-- ============================================================================ read
create function api.payout_details(p_agency_id uuid default null, p_history boolean default false)
returns table (
  agency_id uuid, method text, provider text, account_name text, account text,
  saved_at timestamptz, is_current boolean, is_first boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with caller as (
    select (select private.is_admin()) as admin, (select private.my_agency_id()) as own
  ), visible as (
    select d.*,
      row_number() over (partition by d.agency_id order by d.id desc) = 1 as current_row,
      row_number() over (partition by d.agency_id order by d.id) = 1 as first_row
    from public.agency_payout_details d
    cross join caller c
    where (c.admin or d.agency_id = c.own)
      and (p_agency_id is null or d.agency_id = p_agency_id)
  )
  select v.agency_id, v.method, v.provider, v.account_name, v.account, v.created_at, v.current_row, v.first_row
  from visible v
  cross join caller c
  -- Earlier rows only for an admin who asks about one agency.
  where v.current_row or (coalesce(p_history, false) and c.admin and p_agency_id is not null)
  order by v.agency_id, v.id desc
$$;

-- ============================================================================ save
-- Returns 'created', 'changed', or 'unchanged' (the same details again write nothing).
create function api.save_agency_payout_details(
  p_user_id uuid, p_method text, p_provider text, p_account_name text, p_account text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agency uuid;
  v_provider text := nullif(btrim(coalesce(p_provider, '')), '');
  v_name text := btrim(coalesce(p_account_name, ''));
  v_old public.agency_payout_details;
begin
  select s.agency_id into v_agency
  from public.staff_members s
  join public.agencies a on a.id = s.agency_id
  where s.user_id = p_user_id
    and s.role = 'agency'
    and s.disabled_at is null
    and not s.must_change_password
    and a.disabled_at is null;
  if v_agency is null then
    raise exception using message = 'not_found', detail = 'No active agency login with this id.';
  end if;

  if p_method is null or p_method not in ('instapay', 'vodafone_cash', 'wallet', 'bank') then
    raise exception using message = 'invalid_payout_method', detail = 'Pick one of the payout methods.';
  end if;
  if char_length(v_name) not between 2 and 120 or v_name ~ '[[:cntrl:]]' then
    raise exception using message = 'invalid_payout_name', detail = 'The account name has 2 to 120 characters.';
  end if;
  if p_method in ('instapay', 'vodafone_cash') then
    v_provider := null;
  elsif v_provider is null or char_length(v_provider) > 80 or v_provider ~ '[[:cntrl:]]' then
    raise exception using message = 'invalid_payout_provider', detail = 'Name the wallet or the bank.';
  end if;
  if not private.payout_account_valid(p_method, p_account) then
    raise exception using message = 'invalid_payout_account', detail = 'That account does not fit the payout method.';
  end if;

  -- One save at a time per agency, so two saves never both think they are the first.
  perform pg_advisory_xact_lock(hashtextextended('agency.payout_details:' || v_agency::text, 0));
  select d.* into v_old from public.agency_payout_details d
  where d.agency_id = v_agency order by d.id desc limit 1;

  if v_old.id is not null and v_old.method = p_method and v_old.account = p_account
    and v_old.account_name = v_name and v_old.provider is not distinct from v_provider then
    return 'unchanged';
  end if;

  insert into public.agency_payout_details (agency_id, method, provider, account_name, account, created_by)
  values (v_agency, p_method, v_provider, v_name, p_account, p_user_id);

  -- Rule 7: who, when, old, new. Only the last 4 characters of an account go to the log; the full
  -- earlier values stay in the table's own rows.
  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (
    p_user_id, 'agency',
    case when v_old.id is null then 'agency_payout.created' else 'agency_payout.changed' end,
    'agency_payout', v_agency::text,
    case when v_old.id is not null then
      jsonb_build_object('method', v_old.method, 'account_ending', right(split_part(v_old.account, '@', 1), 4)) end,
    jsonb_build_object('method', p_method, 'account_ending', right(split_part(p_account, '@', 1), 4))
  );
  return case when v_old.id is null then 'created' else 'changed' end;
end;
$$;

-- ============================================================================ the required step
-- Runs after the tables' own guards (triggers fire in name order), so another agency's trip or a
-- disabled agency is refused by them first. Admins and the system are never held.
create function private.require_payout_details()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.caller_kind() = 'user' and not exists (
    select 1 from public.agency_payout_details d where d.agency_id = (select private.my_agency_id())
  ) then
    raise exception using message = 'payout_details_required',
      detail = 'Add how Leal pays the agency before selling.';
  end if;
  return new;
end;
$$;

create trigger trips_payout_details_required
  before update on public.trips
  for each row
  when (new.status = 'published' and old.status is distinct from 'published')
  execute function private.require_payout_details();

create trigger departures_payout_details_required
  before insert on public.departures
  for each row execute function private.require_payout_details();

-- ============================================================================ grants
revoke all on function
  private.is_egypt_iban(text), private.payout_account_valid(text, text), private.require_payout_details(),
  api.payout_details(uuid, boolean), api.save_agency_payout_details(uuid, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function api.payout_details(uuid, boolean) to authenticated;
grant execute on function api.save_agency_payout_details(uuid, text, text, text, text) to service_role;
