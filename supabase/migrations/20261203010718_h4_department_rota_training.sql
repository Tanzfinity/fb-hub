-- F&B Hub · H4 · Department-scoped rota, training shifts, named assignment
--
-- 1. Department managers plan only their own departments.
--    A rota manager whose assignment at a property is for one or more
--    departments (and who does not hold locations.access_all or
--    departments.access_all) can add, change, remove and publish shifts,
--    templates and staffing levels only in those departments. Property-wide
--    (no department) shifts need a whole-property assignment. Staff still see
--    the published rota as before.
-- 2. A person put on a department's shift by a department-limited manager must
--    work in that department (or across the whole property).
-- 3. Training shifts: shifts.is_training. Paid at the person's normal rate;
--    reported separately from the department's operational labour cost and not
--    counted as cover.

-- 1. Department management rule -----------------------------------------------------
-- True when the signed-in person can plan this department at this property.
-- Unlike can_access_department, a record with no department needs whole-property
-- access (no department on the assignment) or an access_all permission.
create or replace function private.can_manage_department(org uuid, loc uuid, dept uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.organisation_id = org and m.user_id = (select auth.uid()) and m.status = 'active'
      and (
        exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id
                and rp.permission_key in ('locations.access_all', 'departments.access_all'))
        or exists (select 1 from public.employee_assignments ea
                   where ea.membership_id = m.id and ea.location_id = loc
                     and (ea.department_id is null or ea.department_id = dept))
      )
  );
$$;

-- True when the signed-in person plans every department (owner, admin, manager,
-- general or duty manager templates, or a whole-property assignment at loc).
create or replace function private.manages_all_departments(org uuid, loc uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.organisation_id = org and m.user_id = (select auth.uid()) and m.status = 'active'
      and (
        exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id
                and rp.permission_key in ('locations.access_all', 'departments.access_all'))
        or exists (select 1 from public.employee_assignments ea
                   where ea.membership_id = m.id and ea.location_id = loc and ea.department_id is null)
      )
  );
$$;

revoke all on function private.can_manage_department(uuid, uuid, uuid) from public;
revoke all on function private.manages_all_departments(uuid, uuid) from public;
grant execute on function private.can_manage_department(uuid, uuid, uuid) to authenticated;
grant execute on function private.manages_all_departments(uuid, uuid) to authenticated;

-- Shifts: managers see drafts and change shifts only in departments they plan.
drop policy "Rota managers see every shift; staff see the published rota where they work" on public.shifts;
drop policy "Rota managers add shifts" on public.shifts;
drop policy "Rota managers change shifts" on public.shifts;
drop policy "Rota managers remove shifts" on public.shifts;

create policy "Rota managers see their departments' shifts; staff see the published rota where they work"
  on public.shifts for select to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (
      ((select private.has_permission(organisation_id, 'rota.manage'))
        and (select private.can_access_location(organisation_id, location_id))
        and private.can_manage_department(organisation_id, location_id, department_id))
      or (status = 'published' and (
        membership_id = (select private.my_membership(organisation_id))
        or ((select private.has_permission(organisation_id, 'rota.view'))
            and (select private.can_access_location(organisation_id, location_id))
            and private.can_access_department(organisation_id, location_id, department_id))))
    )
  );
create policy "Rota managers add shifts in their departments"
  on public.shifts for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.can_access_location(organisation_id, location_id))
    and private.can_manage_department(organisation_id, location_id, department_id)
  );
create policy "Rota managers change shifts in their departments"
  on public.shifts for update to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.can_access_location(organisation_id, location_id))
    and private.can_manage_department(organisation_id, location_id, department_id)
  )
  with check (
    (select private.can_access_location(organisation_id, location_id))
    and private.can_manage_department(organisation_id, location_id, department_id)
  );
create policy "Rota managers remove shifts in their departments"
  on public.shifts for delete to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.can_access_location(organisation_id, location_id))
    and private.can_manage_department(organisation_id, location_id, department_id)
  );

