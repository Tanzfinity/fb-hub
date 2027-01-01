-- Rollback of 20270206100040_old_years_in_reports.sql: reports refuse more than ten years again. Run this before the rollback of 20270206100030.
CREATE OR REPLACE FUNCTION public.report_audits(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
declare
  v_tz text;
  v_today date;
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 3660 then
    raise exception 'Choose a period of up to ten years.' using errcode = 'P0001';
  end if;
  if not private.module_member(p_org, 'audits') then
    return jsonb_build_object('properties', '[]'::jsonb, 'trend', '[]'::jsonb);
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_org;
  v_today := private.org_today(p_org);

  return (
    with runs as (
      select r.id, r.location_id, r.score_pct, r.passed, r.critical_failed,
             (r.submitted_at at time zone v_tz)::date as day
      from public.au_runs r
      where r.organisation_id = p_org and r.status in ('submitted', 'approved')
        and (r.submitted_at at time zone v_tz)::date between p_from and p_to
        and (p_location is null or r.location_id = p_location)
    ),
    per_location as (
      select location_id, count(*) as audits, round(avg(score_pct), 1) as avg_score,
             count(*) filter (where passed) as passed, count(*) filter (where not passed) as failed,
             count(*) filter (where critical_failed) as critical
      from runs group by location_id
    ),
    acts as (
      select a.location_id, count(*) as opened,
             count(*) filter (where a.status = 'done') as done,
             count(*) filter (where a.status = 'open' and a.due_on < v_today) as overdue,
             count(*) filter (where a.status = 'done' and (a.closed_at at time zone v_tz)::date <= a.due_on) as on_time
      from public.au_actions a
      where a.run_id in (select id from runs)
      group by a.location_id
    ),
    trend as (
      select location_id, to_char(date_trunc('month', day), 'YYYY-MM') as month,
             round(avg(score_pct), 1) as avg_score, count(*) as audits
      from runs group by location_id, date_trunc('month', day)
    )
    select jsonb_build_object(
      'properties', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'location_id', l.id, 'name', l.name, 'audits', p.audits, 'avg_score', p.avg_score,
                 'passed', p.passed, 'failed', p.failed, 'critical', p.critical,
                 'actions_opened', coalesce(a.opened, 0), 'actions_done', coalesce(a.done, 0),
                 'actions_on_time', coalesce(a.on_time, 0), 'actions_overdue', coalesce(a.overdue, 0))
               order by l.name)
        from per_location p
        join public.locations l on l.id = p.location_id
        left join acts a on a.location_id = p.location_id), '[]'::jsonb),
      'trend', coalesce((
        select jsonb_agg(jsonb_build_object('location_id', t.location_id, 'name', l.name, 'month', t.month,
                                            'avg_score', t.avg_score, 'audits', t.audits)
               order by t.month, l.name)
        from trend t join public.locations l on l.id = t.location_id), '[]'::jsonb)
    )
  );
end;
$function$;
do $p$ begin
  execute replace(replace(pg_get_functiondef('public.report_event_enquiries(uuid,date,date,uuid)'::regprocedure), 'p_to - p_from > 36600', 'p_to - p_from > 3660'), 'up to a hundred years', 'up to ten years');
