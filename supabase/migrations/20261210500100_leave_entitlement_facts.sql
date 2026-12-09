-- Leave by contract type (stream C), 2/7: what the app needs to work out holiday balances.
-- public.leave_entitlement_facts(org, memberships) returns, for each person the caller may see
-- (themselves, or people they manage with rota.manage: private.rls_manageable_members, which
-- keeps department managers to their own departments), one JSON object:
--   basis, employmentType, basisOverride, workingDays, contractedHours, orgDayHours,
--   defaultLeaveDays, leaveYearStartMonth, leaveHoursOverride, rolledUp, payPeriod,
--   bankHolidays (in the leave year), requests (allowance leave in the leave year: approved,
--   pending or asked about) and workedDays (approved timesheet minutes per day in the leave year
--   up to today; irregular-hours workers only, so nobody else's worked time is sent).
-- People the caller may not see are left out. No pay data. The calculation itself is in
-- src/modules/rota/entitlement.ts.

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
      'rolledUp', st.rolled_up,
      'payPeriod', st.period,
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
      'workedDays', case when private.holiday_basis(p.id) = 'irregular' then coalesce((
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
  cross join settings st
  cross join bank bk
  left join public.staff_profiles sp on sp.membership_id = p.id
  left join public.rota_people rp on rp.membership_id = p.id;
end;
$$;
revoke all on function public.leave_entitlement_facts(uuid, uuid[]) from public, anon;
grant execute on function public.leave_entitlement_facts(uuid, uuid[]) to authenticated;