-- Templates and staffing levels follow the same rule.
drop policy "Rota managers use template shifts for their properties and departments" on public.rota_template_shifts;
create policy "Rota managers use template shifts for the departments they plan"
  on public.rota_template_shifts for all to authenticated
  using (
    exists (
      select 1 from public.rota_templates t
      where t.id = template_id
        and private.can_manage_department(t.organisation_id, t.location_id, department_id)
    )
  )
  with check (
    exists (
      select 1 from public.rota_templates t
      where t.id = template_id and t.organisation_id = rota_template_shifts.organisation_id
        and private.can_manage_department(t.organisation_id, t.location_id, department_id)
        and (department_id is null or exists (
          select 1 from public.departments d where d.id = department_id and d.location_id = t.location_id))
    )
  );

drop policy "Rota managers set staffing levels for their properties and departments" on public.staffing_requirements;
create policy "Rota managers set staffing levels for the departments they plan"
  on public.staffing_requirements for all to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.can_access_location(organisation_id, location_id))
    and private.can_manage_department(organisation_id, location_id, department_id)
  )
  with check (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.can_access_location(organisation_id, location_id))
    and private.can_manage_department(organisation_id, location_id, department_id)
    and (department_id is null or exists (
      select 1 from public.departments d where d.id = department_id and d.location_id = staffing_requirements.location_id))
  );

-- Publishing a week publishes only the departments the manager plans.
create or replace function public.publish_rota(p_organisation_id uuid, p_location_id uuid, p_week_start date)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_from timestamptz;
  v_to timestamptz;
  v_count int;
  v_user uuid;
  v_location text;
begin
  if not (private.module_member(p_organisation_id, 'rota')
          and private.has_permission(p_organisation_id, 'rota.manage')
          and private.can_access_location(p_organisation_id, p_location_id)) then
    raise exception 'You cannot publish this rota.' using errcode = '42501';
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_organisation_id;
  v_from := (p_week_start::timestamp) at time zone v_tz;
  v_to := ((p_week_start + 7)::timestamp) at time zone v_tz;
  select name into v_location from public.locations where id = p_location_id;

  with published as (
    update public.shifts s set status = 'published', published_at = now()
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'draft' and s.starts_at >= v_from and s.starts_at < v_to
      and private.can_manage_department(p_organisation_id, p_location_id, s.department_id)
    returning s.id
  )
  select count(*) into v_count from published;

  for v_user in
    select distinct m.user_id
    from public.shifts s join public.memberships m on m.id = s.membership_id
    where s.organisation_id = p_organisation_id and s.location_id = p_location_id
      and s.status = 'published' and s.published_at = now()  -- published by this call
      and s.starts_at >= v_from and s.starts_at < v_to
  loop
    perform private.notify(p_organisation_id, v_user, 'rota.published',
      format('Your rota for the week of %s is out · %s', to_char(p_week_start, 'DD/MM'), v_location),
      '', '/rota/me');
  end loop;
  return v_count;
end;
$$;

-- 3. Training shifts (column first: the trigger below reads it) ----------------------
alter table public.shifts add column is_training boolean not null default false;
grant insert (is_training), update (is_training) on public.shifts to authenticated;
alter table public.rota_template_shifts add column is_training boolean not null default false;
grant insert (is_training) on public.rota_template_shifts to authenticated;

-- 2. Who can be put on a department's shift -----------------------------------------
create or replace function private.shift_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  if new.membership_id is not null and not private.member_at_location(new.membership_id, new.location_id) then
    raise exception 'That person does not work at this property.' using errcode = 'P0001';
  end if;
  if new.department_id is not null and not exists (
    select 1 from public.departments d where d.id = new.department_id and d.location_id = new.location_id
  ) then
    raise exception 'That department is not at the chosen property.' using errcode = 'P0001';
  end if;
  -- A department-limited manager can only rota people from that department.
  if new.membership_id is not null and new.department_id is not null
     and (select auth.uid()) is not null
     and (tg_op = 'INSERT' or new.membership_id is distinct from old.membership_id
          or new.department_id is distinct from old.department_id)
     and private.has_permission(new.organisation_id, 'rota.manage')
     and not private.manages_all_departments(new.organisation_id, new.location_id) then
    select user_id into v_user from public.memberships where id = new.membership_id;
    if not private.person_can_access_department(new.organisation_id, v_user, new.location_id, new.department_id) then
      raise exception 'That person is not in this department''s team.' using errcode = 'P0001';
    end if;
  end if;
  if new.membership_id is not null and exists (
    select 1 from public.shifts s
    where s.membership_id = new.membership_id and s.id <> new.id
      and tstzrange(s.starts_at, s.ends_at) && tstzrange(new.starts_at, new.ends_at)
  ) then
    raise exception 'This person already has a shift at that time.' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' then
    new.status := 'draft';
    new.published_at := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.shift_before_write() from public;

