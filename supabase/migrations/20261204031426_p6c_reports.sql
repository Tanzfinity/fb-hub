-- Phase 6C (owner: "Start Phase 6", scope "6C Better reports"): labour against budget
-- and forecast sales, and a food safety summary, per property for a period.
-- Both are SECURITY INVOKER: every number comes from rows the person can already see
-- under RLS (budgets and forecasts only for rota managers at that property, time only
-- for time managers). Aggregated here so no client query hits the 1,000-row limit.
-- Labour cost stays in the existing pay functions (pay.manage + two-step sign-in).

create function public.report_labour(
  p_org uuid, p_from date, p_to date, p_location uuid default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_tz text;
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 3660 then
    raise exception 'Choose a period of up to ten years.' using errcode = 'P0001';
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_org;

  return coalesce((
    with locs as (
      select l.id, l.name from public.locations l
      where l.organisation_id = p_org and l.archived_at is null
        and (p_location is null or l.id = p_location)
    ),
    planned as (
      select s.location_id,
             sum(greatest(0, extract(epoch from (s.ends_at - s.starts_at)) / 60 - s.break_minutes))
               filter (where not s.is_training) as mins,
             sum(greatest(0, extract(epoch from (s.ends_at - s.starts_at)) / 60 - s.break_minutes))
               filter (where s.is_training) as training_mins,
             count(*) filter (where s.membership_id is null) as open_shifts
      from public.shifts s
      where s.organisation_id = p_org and s.status = 'published'
        and (s.starts_at at time zone v_tz)::date between p_from and p_to
        and (p_location is null or s.location_id = p_location)
      group by s.location_id
    ),
    worked as (
      select te.location_id,
             sum(greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)
                 - coalesce(te.break_minutes_override,
                     (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)
                      from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))))
               filter (where not coalesce(sh.is_training, false)) as mins
      from public.time_entries te
      left join public.shifts sh on sh.id = te.shift_id
      where te.organisation_id = p_org and te.clock_out_at is not null
        and (te.clock_in_at at time zone v_tz)::date between p_from and p_to
        and (p_location is null or te.location_id = p_location)
      group by te.location_id
    ),
    -- Weekly budgets spread evenly over the week's seven days, counting only days in the period.
    budget as (
      select b.location_id,
             sum(b.hours_budget * d.n / 7.0) as hours,
             sum(b.cost_budget_pence * d.n / 7.0) as cost_pence,
             count(*) filter (where b.hours_budget is not null) as weeks_with_hours,
             count(*) filter (where b.cost_budget_pence is not null) as weeks_with_cost
      from public.rota_budgets b
      cross join lateral (
        select (least(b.week_start + 6, p_to) - greatest(b.week_start, p_from) + 1) as n
      ) d
      where b.organisation_id = p_org
        and b.week_start between p_from - 6 and p_to
        and (p_location is null or b.location_id = p_location)
        and d.n > 0
      group by b.location_id
    ),
    forecast as (
      select f.location_id, sum(f.covers) as covers, sum(f.sales_pence) as sales_pence,
             count(*) filter (where f.covers is not null or f.sales_pence is not null) as days
      from public.rota_forecasts f
      where f.organisation_id = p_org and f.day between p_from and p_to
        and (p_location is null or f.location_id = p_location)
      group by f.location_id
    )
    select jsonb_agg(jsonb_build_object(
             'location_id', l.id, 'name', l.name,
             'planned_minutes', round(coalesce(p.mins, 0)),
             'training_minutes', round(coalesce(p.training_mins, 0)),
             'open_shifts', coalesce(p.open_shifts, 0),
             'worked_minutes', round(w.mins),
             'budget_hours', round(bu.hours::numeric, 1),
             'budget_cost_pence', round(bu.cost_pence),
             'forecast_covers', fc.covers,
             'forecast_sales_pence', fc.sales_pence,
             'forecast_days', coalesce(fc.days, 0)
           ) order by l.name)
    from locs l
    left join planned p on p.location_id = l.id
    left join worked w on w.location_id = l.id
    left join budget bu on bu.location_id = l.id
    left join forecast fc on fc.location_id = l.id
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.report_labour(uuid, date, date, uuid) from public, anon;
grant execute on function public.report_labour(uuid, date, date, uuid) to authenticated;
comment on function public.report_labour(uuid, date, date, uuid) is
  'Phase 6C: per property, rota hours, clocked hours, budget (pro rata) and forecast covers and sales for a period, as the signed-in person can see them.';

