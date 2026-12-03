-- F&B Hub · Stage H3b: automatic approval, payroll checks, paid leave in the payroll
-- export, clocked labour cost, and "they worked it" for a shift nobody clocked.

-- Automatic approval per property ---------------------------------------------------
alter table public.clock_settings
  add column auto_approve boolean not null default false,
  add column auto_approve_minutes int not null default 5 check (auto_approve_minutes between 0 and 30);
grant select (auto_approve, auto_approve_minutes) on public.clock_settings to authenticated;
grant insert (auto_approve, auto_approve_minutes) on public.clock_settings to authenticated;
grant update (auto_approve, auto_approve_minutes) on public.clock_settings to authenticated;

alter table public.time_entries add column auto_approved boolean not null default false;
comment on column public.time_entries.auto_approved is
  'Approved automatically at clock-out because it matched the rota within the property''s tolerance.';
grant select (auto_approved) on public.time_entries to authenticated;

-- True when a just-finished entry matches its published shift closely enough to approve
-- without a manager: the property allows it, times are within the tolerance at both ends,
-- paid time is within the tolerance, the Working Time break was taken and the person
-- clocked at the property.
create or replace function private.auto_approvable(e public.time_entries)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tol int;
  v_shift public.shifts;
  v_breaks int;
  v_worked int;
begin
  select case when cs.auto_approve then cs.auto_approve_minutes end into v_tol
    from public.clock_settings cs where cs.location_id = e.location_id;
  if v_tol is null or e.shift_id is null or e.clock_out_at is null or e.in_outside or e.out_outside then
    return false;
  end if;
  select * into v_shift from public.shifts s where s.id = e.shift_id and s.status = 'published';
  if v_shift.id is null or v_shift.membership_id is distinct from e.membership_id then
    return false;
  end if;
  v_breaks := coalesce(e.break_minutes_override,
    (select coalesce(sum(round(extract(epoch from b.ended_at - b.started_at) / 60)), 0)::int
       from public.time_breaks b where b.entry_id = e.id and b.ended_at is not null));
  v_worked := round(extract(epoch from e.clock_out_at - e.clock_in_at) / 60)::int;
  return abs(extract(epoch from e.clock_in_at - v_shift.starts_at) / 60) <= v_tol
    and abs(extract(epoch from e.clock_out_at - v_shift.ends_at) / 60) <= v_tol
    and abs((v_worked - v_breaks)
            - (round(extract(epoch from v_shift.ends_at - v_shift.starts_at) / 60)::int - v_shift.break_minutes)) <= v_tol
    and (v_worked <= 360 or v_breaks >= 20);
end;
$$;
revoke all on function private.auto_approvable(public.time_entries) from public, anon, authenticated;

-- Same as before, plus automatic approval when someone clocks out.
create or replace function private.time_entry_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'approved' then
    raise exception 'This timesheet entry has been approved and cannot be changed.' using errcode = 'P0001';
  end if;
  -- Clocking functions run with this flag; everything else is a manager's correction.
  if coalesce(current_setting('fbhub.clocking', true), '') = 'on' then
    if old.clock_out_at is null and new.clock_out_at is not null and private.auto_approvable(new) then
      new.status := 'approved';
      new.auto_approved := true;
      new.approved_by := null;
      new.approved_at := now();
    end if;
    return new;
  end if;
  if new.status = 'open' and old.status <> 'open' then
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;
  if new.clock_in_at is distinct from old.clock_in_at or new.clock_out_at is distinct from old.clock_out_at
     or new.break_minutes_override is distinct from old.break_minutes_override then
    if old.clock_out_at is null and new.clock_out_at is null then
      raise exception 'Wait until they clock out before correcting this entry.' using errcode = 'P0001';
    end if;
    new.original_clock_in_at := coalesce(old.original_clock_in_at, old.clock_in_at);
    new.original_clock_out_at := coalesce(old.original_clock_out_at, old.clock_out_at);
    new.edited_by := (select auth.uid());
    new.edited_at := now();
    if new.status = 'open' then new.status := 'completed'; end if;
  end if;
  if new.status = 'approved' then
    if new.clock_out_at is null then
      raise exception 'Only finished entries can be approved.' using errcode = 'P0001';
    end if;
    if new.membership_id = private.my_membership(new.organisation_id) then
      raise exception 'Someone else must approve your own timesheet.' using errcode = 'P0001';
    end if;
    new.approved_by := (select auth.uid());
    new.approved_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.time_entry_before_update() from public;

