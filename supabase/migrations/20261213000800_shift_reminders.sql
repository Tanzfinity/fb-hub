-- Shift reminders and "not clocked in" alerts (owner approved 10/12/2026).
--
-- * rota_settings.reminder_hours: how long before a published shift its person is
--   reminded (0 off, 1, 2, 4 or 12; default 2).
-- * rota_settings.late_alert_minutes: how long after the start, with no clock-in, the
--   person and the department's timesheet managers are told (0 off, 10, 15 or 30;
--   default 15). Needs Time & Attendance.
-- * member_notification_settings.shift_reminders: each person's own switch (default on),
--   written only through set_my_shift_reminders(). It covers the person's reminder and
--   their own late notice, never managers' alerts.
-- * private.shift_notice_sweep() runs every 10 minutes (pg_cron "shift-notices"). It
--   works from what staff were last shown (published_version), logs each notice in
--   private.shift_notices_sent keyed by shift, kind and start time (a moved shift gets
--   one new reminder), and sends through private.notify() (push follows as for every
--   notification). Late alerts look back at most 6 hours, so a stalled job never floods.

-- Settings ---------------------------------------------------------------------------
alter table public.rota_settings
  add column reminder_hours smallint not null default 2 check (reminder_hours in (0, 1, 2, 4, 12)),
  add column late_alert_minutes smallint not null default 15 check (late_alert_minutes in (0, 10, 15, 30));
grant insert (reminder_hours, late_alert_minutes) on public.rota_settings to authenticated;
grant update (reminder_hours, late_alert_minutes) on public.rota_settings to authenticated;

