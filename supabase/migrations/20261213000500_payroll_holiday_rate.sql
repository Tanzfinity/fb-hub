-- Taventra Hub · payroll export: salary for the pay period and the 52-week holiday rate
-- (owner approval 10/12/2026; docs/superpowers/specs/2026-12-10-budget-pay-and-reports-design.md,
-- Part A; plan Task 2). Budget and payroll-preparation figures only: the agreed salary and the
-- payroll provider's own calculation are what the person is paid.
--
-- private.holiday_rate(member, before): average hourly pay over the latest 52 weeks with pay
-- (Monday-starting London weeks) before the date, looking back at most 104 weeks; weeks without
-- pay are skipped. Approved time only, each entry priced at private.cost_rate_on() for its day.
-- No paid weeks → (null, 0). Used for irregular-hours staff paid by the hour who are not on
-- rolled-up holiday pay (Working Time Regulations 1998, reg. 16 as amended from 01/04/2024).
--
-- public.payroll_export: four new columns at the end.
--   salary_period_pence  salary in force on the last day ÷ 12 (monthly) or ÷ 52 (weekly), from
--                        rota_settings.holiday_pay_period (default monthly); 0 for hourly staff.
--   holiday_rate_pence, holiday_weeks, holiday_pence  for the leave above; otherwise null, null, 0.
-- gross_pence stays hourly pay only. Access check, audit log and grants unchanged.

create or replace function private.holiday_rate(p_member uuid, p_before date)
returns table (rate_pence numeric, weeks int)
language sql
stable
security definer
set search_path = ''
as $$
  with e as (
    select (te.clock_in_at at time zone 'Europe/London')::date as d,
      greatest(0,
        round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    where te.membership_id = p_member
      and te.status = 'approved'
      and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date < p_before
      and (te.clock_in_at at time zone 'Europe/London')::date >= p_before - 728
  ),
  wk as (
    select date_trunc('week', e.d)::date as w,
      sum(e.mins) as mins,
      sum(e.mins * private.cost_rate_on(p_member, e.d) / 60.0) as pay
    from e
    group by 1
  ),
  latest as (
    select wk.mins, wk.pay from wk where wk.pay > 0 order by wk.w desc limit 52
  )
  select case when sum(l.mins) > 0 then sum(l.pay) / (sum(l.mins) / 60.0) end, count(*)::int
  from latest l;
$$;
revoke all on function private.holiday_rate(uuid, date) from public, anon, authenticated;

drop function public.payroll_export(uuid, date, date, uuid);
create function public.payroll_export(p_org uuid, p_from date, p_to date, p_location uuid default null)
returns table (
  membership_id uuid, full_name text, payroll_id text, pay_type text,
  paid_minutes int, unapproved_entries int, rate_pence int, gross_pence bigint,
  rota_minutes int, contracted_hours numeric, leave_minutes int, leave_pence bigint,
  training_minutes int, training_pence bigint,
  holiday_basis text, rolled_up_pence bigint, sick_days int, ssp_days int, ssp_estimate_pence bigint,
  ssp_notes text[], salary_period_pence bigint, holiday_rate_pence int, holiday_weeks int, holiday_pence bigint)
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
  left join lateral (select h.rate_pence, h.weeks from private.holiday_rate(m.id, p_from) h
                     where coalesce(l.hmins, 0) > 0) hr on true
  order by p.full_name;
end;
$$;
revoke all on function public.payroll_export(uuid, date, date, uuid) from public, anon;
grant execute on function public.payroll_export(uuid, date, date, uuid) to authenticated;
