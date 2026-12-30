-- Taventra Hub · Salaried people with no recorded hours are in the payroll file (owner decision of 30/12/2026).
-- They get the salary of the period with no hours, when it is certainly right: on a salary for the whole period, nothing unpaid
-- or statutory in it, active, not from an agency, and the period is exactly one month (or one week, where pay is weekly).
-- Nobody's part month is worked out here: starters, leavers, a changed salary, unpaid or family leave stay on the list of
-- things to check before the file is made. People who have hours, shifts, leave or sickness: as before.
-- Roll back: docs/rollback/2027-01-18-owner-decisions.sql

-- Everybody on a salary in the period: the first day on which something is different (part_day), and whether the whole salary is right.
create function private.pay_salaries(p_org uuid, p_from date, p_to date, p_location uuid)
returns table(membership_id uuid, part_day date, whole boolean)
language sql stable security definer set search_path = ''
as $function$
  with person as materialized (
    select m.id, private.pay_home(m.id) as home, (private.rate_on(m.id, p_from)).pay_type as before, (private.rate_on(m.id, p_to)).pay_type as after,
      -- a start date nobody entered is only the day the person was added to Taventra (as in private.fin_wage_parts_to)
      case when sp.start_date is not null or m.starts_on <> (m.joined_at at time zone 'Europe/London')::date then m.starts_on
           else least(m.starts_on, (select min(pr.effective_from) from private.pay_rates pr where pr.membership_id = m.id)) end as first_day,
      coalesce(m.ends_on, case when m.deleted_at is not null then (m.deleted_at at time zone 'Europe/London')::date
                               when m.status <> 'active' then (m.updated_at at time zone 'Europe/London')::date end) as last_day
    from public.memberships m left join public.staff_profiles sp on sp.membership_id = m.id where m.organisation_id = p_org
  ), here as materialized (
    select w.* from person w where w.first_day <= p_to and coalesce(w.last_day, p_to) >= p_from and (p_location is null or w.home = p_location)
  ), part as materialized (
    select x.id, min(x.day) as day from (
    select h.id, h.first_day as day from here h where h.after = 'salary' and h.first_day > p_from
    union all
    select h.id, h.last_day from here h where h.after = 'salary' and h.last_day < p_to
    union all
    select h.id, pr.effective_from from here h join private.pay_rates pr on pr.membership_id = h.id and pr.effective_from > p_from and pr.effective_from <= p_to
    where h.after = 'salary' or h.before = 'salary' or pr.pay_type = 'salary'
    union all
    select h.id, greatest(lr.starts_on, p_from) from here h join public.leave_requests lr on lr.membership_id = h.id and lr.status = 'approved' and lr.start_time is null
      and lr.starts_on <= p_to and lr.ends_on >= p_from join public.leave_types lt on lt.id = lr.leave_type_id and lt.pay_type = 'unpaid'
    where h.after = 'salary') x group by x.id
  )
  select h.id, t.day,
    h.after = 'salary' and t.id is null
    and case when coalesce((select s.holiday_pay_period from public.rota_settings s where s.organisation_id = p_org) = 'weekly', false)
             then p_to - p_from = 6 else p_to = (p_from + interval '1 month')::date - 1 end
    and exists (select 1 from public.memberships m where m.id = h.id and m.status = 'active' and m.deleted_at is null)
    and private.holiday_basis(h.id, p_to) is distinct from 'agency'
    -- some unpaid hours, or maternity or paternity leave: the salary is not the whole answer (sick days are in the file beside it, as before)
    and not exists (select 1 from public.leave_requests lr join public.leave_types lt on lt.id = lr.leave_type_id and lt.pay_type <> 'paid' and lt.system_key is distinct from 'sick'
                    where lr.membership_id = h.id and lr.status = 'approved' and lr.starts_on <= p_to and lr.ends_on >= p_from)
  from here h left join part t on t.id = h.id
  where h.after = 'salary' or t.id is not null;