end $p$;
CREATE OR REPLACE FUNCTION public.report_events(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
declare
  v_tz text;
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 3660 then
    raise exception 'Choose a period of up to ten years.' using errcode = 'P0001';
  end if;
  if not (private.module_member(p_org, 'events') and private.has_permission(p_org, 'events.manage')) then
    return jsonb_build_object('properties', '[]'::jsonb, 'types', '[]'::jsonb);
  end if;
  -- Refused, not zero: the figures exist, they are just not this person's to see.
  if not exists (select 1 from private.rls_department_kind_or_absent_locations('events') k
                 where k.organisation_id = p_org and (p_location is null or k.location_id = p_location)) then
    raise exception 'Event figures are for the people who run events at this property.' using errcode = '42501';
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_org;

  return (
    with locs as (
      select l.id, l.name from public.locations l
      where l.organisation_id = p_org and (p_location is null or l.id = p_location)
        and private.can_access_location(p_org, l.id)
        and (l.organisation_id, l.id) in (
              select k.organisation_id, k.location_id
              from private.rls_department_kind_or_absent_locations('events') k)
    ),
    ev as (
      select e.location_id, e.event_type, e.status, coalesce(e.final_guests, e.guests) as guests,
             d.quoted_total_pence
      from public.ev_events e
      left join public.ev_event_details d on d.event_id = e.id
      where e.organisation_id = p_org and e.location_id in (select id from locs)
        and (e.starts_at at time zone v_tz)::date between p_from and p_to
    ),
    per_location as (
      select location_id, count(*) as events,
             count(*) filter (where status = 'confirmed') as confirmed,
             count(*) filter (where status = 'completed') as completed,
             count(*) filter (where status = 'cancelled') as cancelled,
             count(*) filter (where status in ('enquiry', 'provisional')) as pending,
             coalesce(sum(guests) filter (where status in ('confirmed', 'completed')), 0) as guests,
             coalesce(sum(quoted_total_pence) filter (where status in ('confirmed', 'completed')), 0) as value
      from ev group by location_id
    )
    select jsonb_build_object(
      'properties', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'location_id', l.id, 'name', l.name, 'events', p.events, 'confirmed', p.confirmed,
                 'completed', p.completed, 'cancelled', p.cancelled, 'pending', p.pending,
                 'guests', p.guests, 'quoted_pence', p.value)
               order by l.name)
        from locs l join per_location p on p.location_id = l.id), '[]'::jsonb),
      'types', coalesce((
        select jsonb_agg(jsonb_build_object('event_type', t.event_type, 'events', t.events, 'guests', t.guests)
               order by t.events desc, t.event_type)
        from (select event_type, count(*) as events,
                     coalesce(sum(guests) filter (where status in ('confirmed', 'completed')), 0) as guests
              from ev where status <> 'cancelled' group by event_type) t), '[]'::jsonb)
    )
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.report_food_safety(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
declare
  v_tz text;
  v_to date;
  v_today date;
  v_start timestamptz;
  v_end timestamptz;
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
  v_today := private.org_today(p_org);
  v_to := least(p_to, v_today);
  -- The period as times, so the time indexes apply: [start of p_from, start of p_to + 1).
  v_start := p_from::timestamp at time zone v_tz;
  v_end := (p_to + 1)::timestamp at time zone v_tz;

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
        and t.recorded_at >= v_start and t.recorded_at < v_end
        and (p_location is null or t.location_id = p_location)
      group by t.location_id
    ),
    -- Equipment in scope, with the first day it counts from (its first reading if earlier than
    -- its creation) and whether it has a reading since the start of today.
    equipment as (
      select e.id, e.location_id,
             greatest(p_from, least((e.created_at at time zone v_tz)::date,
               coalesce(((select min(t0.recorded_at) from public.fs_temperature_logs t0
                          where t0.equipment_id = e.id) at time zone v_tz)::date,
                        (e.created_at at time zone v_tz)::date))) as first_day,
             least(v_to, coalesce((e.archived_at at time zone v_tz)::date - 1, v_to)) as last_day,
             exists (select 1 from public.fs_temperature_logs t
                     where t.equipment_id = e.id
                       and t.recorded_at >= (v_today::timestamp at time zone v_tz)) as read_today
      from public.fs_equipment e
      where e.organisation_id = p_org
        and (p_location is null or e.location_id = p_location)
    ),
    -- Local days with at least one reading, per piece of equipment, read once for the period.
    read_days as (
      select distinct t.equipment_id, (t.recorded_at at time zone v_tz)::date as d
      from public.fs_temperature_logs t
      where t.organisation_id = p_org and t.recorded_at >= v_start and t.recorded_at < v_end
        and (p_location is null or t.location_id = p_location)
    ),
    -- Days each piece of equipment existed in the period, and the days it had a reading, by
    -- arithmetic on its first and last day (no row per equipment-day).
    -- Today counts only once it has a reading, so a morning report is not marked down.
    logged as (
      select e.id, count(*) as n
      from equipment e
      join read_days rd on rd.equipment_id = e.id and rd.d between e.first_day and e.last_day
      group by e.id
    ),
    equipment_days as (
      select e.location_id,
             sum(e.last_day - e.first_day + 1
                 - case when not e.read_today and v_today between e.first_day and e.last_day then 1 else 0 end) as days,
             sum(coalesce(lg.n, 0)) as logged
      from equipment e
      left join logged lg on lg.id = e.id
      where e.first_day <= e.last_day
      group by e.location_id
    ),
    cleaning as (
      select c.location_id,
             -- Only items whose outcome is known: today's still-open items do not count yet.
             count(*) filter (where c.status in ('done', 'late', 'missed')) as due,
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
        and dl.recorded_at >= v_start and dl.recorded_at < v_end
        and (p_location is null or dl.location_id = p_location)
      group by dl.location_id
    ),
    incidents as (
      select i.location_id, count(*) as reported, count(*) filter (where i.status <> 'resolved') as open_now
      from public.incident_reports i
      where i.organisation_id = p_org and i.food_category is not null
        and i.reported_at >= v_start and i.reported_at < v_end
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
        and ca.created_at >= v_start and ca.created_at < v_end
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
$function$;
CREATE OR REPLACE FUNCTION public.report_labour(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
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
             'forecast_days', coalesce(fc.days, 0),
             'property_totals', (p_org, l.id) in (select w.organisation_id, w.location_id from private.rota_property_locations() w)
           ) order by l.name)
    from locs l
    left join planned p on p.location_id = l.id
    left join worked w on w.location_id = l.id
    left join budget bu on bu.location_id = l.id
    left join forecast fc on fc.location_id = l.id
  ), '[]'::jsonb);
