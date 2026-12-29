-- Taventra Hub · Payroll export and checks only for the people the caller covers (owner approved 29/12/2026).
-- Someone limited to certain properties gets the rows of people who work there, with all of those people's
-- time (also at another property, because they are paid once), and may only ask for their own properties.
-- The training report leaves the cost empty for anyone else. People with every property: as before.
-- Test: supabase/tests/hr_property_limits_test.sql.
-- Rollback: docs/rollback/2026-12-29-payroll-property-limits.sql.

create or replace function public.payroll_export(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS TABLE(membership_id uuid, full_name text, payroll_id text, pay_type text, paid_minutes integer, unapproved_entries integer, rate_pence integer, gross_pence bigint, rota_minutes integer, contracted_hours numeric, leave_minutes integer, leave_pence bigint, training_minutes integer, training_pence bigint, holiday_basis text, rolled_up_pence bigint, sick_days integer, ssp_days integer, ssp_estimate_pence bigint, ssp_notes text[], salary_period_pence bigint, holiday_rate_pence integer, holiday_weeks integer, holiday_pence bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_location is not null and not coalesce(private.can_access_location(p_org, p_location), false) then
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
      -- Review C (I5): rolled-up holiday pay as it applied on the day worked.
      (private.rolled_up_on(p_org, (te.clock_in_at at time zone 'Europe/London')::date)
       and private.holiday_basis(te.membership_id, (te.clock_in_at at time zone 'Europe/London')::date) = 'irregular') as rolled,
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
        filter (where e.status = 'approved' and e.tr and r.pay_type = 'hourly'), 0)::bigint as tpence,
      coalesce(sum(round(e.mins * r.amount_pence / 60.0))
        filter (where e.status = 'approved' and e.rolled and r.pay_type = 'hourly'), 0)::bigint as rgross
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
      max(r.amount_pence) filter (where r.pay_type = 'hourly') as rate,
      -- Irregular-hours staff paid by the hour and not on rolled-up holiday pay that day: their
      -- paid leave is priced at the 52-week average (minutes × multiplier).
      coalesce(sum(l.minutes * l.multiplier) filter (where r.pay_type = 'hourly'
        and private.holiday_basis(l.membership_id, l.leave_date) = 'irregular'
        and not private.rolled_up_on(p_org, l.leave_date)), 0) as hmins
    from private.paid_leave_days(p_org, p_from, p_to) l
    left join lateral private.rate_on(l.membership_id, l.leave_date) r on true
    where p_location is null or private.member_at_location(l.membership_id, p_location)
    group by l.membership_id
  ),
  sick as (
    select x.membership_id, x.sick_days, x.ssp_days, x.ssp_pence, x.notes
    from private.ssp_estimate(p_org, p_from, p_to) x
    where p_location is null or private.member_at_location(x.membership_id, p_location)
  ),
  -- The 52-week rate only for the people with leave to price: the planner ran it for everybody.
  hol as materialized (
    select l.membership_id, h.rate_pence, h.weeks
    from lv l cross join lateral private.holiday_rate(l.membership_id, p_from) h
    where l.hmins > 0
  ),
  people as (
    select w.membership_id from worked w
    union select r.membership_id from rota r
    union select l.membership_id from lv l
    union select k.membership_id from sick k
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
    coalesce(w.tpence, 0),
    private.holiday_basis(m.id, p_to),
    round(coalesce(w.rgross, 0) * 0.1207)::bigint,
    coalesce(k.sick_days, 0),
    coalesce(k.ssp_days, 0),
    k.ssp_pence,
    coalesce(k.notes, '{}'::text[]),
    coalesce((select round(r.amount_pence / case st.period when 'weekly' then 52.0 else 12.0 end)::bigint
              from private.rate_on(m.id, p_to) r where r.pay_type = 'salary'), 0),
    case when coalesce(l.hmins, 0) > 0 then round(hr.rate_pence)::int end,
    case when coalesce(l.hmins, 0) > 0 then hr.weeks end,
    case when coalesce(l.hmins, 0) > 0 and hr.rate_pence is not null
         then round(l.hmins * hr.rate_pence / 60.0)::bigint else 0 end
  from people x
  cross join (select coalesce((select s.holiday_pay_period from public.rota_settings s
                               where s.organisation_id = p_org), 'monthly') as period) st
  join public.memberships m on m.id = x.membership_id and m.organisation_id = p_org
  join public.profiles p on p.id = m.user_id
  left join worked w on w.membership_id = m.id
  left join rota ro on ro.membership_id = m.id
  left join lv l on l.membership_id = m.id
  left join sick k on k.membership_id = m.id
  left join public.rota_people rp on rp.membership_id = m.id
  left join private.staff_personal sp on sp.membership_id = m.id
  left join hol hr on hr.membership_id = m.id
  where m.id in (select private.rls_hr_people('pay.manage'))
  order by p.full_name;
end;
$function$;

create or replace function public.payroll_checks(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS TABLE(severity text, check_key text, membership_id uuid, full_name text, work_date date, detail integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_location is not null and not coalesce(private.can_access_location(p_org, p_location), false) then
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
  pl as materialized (
    select l.membership_id, l.leave_date from private.paid_leave_days(p_org, p_from, p_to) l
     where p_location is null or private.member_at_location(l.membership_id, p_location)
  ),
  -- Minimum wage: each paid day (the same days as the pay-rate check) with the hourly rate
  -- in force and the minimum for the person's age that day (under-16s have no row).
  mw as (
    select x.mid, x.day, r.amount_pence as rate, sp.date_of_birth as dob,
           w.min_pence, w.adult_pence, w.band_pence, w.certain
    from (
      select e.membership_id as mid, e.d as day from e where e.status = 'approved'
      union
      select l.membership_id, l.leave_date from pl l
    ) x
    cross join lateral private.rate_on(x.mid, x.day) r
    left join private.staff_personal sp on sp.membership_id = x.mid
    left join public.staff_profiles pf on pf.membership_id = x.mid
    cross join lateral private.minimum_wage_on(sp.date_of_birth, coalesce(pf.employment_type = 'apprentice', false),
                                               pf.apprenticeship_start, x.day) w
    where r.pay_type = 'hourly'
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
      select l.membership_id, l.leave_date from pl l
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
    -- The same minutes in two entries (the later one is named; the other may be at another property or
    -- in another period). New ones are refused; these are from before 29/12/2026.
    select 'warn', 'overlap', e.membership_id, e.d,
      (extract(epoch from least(date_trunc('minute', e.clock_out_at), date_trunc('minute', o.clock_out_at))
                          - greatest(date_trunc('minute', e.clock_in_at), date_trunc('minute', o.clock_in_at))) / 60)::int
      from e join public.time_entries o on o.membership_id = e.membership_id and o.id <> e.id
        -- (no entry lasts over 24 hours)
        and o.clock_in_at between e.clock_in_at - interval '24 hours' and e.clock_out_at
      where e.clock_out_at is not null and o.clock_out_at is not null
        and tstzrange(date_trunc('minute', e.clock_in_at), date_trunc('minute', e.clock_out_at))
            && tstzrange(date_trunc('minute', o.clock_in_at), date_trunc('minute', o.clock_out_at))
        and ((o.clock_in_at, o.id) < (e.clock_in_at, e.id) or not exists (select 1 from e x where x.id = o.id))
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
                        and (t.shift_id = s.id
                               or t.clock_in_at < s.ends_at and coalesce(t.clock_out_at, 'infinity') > s.starts_at
                                  and private.time_entry_range(t) && tstzrange(s.starts_at, s.ends_at)))
        and not exists (select 1 from public.leave_requests lr where lr.membership_id = s.membership_id
                        and lr.status = 'approved'
                        and (s.starts_at at time zone 'Europe/London')::date between lr.starts_on and lr.ends_on)
    union all
    -- Paid below the minimum wage for their age (certain: known age and apprenticeship year).
    select 'block', 'below_minimum', w.mid, min(w.day), ((array_agg(w.min_pence order by w.day))[1])::int
      from mw w where w.min_pence is not null and w.rate < w.min_pence group by w.mid
    union all
    -- No date of birth, and below the 21-and-over rate: the age band cannot be told.
    select 'warn', 'min_wage_no_dob', w.mid, min(w.day), ((array_agg(w.adult_pence order by w.day))[1])::int
      from mw w where w.dob is null and w.rate < w.adult_pence group by w.mid
    union all
    -- Apprentice aged 19 or over with no start date, paid the apprentice rate or more but below
    -- their age band: fine only in the first year of the apprenticeship.
    select 'warn', 'apprentice_year', w.mid, min(w.day), ((array_agg(w.band_pence order by w.day))[1])::int
      from mw w where not w.certain and w.dob is not null
        and w.rate >= w.min_pence and w.rate < w.band_pence group by w.mid
  )
  select i.sev, i.k, i.mid, coalesce(p.full_name, '')::text, i.day, i.n
  from issues i
  join public.memberships m on m.id = i.mid
  join public.profiles p on p.id = m.user_id
  where m.id in (select private.rls_hr_people('pay.manage'))
  order by case i.sev when 'block' then 0 else 1 end, p.full_name, i.day nulls first;
end;
$function$;

create or replace function public.training_report(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(shift_id uuid, membership_id uuid, full_name text, location_id uuid, department_id uuid, work_date date, rota_minutes integer, worked_minutes integer, cost_pence bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    case when v_pay and s.mid in (select private.rls_hr_people('pay.manage'))
      then round(coalesce(w.mins, s.rmins) * private.cost_rate_on(s.mid, s.d) / 60.0)::bigint end
  from s
  join public.memberships m on m.id = s.mid
  join public.profiles p on p.id = m.user_id
  left join w on w.sid = s.id
  order by s.d, p.full_name;
end;
$function$;
