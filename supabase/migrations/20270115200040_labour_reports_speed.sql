-- Taventra Hub · Labour cost and Performance work out pay rates once per change (29/12/2026).
-- Both looked up the rate for every clocked shift. With 200 people a quarter of labour cost and a year of
-- Performance passed the 8-second limit. The figures are the same.
-- Test: supabase/tests/pay_figures_test.sql.
-- Rollback: docs/rollback/2026-12-29-labour-reports-speed.sql.

create or replace function public.labour_cost_breakdown(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(location_id uuid, department_id uuid, worked_minutes integer, cost_pence bigint, uncosted_entries integer, training_minutes integer, training_pence bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Choose a period of up to three months.' using errcode = 'P0001';
  end if;
  return query
  with rates as materialized (
    select s.* from private.cost_rate_spans(array(select m.id from public.memberships m where m.organisation_id = p_org)) s
  ),
  e as (
    select te.location_id as loc, sh.department_id as dep, te.membership_id,
      coalesce(sh.is_training, false) as tr,
      (te.clock_in_at at time zone 'Europe/London')::date as d,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    left join public.shifts sh on sh.id = te.shift_id
    where te.organisation_id = p_org and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
      and te.clock_in_at >= (p_from::timestamp at time zone 'Europe/London')
      and te.clock_in_at < ((p_to + 1)::timestamp at time zone 'Europe/London')
      and te.location_id in (select l.id from public.locations l
                             where l.organisation_id = p_org and private.can_access_location(p_org, l.id))
  )
  select e.loc, e.dep,
    coalesce(sum(e.mins) filter (where not e.tr), 0)::int,
    coalesce(sum(round(e.mins * r.rate / 60.0)) filter (where r.rate is not null and not e.tr), 0)::bigint,
    count(*) filter (where r.rate is null)::int,
    coalesce(sum(e.mins) filter (where e.tr), 0)::int,
    coalesce(sum(round(e.mins * r.rate / 60.0)) filter (where r.rate is not null and e.tr), 0)::bigint
  from e
  left join rates r on r.membership_id = e.membership_id
    and e.d >= r.from_day and (r.until_day is null or e.d < r.until_day)
  group by e.loc, e.dep
  order by 4 desc;
end;
$function$;

create or replace function public.performance_summary(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(location_id uuid, takings_pence bigint, labour_pence bigint, labour_uncosted integer, sick_days integer, sickness_pence bigint, waste_pence bigint, waste_uncosted integer, waste_top jsonb, complaints integer, checks_due integer, checks_missed integer, recovery_pence bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
#variable_conflict use_column
declare
  v_tz text;
  v_today date;
  v_start timestamptz;
  v_end timestamptz;
  v_takings boolean;
  v_pay boolean;
  v_sick boolean;
  v_sick_cost boolean;
  v_waste boolean;
  v_complaints boolean;
  v_checks boolean;
  v_recovery boolean;
  v_sc jsonb := '{}'::jsonb;
  v_whole uuid[];
  v_plans uuid[];
  v_stock uuid[];
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = '22023';
  end if;
  select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = p_org;
  v_today := private.org_today(p_org);
  v_start := (p_from::timestamp) at time zone v_tz;
  v_end := ((p_to + 1)::timestamp) at time zone v_tz;

  v_takings := private.module_enabled(p_org, 'rota') and private.has_permission(p_org, 'takings.manage');
  v_pay := private.module_enabled(p_org, 'time_attendance') and private.hr_can(p_org, 'pay.manage');
  v_sick := private.module_enabled(p_org, 'rota') and private.has_permission(p_org, 'rota.manage');
  v_sick_cost := private.module_enabled(p_org, 'rota') and private.hr_can(p_org, 'pay.manage');
  v_waste := private.module_enabled(p_org, 'stock') and private.has_permission(p_org, 'stock.manage');
  -- Property-wide figures only for the people they belong to: empty for anyone else, not zero.
  v_whole := array(select w.location_id from private.rls_whole_property_locations() w where w.organisation_id = p_org);
  v_plans := array(select w.location_id from private.rota_property_locations() w where w.organisation_id = p_org);
  v_stock := array(select w.location_id from private.rls_stock_locations() w where w.organisation_id = p_org);
  v_complaints := private.module_enabled(p_org, 'incidents');
  v_checks := private.module_enabled(p_org, 'daily_operations');
  v_recovery := private.module_enabled(p_org, 'incidents') and private.has_permission(p_org, 'incidents.manage');

  if v_sick_cost then
    select coalesce(jsonb_object_agg(s.loc, s.pence), '{}'::jsonb) into v_sc
    from (select sc.location_id::text as loc, sum(coalesce(sc.ssp_pence, 0) + coalesce(sc.cover_pence, 0))::bigint as pence
          from public.sickness_cost(p_org, p_from, p_to) sc
          where sc.location_id is not null
          group by 1) s;
  end if;

  return query
  with
  sites as (
    select l.id, l.created_at, l.archived_at
    from public.locations l
    where l.organisation_id = p_org
      and (l.archived_at is null or l.archived_at >= v_start)
      and private.can_access_location(p_org, l.id)
  ),
  sales as (
    select s.location_id as loc, s.day, s.stream, s.source, s.net_pence,
           bool_or(s.source <> 'manual') over (partition by s.location_id, s.day, s.stream) as has_system
    from public.sales_records s
    where v_takings and s.organisation_id = p_org and s.day between p_from and p_to
  ),
  takings as (
    select loc, sum(net_pence)::bigint as pence from sales
    where not (has_system and source = 'manual') group by loc
  ),
  entries as (
    select te.location_id as loc, te.membership_id,
      (te.clock_in_at at time zone v_tz)::date as d,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    where v_pay and te.organisation_id = p_org and te.clock_out_at is not null
      and te.clock_in_at >= v_start and te.clock_in_at < v_end
  ),
  rates as materialized (
    select s.* from private.cost_rate_spans(array(select m.id from public.memberships m where m.organisation_id = p_org and v_pay)) s
  ),
  labour as (
    select e.loc, coalesce(sum(round(e.mins * r.rate / 60.0)) filter (where r.rate is not null), 0)::bigint as pence,
           count(*) filter (where r.rate is null)::int as uncosted
    from entries e
    left join rates r on r.membership_id = e.membership_id
      and e.d >= r.from_day and (r.until_day is null or e.d < r.until_day)
    group by e.loc
  ),
  sick_people as (
    select distinct lr.membership_id as mid, d::date as day
    from public.leave_requests lr
    join public.leave_types lt on lt.id = lr.leave_type_id and lt.system_key = 'sick'
    cross join lateral generate_series(greatest(lr.starts_on, p_from), least(lr.ends_on, p_to), interval '1 day') d
    where v_sick and lr.organisation_id = p_org and lr.status = 'approved'
      and lr.starts_on <= p_to and lr.ends_on >= p_from
  ),
  sick as (
    select h.loc, count(*)::int as days
    from sick_people sp
    cross join lateral (
      select ea.location_id as loc from public.employee_assignments ea
      where ea.membership_id = sp.mid and ea.organisation_id = p_org
      order by ea.is_primary desc, ea.created_at, ea.id limit 1) h
    group by h.loc
  ),
  waste_rows as (
    select m.location_id as loc, m.item_id, -m.quantity_change as qty, nullif(m.unit_cost_exact, 0) as cost
    from public.st_movements m
    where v_waste and m.organisation_id = p_org and private.st_is_waste(m.kind, m.reason)
      and m.occurred_at >= v_start and m.occurred_at < v_end
  ),
  waste_items as (
    select w.loc, i.name, coalesce(sum(round(w.qty * w.cost)) filter (where w.cost is not null), 0)::bigint as pence,
           sum(w.qty) as quantity,
           row_number() over (partition by w.loc order by coalesce(sum(round(w.qty * w.cost)) filter (where w.cost is not null), 0) desc,
                              sum(w.qty) desc, i.name) as rn
    from waste_rows w join public.st_items i on i.id = w.item_id
    group by w.loc, i.name
  ),
  waste as (
    select w.loc, sum(round(w.qty * w.cost)) filter (where w.cost is not null)::bigint as pence,
           count(*) filter (where w.cost is null)::int as uncosted
    from waste_rows w group by w.loc
  ),
  waste_top as (
    select wi.loc, jsonb_agg(jsonb_build_object('name', wi.name, 'pence', wi.pence, 'quantity', wi.quantity) order by wi.rn) as top
    from waste_items wi where wi.rn <= 3 group by wi.loc
  ),
  complaints as (
    select ir.location_id as loc, count(*)::int as n
    from public.incident_reports ir
    where v_complaints and ir.organisation_id = p_org
      and (ir.kind = 'guest' or ir.food_category = 'complaint')
      and private.can_access_department(p_org, ir.location_id, ir.department_id)
      and ir.reported_at >= v_start and ir.reported_at < v_end
    group by 1
  ),
  recovery as (
    select g.location_id as loc, sum(g.cost_pence)::bigint as pence
    from public.guest_recoveries g
    join public.incident_reports ir on ir.id = g.incident_id
    where v_recovery and g.organisation_id = p_org
      and private.can_access_department(p_org, g.location_id, g.department_id)
      and ir.reported_at >= v_start and ir.reported_at < v_end
    group by 1
  ),
  -- Scheduled checklists due each day before today (the report_operations rule), and whether done.
  days as (
    select g::date as d from generate_series(p_from, least(p_to, v_today - 1), interval '1 day') g
    where v_checks
  ),
  due as (
    select dy.d, t.id as template_id, s.id as loc
    from days dy
    join public.checklist_templates t
      on t.organisation_id = p_org and t.current_version_id is not null
     and t.frequency in ('daily', 'weekly')
     and extract(isodow from dy.d)::smallint = any (t.weekdays)
     and (t.created_at at time zone v_tz)::date <= dy.d
     and (t.archived_at is null or (t.archived_at at time zone v_tz)::date > dy.d)
    join sites s
      on (t.location_id is null or t.location_id = s.id)
     and (s.created_at at time zone v_tz)::date <= dy.d
     and (s.archived_at is null or (s.archived_at at time zone v_tz)::date > dy.d)
  ),
  checks as (
    select du.loc, count(*)::int as due,
           count(*) filter (where not exists (
             select 1 from public.checklist_runs r
             where r.template_id = du.template_id and r.location_id = du.loc and r.run_date = du.d
               and r.is_scheduled and r.status = 'completed'))::int as missed
    from due du group by du.loc
  )
  select s.id,
    case when v_takings and s.id = any (v_whole) then coalesce(tk.pence, 0) end,
    case when v_pay then coalesce(lb.pence, 0) end,
    case when v_pay then coalesce(lb.uncosted, 0) end,
    case when v_sick and s.id = any (v_plans) then coalesce(sk.days, 0) end,
    case when v_sick_cost then coalesce((v_sc ->> s.id::text)::bigint, 0) end,
    case when v_waste and s.id = any (v_stock) then coalesce(ws.pence, 0) end,
    case when v_waste and s.id = any (v_stock) then coalesce(ws.uncosted, 0) end,
    case when v_waste and s.id = any (v_stock) then coalesce(wt.top, '[]'::jsonb) end,
    case when v_complaints then coalesce(cp.n, 0) end,
    case when v_checks then coalesce(ck.due, 0) end,
    case when v_checks then coalesce(ck.missed, 0) end,
    case when v_recovery then coalesce(rc.pence, 0) end
  from sites s
  left join takings tk on tk.loc = s.id
  left join labour lb on lb.loc = s.id
  left join sick sk on sk.loc = s.id
  left join waste ws on ws.loc = s.id
  left join waste_top wt on wt.loc = s.id
  left join complaints cp on cp.loc = s.id
  left join checks ck on ck.loc = s.id
  left join recovery rc on rc.loc = s.id
  order by s.id;
end;
$function$;
