-- Gate G2: admin two step login with an authenticator app (spec 0011, Supabase Auth TOTP).
--
-- What changes:
--   private.is_admin()               also requires the session's assurance level `aal2` (the signed
--                                    `aal` claim Supabase Auth sets after a verified second factor;
--                                    a missing claim counts as `aal1`). Every admin policy, storage
--                                    policy, and `api` function builds on it, so a password only
--                                    admin session gets no admin rights anywhere. Agency checks
--                                    (my_agency_id, agency policies) do not change.
--   api.record_two_step_enrolled()   AC-7: the audit entry for a finished setup (idempotent).
--   api.end_user_sessions(uuid)      AC-8: ends every session of an admin (owner reset script).
--   api.record_two_step_reset(uuid)  AC-8: the audit entry for a reset, only once nothing is left.
--
-- The two reset functions are in `api` (service role only), not `private` as the spec first named
-- them: `private` is not exposed to the Data API, so the owner script could not call them there.
-- Same pattern as api.apply_fx_rates (owner decision 2026-10-09: definer functions live in `api`).
--
-- `aal` is not user editable data: Supabase Auth signs it into the access token. The architecture
-- rule "never read JWT claims for authorization" is about user_metadata (context/architecture.md,
-- Staff auth).

-- ============================================================================ is_admin
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.role = 'admin' from private.current_staff() s), false)
    and coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
$$;

-- ============================================================================ setup audit (AC-7)
-- Called by the setup page right after verify and by the admin layout on each admin page load, so a
-- tab closed between the two still gets its entry. The verify itself runs inside Supabase Auth, so
-- this entry cannot share its transaction (documented exception to rule 7). Writes nothing when an
-- entry for the same factor already exists; the lock makes two parallel page loads write one row.
create function api.record_two_step_enrolled()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_factor uuid;
begin
  if v_user is null or not private.is_admin() then
    raise exception using message = 'forbidden', errcode = '42501',
      detail = 'Only an admin who finished two step login records it.';
  end if;

  select f.id into v_factor
  from auth.mfa_factors f
  where f.user_id = v_user
    and f.factor_type::text = 'totp'
    and f.status::text = 'verified'
  order by f.updated_at desc, f.created_at desc
  limit 1;

  if v_factor is null then
    raise exception using message = 'forbidden', errcode = '42501',
      detail = 'No verified authenticator for this login.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('staff.two_step_enrolled:' || v_user::text, 0));

  if exists (
    select 1 from public.audit_log l
    where l.action = 'staff.two_step_enrolled'
      and l.entity_type = 'staff'
      and l.entity_id = v_user::text
      and l.new_value ->> 'factor_id' = v_factor::text
  ) then
    return;
  end if;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (v_user, 'admin', 'staff.two_step_enrolled', 'staff', v_user::text, null,
          jsonb_build_object('factor_id', v_factor));
end;
$$;

-- ============================================================================ owner reset (AC-8)
-- Both refuse a user without a staff row (`not_found`) or one who is not an admin (`not_admin`).

create function private.assert_admin_login(p_user_id uuid)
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
  if v_role <> 'admin' then
    raise exception using message = 'not_admin', detail = 'Two step reset is for admin logins only.';
  end if;
end;
$$;

-- Deletes the user's rows in auth.sessions; their refresh tokens go with them (foreign key cascade),
-- so no session can be refreshed. An access token already issued stays valid until it expires
-- (about one hour, accepted window in the tracker). Returns how many sessions were ended.
create function api.end_user_sessions(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform private.assert_admin_login(p_user_id);
  delete from auth.sessions s where s.user_id = p_user_id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Written last by the script, and refused while any factor or session is left, so the entry only
-- ever records a finished reset.
create function api.record_two_step_reset(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_admin_login(p_user_id);
  if exists (select 1 from auth.mfa_factors f where f.user_id = p_user_id) then
    raise exception using message = 'factors_remain', detail = 'Delete every factor first.';
  end if;
  if exists (select 1 from auth.sessions s where s.user_id = p_user_id) then
    raise exception using message = 'sessions_remain', detail = 'End every session first.';
  end if;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (null, 'system', 'staff.two_step_reset', 'staff', p_user_id::text, null,
          jsonb_build_object('factors', 0, 'sessions', 0));
end;
$$;

-- ============================================================================ function privileges
revoke all on function
  api.record_two_step_enrolled(),
  api.end_user_sessions(uuid),
  api.record_two_step_reset(uuid),
  private.assert_admin_login(uuid)
  from public, anon, authenticated, service_role;

grant execute on function api.record_two_step_enrolled() to authenticated;
grant execute on function api.end_user_sessions(uuid), api.record_two_step_reset(uuid) to service_role;
