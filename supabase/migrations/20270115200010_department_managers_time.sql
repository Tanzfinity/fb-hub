-- Taventra Hub · Department managers do time work for their own departments again (29/12/2026).
-- 20261223220050 narrowed private.require_time_manager() to people who cover the whole property. Its note
-- said that only clocking set-up called it, but adding missing time, "They worked it", timesheets from the
-- rota and the attendance and overtime reports did too, so department managers were refused.
-- Now those six have their own gate, and leave out other departments' shifts, time and people.
-- People who cover the whole property see and do what they did. Setting up clocking does not change.
-- Rollback: docs/rollback/2026-12-29-department-managers-time.sql.

-- The time functions' own gate: a time manager who works at the property. What they may act on there
-- is private.time_in_scope(); setting up clocking stays with private.require_time_manager().
create function private.require_time_worker(p_location uuid)
returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid;
begin
  select organisation_id into v_org from public.locations where id = p_location;
  if v_org is null or not coalesce(private.module_member(v_org, 'time_attendance')
       and private.has_permission(v_org, 'time.manage')
       and private.can_access_location(v_org, p_location), false) then
    raise exception 'You cannot manage time at this property.' using errcode = '42501';
  end if;
  return v_org;
end;
$$;

-- The caller's departments at a property: null for someone who covers all of it.
create function private.time_departments(p_org uuid, p_location uuid)
returns uuid[]
language sql stable security definer set search_path = '' as $$
  select case when not exists (select 1 from private.rls_whole_property_locations() w
                               where w.organisation_id = p_org and w.location_id = p_location)
    then coalesce((select array_agg(a.department_id) from private.rls_department_assignments() a
                   where a.organisation_id = p_org and a.location_id = p_location
                     and a.department_id is not null), '{}'::uuid[]) end;
$$;

-- The department rule of private.can_access_department(), once per question instead of once per row.
-- Time on a department's shift belongs to that department. Time with no department (no shift, or a
-- shift for the whole property) belongs to the departments the person works in at the property.
create function private.time_in_scope(p_membership uuid, p_location uuid, p_department uuid, p_departments uuid[])
returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when p_departments is null then true
    when p_department is not null then p_department = any (p_departments)
    else exists (select 1 from public.employee_assignments ea
                 where ea.membership_id = p_membership and ea.location_id = p_location
                   and ea.department_id = any (p_departments))
  end;
$$;

revoke all on function private.require_time_worker(uuid) from public;
revoke all on function private.time_departments(uuid, uuid) from public;
revoke all on function private.time_in_scope(uuid, uuid, uuid, uuid[]) from public;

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
             and tstzrange(t.clock_in_at, coalesce(t.clock_out_at, now())) && tstzrange(p_in, p_out)) then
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
             and tstzrange(t.clock_in_at, coalesce(t.clock_out_at, now())) && tstzrange(v_shift.starts_at, v_shift.ends_at)) then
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

create or replace function public.create_timesheets_from_shifts(p_location uuid, p_week date, p_shift_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.require_time_worker(p_location);
  v_count integer := 0;
  r record;
begin
  if coalesce(array_length(p_shift_ids, 1), 0) > 500 then
    raise exception 'Choose up to 500 shifts at a time.' using errcode = 'P0001';
  end if;
  for r in
    select c.* from public.rota_timesheet_candidates(p_location, p_week) c
    where c.state = 'create' and c.shift_id = any (p_shift_ids)
  loop
    insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at,
      clock_out_at, method, status, break_minutes_override, manager_note, edited_by, edited_at)
    values (v_org, p_location, r.membership_id, r.shift_id, r.starts_at, r.ends_at, 'manager', 'completed',
      r.break_minutes, 'From the published rota', (select auth.uid()), now());
    v_count := v_count + 1;
  end loop;
  return v_count;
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
                     and tstzrange(t.clock_in_at, coalesce(t.clock_out_at, now())) && tstzrange(s.starts_at, s.ends_at)) then 'overlap'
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

