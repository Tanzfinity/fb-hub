-- Console and two-step sign-in (security audit, 25/12/2026). is_platform_admin() is what every
-- Console function and policy asks, so the rule goes there:
-- * an admin with an authenticator app is an admin only in a session that has passed the code;
-- * an admin without one still gets in, and the Console asks them to set one up;
-- * once the owner decides it is compulsory, an admin without one is refused too. The switch:
--     insert into private.app_settings (key, value) values ('console_two_step_required', 'on')
--     on conflict (key) do update set value = excluded.value;
--   (any other value, or no row, is off). Set up the Console account's app before switching it on.
-- Same signature, SECURITY DEFINER and grants as 20261202005507_access_and_demo.sql.

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.platform_admins where user_id = (select auth.uid()))
    and (private.session_is_aal2()
      or not (private.two_step_pending() or exists (
        select 1 from private.app_settings s where s.key = 'console_two_step_required' and s.value = 'on')));
$$;

-- For the Console's pages: 'ok', 'suggest' (no app yet, allowed in), 'verify' (enter the code) or
-- 'required' (no app, and the switch is on). Null for anyone who is not a platform admin.
create or replace function public.console_two_step()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.session_is_aal2() then 'ok'
    when private.two_step_pending() then 'verify'
    when private.is_platform_admin() then 'suggest'
    else 'required'
  end
  from private.platform_admins a where a.user_id = (select auth.uid());
$$;
revoke all on function public.console_two_step() from public, anon;
grant execute on function public.console_two_step() to authenticated;
