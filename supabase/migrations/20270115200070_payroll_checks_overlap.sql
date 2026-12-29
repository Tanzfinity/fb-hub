-- Taventra Hub · Payroll checks: a warning for the same hours in two entries (29/12/2026).
-- Corrections could make overlapping entries before 20270115200060; this finds the ones already there.
-- Also: a forgotten clock-out no longer hides later shifts with no time, and paid leave is worked out once
-- instead of twice (it was most of the wait). Test: supabase/tests/time_corrections_test.sql.
-- Rollback: docs/rollback/2026-12-29-payroll-checks-overlap.sql.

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
  order by case i.sev when 'block' then 0 else 1 end, p.full_name, i.day nulls first;
end;
$function$;