-- "They worked it": a manager adds the time for a published shift nobody clocked,
-- using the shift's times and break, linked to the shift.
create or replace function public.add_time_for_shift(p_shift uuid, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift public.shifts;
  v_org uuid;
  v_id uuid;
begin
  select * into v_shift from public.shifts where id = p_shift;
  if v_shift.id is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_org := private.require_time_manager(v_shift.location_id);
  if v_shift.status <> 'published' or v_shift.membership_id is null then
    raise exception 'Only published shifts with someone on them can be added.' using errcode = 'P0001';
  end if;
  if v_shift.ends_at > now() then
    raise exception 'Wait until the shift has finished.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.time_entries t where t.shift_id = v_shift.id) then
    raise exception 'This shift already has time recorded.' using errcode = 'P0001';
  end if;
  if not private.can_manage_member(v_shift.membership_id, 'time.manage') then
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
$$;
revoke all on function public.add_time_for_shift(uuid, text) from public, anon;
grant execute on function public.add_time_for_shift(uuid, text) to authenticated;

-- Paid leave hours on each day of a period ------------------------------------------
-- Every weekday (Monday to Friday) of the leave counts as a day; leave that falls only
-- at a weekend counts each of its days. Hours a day: the figure on the leave, else
-- contracted hours ÷ 5, else the business default (private.leave_day_hours).
create or replace function private.paid_leave_days(p_org uuid, p_from date, p_to date)
returns table (membership_id uuid, leave_date date, minutes int, multiplier numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select lr.membership_id, d::date,
    round(coalesce(lr.hours_per_day, private.leave_day_hours(lr.membership_id)) * 60)::int,
    lt.pay_multiplier
  from public.leave_requests lr
  join public.leave_types lt on lt.id = lr.leave_type_id
  cross join lateral generate_series(greatest(lr.starts_on, p_from), least(lr.ends_on, p_to), interval '1 day') d
  where lr.organisation_id = p_org
    and lr.status = 'approved'
    and lt.pay_type = 'paid'
    and lr.starts_on <= p_to and lr.ends_on >= p_from
    and (extract(isodow from d) < 6
         or not exists (select 1 from generate_series(lr.starts_on, lr.ends_on, interval '1 day') w
                        where extract(isodow from w) < 6));
$$;
revoke all on function private.paid_leave_days(uuid, date, date) from public, anon, authenticated;

-- Payroll export, now with rota hours, contracted hours and paid leave -------------
drop function public.payroll_export(uuid, date, date, uuid);
create function public.payroll_export(p_org uuid, p_from date, p_to date, p_location uuid default null)
returns table (
  membership_id uuid, full_name text, payroll_id text, pay_type text,
  paid_minutes int, unapproved_entries int, rate_pence int, gross_pence bigint,
  rota_minutes int, contracted_hours numeric, leave_minutes int, leave_pence bigint)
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
      greatest(0,
        round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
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
        filter (where e.status = 'approved' and r.pay_type = 'hourly'), 0)::bigint as gross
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
    coalesce(l.pence, 0)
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

-- Ready for payroll? ---------------------------------------------------------------
-- 'block' stops the CSV export; 'warn' is for a manager to look at.
create or replace function public.payroll_checks(p_org uuid, p_from date, p_to date, p_location uuid default null)
returns table (severity text, check_key text, membership_id uuid, full_name text, work_date date, detail int)
language plpgsql
stable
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
  return query
  with e as (
    select te.*, (te.clock_in_at at time zone 'Europe/London')::date as d,
      coalesce(te.break_minutes_override,
        (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
         from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null)) as brk
    from public.time_entries te
    where te.organisation_id = p_org
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
      and (p_location is null or te.location_id = p_location)
  ),
  issues as (
    -- Still clocked in.
    select 'block'::text as sev, 'not_clocked_out'::text as k, e.membership_id as mid, e.d as day, null::int as n
      from e where e.clock_out_at is null
    union all
    -- Finished but not approved (one line per person).
    select 'block', 'unapproved', e.membership_id, null, count(*)::int
      from e where e.status = 'completed' group by e.membership_id
    union all
    -- Approved hours or paid leave but no pay rate on the day.
    select 'block', 'no_rate', x.mid, min(x.day), count(*)::int from (
      select e.membership_id as mid, e.d as day from e where e.status = 'approved'
      union all
      select l.membership_id, l.leave_date from private.paid_leave_days(p_org, p_from, p_to) l
       where p_location is null or private.member_at_location(l.membership_id, p_location)
    ) x
    where not exists (select 1 from private.rate_on(x.mid, x.day) r where r.membership_id is not null)
    group by x.mid
    union all
    -- Worked time differs from the shift by more than 30 minutes.
    select 'warn', 'variance', e.membership_id, e.d,
      ((round(extract(epoch from e.clock_out_at - e.clock_in_at) / 60)::int - e.brk)
       - (round(extract(epoch from s.ends_at - s.starts_at) / 60)::int - s.break_minutes))::int
      from e join public.shifts s on s.id = e.shift_id
      where e.clock_out_at is not null
        and abs((round(extract(epoch from e.clock_out_at - e.clock_in_at) / 60)::int - e.brk)
                - (round(extract(epoch from s.ends_at - s.starts_at) / 60)::int - s.break_minutes)) > 30
    union all
    -- Time worked without a shift on the rota.
    select 'warn', 'not_on_rota', e.membership_id, e.d, null from e where e.shift_id is null and e.method <> 'manager'
    union all
    -- More than 6 hours with under 20 minutes' break (Working Time Regulations).
    select 'warn', 'short_break', e.membership_id, e.d, e.brk
      from e where e.clock_out_at is not null
        and extract(epoch from e.clock_out_at - e.clock_in_at) > 6 * 3600 and e.brk < 20
    union all
    -- A finished published shift with no time and no approved leave that day.
    select 'warn', 'no_timesheet', s.membership_id, (s.starts_at at time zone 'Europe/London')::date, null
      from public.shifts s
      where s.organisation_id = p_org and s.status = 'published' and s.membership_id is not null
        and s.ends_at < now()
        and (s.starts_at at time zone 'Europe/London')::date between p_from and p_to
        and (p_location is null or s.location_id = p_location)
        and not exists (select 1 from public.time_entries t where t.membership_id = s.membership_id
                        and (t.shift_id = s.id or tstzrange(t.clock_in_at, coalesce(t.clock_out_at, now()))
                                                   && tstzrange(s.starts_at, s.ends_at)))
        and not exists (select 1 from public.leave_requests lr where lr.membership_id = s.membership_id
                        and lr.status = 'approved'
                        and (s.starts_at at time zone 'Europe/London')::date between lr.starts_on and lr.ends_on)
  )
  select i.sev, i.k, i.mid, coalesce(p.full_name, '')::text, i.day, i.n
  from issues i
  join public.memberships m on m.id = i.mid
  join public.profiles p on p.id = m.user_id
  order by case i.sev when 'block' then 0 else 1 end, p.full_name, i.day nulls first;
end;
$$;
revoke all on function public.payroll_checks(uuid, date, date, uuid) from public, anon;
grant execute on function public.payroll_checks(uuid, date, date, uuid) to authenticated;

-- Clocked labour cost per day (hourly staff, finished entries), totals only -------
create or replace function public.labour_cost_actual(p_org uuid, p_location uuid, p_from date, p_to date)
returns table (work_date date, cost_pence bigint, costed_entries int, uncosted_entries int)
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
      te.membership_id
    from public.time_entries te
    where te.organisation_id = p_org and te.location_id = p_location and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
  )
  select e.d,
    coalesce(sum(round(e.mins * r.amount_pence / 60.0)) filter (where r.pay_type = 'hourly'), 0)::bigint,
    count(*) filter (where r.pay_type = 'hourly')::int,
    count(*) filter (where r.pay_type is distinct from 'hourly')::int
  from e
  left join lateral private.rate_on(e.membership_id, e.d) r on true
  group by e.d order by e.d;
end;
$$;
revoke all on function public.labour_cost_actual(uuid, uuid, date, date) from public, anon;
grant execute on function public.labour_cost_actual(uuid, uuid, date, date) to authenticated;