create or replace function public.attendance_summary(p_location uuid, p_from date, p_to date, p_grace integer DEFAULT 5)
 RETURNS TABLE(membership_id uuid, full_name text, shifts integer, late_count integer, late_minutes integer, early_count integer, no_shows integer, recorded_absences integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.require_time_worker(p_location);
  v_depts uuid[] := private.time_departments(v_org, p_location);
begin
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Choose a period of up to three months.' using errcode = 'P0001';
  end if;
  p_grace := least(greatest(coalesce(p_grace, 5), 0), 60);
  return query
  with s as (
    select sh.id, sh.membership_id, sh.starts_at, sh.ends_at,
      (select te.clock_in_at from public.time_entries te where te.shift_id = sh.id order by te.clock_in_at limit 1) as cin,
      (select te.clock_out_at from public.time_entries te where te.shift_id = sh.id order by te.clock_in_at desc limit 1) as cout,
      exists (select 1 from public.time_entries te where te.shift_id = sh.id) as clocked,
      exists (select 1 from public.leave_requests lr where lr.membership_id = sh.membership_id
              and lr.status = 'approved'
              and (sh.starts_at at time zone 'Europe/London')::date between lr.starts_on and lr.ends_on) as on_leave
    from public.shifts sh
    where sh.organisation_id = v_org and sh.location_id = p_location and sh.status = 'published'
      and sh.membership_id is not null and sh.ends_at < now()
      and (sh.starts_at at time zone 'Europe/London')::date between p_from and p_to
      and (private.can_view_member(sh.membership_id, 'time.manage') or private.can_manage_visitor(sh.membership_id, 'time.manage', p_location))
      and private.time_in_scope(sh.membership_id, p_location, sh.department_id, v_depts)
  ), agg as (
    select s.membership_id,
      count(*) filter (where not s.on_leave)::int as shifts,
      count(*) filter (where s.cin > s.starts_at + make_interval(mins => p_grace))::int as late_count,
      coalesce(sum(round(extract(epoch from (s.cin - s.starts_at)) / 60))
        filter (where s.cin > s.starts_at + make_interval(mins => p_grace)), 0)::int as late_minutes,
      count(*) filter (where s.cout is not null and s.cout < s.ends_at - make_interval(mins => p_grace))::int as early_count,
      count(*) filter (where not s.clocked and not s.on_leave)::int as no_shows
    from s group by s.membership_id
  )
  select agg.membership_id, private.person_name(p.preferred_name, p.full_name),
    agg.shifts, agg.late_count, agg.late_minutes, agg.early_count, agg.no_shows,
    (select case when private.can_view_member(agg.membership_id, 'time.manage') then count(*) end from public.leave_requests lr join public.leave_types lt on lt.id = lr.leave_type_id
     where lr.membership_id = agg.membership_id and lr.status = 'approved' and lt.attendance_kind is not null
       and lr.starts_on <= p_to and lr.ends_on >= p_from)::int
  from agg
  join public.memberships m on m.id = agg.membership_id
  join public.profiles p on p.id = m.user_id
  order by agg.no_shows desc, agg.late_count desc, 2, 1;
end;
$function$;

create or replace function public.overtime_summary(p_location uuid, p_from date, p_to date)
 RETURNS TABLE(membership_id uuid, full_name text, week_start date, worked_minutes integer, contracted_hours numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.require_time_worker(p_location);
  v_depts uuid[] := private.time_departments(v_org, p_location);
begin
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Choose a period of up to three months.' using errcode = 'P0001';
  end if;
  return query
  with e as (
    select te.membership_id,
      date_trunc('week', (te.clock_in_at at time zone 'Europe/London'))::date as wk,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    where te.organisation_id = v_org and te.location_id = p_location and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
      and (private.can_view_member(te.membership_id, 'time.manage') or private.can_manage_visitor(te.membership_id, 'time.manage', p_location))
      and private.time_in_scope(te.membership_id, p_location,
            (select s.department_id from public.shifts s where s.id = te.shift_id), v_depts)
  )
  select e.membership_id, private.person_name(p.preferred_name, p.full_name), e.wk,
    sum(e.mins)::int, rp.contracted_hours
  from e
  join public.memberships m on m.id = e.membership_id
  join public.profiles p on p.id = m.user_id
  left join public.rota_people rp on rp.membership_id = e.membership_id
    and private.can_view_member(e.membership_id, 'time.manage')
  group by e.membership_id, p.preferred_name, p.full_name, e.wk, rp.contracted_hours
  order by 3, 2, 1;
end;
$function$;
