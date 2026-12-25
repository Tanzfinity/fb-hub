-- Tells a person when an authenticator app is turned on for their account (security audit,
-- 25/12/2026): someone who knows only their password could add an app of their own. A trigger, not
-- a call from the page, so it cannot be skipped by talking to Supabase Auth directly.
-- One notice in each business the person actively belongs to (notifications belong to a business).
-- Two safeguards, because this sits on Supabase's own table: a failing notice never stops the
-- app being turned on, and if this project may not add the trigger the migration says so and
-- carries on (sign-in is unaffected; only the notice is missing). Check after applying:
--   select 1 from pg_trigger where tgname = 'on_two_step_turned_on';

create or replace function private.notify_two_step_on()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.notify(m.organisation_id, new.user_id, 'security.two_step_on',
    'Two-step sign-in was turned on',
    'An authenticator app was added to your account on '
      || to_char(now() at time zone 'Europe/London', 'DD/MM/YYYY "at" HH24:MI')
      || '. If this was not you, reset your password now and tell your manager.',
    null, true)
  from public.memberships m
  where m.user_id = new.user_id and m.status = 'active';
  return new;
exception when others then
  raise warning 'two-step notice failed: %', sqlstate;
  return new;
end;
$$;
revoke all on function private.notify_two_step_on() from public, anon, authenticated;

-- Adding a trigger waits for sign-ins in progress and holds up new ones: give up after 3 seconds
-- (the migration then fails whole and can be run again).
set local lock_timeout = '3s';
do $$
begin
  create trigger on_two_step_turned_on after update of status on auth.mfa_factors
    for each row when (new.status = 'verified' and old.status is distinct from new.status)
    execute function private.notify_two_step_on();
exception when insufficient_privilege then
  raise warning 'on_two_step_turned_on was not created: no permission on auth.mfa_factors';
end;
$$;
