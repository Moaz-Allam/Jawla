-- Spec 0023: staff sign in security (owner, 2026-12-12).
--
-- What changes:
--   private.current_staff()          also needs `aal2` when the login has a verified authenticator,
--                                    so an agency that turned two step login on gets nothing from a
--                                    password only session (AC-7). Admins already needed aal2
--                                    through is_admin(); every agency policy and function builds on
--                                    current_staff() through my_agency_id().
--   private.guard_staff_two_step()   applies to every login with an authenticator, not only admins.
--   api.record_two_step_enrolled()   open to any staff login at aal2 (agencies too).
--   private.staff_recovery_codes     hashes of recovery codes (AC-8); no grants.
--   private.staff_known_devices      hashes of device ids (AC-9); no grants.
--   api.create_recovery_codes()      10 new codes, shown once, older ones replaced (AC-8).
--   api.recovery_codes_left()        how many unused codes the caller has.
--   api.use_recovery_code(text)      spends a code: removes the authenticators and the codes and
--                                    ends the other sessions, in one transaction (AC-8).
--   api.turn_off_two_step()          agencies only, at aal2 (AC-7).
--   api.end_my_other_sessions()      "Sign out of all other sessions" (AC-10).
--   api.note_staff_device(text)      remembers a device; true when it is new to a login that has
--                                    signed in before (AC-9).
--   api.record_password_reset(uuid)  service role: after the reset sets a password, clears the
--                                    password mark, ends every session, and audits (AC-6).
--   api.clear_staff_sign_in_lock(text) service role: a finished reset clears that email's sign in
--                                    lock (review fix).
--   private.current_factor_since()   recovery codes count only when made after the current
--                                    authenticator (review fix).
--   api.is_known_staff_device(text, text) service role: a known device is not held by the lock
--                                    that counts wrong passwords from every address (review fix).
--   private.assert_admin_login()     the owner's two step reset script serves agency logins too.
--
-- Factors and sessions live in Supabase Auth's own tables (auth.mfa_factors, auth.sessions). Deleting
-- their rows is how api.end_user_sessions (spec 0011) already ends sessions; a session's refresh
-- tokens and a factor's challenges go with it by foreign key cascade.

-- ============================================================================ current_staff (AC-7)
create or replace function private.current_staff()
returns public.staff_members
language sql
stable
security definer
set search_path = ''
as $$
  select s.* from private.current_login() s
  where not s.must_change_password
    and (
      coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = s.user_id and f.status::text = 'verified'
      )
    )
$$;
comment on function private.current_staff() is
  'The caller''s active staff row: password sign in, no pending password change, and aal2 when the login has a verified authenticator (spec 0023 AC-7).';

-- ============================================================================ own row below aal2
create or replace function private.guard_staff_two_step()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.caller_kind() = 'user'
    and old.user_id = (select auth.uid())
    and coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2'
    and exists (
      select 1 from auth.mfa_factors f
      where f.user_id = old.user_id and f.status::text = 'verified'
    ) then
    raise exception using message = 'two_step_required', errcode = '42501',
      detail = 'Enter the code from your authenticator app first.';
  end if;
  return new;
end;
$$;

-- ============================================================================ helpers
-- The caller's staff row once they passed the authenticator: current_staff() at aal2 with a verified
-- factor and a live session row (an agency token whose session was ended by a reset or "sign out of
-- all other sessions" is refused at once; security review). Admins also need is_admin() (a live
-- aal2 session row, spec 0011 C1).
create function private.two_step_staff()
returns public.staff_members
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_staff public.staff_members;
begin
  select * into v_staff from private.current_staff();
  if v_staff.user_id is null
    or coalesce((select auth.jwt() ->> 'aal'), 'aal1') <> 'aal2'
    or not exists (
      select 1 from auth.mfa_factors f
      where f.user_id = v_staff.user_id and f.factor_type::text = 'totp' and f.status::text = 'verified'
    )
    or not exists (
      select 1 from auth.sessions se
      where se.id = nullif((select auth.jwt() ->> 'session_id'), '')::uuid
        and se.user_id = v_staff.user_id
        and (se.not_after is null or se.not_after > now())
    )
    or (v_staff.role = 'admin' and not private.is_admin()) then
    raise exception using message = 'forbidden', errcode = '42501',
      detail = 'Only a staff login that passed its authenticator can do this.';
  end if;
  return v_staff;
end;
$$;

