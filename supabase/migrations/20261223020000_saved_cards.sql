-- Spec 0029 (part A): a signed in tourist may keep a card for their next booking. XPay keeps the card;
-- this holds only its reference, type, last 4 digits, and expiry. Nothing here can charge anything:
-- every payment is still made by the tourist on the provider's page.
--
-- `payments.save_card_for`: who ticked "Save this card" for that payment. It is set before the tourist
-- leaves for the provider, and a card is stored only once that payment is PAID (rule 8's sources).

create table public.saved_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null constraint saved_cards_provider check (provider in ('xpay', 'fake')),
  provider_method_id text not null
    constraint saved_cards_method_length check (char_length(provider_method_id) between 1 and 255),
  brand text not null constraint saved_cards_brand check (brand ~ '^[a-z][a-z0-9_ -]{0,29}$'),
  last4 text not null constraint saved_cards_last4 check (last4 ~ '^[0-9]{4}$'),
  exp_month smallint not null constraint saved_cards_exp_month check (exp_month between 1 and 12),
  exp_year smallint not null constraint saved_cards_exp_year check (exp_year between 2020 and 2100),
  created_at timestamptz not null default now(),
  constraint saved_cards_method_key unique (user_id, provider, provider_method_id)
);

comment on table public.saved_cards is
  'Cards a tourist chose to keep (spec 0029). The provider holds the card; here only its reference, type, last 4 digits, and expiry. Never a card number or security code. Read through api.my_saved_cards(); written by the service role functions; deleted with the auth user.';

alter table public.saved_cards enable row level security;
revoke all on public.saved_cards from public, anon, authenticated, service_role;

alter table public.payments
  add column save_card_for uuid references auth.users (id) on delete set null;
create index payments_save_card_for_idx on public.payments (save_card_for) where save_card_for is not null;
comment on column public.payments.save_card_for is
  'The tourist who asked to keep the card of this payment (spec 0029); null when nobody did.';

-- The caller's own cards, newest first, by the same test as My bookings.
create function api.my_saved_cards()
returns table (id uuid, brand text, last4 text, exp_month smallint, exp_year smallint)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.brand, c.last4, c.exp_month, c.exp_year
  from public.saved_cards c
  where c.user_id = (select auth.uid())
    and (select private.tourist_email()) is not null
  order by c.created_at desc, c.id
$$;

-- Before the tourist goes to the provider: this payment's card is to be kept for this account. Only
-- an open payment of a booking made with the account's own proved email.
create function api.payment_saves_card(p_payment_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.payments p set save_card_for = p_user_id
  from public.bookings b, auth.users u
  where p.id = p_payment_id
    and p.status in ('CREATED', 'PENDING')
    and b.id = p.booking_id
    and u.id = p_user_id
    and u.raw_app_meta_data ->> 'account' = 'tourist'
    and u.raw_app_meta_data ->> 'tourist_email' = lower(u.email)
    and b.lead_email = lower(u.email);
  if not found then
    raise exception using message = 'not_found', detail = 'No open payment of this account.';
  end if;
end;
$$;

-- After the payment is PAID: keeps the card it was made with, once. False when nobody asked, the
-- payment is not paid, or the account is gone. At most 5 cards: the oldest makes room.
create function api.keep_paid_card(
  p_payment_id uuid,
  p_method_id text,
  p_brand text,
  p_last4 text,
  p_exp_month integer,
  p_exp_year integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_provider text;
  v_new boolean;
begin
  select p.save_card_for, p.provider into v_user, v_provider
  from public.payments p
  where p.id = p_payment_id and p.save_card_for is not null and p.status = 'PAID';
  if v_user is null then
    return false;
  end if;
  -- One at a time per account, so two payments cannot pass the limit together.
  perform pg_advisory_xact_lock(hashtextextended('public.saved_cards:' || v_user::text, 0));

  insert into public.saved_cards as c (user_id, provider, provider_method_id, brand, last4, exp_month, exp_year)
  values (v_user, v_provider, p_method_id, p_brand, p_last4, p_exp_month, p_exp_year)
  on conflict (user_id, provider, provider_method_id)
    do update set brand = excluded.brand, last4 = excluded.last4,
      exp_month = excluded.exp_month, exp_year = excluded.exp_year
  returning (xmax = 0) into v_new;

  if v_new then
    insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
    values (v_user, 'tourist', 'tourist.card_saved', 'tourist', v_user::text, null, null);
  end if;

  delete from public.saved_cards c
  where c.id in (
    select x.id from public.saved_cards x where x.user_id = v_user
    order by x.created_at desc, x.id offset 5
  );
  return true;
end;
$$;

-- What the server needs to have the provider forget a card, for its owner only.
create function api.saved_card_reference(p_card_id uuid, p_user_id uuid)
returns table (provider text, provider_method_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select c.provider, c.provider_method_id
  from public.saved_cards c
  where c.id = p_card_id and c.user_id = p_user_id
$$;

-- After the provider forgot the card.
create function api.forget_saved_card(p_card_id uuid, p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.saved_cards c where c.id = p_card_id and c.user_id = p_user_id;
  if not found then
    return false;
  end if;
  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (p_user_id, 'tourist', 'tourist.card_removed', 'tourist', p_user_id::text, null, null);
  return true;
end;
$$;

revoke all on function api.my_saved_cards() from public, anon, authenticated, service_role;
grant execute on function api.my_saved_cards() to authenticated;
revoke all on function api.payment_saves_card(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function api.payment_saves_card(uuid, uuid) to service_role;
revoke all on function api.keep_paid_card(uuid, text, text, text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function api.keep_paid_card(uuid, text, text, text, integer, integer) to service_role;
revoke all on function api.saved_card_reference(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function api.saved_card_reference(uuid, uuid) to service_role;
revoke all on function api.forget_saved_card(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function api.forget_saved_card(uuid, uuid) to service_role;
