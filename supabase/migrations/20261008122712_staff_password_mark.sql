-- Position 01 follow-up (security review 2026-10-08): enforce "must change password" in the
-- database, not only in the app (spec 0002 AC-8).
--
-- Before: private.current_staff() ignored must_change_password, so anyone holding a temporary
-- password could skip the forced change and use the Data API directly, with full admin or agency
-- access. Now:
--   private.current_login()  the caller's row while the user and their agency are active (the old
--                            current_staff), used only so the user can read their own row and the
--                            password page can load;
--   private.current_staff()  the same, but only once the password mark is cleared. is_admin(),
--                            my_agency_id(), my_user_id() and every policy build on it, so a marked
--                            user gets no data and no writes beyond reading their own staff row.

create function private.current_login()
returns public.staff_members
language sql
stable
security definer
set search_path = ''
as $$
  select s.*
  from public.staff_members s
  left join public.agencies a on a.id = s.agency_id
  where s.user_id = (select auth.uid())
    and s.disabled_at is null
    and (s.role = 'admin' or a.disabled_at is null)
$$;

create or replace function private.current_staff()
returns public.staff_members
language sql
stable
security definer
set search_path = ''
as $$
  select s.* from private.current_login() s where not s.must_change_password
$$;

create function private.my_login_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.user_id from private.current_login() s
$$;

-- Own row stays readable while the mark is set (the session and password page need it). Writes
-- still need private.my_user_id(), which is empty until the mark is cleared.
drop policy staff_members_select on public.staff_members;
create policy staff_members_select on public.staff_members
  for select to authenticated
  using ((select private.is_admin()) or user_id = (select private.my_login_id()));

-- Function privileges: new helpers are callable by signed in users only (for policies), and any
-- function added to this schema later starts with no PUBLIC execute.
revoke all on function private.current_login(), private.my_login_id() from public, anon, service_role;
grant execute on function private.current_login(), private.my_login_id() to authenticated;
alter default privileges in schema private revoke execute on functions from public;