-- Rota labour cost: training is paid but reported apart from operational cost.
drop function public.labour_cost(uuid, uuid, date, date);
create function public.labour_cost(p_org uuid, p_location uuid, p_from date, p_to date)
returns table (work_date date, cost_pence bigint, costed_shifts int, uncosted_shifts int,
               training_pence bigint, training_minutes int)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'rota') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 31 then
    raise exception 'Choose a period of up to a month.' using errcode = 'P0001';
  end if;
  return query
  with s as (
    select (sh.starts_at at time zone 'Europe/London')::date as d, sh.is_training as tr,
      greatest(0, round(extract(epoch from (sh.ends_at - sh.starts_at)) / 60)::int - sh.break_minutes) as mins,
      r.pay_type as rtype, r.amount_pence as rate
    from public.shifts sh
    left join lateral private.rate_on(sh.membership_id, (sh.starts_at at time zone 'Europe/London')::date) r on true
    where sh.organisation_id = p_org and sh.location_id = p_location and sh.membership_id is not null
      and (sh.starts_at at time zone 'Europe/London')::date between p_from and p_to
  )
  select s.d,
    coalesce(sum(round(s.mins * s.rate / 60.0)) filter (where s.rtype = 'hourly' and not s.tr), 0)::bigint,
    count(*) filter (where s.rtype = 'hourly')::int,
    count(*) filter (where s.rtype is distinct from 'hourly')::int,
    coalesce(sum(round(s.mins * s.rate / 60.0)) filter (where s.rtype = 'hourly' and s.tr), 0)::bigint,
    coalesce(sum(s.mins) filter (where s.tr), 0)::int
  from s group by s.d order by s.d;
end;
$$;
revoke all on function public.labour_cost(uuid, uuid, date, date) from public, anon;
grant execute on function public.labour_cost(uuid, uuid, date, date) to authenticated;

-- Actual (clocked) labour cost, with training clocked against a training shift apart.
drop function public.labour_cost_actual(uuid, uuid, date, date);
create function public.labour_cost_actual(p_org uuid, p_location uuid, p_from date, p_to date)
returns table (work_date date, cost_pence bigint, costed_entries int, uncosted_entries int,
               training_pence bigint)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 31 then
    raise exception 'Choose a period of up to a month.' using errcode = 'P0001';
  end if;
  return query
  with e as (
    select (te.clock_in_at at time zone 'Europe/London')::date as d,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins,
      te.membership_id, coalesce(sh.is_training, false) as tr
    from public.time_entries te
    left join public.shifts sh on sh.id = te.shift_id
    where te.organisation_id = p_org and te.location_id = p_location and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
  )
  select e.d,
    coalesce(sum(round(e.mins * r.amount_pence / 60.0)) filter (where r.pay_type = 'hourly' and not e.tr), 0)::bigint,
    count(*) filter (where r.pay_type = 'hourly')::int,
    count(*) filter (where r.pay_type is distinct from 'hourly')::int,
    coalesce(sum(round(e.mins * r.amount_pence / 60.0)) filter (where r.pay_type = 'hourly' and e.tr), 0)::bigint
  from e
  left join lateral private.rate_on(e.membership_id, e.d) r on true
  group by e.d order by e.d;
end;
$$;
revoke all on function public.labour_cost_actual(uuid, uuid, date, date) from public, anon;
grant execute on function public.labour_cost_actual(uuid, uuid, date, date) to authenticated;

