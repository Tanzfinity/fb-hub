-- Taventra Hub · Notifications on a phone only for people who still work there (27/12/2026).
-- In the app, a person who was suspended or has left can't read a notification of the business: the policy on public.notifications asks for an active
-- membership. The push to their phone did not ask, so its title could still be shown on it. Every module is concerned, not only Finance.
-- The rest is as it was in 20261217140000_notification_settings.sql.
-- Tests: supabase/tests/notification_settings_test.sql

create or replace function private.push_wanted(p_org uuid, p_user uuid, p_kind text, p_at timestamptz)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s record;
  v_local time;
begin
  if not exists (select 1 from public.memberships m where m.organisation_id = p_org and m.user_id = p_user and m.status = 'active') then
    return false;
  end if;
  if p_kind in ('corrective_action.created', 'incident.reported_urgent', 'maintenance.reported_urgent') then
    return true;
  end if;
  select ns.push_off, ns.quiet_from, ns.quiet_to into s
  from public.member_notification_settings ns
  join public.memberships m on m.id = ns.membership_id
  where ns.organisation_id = p_org and m.user_id = p_user;
  if not found then
    return true;
  end if;
  if private.notification_area(p_kind) = any (s.push_off) then
    return false;
  end if;
  if s.quiet_from is not null then
    v_local := (p_at at time zone 'Europe/London')::time;
    if (s.quiet_from < s.quiet_to and v_local >= s.quiet_from and v_local < s.quiet_to)
       or (s.quiet_from > s.quiet_to and (v_local >= s.quiet_from or v_local < s.quiet_to)) then
      return false;
    end if;
  end if;
  return true;
end;
$$;
revoke all on function private.push_wanted(uuid, uuid, text, timestamptz) from public, anon, authenticated;
