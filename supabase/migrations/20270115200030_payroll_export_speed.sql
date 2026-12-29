-- Taventra Hub · Payroll export: the holiday rate only for people with holiday to price (29/12/2026).
-- It was worked out for everybody: 200 people took about a minute and the page showed an error.
-- The rows and amounts are the same. Test: supabase/tests/pay_figures_test.sql.
-- Rollback: docs/rollback/2026-12-29-payroll-export-speed.sql.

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
  order by p.full_name;
end;
$function$;