end;
$function$;
CREATE OR REPLACE FUNCTION public.report_stock(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
declare
  v_tz text;
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 3660 then
    raise exception 'Choose a period of up to ten years.' using errcode = 'P0001';
  end if;
  if not (private.module_member(p_org, 'stock') and private.has_permission(p_org, 'stock.manage')) then
    return jsonb_build_object('properties', '[]'::jsonb, 'reasons', '[]'::jsonb, 'top_waste', '[]'::jsonb);
  end if;
  -- Refused, not zero: the figures exist, they are just not this person's to see.
  if not exists (select 1 from private.rls_stock_locations() k
                 where k.organisation_id = p_org and (p_location is null or k.location_id = p_location)) then
    raise exception 'Stock figures are for the people who run stock at this property.' using errcode = '42501';
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_org;

  return (
    with locs as (
      select l.id, l.name from public.locations l
      where l.organisation_id = p_org and (p_location is null or l.id = p_location)
        and private.can_access_location(p_org, l.id)
        and l.id in (select k.location_id from private.rls_stock_locations() k where k.organisation_id = p_org)
    ),
    mv as (
      select m.location_id, m.item_id, m.kind, m.reason, m.stocktake_id,
             round(m.quantity_change * m.unit_cost_exact)::bigint as value
      from public.st_movements m
      where m.organisation_id = p_org and m.location_id in (select id from locs)
        and (m.occurred_at at time zone v_tz)::date between p_from and p_to
    ),
    per_location as (
      select location_id,
             coalesce(sum(value) filter (where kind = 'delivery'), 0) as delivered,
             count(*) filter (where kind = 'delivery') as delivery_lines,
             coalesce(-sum(value) filter (where private.st_is_waste(kind, reason)), 0) as wasted,
             count(*) filter (where private.st_is_waste(kind, reason)) as waste_records,
             coalesce(-sum(value) filter (where reason = 'supplier_return'), 0) as returned,
             coalesce(-sum(value) filter (where reason = 'staff_meal'), 0) as staff_meals,
             coalesce(-sum(value) filter (where reason = 'free_item'), 0) as free_items,
             count(*) filter (where reason in ('staff_meal', 'free_item')) as given_records,
             coalesce(sum(value) filter (where kind = 'count'), 0) as variance,
             coalesce(sum(abs(value)) filter (where kind = 'count'), 0) as variance_abs
      from mv group by location_id
    ),
    takes as (
      select s.location_id, count(*) as stocktakes
      from public.st_stocktakes s
      where s.organisation_id = p_org and s.location_id in (select id from locs)
        and s.status in ('submitted', 'approved')
        and (s.submitted_at at time zone v_tz)::date between p_from and p_to
      group by s.location_id
    ),
    now_stock as (
      select i.location_id, sum(round(greatest(i.on_hand, 0) * i.unit_cost_exact))::bigint as stock_value,
             count(*) filter (where i.reorder_level is not null and i.on_hand <= i.reorder_level) as low_items,
             count(*) as items
      from public.st_items i
      where i.organisation_id = p_org and i.location_id in (select id from locs) and i.archived_at is null
      group by i.location_id
    )
    select jsonb_build_object(
      'properties', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'location_id', l.id, 'name', l.name,
                 'delivered_pence', coalesce(p.delivered, 0), 'delivery_lines', coalesce(p.delivery_lines, 0),
                 'waste_pence', coalesce(p.wasted, 0), 'waste_records', coalesce(p.waste_records, 0),
                 'returned_pence', coalesce(p.returned, 0), 'bought_pence', coalesce(p.delivered, 0) - coalesce(p.returned, 0),
                 'staff_meal_pence', coalesce(p.staff_meals, 0), 'free_item_pence', coalesce(p.free_items, 0), 'given_records', coalesce(p.given_records, 0),
                 'stocktakes', coalesce(t.stocktakes, 0),
                 'variance_pence', coalesce(p.variance, 0), 'variance_abs_pence', coalesce(p.variance_abs, 0),
                 'stock_value_pence', coalesce(n.stock_value, 0), 'low_items', coalesce(n.low_items, 0),
                 'items', coalesce(n.items, 0))
               order by l.name)
        from locs l
        left join per_location p on p.location_id = l.id
        left join takes t on t.location_id = l.id
        left join now_stock n on n.location_id = l.id
        where n.items is not null or p.location_id is not null), '[]'::jsonb),
      'reasons', coalesce((
        select jsonb_agg(jsonb_build_object('reason', r.reason, 'value_pence', r.value, 'records', r.records)
               order by r.value desc)
        from (select reason, -sum(value) as value, count(*) as records from mv where private.st_is_waste(kind, reason) group by reason) r),
        '[]'::jsonb),
      'top_waste', coalesce((
        select jsonb_agg(jsonb_build_object('item_id', w.item_id, 'name', i.name, 'location', l.name,
                                            'value_pence', w.value, 'records', w.records)
               order by w.value desc, i.name)
        from (select item_id, -sum(value) as value, count(*) as records from mv where private.st_is_waste(kind, reason)
              group by item_id order by 2 desc limit 5) w
        join public.st_items i on i.id = w.item_id
        join public.locations l on l.id = i.location_id), '[]'::jsonb)
    )
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.report_operations(p_organisation_id uuid, p_from date, p_to date, p_location_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
declare
  v_tz text;
  v_today date;
  v_to date;
  v_start timestamptz;
  v_end timestamptz;
  v_result jsonb;
  v_since date;
begin
  if not (private.module_member(p_organisation_id, 'reporting')
          and private.has_permission(p_organisation_id, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 3660 then
    raise exception 'Choose a period of up to ten years.' using errcode = 'P0001';
  end if;
  select coalesce(timezone, 'Europe/London'), (created_at at time zone coalesce(timezone, 'Europe/London'))::date
    into v_tz, v_since
    from public.organisations where id = p_organisation_id;
  -- Nothing exists before the business started using F&B Hub.
  p_from := greatest(p_from, v_since);
  if p_from > p_to then p_from := p_to; end if;
  v_today := private.org_today(p_organisation_id);
  v_to := least(p_to, v_today);
  v_start := (p_from::timestamp) at time zone v_tz;
  v_end := ((p_to + 1)::timestamp) at time zone v_tz;

  with
  days as (
    select d::date as d from generate_series(p_from, v_to, interval '1 day') as g(d)
  ),
  -- Scheduled checklists that were due each day (current schedule, from the day the
  -- template existed until it was archived) at properties the person can see.
  due as (
    select dy.d, t.id as template_id, t.name, l.id as location_id, t.due_time
    from days dy
    join public.checklist_templates t
      on t.organisation_id = p_organisation_id
     and t.current_version_id is not null
     and t.frequency in ('daily', 'weekly')
     and extract(isodow from dy.d)::smallint = any (t.weekdays)
     and (t.created_at at time zone v_tz)::date <= dy.d
     and (t.archived_at is null or (t.archived_at at time zone v_tz)::date > dy.d)
    join public.locations l
      on l.organisation_id = t.organisation_id
     and (t.location_id is null or t.location_id = l.id)
     and (l.created_at at time zone v_tz)::date <= dy.d
     and (l.archived_at is null or (l.archived_at at time zone v_tz)::date > dy.d)
    where p_location_id is null or l.id = p_location_id
  ),
  due_runs as (
    select due.*, r.status, r.completed_at,
           (r.status = 'completed' and (due.due_time is null
             or r.completed_at <= ((due.d + due.due_time)::timestamp at time zone v_tz))) as on_time
    from due
    left join public.checklist_runs r
      on r.template_id = due.template_id and r.location_id = due.location_id
     and r.run_date = due.d and r.is_scheduled
    -- Today's checklists count once their due time has passed or they are done, so a
    -- report run in the morning does not mark down work that is not yet due.
    where due.d < v_today or r.status = 'completed'
       or (due.due_time is not null and now() >= ((due.d + due.due_time)::timestamp at time zone v_tz))
  ),
  readings as (
    select resp.is_out_of_range
    from public.checklist_responses resp
    join public.checklist_runs r on r.id = resp.run_id
    join public.checklist_items i on i.id = resp.item_id
    where resp.organisation_id = p_organisation_id and i.kind = 'temperature'
      and resp.value_number is not null
      and resp.responded_at >= v_start and resp.responded_at < v_end
      and (p_location_id is null or r.location_id = p_location_id)
  ),
  ca as (
    select * from public.corrective_actions
    where organisation_id = p_organisation_id
      and (p_location_id is null or location_id = p_location_id)
  ),
  tk as (
    select * from public.tasks
    where organisation_id = p_organisation_id
      and (p_location_id is null or location_id = p_location_id)
  ),
  iss as (
    select * from public.incident_reports
    where organisation_id = p_organisation_id
      and (p_location_id is null or location_id = p_location_id)
  ),
  ho as (
    select * from public.handovers
    where organisation_id = p_organisation_id
      and (p_location_id is null or location_id = p_location_id)
      and submitted_at >= v_start and submitted_at < v_end
  ),
  br_base as (
    select b.id, b.requires_ack
    from public.briefings b
    where b.organisation_id = p_organisation_id
      and (p_location_id is null or b.location_id = p_location_id or b.location_id is null)
      and b.briefing_date between p_from and p_to
  ),
  -- Acknowledgements counted once per briefing (was one correlated count per briefing).
  br as (
    select bb.id, bb.requires_ack, coalesce(ac.n, 0) as acks
    from br_base bb
    left join (
      select a.briefing_id, count(*) as n
      from public.briefing_acknowledgements a
      where a.organisation_id = p_organisation_id and a.briefing_id in (select id from br_base)
      group by a.briefing_id
    ) ac on ac.briefing_id = bb.id
  ),
  -- Checklists due and completed per day, counted once (was two scans of due_runs per day).
  per_day as (
    select d, count(*) as due, count(*) filter (where status = 'completed') as completed
    from due_runs group by d
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'today', v_today, 'since', v_since,
    'checklists', jsonb_build_object(
      'due', (select count(*) from due_runs),
      'completed', (select count(*) from due_runs where status = 'completed'),
      'on_time', (select count(*) from due_runs where on_time),
      'daily', coalesce((
        select jsonb_agg(jsonb_build_object('date', dy.d,
          'due', coalesce(pd.due, 0), 'completed', coalesce(pd.completed, 0))
          order by dy.d)
        from days dy left join per_day pd on pd.d = dy.d), '[]'::jsonb),
      'most_missed', coalesce((
        select jsonb_agg(m order by m.missed desc, m.name)
        from (
          select name, count(*) filter (where status is distinct from 'completed') as missed, count(*) as due
          from due_runs group by template_id, name
          having count(*) filter (where status is distinct from 'completed') > 0
          order by 2 desc, 1 limit 5
        ) m), '[]'::jsonb)
    ),
    'temperatures', jsonb_build_object(
      'readings', (select count(*) from readings),
      'out_of_range', (select count(*) from readings where is_out_of_range)
    ),
    'corrective_actions', jsonb_build_object(
      'opened', (select count(*) from ca where created_at >= v_start and created_at < v_end),
      'resolved', (select count(*) from ca where resolved_at >= v_start and resolved_at < v_end),
      'open_now', (select count(*) from ca where status = 'open'),
      'median_hours_to_resolve', (
        select round((percentile_cont(0.5) within group (
          order by extract(epoch from resolved_at - created_at) / 3600))::numeric, 1)
        from ca where resolved_at >= v_start and resolved_at < v_end)
    ),
    'tasks', jsonb_build_object(
      'created', (select count(*) from tk where created_at >= v_start and created_at < v_end),
      'completed', (select count(*) from tk where status = 'done' and completed_at >= v_start and completed_at < v_end),
      'completed_on_time', (select count(*) from tk where status = 'done' and completed_at >= v_start
                            and completed_at < v_end and due_at is not null and completed_at <= due_at),
      'completed_with_due', (select count(*) from tk where status = 'done' and completed_at >= v_start
                             and completed_at < v_end and due_at is not null),
      'overdue_now', (select count(*) from tk where status = 'open' and due_at < now())
    ),
    'issues', jsonb_build_object(
      'reported', (select count(*) from iss where reported_at >= v_start and reported_at < v_end),
      'resolved', (select count(*) from iss where resolved_at >= v_start and resolved_at < v_end),
      'open_now', (select count(*) from iss where status <> 'resolved'),
      'median_hours_to_resolve', (
        select round((percentile_cont(0.5) within group (
          order by extract(epoch from resolved_at - reported_at) / 3600))::numeric, 1)
        from iss where resolved_at >= v_start and resolved_at < v_end),
      'by_kind', coalesce((
        select jsonb_object_agg(kind, n) from (
          select kind, count(*) as n from iss where reported_at >= v_start and reported_at < v_end
          group by kind) k), '{}'::jsonb),
      'by_severity', coalesce((
        select jsonb_object_agg(severity, n) from (
          select severity, count(*) as n from iss where reported_at >= v_start and reported_at < v_end
          group by severity) s), '{}'::jsonb)
    ),
    'handovers', jsonb_build_object(
      'submitted', (select count(*) from ho),
      'acknowledged', (select count(*) from ho where acknowledged_at is not null),
      'median_minutes_to_acknowledge', (
        select round((percentile_cont(0.5) within group (
          order by extract(epoch from acknowledged_at - submitted_at) / 60))::numeric)
        from ho where acknowledged_at is not null)
    ),
    'briefings', jsonb_build_object(
      'published', (select count(*) from br),
      'acknowledgements', (select coalesce(sum(acks), 0) from br where requires_ack)
    )
  ) into v_result;

  return v_result;
end;
$function$;
CREATE OR REPLACE FUNCTION public.fs_cleaning_schedule(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(task_id uuid, location_id uuid, title text, area text, frequency text, period_start date, period_end date, status text, signoff_id uuid, signed_by uuid, signed_at timestamp with time zone, note text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with today as (select private.org_today(p_org) as d)
  select t.id, t.location_id, t.title, t.area, t.frequency,
         p.period_start, private.fs_period_end(t.frequency, p.period_start),
         case
           when s.id is not null and s.late then 'late'
           when s.id is not null then 'done'
           when private.fs_period_end(t.frequency, p.period_start) < today.d then 'missed'
           else 'due' end,
         s.id, s.signed_by, s.signed_at, s.note
  from public.fs_cleaning_tasks t
  cross join today
  cross join lateral (
    select distinct private.fs_period_start(t.frequency, g::date) as period_start
    from generate_series(greatest(p_from, t.starts_on, p_to - 3660), least(p_to, today.d), interval '1 day') g
  ) p
  left join public.fs_cleaning_signoffs s on s.task_id = t.id and s.period_start = p.period_start
  where t.organisation_id = p_org
    and p.period_start >= private.fs_period_start(t.frequency, t.starts_on)
    and (t.archived_at is null or s.id is not null
         or p.period_start < private.fs_period_start(t.frequency, (t.archived_at at time zone 'Europe/London')::date))
  order by p.period_start desc, t.title;
$function$;
CREATE OR REPLACE FUNCTION public.hr_headcount(p_org uuid, p_year date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_today date; v_first int := 1; v_y date; v_now date; v_places uuid[]; v_pay uuid[]; v_rows jsonb; v_cost jsonb; v_until date; v_none int;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  v_today := private.org_today(p_org);
  if private.module_enabled(p_org, 'finance') then v_first := (private.fin_settings_of(p_org)).year_start_month; end if;
  -- always a whole year of the business: two views never overlap, so nothing can be taken from one another
  v_now := date_trunc('month', v_today);
  v_y := date_trunc('month', least(greatest(coalesce(p_year, v_today), v_today - 366), v_today + 731));
  v_y := (v_y - make_interval(months => (extract(month from v_y)::int - v_first + 12) % 12))::date;
  v_places := array(select l.id from public.locations l where l.organisation_id = p_org and l.archived_at is null and private.hr_place_ok(p_org, 'hr.view', l.id, null));
  if private.hr_can(p_org, 'pay.manage') then
    v_pay := array(select l from unnest(v_places) l where private.hr_place_ok(p_org, 'pay.manage', l, null));
  end if;

  with post as (
    select a.location_id, a.position_id, count(*) as n from public.memberships m cross join lateral private.pay_position(m.id) a
    where m.organisation_id = p_org and m.deleted_at is null and coalesce(m.starts_on, v_today) <= v_today and (m.ends_on is null or m.ends_on >= v_today) and a.location_id = any (v_places)
    group by 1, 2
  ), hiring as (
    select v.location_id, v.position_id, sum(case when v.state = 'open' then greatest(0, v.places - private.hr_vacancy_hired(v.id)) else 0 end) as open,
      sum((select count(*) from private.hr_applicants a where a.vacancy_id = v.id and a.stage = 'hired' and a.joined_on is null)) as coming
    from private.hr_vacancies v where v.organisation_id = p_org and v.state in ('open', 'filled', 'closed') and v.location_id = any (v_places) group by 1, 2
  ), plan as materialized (
    select * from private.hr_headcount_months(p_org, v_y, null) h where h.location_id = any (v_places)
  ), keys as (
    select location_id, position_id from post union select location_id, position_id from hiring where open + coming > 0 union select h.location_id, h.position_id from private.hr_headcount h where h.location_id = any (v_places)
  ), cost as (
    -- places: the fewest of the months that have any
    select p.location_id, p.position_id, min(p.places) filter (where p.places > 0) as fewest, bool_or(p.places > 0 and p.wage_pence is null) as no_band,
      sum(p.places * (p.wage_pence + p.employer_pence)) as pence
    from plan p where p.location_id = any (v_pay) group by 1, 2
  ), judged as (
    select c.*, case when c.fewest is null then 'none' when c.no_band then 'no_band' when c.fewest < 5 then 'few' end as why from cost c
  ), total as (
    select case when not exists (select 1 from judged where why is distinct from 'none') then 'none' when exists (select 1 from judged where why = 'no_band') then 'no_band'
        when (select min(x.n) from (select sum(p.places) as n from plan p join judged j using (location_id, position_id) group by p.month) x where x.n > 0) < 5
          -- what is left when the shown lines are taken away is five places or none
          or (select min(x.n) from (select sum(p.places) as n from plan p join judged j using (location_id, position_id) where j.why = 'few' group by p.month) x where x.n > 0) < 5 then 'few' end as why
  )
  select coalesce(jsonb_agg(jsonb_build_object('location_id', k.location_id, 'place', l.name, 'position_id', k.position_id, 'position', j.name,
             'in_post', coalesce(post.n, 0), 'open', coalesce(h.open, 0), 'coming', coalesce(h.coming, 0), 'seen', private.hr_headcount_print(k.location_id, k.position_id),
             'department_id', d.department_id, 'hours_week', d.hours_week, 'pay_type', d.pay_type,
             'now', (select x.places from private.hr_headcount x where x.location_id = k.location_id and x.position_id = k.position_id and x.from_month <= v_now order by x.from_month desc limit 1),
             'planned', (select jsonb_agg(case when p.places is not null then jsonb_build_object('places', p.places, 'hours', p.places * p.hours_week) end order by g)
                         from generate_series(0, 11) g left join plan p on p.location_id = k.location_id and p.position_id = k.position_id and p.month = (v_y + make_interval(months => g))::date),
             'changes', (select coalesce(jsonb_agg(jsonb_build_object('from', x.from_month, 'places', x.places) order by x.from_month), '[]') from private.hr_headcount x where x.location_id = k.location_id and x.position_id = k.position_id))
           || case when k.location_id = any (v_pay) then jsonb_build_object('cost', case when c.why is null then (round(c.pence / 10000) * 10000)::bigint end, 'cost_why', case when c.location_id is null then 'none' else c.why end) else '{}' end
           order by l.name, j.name, k.position_id), '[]'),
         case when cardinality(v_pay) > 0 then (select jsonb_build_object('why', t.why, 'total', case when t.why is null then (select (round(sum(z.pence) / 10000) * 10000)::bigint from judged z) end) from total t) end
    into v_rows, v_cost
  from keys k join public.locations l on l.id = k.location_id join public.job_positions j on j.id = k.position_id
  left join post using (location_id, position_id) left join hiring h using (location_id, position_id) left join judged c using (location_id, position_id)
  left join lateral (select * from private.hr_headcount x where x.location_id = k.location_id and x.position_id = k.position_id order by x.from_month desc limit 1) d on true;

  select count(*) into v_none from public.memberships m
  where m.organisation_id = p_org and m.deleted_at is null and coalesce(m.starts_on, v_today) <= v_today and (m.ends_on is null or m.ends_on >= v_today)
    and m.id in (select private.rls_hr_people('hr.view')) and not exists (select 1 from private.pay_position(m.id));
  select max(r.to_date) into v_until from private.fin_employer_rates r;
  return jsonb_build_object('year', v_y, 'today', v_today, 'finance', private.module_enabled(p_org, 'finance'), 'no_position', v_none, 'rows', v_rows,
    'places', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.name), '[]') from public.locations l where l.id = any (v_places)),
    'positions', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.name), '[]') from public.job_positions x where x.organisation_id = p_org and x.archived_at is null),
    'departments', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'location_id', x.location_id) order by x.name), '[]') from public.departments x
                    where x.organisation_id = p_org and x.archived_at is null and (x.location_id is null or x.location_id = any (v_places))))
    || case when v_cost is not null then jsonb_build_object('cost', v_cost || jsonb_build_object('rates_until', case when v_until < (v_y + interval '1 year')::date then v_until end)) else '{}' end;
end;
$function$;
drop function private.break_totals(uuid, timestamptz, timestamptz);