$function$;
revoke all on function private.pay_salaries(uuid, date, date, uuid) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.pay_file_notes(p_org uuid, p_from date, p_to date, p_location uuid)
 RETURNS TABLE(check_key text, membership_id uuid, day date, n integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with person as materialized (
    select m.id, private.pay_home(m.id) as home, (private.rate_on(m.id, p_from)).pay_type as before, (private.rate_on(m.id, p_to)).pay_type as after,
      -- a start date nobody entered is only the day the person was added to Taventra (as in private.fin_wage_parts_to)
      case when sp.start_date is not null or m.starts_on <> (m.joined_at at time zone 'Europe/London')::date then m.starts_on
           else least(m.starts_on, (select min(pr.effective_from) from private.pay_rates pr where pr.membership_id = m.id)) end as first_day,
      coalesce(m.ends_on, case when m.deleted_at is not null then (m.deleted_at at time zone 'Europe/London')::date
                               when m.status <> 'active' then (m.updated_at at time zone 'Europe/London')::date end) as last_day
    from public.memberships m left join public.staff_profiles sp on sp.membership_id = m.id where m.organisation_id = p_org
  ), here as materialized (
    select w.* from person w where w.first_day <= p_to and coalesce(w.last_day, p_to) >= p_from and (p_location is null or w.home = p_location)
  ), salaries as materialized (
    select * from private.pay_salaries(p_org, p_from, p_to, p_location)
  ), away as materialized (
    select l.membership_id as mid from private.paid_leave_days(p_org, p_from, p_to) l
    union
    select lr.membership_id from public.leave_requests lr join public.leave_types lt on lt.id = lr.leave_type_id and lt.system_key = 'sick'
    where lr.organisation_id = p_org and lr.status = 'approved' and lr.starts_on <= p_to and lr.ends_on >= p_from
  ), missing as materialized (
  select h.id from here h
  where h.after = 'salary' and h.id not in (select a.mid from away a) and h.id not in (select x.membership_id from salaries x where x.whole)
    and not exists (select 1 from public.time_entries te where te.membership_id = h.id and te.clock_out_at is not null and (p_location is null or te.location_id = p_location)
                    and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to)
    and not exists (select 1 from public.shifts s where s.membership_id = h.id and s.status = 'published' and (p_location is null or s.location_id = p_location)
                    and (s.starts_at at time zone 'Europe/London')::date between p_from and p_to)
  )
  select 'salary_missing', x.id, null::date, null::integer from missing x
  union all
  select 'salary_part', x.membership_id, x.part_day, null from salaries x where x.part_day is not null
  union all
  -- payroll_export() gives the salary of one month (28 to 31 days here) or one week, whatever the length of the period
  select 'salary_' || case z.weekly when true then 'week' else 'month' end, h.id, null, p_to - p_from + 1
  from here h cross join (select coalesce((select s.holiday_pay_period from public.rota_settings s where s.organisation_id = p_org) = 'weekly', false) as weekly) z
  where h.after = 'salary' and h.id not in (select x.id from missing x) and not case when z.weekly then p_to - p_from = 6 else p_to - p_from between 27 and 30 end
  union all
  select 'other_property', h.id, null, count(*)::integer from here h join public.time_entries te on te.membership_id = h.id
  where p_location is not null and te.location_id is distinct from p_location and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
  group by h.id
  union all
  select 'no_property', p.id, null, null from person p
  where p_location is not null and p.home is null and p.first_day <= p_to and coalesce(p.last_day, p_to) >= p_from and (p.after = 'salary' or p.id in (select a.mid from away a));
$function$;

CREATE OR REPLACE FUNCTION public.payroll_export(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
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
    where p_location is null or private.pay_home(l.membership_id) = p_location
    group by l.membership_id
  ),
  sick as (
    select x.membership_id, x.sick_days, x.ssp_days, x.ssp_pence, x.notes
    from private.ssp_estimate(p_org, p_from, p_to) x
    where p_location is null or private.pay_home(x.membership_id) = p_location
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
    -- on a salary for the whole period, with nothing recorded: they are paid all the same
    union select f.membership_id from private.pay_salaries(p_org, p_from, p_to, p_location) f where f.whole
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
              from private.rate_on(m.id, p_to) r where r.pay_type = 'salary' and (p_location is null or private.pay_home(m.id) = p_location)), 0),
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
