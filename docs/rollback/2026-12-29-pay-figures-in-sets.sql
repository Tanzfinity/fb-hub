-- Taventra Hub · Rollback of 20270115200020_pay_figures_in_sets.
-- Restores the previous definitions exactly as PostgreSQL printed them.
-- Roll back the later migrations of 29/12/2026 that use these functions first.
-- To apply the migration again, also remove 20270115200020 from supabase_migrations.schema_migrations.
begin;

CREATE OR REPLACE FUNCTION private.paid_leave_days(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(membership_id uuid, leave_date date, minutes integer, multiplier numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private.earnings_between(p_org uuid, p_membership uuid, p_from date, p_to date)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with worked as (
    select (te.clock_in_at at time zone 'Europe/London')::date as d,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    where te.membership_id = p_membership and te.organisation_id = p_org
      and te.status = 'approved' and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
  ),
  w as (
    select coalesce(sum(w.mins * r.amount_pence / 60.0 *
             case when private.rolled_up_on(p_org, w.d) and private.holiday_basis(p_membership, w.d) = 'irregular'
                  then 1.1207 else 1 end) filter (where r.pay_type = 'hourly'), 0) as p
    from worked w
    left join lateral private.rate_on(p_membership, w.d) r on true
  ),
  l as (
    select coalesce(sum(l.minutes * r.amount_pence * l.multiplier / 60.0) filter (where r.pay_type = 'hourly'), 0) as p
    from private.paid_leave_days(p_org, p_from, p_to) l
    left join lateral private.rate_on(l.membership_id, l.leave_date) r on true
    where l.membership_id = p_membership
  )
  select (select p from w) + (select p from l);
$function$;

CREATE OR REPLACE FUNCTION private.holiday_rate(p_member uuid, p_before date)
 RETURNS TABLE(rate_pence numeric, weeks integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      sum(e.mins) filter (where e.rate is not null) as mins,
      sum(e.mins * e.rate / 60.0) as pay
    from (select e.*, private.cost_rate_on(p_member, e.d) as rate from e) e
    group by 1
  ),
  latest as (
    select wk.mins, wk.pay from wk where wk.pay > 0 order by wk.w desc limit 52
  )
  select case when sum(l.mins) > 0 then sum(l.pay) / (sum(l.mins) / 60.0) end, count(*)::int
  from latest l;
$function$;

CREATE OR REPLACE FUNCTION private.irregular_accrued_hours(p_membership uuid, p_org uuid, p_from date, p_before date)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

drop function private.paid_leave_days_of(uuid, uuid[], date, date);
drop function private.cost_rate_spans(uuid[]);

commit;