create function private.recovery_code_hash(p_user_id uuid, p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p_user_id::text || ':' || p_code, 'UTF8')), 'hex')
$$;

-- 10 characters from 32 (no 1, i, l, o): 50 random bits each.
create function private.new_recovery_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := 'abcdefghjkmnpqrstuvwxyz023456789';
  v_bytes bytea := extensions.gen_random_bytes(10);
  v_out text := '';
begin
  for i in 0..9 loop
    v_out := v_out || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
  end loop;
  return v_out;
end;
$$;

-- ============================================================================ setup audit (AC-7)
create or replace function api.record_two_step_enrolled()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff public.staff_members := private.two_step_staff();
begin
  perform pg_advisory_xact_lock(hashtextextended('staff.two_step_enrolled:' || v_staff.user_id::text, 0));

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  select v_staff.user_id, v_staff.role, 'staff.two_step_enrolled', 'staff', v_staff.user_id::text, null,
         jsonb_build_object('factor_id', f.id)
  from auth.mfa_factors f
  where f.user_id = v_staff.user_id
    and f.factor_type::text = 'totp'
    and f.status::text = 'verified'
    and not exists (
      select 1 from public.audit_log l
      where l.action = 'staff.two_step_enrolled'
        and l.entity_type = 'staff'
        and l.entity_id = v_staff.user_id::text
        and l.new_value ->> 'factor_id' = f.id::text
    )
  order by f.created_at;
end;
$$;

-- ============================================================================ recovery codes (AC-8)
create table private.staff_recovery_codes (
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  primary key (user_id, code_hash)
);
alter table private.staff_recovery_codes enable row level security;
revoke all on private.staff_recovery_codes from public, anon, authenticated, service_role;

