-- Taventra Hub · A forgotten clock-out no longer stops someone clocking in (29/12/2026).
-- An entry open for more than 24 hours could not be closed (time_entries_check1) and blocked every new
-- clock-in until a manager corrected it, on the phone and on the tablet. Now the new clock-in goes through,
-- the old entry is marked no_clock_out and the time managers are told. It has no finish time, so it is not
-- paid and payroll_checks still blocks on it, until a manager adds one. No finish time is ever made up.
-- Test: supabase/tests/time_corrections_test.sql.
-- Rollback: docs/rollback/2026-12-29-forgotten-clock-out.sql.

alter table public.time_entries add column no_clock_out boolean not null default false;
comment on column public.time_entries.no_clock_out is
  'The person clocked in again without ever clocking out of this one. Kept after a manager adds the finish time.';

-- One running entry per person, as before; an unfinished one left behind no longer counts as running.
create unique index time_entries_one_running_idx on public.time_entries (membership_id)
  where clock_out_at is null and not no_clock_out;
drop index public.time_entries_one_open_idx;

-- The time an entry takes up, for "does this overlap?". A running entry lasts until now. One that nobody
-- clocked out of takes up only its start: when it ended is not known, and the check is made again when a
-- manager puts the finish time in.
create function private.time_entry_range(t public.time_entries)
returns tstzrange
language sql stable set search_path = '' as $$
  select tstzrange(t.clock_in_at, coalesce(t.clock_out_at,
    case when t.no_clock_out or t.clock_in_at < now() - interval '24 hours'
         then t.clock_in_at + interval '1 minute' else greatest(now(), t.clock_in_at + interval '1 minute') end));
$$;
revoke all on function private.time_entry_range(public.time_entries) from public;