-- Labour cost by property and department, training apart.
drop function public.labour_cost_breakdown(uuid, date, date);
create function public.labour_cost_breakdown(p_org uuid, p_from date, p_to date)
returns table (location_id uuid, department_id uuid, worked_minutes int, cost_pence bigint,
               uncosted_entries int, training_minutes int, training_pence bigint)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Choose a period of up to three months.' using errcode = 'P0001';
  end if;
  return query
  with e as (
    select te.location_id as loc, sh.department_id as dep, te.membership_id,
      coalesce(sh.is_training, false) as tr,
      (te.clock_in_at at time zone 'Europe/London')::date as d,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    left join public.shifts sh on sh.id = te.shift_id
    where te.organisation_id = p_org and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
      and private.can_access_location(p_org, te.location_id)
  )
  select e.loc, e.dep,
    coalesce(sum(e.mins) filter (where not e.tr), 0)::int,
    coalesce(sum(round(e.mins * r.amount_pence / 60.0)) filter (where r.pay_type = 'hourly' and not e.tr), 0)::bigint,
    count(*) filter (where r.pay_type is distinct from 'hourly')::int,
    coalesce(sum(e.mins) filter (where e.tr), 0)::int,
    coalesce(sum(round(e.mins * r.amount_pence / 60.0)) filter (where r.pay_type = 'hourly' and e.tr), 0)::bigint
  from e
  left join lateral private.rate_on(e.membership_id, e.d) r on true
  group by e.loc, e.dep
  order by 4 desc;
end;
$$;
revoke all on function public.labour_cost_breakdown(uuid, date, date) from public, anon;
grant execute on function public.labour_cost_breakdown(uuid, date, date) to authenticated;

