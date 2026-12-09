-- Leave by contract type, review C fixes (3/5): paid leave follows the dated contract and the
-- dated rolled-up setting (I5, I6), with one bank holiday rule (I7).
-- * private.paid_leave_days: each day of approved paid leave on the person's normal working
--   days under the contract in force that day, at that contract's normal day (part days and
--   manager-set hours as before). A bank holiday is just a day: paid once when it is a working
--   day inside the leave, nothing when it is not (the balance counts it the same way). Allowance
--   leave is never paid by the business for agency workers. For irregular-hours workers on a day
--   rolled-up holiday pay applies, allowance leave is paid only from the balance they built up
--   before (private.irregular_balance_before); beyond it, nothing.
-- * private.irregular_accrued_hours(membership, org, from, before): 12.07% of approved hours
--   per pay period, only on days with an irregular basis and pay periods without rolled-up
--   holiday pay; a fraction of half an hour or more rounds up to the next hour, smaller ones are
--   kept (four decimals, rounded up); capped at 5.6 × the average week worked. The same rule as
--   src/modules/rota/entitlement.ts. A manager's hours figure replaces it.
-- * private.irregular_balance_before(membership, org, day): that accrual from the start of the
--   leave year to the day before, less allowance leave on working days before the day.

create or replace function private.leave_year_from(p_org uuid, p_day date)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select make_date(extract(year from p_day)::int - case when extract(month from p_day) < x.m then 1 else 0 end, x.m, 1)
  from (select coalesce((select s.leave_year_start_month from public.rota_settings s where s.organisation_id = p_org), 1)::int as m) x;
$$;
revoke all on function private.leave_year_from(uuid, date) from public, anon, authenticated;

create or replace function private.irregular_accrued_hours(p_membership uuid, p_org uuid, p_from date, p_before date)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  with days as (
    select (te.clock_in_at at time zone 'Europe/London')::date as d,
      sum(greatest(0,
        round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))))::numeric as mins
    from public.time_entries te
    where te.membership_id = p_membership and te.organisation_id = p_org
      and te.status = 'approved' and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date >= p_from
      and (te.clock_in_at at time zone 'Europe/London')::date < p_before
    group by 1
  ),
  counted as (
    select d, mins from days
    where private.holiday_basis(p_membership, d) = 'irregular'
      and not private.rolled_up_on(p_org, private.pay_period_start(p_org, d))
  ),
  periods as (
    select private.pay_period_start(p_org, d) as ps, sum(mins) / 60.0 * 0.1207 as h from counted group by 1
  ),
  acc as (
    select coalesce(sum(case when h - floor(h) >= 0.5 then floor(h) + 1
                             else ceil(h * 10000 - 0.000001) / 10000 end), 0) as a
    from periods
  ),
  cap as (
    select 5.6 * (sum(mins) / 60.0) / nullif(count(distinct date_trunc('week', d)), 0) as c from counted
  )
  select coalesce(
    (select rp.leave_hours from public.rota_people rp where rp.membership_id = p_membership),
    least((select a from acc), coalesce((select c from cap), 0)));
$$;
revoke all on function private.irregular_accrued_hours(uuid, uuid, date, date) from public, anon, authenticated;

create or replace function private.irregular_balance_before(p_membership uuid, p_org uuid, p_day date)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  with y as (select private.leave_year_from(p_org, p_day) as f)
  select private.irregular_accrued_hours(p_membership, p_org, (select f from y), p_day)
    - coalesce((
      select sum(coalesce(lr.hours_per_day, private.leave_day_hours(lr.membership_id, d::date)))
      from public.leave_requests lr
      join public.leave_types lt on lt.id = lr.leave_type_id and lt.uses_allowance
      cross join lateral generate_series(greatest(lr.starts_on, (select f from y)), least(lr.ends_on, p_day - 1),
                                         interval '1 day') d
      left join lateral private.contract_on(lr.membership_id, d::date) c on true
      where lr.membership_id = p_membership and lr.organisation_id = p_org and lr.status = 'approved'
        and lr.starts_on < p_day and lr.ends_on >= (select f from y)
        and private.leave_counts_on(c.working_days, lr.starts_on, lr.ends_on, d::date)), 0);
$$;
revoke all on function private.irregular_balance_before(uuid, uuid, date) from public, anon, authenticated;

create or replace function private.paid_leave_days(p_org uuid, p_from date, p_to date)
returns table (membership_id uuid, leave_date date, minutes int, multiplier numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with base as (
    select lr.membership_id as mid, d::date as day, lt.pay_multiplier as mult, lt.uses_allowance as allowance,
      round(coalesce(lr.hours_per_day, private.leave_day_hours(lr.membership_id, d::date)) * 60)::int as mins,
      private.holiday_basis(lr.membership_id, d::date) as basis
    from public.leave_requests lr
    join public.leave_types lt on lt.id = lr.leave_type_id
    cross join lateral generate_series(greatest(lr.starts_on, p_from), least(lr.ends_on, p_to), interval '1 day') d
    left join lateral private.contract_on(lr.membership_id, d::date) c on true
    where lr.organisation_id = p_org
      and lr.status = 'approved'
      and lt.pay_type = 'paid'
      and lr.starts_on <= p_to and lr.ends_on >= p_from
      and private.leave_counts_on(c.working_days, lr.starts_on, lr.ends_on, d::date)
  ),
  paid as (
    select b.mid, b.day, b.mult,
      case when b.allowance and b.basis = 'irregular' and private.rolled_up_on(p_org, b.day)
           then least(b.mins, greatest(0, round(private.irregular_balance_before(b.mid, p_org, b.day) * 60))::int)
           else b.mins end as mins
    from base b
    where not (b.allowance and b.basis = 'agency')
  )
  select p.mid, p.day, p.mins, p.mult from paid p where p.mins > 0;
$$;
revoke all on function private.paid_leave_days(uuid, date, date) from public, anon, authenticated;