create or replace function private.clock_state(p_membership uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((
    select jsonb_build_object(
      'state', case when exists (select 1 from public.time_breaks b where b.entry_id = e.id and b.ended_at is null)
                    then 'break' else 'in' end,
      'entry_id', e.id, 'clock_in_at', e.clock_in_at, 'location_id', e.location_id)
    from public.time_entries e where e.membership_id = p_membership and e.clock_out_at is null
      and not e.no_clock_out and e.clock_in_at >= now() - interval '24 hours'
  ), jsonb_build_object('state', 'out')
     -- Never clocked out, more than 24 hours ago, and not clocked in since: said once, at the next clock-in.
     || coalesce((select jsonb_build_object('missed', e.clock_in_at) from public.time_entries e
                  where e.membership_id = p_membership and e.clock_out_at is null and not e.no_clock_out
                    and e.clock_in_at < now() - interval '24 hours'), '{}'::jsonb));
$function$;

create or replace function private.kiosk_person(p_membership uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'name', split_part(coalesce(p.preferred_name, p.full_name, 'Team member'), ' ', 1)
            || coalesce(' ' || nullif(left(split_part(coalesce(p.full_name, ''), ' ', 2), 1), '') || '.', ''),
    'state', s ->> 'state',
    'since', s ->> 'clock_in_at',
    'missed', s ->> 'missed',
    'break_since', (select b.started_at from public.time_breaks b
                    where b.entry_id = (s ->> 'entry_id')::uuid and b.ended_at is null))
  from public.memberships m
  join public.profiles p on p.id = m.user_id
  cross join lateral private.clock_state(m.id) s
  where m.id = p_membership;
$function$;

create or replace function private.clock_do(p_org uuid, p_location uuid, p_membership uuid, p_action text, p_method text, p_lat double precision, p_lng double precision, p_accuracy double precision)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_settings public.clock_settings;
  v_entry public.time_entries;
  v_shift public.shifts;
  v_distance int;
  v_outside boolean := false;
  v_user uuid;
  v_name text;
  v_place text;
  v_late int;
  v_breaks int;
  v_worked numeric;
  v_missed public.time_entries;
begin
  if not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Clocking is not switched on for this business.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.memberships m where m.id = p_membership and m.organisation_id = p_org and m.status = 'active')
     or not private.member_at_location(p_membership, p_location) then
    raise exception 'You do not work at this property.' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.memberships m join public.role_permissions rp on rp.role_id = m.role_id
    where m.id = p_membership and rp.permission_key = 'time.clock'
  ) then
    raise exception 'Your role does not use clocking.' using errcode = 'P0001';
  end if;
  select * into v_settings from public.clock_settings where location_id = p_location and organisation_id = p_org;
  if v_settings.location_id is null or v_settings.method <> p_method then
    raise exception 'Clocking is set up differently at this property.' using errcode = 'P0001';
  end if;
  if p_lat is not null and p_lng is not null and v_settings.latitude is not null then
    v_distance := private.distance_m(p_lat, p_lng, v_settings.latitude, v_settings.longitude);
    v_outside := v_distance > v_settings.radius_m + least(coalesce(p_accuracy, 0), 500);
  end if;
  select private.person_name(p.preferred_name, p.full_name) into v_name
    from public.memberships m join public.profiles p on p.id = m.user_id where m.id = p_membership;
  select name into v_place from public.locations where id = p_location;
  select * into v_entry from public.time_entries
    where membership_id = p_membership and clock_out_at is null and not no_clock_out;
  -- An entry can last 24 hours. After that it cannot be clocked out of, so it must not stop a new start.
  if v_entry.clock_in_at < now() - interval '24 hours' then
    v_missed := v_entry;
    v_entry := null;
  end if;

  perform set_config('fbhub.clocking', 'on', true);

  if p_action = 'in' then
    if v_entry.id is not null then
      raise exception 'You are already clocked in.' using errcode = 'P0001';
    end if;
    if v_missed.id is not null then
      -- No finish time is made up: it stays unfinished and unpaid until a manager puts one in.
      update public.time_entries set no_clock_out = true where id = v_missed.id;
      select * into v_shift from public.shifts where id = v_missed.shift_id;
      for v_user in select * from private.members_with_permission_in(p_org, 'time.manage', v_missed.location_id, v_shift.department_id) loop
        perform private.notify(p_org, v_user, 'time.no_clock_out',
          format('%s did not clock out on %s', coalesce(v_name, 'A team member'),
                 to_char(v_missed.clock_in_at at time zone 'Europe/London', 'DD/MM/YYYY')),
          'Add the time they finished. Until then that day is not paid.',
          '/rota/timesheets?week=' || date_trunc('week', v_missed.clock_in_at at time zone 'Europe/London')::date);
      end loop;
      v_shift := null;
    end if;
    select s.* into v_shift from public.shifts s
    where s.membership_id = p_membership and s.location_id = p_location and s.status = 'published'
      and s.starts_at between now() - interval '4 hours' and now() + interval '4 hours'
      and not exists (select 1 from public.time_entries t where t.shift_id = s.id)
    order by abs(extract(epoch from s.starts_at - now()))
    limit 1;
    insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, method,
      in_latitude, in_longitude, in_accuracy_m, in_distance_m, in_outside)
    values (p_org, p_location, p_membership, v_shift.id, now(), p_method,
      p_lat, p_lng, round(p_accuracy)::int, v_distance, v_outside)
    returning * into v_entry;
    v_late := case when v_shift.id is not null then floor(extract(epoch from now() - v_shift.starts_at) / 60)::int end;
    if v_late is not null and v_late > 5 then
      for v_user in select * from private.members_with_permission_in(p_org, 'time.manage', p_location, v_shift.department_id) loop
        perform private.notify(p_org, v_user, 'time.late',
          format('%s clocked in %s minutes late at %s', coalesce(v_name, 'A team member'), v_late, v_place), '', '/rota/timesheets');
      end loop;
    end if;
    if v_outside then
      for v_user in select * from private.members_with_permission_in(p_org, 'time.manage', p_location, v_shift.department_id) loop
        perform private.notify(p_org, v_user, 'time.outside',
          format('%s clocked in %s m away from %s', coalesce(v_name, 'A team member'), v_distance, v_place), '', '/rota/timesheets');
      end loop;
    end if;
  elsif p_action in ('break_start', 'break_end', 'out') then
    if v_missed.id is not null then
      raise exception 'You did not clock out last time, and that was more than 24 hours ago. Clock in to start now. Your manager will add the time you finished.' using errcode = 'P0001';
    end if;
    if v_entry.id is null then
      raise exception 'You are not clocked in.' using errcode = 'P0001';
    end if;
    if v_entry.location_id <> p_location then
      raise exception 'You are clocked in at another property.' using errcode = 'P0001';
    end if;
    if p_action = 'break_start' then
      if exists (select 1 from public.time_breaks where entry_id = v_entry.id and ended_at is null) then
        raise exception 'You are already on a break.' using errcode = 'P0001';
      end if;
      insert into public.time_breaks (organisation_id, entry_id, started_at) values (p_org, v_entry.id, now());
    elsif p_action = 'break_end' then
      update public.time_breaks set ended_at = now() where entry_id = v_entry.id and ended_at is null;
      if not found then
        raise exception 'You are not on a break.' using errcode = 'P0001';
      end if;
    else
      update public.time_breaks set ended_at = now() where entry_id = v_entry.id and ended_at is null;
      update public.time_entries set clock_out_at = now(), status = 'completed',
        out_latitude = p_lat, out_longitude = p_lng, out_accuracy_m = round(p_accuracy)::int,
        out_distance_m = v_distance, out_outside = v_outside
      where id = v_entry.id;
      select coalesce(sum(extract(epoch from b.ended_at - b.started_at)) / 60, 0)::int into v_breaks
        from public.time_breaks b where b.entry_id = v_entry.id;
      v_worked := extract(epoch from now() - v_entry.clock_in_at) / 3600.0;
      if v_worked > 6 and v_breaks < 20 then
        select * into v_shift from public.shifts where id = v_entry.shift_id;
        for v_user in select * from private.members_with_permission_in(p_org, 'time.manage', p_location, v_shift.department_id) loop
          perform private.notify(p_org, v_user, 'time.missed_break',
            format('%s worked %s hours with %s minutes of break at %s', coalesce(v_name, 'A team member'),
                   round(v_worked, 1), v_breaks, v_place), '', '/rota/timesheets');
        end loop;
      end if;
    end if;
  else
    raise exception 'Unknown clock action.' using errcode = 'P0001';
  end if;

  perform set_config('fbhub.clocking', 'off', true);
  return private.clock_state(p_membership)
    || jsonb_build_object('name', v_name, 'distance_m', v_distance, 'outside', v_outside);