-- Payroll export: training minutes and pay shown inside the person's paid time.
drop function public.payroll_export(uuid, date, date, uuid);
create function public.payroll_export(p_org uuid, p_from date, p_to date, p_location uuid default null)
returns table (
  membership_id uuid, full_name text, payroll_id text, pay_type text,
  paid_minutes int, unapproved_entries int, rate_pence int, gross_pence bigint,
  rota_minutes int, contracted_hours numeric, leave_minutes int, leave_pence bigint,
  training_minutes int, training_pence bigint)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 62 then
    raise exception 'Choose a period of up to two months.' using errcode = 'P0001';
  end if;
  perform private.hr_log(p_org, null, 'export_payroll',
    jsonb_build_object('from', p_from, 'to', p_to, 'location', p_location));
  return query
  with entries as (
    select te.membership_id,
      (te.clock_in_at at time zone 'Europe/London')::date as work_date,
      te.status,
      coalesce(sh.is_training, false) as tr,
      greatest(0,
        round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    left join public.shifts sh on sh.id = te.shift_id
    where te.organisation_id = p_org
      and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
      and (p_location is null or te.location_id = p_location)
  ),
  worked as (
    select e.membership_id,
      max(r.pay_type) as rtype,
      coalesce(sum(e.mins) filter (where e.status = 'approved'), 0)::int as mins,
      count(*) filter (where e.status <> 'approved')::int as unapproved,
      max(r.amount_pence) filter (where r.pay_type = 'hourly') as rate,
      coalesce(sum(round(e.mins * r.amount_pence / 60.0))
        filter (where e.status = 'approved' and r.pay_type = 'hourly'), 0)::bigint as gross,
      coalesce(sum(e.mins) filter (where e.status = 'approved' and e.tr), 0)::int as tmins,
      coalesce(sum(round(e.mins * r.amount_pence / 60.0))
        filter (where e.status = 'approved' and e.tr and r.pay_type = 'hourly'), 0)::bigint as tpence
    from entries e
    left join lateral private.rate_on(e.membership_id, e.work_date) r on true
    group by e.membership_id
  ),
  rota as (
    select s.membership_id,
      sum(greatest(0, round(extract(epoch from (s.ends_at - s.starts_at)) / 60)::int - s.break_minutes))::int as mins
    from public.shifts s
    where s.organisation_id = p_org and s.status = 'published' and s.membership_id is not null
      and (s.starts_at at time zone 'Europe/London')::date between p_from and p_to
      and (p_location is null or s.location_id = p_location)
    group by s.membership_id
  ),
  lv as (
    select l.membership_id,
      sum(l.minutes)::int as mins,
      coalesce(sum(round(l.minutes * r.amount_pence * l.multiplier / 60.0))
        filter (where r.pay_type = 'hourly'), 0)::bigint as pence,
      max(r.pay_type) as rtype,
      max(r.amount_pence) filter (where r.pay_type = 'hourly') as rate
    from private.paid_leave_days(p_org, p_from, p_to) l
    left join lateral private.rate_on(l.membership_id, l.leave_date) r on true
    where p_location is null or private.member_at_location(l.membership_id, p_location)
    group by l.membership_id
  ),
  people as (
    select w.membership_id from worked w
    union select r.membership_id from rota r
    union select l.membership_id from lv l
  )
  select m.id,
    coalesce(p.full_name, '')::text,
    sp.payroll_id,
    coalesce(w.rtype, l.rtype, (select r.pay_type from private.rate_on(m.id, p_to) r)),
    coalesce(w.mins, 0),
    coalesce(w.unapproved, 0),
    coalesce(w.rate, l.rate),
    coalesce(w.gross, 0),
    coalesce(ro.mins, 0),
    rp.contracted_hours,
    coalesce(l.mins, 0),
    coalesce(l.pence, 0),
    coalesce(w.tmins, 0),
    coalesce(w.tpence, 0)
  from people x
  join public.memberships m on m.id = x.membership_id and m.organisation_id = p_org
  join public.profiles p on p.id = m.user_id
  left join worked w on w.membership_id = m.id
  left join rota ro on ro.membership_id = m.id
  left join lv l on l.membership_id = m.id
  left join public.rota_people rp on rp.membership_id = m.id
  left join private.staff_personal sp on sp.membership_id = m.id
  order by p.full_name;
end;
$$;
revoke all on function public.payroll_export(uuid, date, date, uuid) from public, anon;
grant execute on function public.payroll_export(uuid, date, date, uuid) to authenticated;

-- Training report: who was rota'd and paid for training, by department.
-- Rota managers see hours for the departments they plan; pay is filled in only
-- for people who may see pay (pay.manage with a verified session), and logged.
create or replace function public.training_report(p_org uuid, p_from date, p_to date)
returns table (shift_id uuid, membership_id uuid, full_name text, location_id uuid, department_id uuid,
               work_date date, rota_minutes int, worked_minutes int, cost_pence bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pay boolean := private.hr_can(p_org, 'pay.manage');
begin
  if not (private.module_member(p_org, 'rota') and private.has_permission(p_org, 'rota.manage')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Choose a period of up to three months.' using errcode = 'P0001';
  end if;
  if v_pay then
    perform private.hr_log(p_org, null, 'view_pay_list',
      jsonb_build_object('report', 'training', 'from', p_from, 'to', p_to));
  end if;
  return query
  with s as (
    select sh.id, sh.membership_id as mid, sh.location_id as loc, sh.department_id as dep,
      (sh.starts_at at time zone 'Europe/London')::date as d,
      greatest(0, round(extract(epoch from (sh.ends_at - sh.starts_at)) / 60)::int - sh.break_minutes) as rmins
    from public.shifts sh
    where sh.organisation_id = p_org and sh.is_training and sh.membership_id is not null
      and (sh.starts_at at time zone 'Europe/London')::date between p_from and p_to
      and private.can_access_location(p_org, sh.location_id)
      and private.can_manage_department(p_org, sh.location_id, sh.department_id)
  ),
  w as (
    select te.shift_id as sid,
      sum(greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))))::int as mins
    from public.time_entries te
    where te.shift_id in (select s.id from s) and te.clock_out_at is not null
    group by te.shift_id
  )
  select s.id, s.mid, coalesce(p.full_name, '')::text, s.loc, s.dep, s.d, s.rmins, w.mins,
    case when v_pay and r.pay_type = 'hourly'
      then round(coalesce(w.mins, s.rmins) * r.amount_pence / 60.0)::bigint end
  from s
  join public.memberships m on m.id = s.mid
  join public.profiles p on p.id = m.user_id
  left join w on w.sid = s.id
  left join lateral private.rate_on(s.mid, s.d) r on v_pay
  order by s.d, p.full_name;
end;
$$;
revoke all on function public.training_report(uuid, date, date) from public, anon;
grant execute on function public.training_report(uuid, date, date) to authenticated;
