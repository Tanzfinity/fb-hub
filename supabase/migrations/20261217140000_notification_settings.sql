-- Taventra Hub · Notification settings (Phase A5, owner approved 17/12/2026)
-- Each person chooses, per business, which areas send push notifications and a quiet-hours
-- window for push. In-app notifications are always kept: only the push is skipped.
-- Urgent safety kinds always push and cannot be switched off:
--   corrective_action.created (a temperature out of range or a failed check),
--   incident.reported_urgent, maintenance.reported_urgent.
-- private.queue_push() asks private.push_wanted() before calling the send-push Edge Function.
-- No Edge Function change.

alter table public.member_notification_settings
  add column push_off text[] not null default '{}',
  add column quiet_from time,
  add column quiet_to time,
  add constraint member_notification_settings_quiet_pair
    check ((quiet_from is null) = (quiet_to is null) and (quiet_from is null or quiet_from <> quiet_to)),
  add constraint member_notification_settings_push_off_known
    check (push_off <@ array['rota', 'operations', 'safety', 'maintenance', 'events', 'stock', 'people', 'general']::text[]);

-- The area a notification kind belongs to (the part before the first dot). Unknown kinds are
-- "general", so a new kind is never silently unswitchable.
create or replace function private.notification_area(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case split_part(p_kind, '.', 1)
    when 'shift' then 'rota' when 'rota' then 'rota' when 'time' then 'rota'
    when 'leave' then 'rota' when 'availability' then 'rota'
    when 'task' then 'operations' when 'action' then 'operations' when 'handover' then 'operations'
    when 'briefing' then 'operations' when 'sop' then 'operations' when 'training' then 'operations'
    when 'incident' then 'safety' when 'corrective_action' then 'safety' when 'allergen' then 'safety'
    when 'audit' then 'safety' when 'regulatory' then 'safety'
    when 'maintenance' then 'maintenance'
    when 'events' then 'events'
    when 'stock' then 'stock'
    when 'hr' then 'people'
    else 'general'
  end
$$;
revoke all on function private.notification_area(text) from public, anon, authenticated;

-- Whether a push should go out for this person, business, kind and moment.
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

create or replace function private.queue_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text := (select value from private.app_settings where key = 'functions_base_url');
begin
  if v_url is not null
     and exists (select 1 from public.push_subscriptions where user_id = new.recipient_id)
     and private.push_wanted(new.organisation_id, new.recipient_id, new.kind, now()) then
    perform net.http_post(
      url := v_url || '/send-push',
      body := jsonb_build_object('notification_id', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 5000
    );
  end if;
  return new;
end;
$$;
revoke all on function private.queue_push() from public;

-- The person's own settings, written only here. The shift reminders switch is kept.
create or replace function public.set_my_notification_settings(
  p_org uuid, p_push_off text[], p_quiet_from time, p_quiet_to time)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member uuid;
  v_off text[] := array(select distinct x from unnest(coalesce(p_push_off, '{}')) x order by x);
begin
  select m.id into v_member from public.memberships m
  where m.organisation_id = p_org and m.user_id = (select auth.uid()) and m.status = 'active';
  if v_member is null then
    raise exception 'Not a member of this business' using errcode = '42501';
  end if;
  insert into public.member_notification_settings (membership_id, organisation_id, push_off, quiet_from, quiet_to, updated_at)
  values (v_member, p_org, v_off, p_quiet_from, p_quiet_to, now())
  on conflict (membership_id) do update
    set push_off = excluded.push_off, quiet_from = excluded.quiet_from, quiet_to = excluded.quiet_to, updated_at = now();
end;
$$;
revoke all on function public.set_my_notification_settings(uuid, text[], time, time) from public, anon;
grant execute on function public.set_my_notification_settings(uuid, text[], time, time) to authenticated;
