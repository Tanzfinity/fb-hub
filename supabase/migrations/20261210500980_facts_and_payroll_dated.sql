-- Leave by contract type, review C fixes (5/5): the entitlement facts and the payroll export
-- follow the dated contracts and rolled-up setting.
-- * public.leave_entitlement_facts (rebuilt from 20261210500100) adds startsOn / endsOn
--   (employment dates), contracts (dated, from private.rota_contract_history) and
--   rolledUpChanges; rolledUp is the setting today. Worked days are sent when the person is on
--   irregular hours at any point in the leave year. Same caller checks.
-- * public.payroll_export (rebuilt from 20261210500500): rolled_up_pence is 12.07% of worked
--   pay on days rolled-up holiday pay applied to an irregular-hours worker (past periods never
--   change); holiday_basis is the basis at the end of the period; ssp_notes says what the SSP
--   estimate could not model (agency, max_28_weeks, before_2026_rules, no_pay_rate,
--   no_earnings, contractual). Same checks: pay.manage, aal2, time & attendance, logged.

create or replace function public.leave_entitlement_facts(p_org uuid, p_memberships uuid[])
returns table (membership_id uuid, facts jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.my_membership(p_org);
  v_today date;
  v_start smallint;
  v_from date;
  v_to date;
begin
  if v_me is null or not private.module_member(p_org, 'rota') then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if cardinality(p_memberships) > 500 then
    raise exception 'Ask for up to 500 people at a time.' using errcode = 'P0001';
  end if;
  v_today := private.org_today(p_org);
  select coalesce((select s.leave_year_start_month from public.rota_settings s where s.organisation_id = p_org), 1)
    into v_start;
  v_from := make_date(extract(year from v_today)::int - case when extract(month from v_today) < v_start then 1 else 0 end,
                      v_start, 1);
  v_to := (v_from + interval '1 year' - interval '1 day')::date;
  return query
  with people as (
    select m.id
    from public.memberships m
    where m.organisation_id = p_org and m.id = any (p_memberships)
      and (m.id = v_me
           or (private.has_permission(p_org, 'rota.manage')
               and m.id in (select private.rls_manageable_members('rota.manage'))))
  ),
  settings as (
    select coalesce(s.leave_day_hours, 8) as day_hours, coalesce(s.default_leave_days, 28) as default_days,
      coalesce(s.rolled_up_holiday_pay, false) as rolled_up, coalesce(s.holiday_pay_period, 'monthly') as period
    from (select 1) one
    left join public.rota_settings s on s.organisation_id = p_org
  ),
  bank as (
    select coalesce(jsonb_agg(b.holiday_on order by b.holiday_on), '[]'::jsonb) as days
    from public.bank_holidays b
    where b.organisation_id = p_org and b.holiday_on between v_from and v_to
  )
  select p.id,
    jsonb_build_object(
      'membershipId', p.id,
      'basis', private.holiday_basis(p.id),
      'employmentType', sp.employment_type,
      'basisOverride', rp.holiday_basis,
      'workingDays', to_jsonb(rp.working_days),
      'contractedHours', rp.contracted_hours,
      'orgDayHours', st.day_hours,
      'defaultLeaveDays', st.default_days,
      'leaveYearStartMonth', v_start,
      'leaveHoursOverride', rp.leave_hours,
      'rolledUp', private.rolled_up_on(p_org, v_today),
      'rolledUpChanges', coalesce((
        select jsonb_agg(jsonb_build_object('from', c.effective_from, 'on', c.rolled_up) order by c.effective_from)
        from private.rolled_up_holiday_pay_changes c where c.organisation_id = p_org), '[]'::jsonb),
      'payPeriod', st.period,
      'startsOn', m.starts_on,
      'endsOn', m.ends_on,
      'contracts', coalesce((
        select jsonb_agg(jsonb_build_object('from', h.effective_from, 'contractedHours', h.contracted_hours,
                                            'workingDays', to_jsonb(h.working_days), 'basisOverride', h.holiday_basis)
                         order by h.effective_from)
        from private.rota_contract_history h
        where h.membership_id = p.id and h.effective_from <= v_to), '[]'::jsonb),
      'bankHolidays', bk.days,
      'requests', coalesce((
        select jsonb_agg(jsonb_build_object(
          'kind', lr.kind, 'status', lr.status, 'startsOn', lr.starts_on, 'endsOn', lr.ends_on,
          'startTime', to_char(lr.start_time, 'HH24:MI'), 'endTime', to_char(lr.end_time, 'HH24:MI'),
          'hoursPerDay', lr.hours_per_day, 'bankHolidayType', lt.system_key = 'bank_holiday')
          order by lr.starts_on, lr.id)
        from public.leave_requests lr
        join public.leave_types lt on lt.id = lr.leave_type_id
        where lr.membership_id = p.id and lr.kind = 'annual_leave'
          and lr.status in ('approved', 'pending', 'clarification_requested')
          and lr.starts_on <= v_to and lr.ends_on >= v_from), '[]'::jsonb),
      'workedDays', case when private.holiday_basis(p.id) = 'irregular'
          or exists (select 1 from private.rota_contract_history h
                     where h.membership_id = p.id and h.effective_from <= v_to
                       and private.holiday_basis(p.id, greatest(h.effective_from, v_from)) = 'irregular')
        then coalesce((
        select jsonb_agg(jsonb_build_object('date', w.d, 'minutes', w.mins) order by w.d)
        from (
          select (te.clock_in_at at time zone 'Europe/London')::date as d,
            sum(greatest(0,
              round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
              - coalesce(te.break_minutes_override,
                  (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
                   from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))))::int as mins
          from public.time_entries te
          where te.membership_id = p.id and te.organisation_id = p_org
            and te.status = 'approved' and te.clock_out_at is not null
            and (te.clock_in_at at time zone 'Europe/London')::date between v_from and least(v_to, v_today)
          group by 1
        ) w), '[]'::jsonb) else '[]'::jsonb end)
  from people p
  join public.memberships m on m.id = p.id
  cross join settings st
  cross join bank bk
  left join public.staff_profiles sp on sp.membership_id = p.id
  left join public.rota_people rp on rp.membership_id = p.id;
end;
$$;
revoke all on function public.leave_entitlement_facts(uuid, uuid[]) from public, anon;
grant execute on function public.leave_entitlement_facts(uuid, uuid[]) to authenticated;

drop function public.payroll_export(uuid, date, date, uuid);
create function public.payroll_export(p_org uuid, p_from date, p_to date, p_location uuid default null)
returns table (
  membership_id uuid, full_name text, payroll_id text, pay_type text,
  paid_minutes int, unapproved_entries int, rate_pence int, gross_pence bigint,
  rota_minutes int, contracted_hours numeric, leave_minutes int, leave_pence bigint,
  training_minutes int, training_pence bigint,
  holiday_basis text, rolled_up_pence bigint, sick_days int, ssp_days int, ssp_estimate_pence bigint,
  ssp_notes text[])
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
      max(r.amount_pence) filter (where r.pay_type = 'hourly') as rate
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
    coalesce(k.notes, '{}'::text[])
  from people x
  join public.memberships m on m.id = x.membership_id and m.organisation_id = p_org
  join public.profiles p on p.id = m.user_id
  left join worked w on w.membership_id = m.id
  left join rota ro on ro.membership_id = m.id
  left join lv l on l.membership_id = m.id
  left join sick k on k.membership_id = m.id
  left join public.rota_people rp on rp.membership_id = m.id
  left join private.staff_personal sp on sp.membership_id = m.id
  order by p.full_name;
end;
$$;
revoke all on function public.payroll_export(uuid, date, date, uuid) from public, anon;
grant execute on function public.payroll_export(uuid, date, date, uuid) to authenticated;
