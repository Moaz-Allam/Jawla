-- Spec 0023 follow up (owner, 2026-12-13, after the final security review): the staff login functions
-- any signed in user can call. Each already acts only on the caller's own login (none takes another
-- login's id); these close the two gaps the check found.
--
--   private.has_live_session(uuid)   the caller's token belongs to a session that still exists and has
--                                    not expired. A token stays valid up to an hour after its session
--                                    was ended (a reset, "sign out of all other sessions", a recovery
--                                    code); such a token is refused.
--   private.fresh_two_step_code()    the caller's token proves an authenticator code entered in the
--                                    last 5 minutes (its signed `amr` claim).
--   api.use_recovery_code(text)      also needs a live session.
--   api.note_staff_device(text)      also needs a live session.
--   api.turn_off_two_step()          also needs a fresh authenticator code, so a session left open
--                                    on a shared or stolen device cannot turn two step sign in off.
--
-- Unchanged after the check: api.record_two_step_enrolled, api.create_recovery_codes,
-- api.recovery_codes_left (private.two_step_staff(): aal2, a verified authenticator, a live session,
-- is_admin() for admins) and api.end_my_other_sessions (current_staff(), a live session, is_admin()
-- for admins).

-- ============================================================================ helpers
create function private.has_live_session(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id is not null and exists (
    select 1 from auth.sessions se
    where se.id = nullif((select auth.jwt() ->> 'session_id'), '')::uuid
      and se.user_id = p_user_id
      and (se.not_after is null or se.not_after > now())
  )
$$;
comment on function private.has_live_session(uuid) is
  'Whether the caller''s token belongs to a live session of this user (spec 0023 follow up).';

-- Supabase Auth signs `amr` into the access token: one entry per method with the time it was used.
-- Verifying a code (mfa.challengeAndVerify) issues a token with a new totp timestamp.
create function private.fresh_two_step_code()
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from jsonb_array_elements(
      case when jsonb_typeof((select auth.jwt()) -> 'amr') = 'array'
        then (select auth.jwt()) -> 'amr' else '[]'::jsonb end
    ) m
    where m ->> 'method' = 'totp'
      and (m ->> 'timestamp') ~ '^[0-9]{1,12}$'
      and (m ->> 'timestamp')::bigint >= extract(epoch from now())::bigint - 300
  )
$$;
comment on function private.fresh_two_step_code() is
  'Whether the caller''s token proves an authenticator code entered in the last 5 minutes (spec 0023 follow up).';

-- ============================================================================ recovery code (AC-8)
create or replace function api.use_recovery_code(p_code text)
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
  if v_staff.user_id is null
    or not private.has_live_session(v_staff.user_id)
    or not exists (
      select 1 from auth.mfa_factors f
      where f.user_id = v_staff.user_id and f.status::text = 'verified'
    ) then
    raise exception using message = 'forbidden', errcode = '42501',
      detail = 'Recovery codes are for a live staff session with two step login on.';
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
  delete from auth.sessions s where s.user_id = v_staff.user_id and s.id <> v_session;
  get diagnostics v_sessions = row_count;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (v_staff.user_id, v_staff.role, 'staff.recovery_code_used', 'staff', v_staff.user_id::text,
          jsonb_build_object('factors', v_factors),
          jsonb_build_object('factors', 0, 'other_sessions_ended', v_sessions));
  return 'ok';
end;
$$;

-- ============================================================================ turn off (AC-7)
create or replace function api.turn_off_two_step()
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
  if not private.fresh_two_step_code() then
    raise exception using message = 'fresh_code_required', errcode = '42501',
      detail = 'Enter a code from your authenticator app to turn two step login off.';
  end if;
  delete from auth.mfa_factors f where f.user_id = v_staff.user_id;
  get diagnostics v_factors = row_count;
  delete from private.staff_recovery_codes c where c.user_id = v_staff.user_id;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (v_staff.user_id, v_staff.role, 'staff.two_step_disabled', 'staff', v_staff.user_id::text,
          jsonb_build_object('factors', v_factors), jsonb_build_object('factors', 0));
end;
$$;

-- ============================================================================ known devices (AC-9)
create or replace function api.note_staff_device(p_device text)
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
  if v_staff.user_id is null or not private.has_live_session(v_staff.user_id) then
    raise exception using message = 'forbidden', errcode = '42501',
      detail = 'Only a live staff session records its devices.';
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

-- ============================================================================ function privileges
-- The helpers are called only from the functions above (security definer, as their owner).
revoke all on function
  private.has_live_session(uuid),
  private.fresh_two_step_code()
  from public, anon, authenticated, service_role;