end;
$function$;

create or replace function private.shift_notice_sweep(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      private.person_name(p.preferred_name, p.full_name) as person_name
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
                or (te.clock_in_at <= r.starts_at and coalesce(te.clock_out_at, p_now) >= r.starts_at
                    -- (a clock-out forgotten more than 24 hours ago is not "still on the clock")
                    and (te.clock_out_at is not null
                         or (not te.no_clock_out and te.clock_in_at >= p_now - interval '24 hours'))))) then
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
$function$;

create or replace function public.add_time_entry(p_membership uuid, p_location uuid, p_in timestamp with time zone, p_out timestamp with time zone, p_break_minutes integer, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.require_time_worker(p_location);
  v_id uuid;
begin
  if not (private.can_manage_member(p_membership, 'time.manage')
          or private.can_manage_visitor(p_membership, 'time.manage', p_location))
     or not private.time_in_scope(p_membership, p_location, null, private.time_departments(v_org, p_location))
     or not private.member_at_location(p_membership, p_location) then
    raise exception 'You cannot add time for this person here.' using errcode = 'P0001';
  end if;
  if p_out <= p_in or p_out - p_in > interval '24 hours' or p_out > now() then
    raise exception 'Check the start and finish times.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.time_entries t where t.membership_id = p_membership
             and private.time_entry_range(t) && tstzrange(p_in, p_out)) then
    raise exception 'This overlaps time they already have.' using errcode = 'P0001';
  end if;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method,
    status, break_minutes_override, manager_note, edited_by, edited_at)
  values (v_org, p_location, p_membership, p_in, p_out, 'manager', 'completed',
    greatest(0, least(coalesce(p_break_minutes, 0), 600)), nullif(trim(coalesce(p_note, '')), ''),
    (select auth.uid()), now())
  returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.add_time_for_shift(p_shift uuid, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_shift public.shifts;
  v_org uuid;
  v_id uuid;
begin
  select * into v_shift from public.shifts where id = p_shift;
  if v_shift.id is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_org := private.require_time_worker(v_shift.location_id);
  if v_shift.status <> 'published' or v_shift.membership_id is null then
    raise exception 'Only published shifts with someone on them can be added.' using errcode = 'P0001';
  end if;
  if v_shift.ends_at > now() then
    raise exception 'Wait until the shift has finished.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.time_entries t where t.shift_id = v_shift.id) then
    raise exception 'This shift already has time recorded.' using errcode = 'P0001';
  end if;
  if not (private.can_manage_member(v_shift.membership_id, 'time.manage')
          or private.can_manage_visitor(v_shift.membership_id, 'time.manage', v_shift.location_id))
     or not private.time_in_scope(v_shift.membership_id, v_shift.location_id, v_shift.department_id,
                                  private.time_departments(v_org, v_shift.location_id)) then
    raise exception 'You cannot add time for this person here.' using errcode = 'P0001';
  end if;
  if v_shift.membership_id = private.my_membership(v_org) then
    raise exception 'Someone else must add your own time.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.time_entries t where t.membership_id = v_shift.membership_id
             and private.time_entry_range(t) && tstzrange(v_shift.starts_at, v_shift.ends_at)) then
    raise exception 'This overlaps time they already have.' using errcode = 'P0001';
  end if;
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, clock_out_at,
    method, status, break_minutes_override, manager_note, edited_by, edited_at)
  values (v_org, v_shift.location_id, v_shift.membership_id, v_shift.id, v_shift.starts_at, v_shift.ends_at,
    'manager', 'completed', v_shift.break_minutes,
    coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Worked as rostered (added by a manager)'),
    (select auth.uid()), now())
  returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.rota_timesheet_candidates(p_location uuid, p_week date)
 RETURNS TABLE(shift_id uuid, membership_id uuid, starts_at timestamp with time zone, ends_at timestamp with time zone, break_minutes integer, state text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.require_time_worker(p_location);
  v_from timestamptz := (p_week::timestamp) at time zone 'Europe/London';
  v_to timestamptz := ((p_week + 7)::timestamp) at time zone 'Europe/London';
  v_depts uuid[] := private.time_departments(v_org, p_location);
begin
  if extract(isodow from p_week) <> 1 then
    raise exception 'Choose a week starting on a Monday.' using errcode = 'P0001';
  end if;
  return query
    select s.id, s.membership_id, s.starts_at, s.ends_at, s.break_minutes,
      case
        when exists (select 1 from public.time_entries t where t.shift_id = s.id) then 'has_entry'
        when exists (select 1 from public.time_entries t where t.membership_id = s.membership_id
                     and private.time_entry_range(t) && tstzrange(s.starts_at, s.ends_at)) then 'overlap'
        else 'create'
      end
    from public.shifts s
    where s.organisation_id = v_org
      and s.location_id = p_location
      and s.status = 'published'
      and s.membership_id is not null
      and s.starts_at >= v_from and s.starts_at < v_to
      and s.ends_at <= now()
      and (private.can_manage_member(s.membership_id, 'time.manage') or private.can_manage_visitor(s.membership_id, 'time.manage', p_location))
      and private.time_in_scope(s.membership_id, p_location, s.department_id, v_depts)
    order by s.starts_at;
end;
$function$;