-- The personal switch --------------------------------------------------------------------
create table public.member_notification_settings (
  membership_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  shift_reminders boolean not null default true,
  updated_at timestamptz not null default now(),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index member_notification_settings_org_idx on public.member_notification_settings (organisation_id, membership_id);
alter table public.member_notification_settings enable row level security;
revoke all on public.member_notification_settings from anon, authenticated;
grant select on public.member_notification_settings to authenticated;
create policy "People read their own notification settings" on public.member_notification_settings
  for select to authenticated
  using (membership_id in (select m.id from public.memberships m where m.user_id = (select auth.uid())));

create or replace function public.set_my_shift_reminders(p_org uuid, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member uuid;
begin
  select m.id into v_member from public.memberships m
  where m.organisation_id = p_org and m.user_id = (select auth.uid()) and m.status = 'active';
  if v_member is null then
    raise exception 'Not a member of this business' using errcode = '42501';
  end if;
  insert into public.member_notification_settings (membership_id, organisation_id, shift_reminders, updated_at)
  values (v_member, p_org, coalesce(p_on, true), now())
  on conflict (membership_id) do update set shift_reminders = excluded.shift_reminders, updated_at = now();
  return coalesce(p_on, true);
end;
$$;
revoke all on function public.set_my_shift_reminders(uuid, boolean) from public, anon;
grant execute on function public.set_my_shift_reminders(uuid, boolean) to authenticated;

-- Sent log ---------------------------------------------------------------------------------
create table private.shift_notices_sent (
  shift_id uuid not null,
  kind text not null check (kind in ('reminder', 'late')),
  starts_at timestamptz not null,
  sent_at timestamptz not null default now(),
  primary key (shift_id, kind, starts_at)
);
create index shift_notices_sent_starts_at_idx on private.shift_notices_sent (starts_at);
revoke all on private.shift_notices_sent from public, anon, authenticated;
alter table private.shift_notices_sent enable row level security;

-- Published shifts by start time (the sweep's window), and unannounced changes.
create index if not exists shifts_published_start_idx on public.shifts (starts_at) where status = 'published';
create index if not exists shifts_changed_since_publish_idx on public.shifts (organisation_id) where changed_since_publish;

-- The sweep -------------------------------------------------------------------------------
create or replace function private.shift_notice_sweep(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_sent int := 0;
  v_time text;
  v_when text;
  v_where text;
  v_manager uuid;
begin
  -- What staff were last shown: the published version when a change is not yet announced.
  for r in
    with seen as (
      select s.id, s.organisation_id,
        coalesce((s.published_version ->> 'membership_id')::uuid, s.membership_id) as membership_id,
        coalesce((s.published_version ->> 'location_id')::uuid, s.location_id) as location_id,
        case when s.published_version is null then s.department_id
             else (s.published_version ->> 'department_id')::uuid end as department_id,
        coalesce((s.published_version ->> 'starts_at')::timestamptz, s.starts_at) as starts_at
      from public.shifts s
      where s.status = 'published'
        and (s.starts_at between p_now - interval '6 hours' and p_now + interval '12 hours'
             or (s.changed_since_publish
                 and (s.published_version ->> 'starts_at')::timestamptz between p_now - interval '6 hours' and p_now + interval '12 hours'))
    )
    select v.*, m.user_id,
      coalesce(rs.reminder_hours, 2) as reminder_hours,
      coalesce(rs.late_alert_minutes, 15) as late_minutes,
      coalesce(ns.shift_reminders, true) as wants,
      l.name as location_name, d.name as department_name,
      coalesce(nullif(p.preferred_name, ''), nullif(p.full_name, ''), split_part(p.email, '@', 1)) as person_name
    from seen v
    join public.memberships m on m.id = v.membership_id and m.status = 'active'
    join public.locations l on l.id = v.location_id
    left join public.departments d on d.id = v.department_id
    left join public.profiles p on p.id = m.user_id
    left join public.rota_settings rs on rs.organisation_id = v.organisation_id
    left join public.member_notification_settings ns on ns.membership_id = v.membership_id
    where private.module_enabled(v.organisation_id, 'rota')
      and not exists (
        select 1 from public.leave_requests lr
        where lr.membership_id = v.membership_id and lr.status = 'approved'
          and (v.starts_at at time zone 'Europe/London')::date between lr.starts_on and lr.ends_on)
    order by v.starts_at
  loop
    v_time := to_char(r.starts_at at time zone 'Europe/London', 'HH24:MI');
    v_where := concat_ws(', ', r.department_name, r.location_name);

    -- Reminder: start still ahead and within the business's window.
    if r.reminder_hours > 0 and r.wants
       and r.starts_at > p_now and r.starts_at <= p_now + make_interval(hours => r.reminder_hours) then
      insert into private.shift_notices_sent (shift_id, kind, starts_at)
      values (r.id, 'reminder', r.starts_at) on conflict do nothing;
      if found then
        v_when := case (r.starts_at at time zone 'Europe/London')::date - (p_now at time zone 'Europe/London')::date
          when 0 then 'at ' || v_time
          when 1 then 'tomorrow at ' || v_time
          else 'on ' || to_char(r.starts_at at time zone 'Europe/London', 'DD/MM/YYYY') || ' at ' || v_time end;
        perform private.notify(r.organisation_id, r.user_id, 'rota.reminder',
          'Your shift starts ' || v_when,
          'Your shift starts ' || v_when || ' (' || v_where || ').',
          '/rota/me', true);
        v_sent := v_sent + 1;
      end if;
    end if;

    -- Not clocked in: started between late_minutes and 6 hours ago, no clock-in from 2 hours before
    -- and not still on the clock at the start.
    if r.late_minutes > 0
       and r.starts_at <= p_now - make_interval(mins => r.late_minutes)
       and r.starts_at >= p_now - interval '6 hours'
       and private.module_enabled(r.organisation_id, 'time_attendance')
       and not exists (
         select 1 from public.time_entries te
         where te.membership_id = r.membership_id
           and (te.clock_in_at between r.starts_at - interval '2 hours' and p_now
                -- still on the clock from earlier (back-to-back shifts)
                or (te.clock_in_at <= r.starts_at and coalesce(te.clock_out_at, p_now) >= r.starts_at))) then
      insert into private.shift_notices_sent (shift_id, kind, starts_at)
      values (r.id, 'late', r.starts_at) on conflict do nothing;
      if found then
        if r.wants then
          perform private.notify(r.organisation_id, r.user_id, 'rota.late',
            'You haven''t clocked in',
            'You haven''t clocked in for your ' || v_time || ' shift (' || v_where || ').',
            '/rota/me', true);
        end if;
        for v_manager in
          select u from private.members_with_permission_in(r.organisation_id, 'time.manage', r.location_id, r.department_id) u
          where u <> r.user_id
        loop
          perform private.notify(r.organisation_id, v_manager, 'rota.late_manager',
            r.person_name || ' hasn''t clocked in',
            r.person_name || ' hasn''t clocked in for their ' || v_time || ' shift (' || v_where || ').',
            '/rota/timesheets', true);
        end loop;
        v_sent := v_sent + 1;
      end if;
    end if;
  end loop;

  delete from private.shift_notices_sent where starts_at < p_now - interval '14 days';
  return v_sent;
end;
$$;
revoke all on function private.shift_notice_sweep(timestamptz) from public, anon, authenticated;

select cron.schedule('shift-notices', '*/10 * * * *', 'select private.shift_notice_sweep()');