-- Codes made before the current authenticator was set up never work (review fix): after an owner
-- reset or a turn off and a new setup, codes someone else may have saved are dead.
create function private.current_factor_since(p_user_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(max(f.created_at), 'infinity'::timestamptz)
  from auth.mfa_factors f
  where f.user_id = p_user_id and f.status::text = 'verified';
$$;

create function api.create_recovery_codes()
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff public.staff_members := private.two_step_staff();
  v_code text;
  v_codes text[] := '{}';
begin
  perform pg_advisory_xact_lock(hashtextextended('staff.recovery_codes:' || v_staff.user_id::text, 0));
  delete from private.staff_recovery_codes where user_id = v_staff.user_id;
  while coalesce(array_length(v_codes, 1), 0) < 10 loop
    v_code := private.new_recovery_code();
    insert into private.staff_recovery_codes (user_id, code_hash)
      values (v_staff.user_id, private.recovery_code_hash(v_staff.user_id, v_code))
      on conflict do nothing;
    if found then
      v_codes := v_codes || v_code;
    end if;
  end loop;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (v_staff.user_id, v_staff.role, 'staff.recovery_codes_created', 'staff', v_staff.user_id::text,
          null, jsonb_build_object('count', 10));
  return query select unnest(v_codes);
end;
$$;

create function api.recovery_codes_left()
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_staff public.staff_members := private.two_step_staff();
begin
  return (
    select count(*)::integer from private.staff_recovery_codes c
    where c.user_id = v_staff.user_id and c.used_at is null
      and c.created_at >= private.current_factor_since(v_staff.user_id)
  );
end;
$$;

-- Called at aal1 with the password, instead of the authenticator code. Returns 'ok', 'wrong', or
-- 'rate_limited' (never raises for a wrong code, so the attempt counter is kept).
create function api.use_recovery_code(p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff public.staff_members;
  v_code text := lower(regexp_replace(coalesce(p_code, ''), '[^a-zA-Z0-9]', '', 'g'));
  v_session uuid := nullif((select auth.jwt() ->> 'session_id'), '')::uuid;
  v_factors integer;
  v_sessions integer;
begin
  select * into v_staff from private.current_login();
  if v_staff.user_id is null or not exists (
    select 1 from auth.mfa_factors f
    where f.user_id = v_staff.user_id and f.status::text = 'verified'
  ) then
    raise exception using message = 'forbidden', errcode = '42501',
      detail = 'Recovery codes are for a staff login with two step login on.';
  end if;

  if api.consume_rate_limit('staff-recovery:' || v_staff.user_id::text, 5, 900) > 0 then
    return 'rate_limited';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('staff.recovery_codes:' || v_staff.user_id::text, 0));
  update private.staff_recovery_codes c set used_at = now()
    where c.user_id = v_staff.user_id
      and c.used_at is null
      and c.created_at >= private.current_factor_since(v_staff.user_id)
      and c.code_hash = private.recovery_code_hash(v_staff.user_id, v_code);
  if not found then
    return 'wrong';
  end if;

  delete from auth.mfa_factors f where f.user_id = v_staff.user_id;
  get diagnostics v_factors = row_count;
  delete from private.staff_recovery_codes c where c.user_id = v_staff.user_id;
  delete from auth.sessions s
    where s.user_id = v_staff.user_id and (v_session is null or s.id <> v_session);
  get diagnostics v_sessions = row_count;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (v_staff.user_id, v_staff.role, 'staff.recovery_code_used', 'staff', v_staff.user_id::text,
          jsonb_build_object('factors', v_factors),
          jsonb_build_object('factors', 0, 'other_sessions_ended', v_sessions));
  return 'ok';
end;
$$;

-- ============================================================================ turn off (AC-7)
create function api.turn_off_two_step()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff public.staff_members := private.two_step_staff();
  v_factors integer;
begin
  if v_staff.role <> 'agency' then
    raise exception using message = 'forbidden', errcode = '42501',
      detail = 'Two step login stays on for admins.';
  end if;
  delete from auth.mfa_factors f where f.user_id = v_staff.user_id;
  get diagnostics v_factors = row_count;
  delete from private.staff_recovery_codes c where c.user_id = v_staff.user_id;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (v_staff.user_id, v_staff.role, 'staff.two_step_disabled', 'staff', v_staff.user_id::text,
          jsonb_build_object('factors', v_factors), jsonb_build_object('factors', 0));
end;
$$;

-- ============================================================================ other sessions (AC-10)
create function api.end_my_other_sessions()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff public.staff_members;
  v_session uuid := nullif((select auth.jwt() ->> 'session_id'), '')::uuid;
  v_count integer;
begin
  select * into v_staff from private.current_staff();
  -- A live session row for every role (security review): a copied token whose session was already
  -- ended must not end the owner's fresh sessions in turn.
  if v_staff.user_id is null or v_session is null
    or not exists (
      select 1 from auth.sessions se
      where se.id = v_session
        and se.user_id = v_staff.user_id
        and (se.not_after is null or se.not_after > now())
    )
    or (v_staff.role = 'admin' and not private.is_admin()) then
    raise exception using message = 'forbidden', errcode = '42501',
      detail = 'Only an active staff session can sign out its other sessions.';
  end if;

  delete from auth.sessions s where s.user_id = v_staff.user_id and s.id <> v_session;
  get diagnostics v_count = row_count;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (v_staff.user_id, v_staff.role, 'staff.other_sessions_ended', 'staff', v_staff.user_id::text,
          null, jsonb_build_object('sessions', v_count));
  return v_count;
end;
$$;

-- ============================================================================ known devices (AC-9)
create table private.staff_known_devices (
  user_id uuid not null references auth.users (id) on delete cascade,
  device_hash text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (user_id, device_hash)
);
alter table private.staff_known_devices enable row level security;
revoke all on private.staff_known_devices from public, anon, authenticated, service_role;

-- Called right after a password sign in (aal1 is fine). Only a hash of the device id is kept, 20 per
-- login (the oldest is forgotten first).
create function api.note_staff_device(p_device text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff public.staff_members;
  v_hash text;
  v_known_before boolean;
  v_inserted boolean;
begin
  select * into v_staff from private.current_login();
  if v_staff.user_id is null then
    raise exception using message = 'forbidden', errcode = '42501',
      detail = 'Only a staff login records its devices.';
  end if;
  if p_device is null or p_device !~ '^[0-9a-f]{32,128}$' then
    raise exception using message = 'invalid_device', detail = 'A device id is 32 to 128 hex characters.';
  end if;

  v_hash := encode(sha256(convert_to(v_staff.user_id::text || ':' || p_device, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended('staff.devices:' || v_staff.user_id::text, 0));
  v_known_before := exists (select 1 from private.staff_known_devices d where d.user_id = v_staff.user_id);

  insert into private.staff_known_devices as d (user_id, device_hash)
    values (v_staff.user_id, v_hash)
    on conflict (user_id, device_hash) do update set last_seen_at = now()
    returning (xmax = 0) into v_inserted;

  delete from private.staff_known_devices d
  where d.user_id = v_staff.user_id
    and d.device_hash not in (
      select k.device_hash from private.staff_known_devices k
      where k.user_id = v_staff.user_id
      order by k.last_seen_at desc, k.first_seen_at desc
      limit 20
    );
  return v_inserted and v_known_before;
end;
$$;

-- Security review: whether this browser's device id is a known device of the staff login with this
-- email (service role, before the password is checked). A known device is not held by the lock that
-- counts wrong passwords from every address, so strangers cannot keep a staff member out of their
-- own browser. False for an unknown email or device, so it says nothing to the caller.
create function api.is_known_staff_device(p_email text, p_device text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  if p_email is null or p_device is null or p_device !~ '^[0-9a-f]{32,128}$' then
    return false;
  end if;
  select s.user_id into v_user from public.staff_members s where s.email = lower(trim(p_email));
  if v_user is null then
    return false;
  end if;
  return exists (
    select 1 from private.staff_known_devices d
    where d.user_id = v_user
      and d.device_hash = encode(sha256(convert_to(v_user::text || ':' || p_device, 'UTF8')), 'hex')
  );
end;
$$;

-- ============================================================================ password reset (AC-6)
-- Called by the reset action with the secret key, right after Supabase Auth set the new password (a
-- separate call, so not in this transaction: the same documented exception as spec 0011's setup
-- audit). Refuses a user without an active staff login.
create function api.record_password_reset(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff public.staff_members;
  v_sessions integer;
begin
  select s.* into v_staff
  from public.staff_members s
  left join public.agencies a on a.id = s.agency_id
  where s.user_id = p_user_id
    and s.disabled_at is null
    and (s.role = 'admin' or a.disabled_at is null);
  if v_staff.user_id is null then
    raise exception using message = 'not_found', detail = 'No active staff login with this id.';
  end if;

  update public.staff_members set must_change_password = false
    where user_id = p_user_id and must_change_password;
  delete from auth.sessions s where s.user_id = p_user_id;
  get diagnostics v_sessions = row_count;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (null, 'system', 'staff.password_reset', 'staff', p_user_id::text,
          null, jsonb_build_object('sessions_ended', v_sessions));
  return v_sessions;
end;
$$;

-- ============================================================================ review fixes
-- A finished password reset clears the sign in lock of that email (every address), so a lock can't
-- keep the account's owner out after they prove the email is theirs. Service role only; the keys are
-- HMACs of the email (`ssign:fail:<email>:<address>`, `ssign:failall:<email>`).
create function api.clear_staff_sign_in_lock(p_email_hash text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_email_hash is null or p_email_hash !~ '^[0-9a-f]{64}$' then
    raise exception using message = 'invalid_key', detail = 'Pass the email hash.';
  end if;
  delete from public.rate_limits r
    where r.key = 'ssign:failall:' || p_email_hash
       or r.key like 'ssign:fail:' || p_email_hash || ':%';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The owner's two step reset (`npm run admin:reset-two-step`, spec 0011 AC-8) now serves agency
-- logins too (spec 0023 AC-7: an agency whose authenticator someone else set up gets it back). The
-- name is kept from spec 0011 (its callers stay the same); it now checks for any staff login.
create or replace function private.assert_admin_login(p_user_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  select s.role into v_role from public.staff_members s where s.user_id = p_user_id;
  if v_role is null then
    raise exception using message = 'not_found', detail = 'No staff login with this id.';
  end if;
end;
$$;

-- ============================================================================ function privileges
revoke all on function
  private.current_factor_since(uuid),
  api.clear_staff_sign_in_lock(text),
  api.is_known_staff_device(text, text),
  private.two_step_staff(),
  private.recovery_code_hash(uuid, text),
  private.new_recovery_code(),
  api.create_recovery_codes(),
  api.recovery_codes_left(),
  api.use_recovery_code(text),
  api.turn_off_two_step(),
  api.end_my_other_sessions(),
  api.note_staff_device(text),
  api.record_password_reset(uuid)
  from public, anon, authenticated, service_role;

grant execute on function
  api.create_recovery_codes(),
  api.recovery_codes_left(),
  api.use_recovery_code(text),
  api.turn_off_two_step(),
  api.end_my_other_sessions(),
  api.note_staff_device(text)
  to authenticated;
grant execute on function
  api.record_password_reset(uuid),
  api.clear_staff_sign_in_lock(text),
  api.is_known_staff_device(text, text)
  to service_role;
