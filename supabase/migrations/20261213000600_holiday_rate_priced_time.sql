-- Taventra Hub · holiday rate: count only priced time (review fix, 10/12/2026).
-- private.holiday_rate() averaged pay over all approved minutes in a paid week, so time worked
-- before a person's first pay rate (or without contracted hours, for a salary) lowered the
-- average. Only minutes with a cost rate now count. Same signature; payroll_export unchanged.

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
$$;
revoke all on function private.holiday_rate(uuid, date) from public, anon, authenticated;