create function public.report_food_safety(
  p_org uuid, p_from date, p_to date, p_location uuid default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_tz text;
  v_to date;
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 3660 then
    raise exception 'Choose a period of up to ten years.' using errcode = 'P0001';
  end if;
  if not private.module_member(p_org, 'food_safety') then
    return '[]'::jsonb;
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_org;
  v_to := least(p_to, private.org_today(p_org));

  return coalesce((
    with locs as (
      select l.id, l.name from public.locations l
      where l.organisation_id = p_org and l.archived_at is null
        and (p_location is null or l.id = p_location)
    ),
    temps as (
      select t.location_id, count(*) as readings, count(*) filter (where not t.in_range) as out_of_range
      from public.fs_temperature_logs t
      where t.organisation_id = p_org
        and (t.recorded_at at time zone v_tz)::date between p_from and p_to
        and (p_location is null or t.location_id = p_location)
      group by t.location_id
    ),
    -- Days each piece of equipment existed in the period, and the days it had a reading.
    equipment_days as (
      select e.location_id,
             count(*) as days,
             count(*) filter (where exists (
               select 1 from public.fs_temperature_logs t
               where t.equipment_id = e.id
                 and t.recorded_at >= (d.d::timestamp at time zone v_tz)
                 and t.recorded_at < ((d.d + 1)::timestamp at time zone v_tz))) as logged
      from public.fs_equipment e
      cross join lateral generate_series(
        greatest(p_from, (e.created_at at time zone v_tz)::date),
        least(v_to, coalesce((e.archived_at at time zone v_tz)::date - 1, v_to)),
        interval '1 day') as d(d)
      where e.organisation_id = p_org
        and (p_location is null or e.location_id = p_location)
      group by e.location_id
    ),
    cleaning as (
      select c.location_id,
             count(*) filter (where c.period_end <= v_to or c.status in ('done', 'late')) as due,
             count(*) filter (where c.status = 'done') as done,
             count(*) filter (where c.status = 'late') as late,
             count(*) filter (where c.status = 'missed') as missed
      from public.fs_cleaning_schedule(p_org, p_from, v_to) c
      where p_location is null or c.location_id = p_location
      group by c.location_id
    ),
    deliveries as (
      select dl.location_id, count(*) as total,
             count(*) filter (where dl.outcome = 'rejected') as rejected,
             count(*) filter (where dl.outcome = 'accepted_with_issue') as with_issue
      from public.fs_deliveries dl
      where dl.organisation_id = p_org
        and (dl.recorded_at at time zone v_tz)::date between p_from and p_to
        and (p_location is null or dl.location_id = p_location)
      group by dl.location_id
    ),
    incidents as (
      select i.location_id, count(*) as reported, count(*) filter (where i.status <> 'resolved') as open_now
      from public.incident_reports i
      where i.organisation_id = p_org and i.food_category is not null
        and (i.reported_at at time zone v_tz)::date between p_from and p_to
        and (p_location is null or i.location_id = p_location)
      group by i.location_id
    ),
    actions as (
      select ca.location_id, count(*) as opened,
             count(*) filter (where ca.status = 'resolved') as resolved,
             percentile_cont(0.5) within group (
               order by extract(epoch from (ca.resolved_at - ca.created_at)) / 3600)
               filter (where ca.resolved_at is not null) as median_hours
      from public.corrective_actions ca
      where ca.organisation_id = p_org
        and (ca.created_at at time zone v_tz)::date between p_from and p_to
        and (p_location is null or ca.location_id = p_location)
      group by ca.location_id
    )
    select jsonb_agg(jsonb_build_object(
             'location_id', l.id, 'name', l.name,
             'readings', coalesce(t.readings, 0), 'out_of_range', coalesce(t.out_of_range, 0),
             'equipment_days', coalesce(ed.days, 0), 'equipment_days_logged', coalesce(ed.logged, 0),
             'cleaning_due', coalesce(c.due, 0), 'cleaning_done', coalesce(c.done, 0),
             'cleaning_late', coalesce(c.late, 0), 'cleaning_missed', coalesce(c.missed, 0),
             'deliveries', coalesce(dl.total, 0), 'deliveries_rejected', coalesce(dl.rejected, 0),
             'deliveries_with_issue', coalesce(dl.with_issue, 0),
             'incidents', coalesce(i.reported, 0), 'incidents_open', coalesce(i.open_now, 0),
             'actions_opened', coalesce(a.opened, 0), 'actions_resolved', coalesce(a.resolved, 0),
             'actions_median_hours', round(a.median_hours::numeric, 1)
           ) order by l.name)
    from locs l
    left join temps t on t.location_id = l.id
    left join equipment_days ed on ed.location_id = l.id
    left join cleaning c on c.location_id = l.id
    left join deliveries dl on dl.location_id = l.id
    left join incidents i on i.location_id = l.id
    left join actions a on a.location_id = l.id
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.report_food_safety(uuid, date, date, uuid) from public, anon;
grant execute on function public.report_food_safety(uuid, date, date, uuid) to authenticated;
comment on function public.report_food_safety(uuid, date, date, uuid) is
  'Phase 6C: per property, temperatures, equipment-days logged, cleaning, deliveries, food safety issues and corrective actions for a period, as the signed-in person can see them. A summary of records, not a compliance rating.';
