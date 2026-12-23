-- Spec 0029 (part B): a tourist may add a password as a second way to sign in.
--
-- The password itself lives in Supabase Auth and is set by our server with the secret key, in the same
-- call that writes the mark `app_metadata.password_set` (only the secret key writes app_metadata).
-- A password session counts as a tourist only while that mark is there: Supabase Auth lets any
-- session call its own "update password" endpoint, so without this rule whoever copied a session
-- could quietly give the account a password of their own and keep coming back with it.

create or replace function private.tourist_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(u.email)::text
  from auth.users u
  where u.id = (select auth.uid())
    and u.email is not null
    and u.email_confirmed_at is not null
    and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now())
    and u.raw_app_meta_data ->> 'account' = 'tourist'
    and u.raw_app_meta_data ->> 'tourist_email' = lower(u.email)
    and (
      u.raw_app_meta_data ->> 'password_set' = 'true'
      or not coalesce((select auth.jwt() -> 'amr'), '[]'::jsonb) @> '[{"method": "password"}]'::jsonb
    )
    and not exists (select 1 from public.staff_members s where s.user_id = u.id)
$$;

-- The audit entry for a password added, changed, or removed (rule 7). Supabase Auth changes the
-- password in its own transaction, so this runs right after it (the spec 0023 exception, as for a staff
-- reset). It refuses a user who is not a tourist, and a change the mark does not show.
create function api.record_tourist_password(p_user_id uuid, p_change text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_marked boolean;
begin
  if p_change is null or p_change not in ('added', 'changed', 'removed') then
    raise exception using message = 'invalid_input', detail = 'Unknown password change.';
  end if;

  select coalesce(u.raw_app_meta_data ->> 'password_set' = 'true', false) into v_marked
  from auth.users u
  where u.id = p_user_id
    and u.deleted_at is null
    and u.raw_app_meta_data ->> 'account' = 'tourist'
    and not exists (select 1 from public.staff_members s where s.user_id = u.id);
  if v_marked is null then
    raise exception using message = 'not_found', detail = 'No tourist account with this id.';
  end if;
  if v_marked <> (p_change <> 'removed') then
    raise exception using message = 'invalid_input', detail = 'The account does not show this change.';
  end if;

  insert into public.audit_log (actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value)
  values (p_user_id, 'tourist', 'tourist.password_' || p_change, 'tourist', p_user_id::text, null, null);
end;
$$;

revoke all on function api.record_tourist_password(uuid, text) from public, anon, authenticated, service_role;
grant execute on function api.record_tourist_password(uuid, text) to service_role;

comment on function api.record_tourist_password(uuid, text) is
  'Audit entry for a tourist password added, changed, or removed (spec 0029). Service role only.';
