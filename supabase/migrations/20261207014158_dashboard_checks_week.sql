-- Overview redesign: "Checks on time" chart and the opening/closing checks bars.
-- Scheduled checklists due, completed and completed on time, per day and per template
-- category, for one property or (p_location null) every property the caller can see.
-- Due and on-time rules are those of report_operations (20261204104358): current schedule
-- by weekday, template and property lifetime, today counted only once due or done, on time
-- = completed by the template's due time (organisation time zone, Europe/London default).
-- Security invoker: the caller's RLS on templates, runs and locations applies (property
-- scoping included). Set-based; no per-row helper calls.

create function public.dashboard_checks_week(p_org uuid, p_location uuid, p_from date, p_to date)
returns table (day date, category text, due int, completed int, on_time int)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_tz text;
  v_today date;
  v_to date;
  v_now timestamptz := now();
begin
  if not private.module_member(p_org, 'daily_operations') then
    raise exception 'You do not have access to checklists.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 30 then
    raise exception 'Choose a period of up to 31 days.' using errcode = 'P0001';
  end if;
  select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = p_org;
  v_tz := coalesce(v_tz, 'Europe/London');
  v_today := private.org_today(p_org);
  v_to := least(p_to, v_today);
  if v_to < p_from then
    return;
  end if;

  return query
  with
  days as (
    select g.d::date as d from generate_series(p_from, v_to, interval '1 day') as g(d)
  ),
  due_list as (
    select dy.d, t.id as template_id, t.category as cat, l.id as location_id, t.due_time
    from days dy
    join public.checklist_templates t
      on t.organisation_id = p_org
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
    where p_location is null or l.id = p_location
  ),
  due_runs as (
    select dl.d, dl.cat, (r.status = 'completed') as done,
           (r.status = 'completed' and (dl.due_time is null
             or r.completed_at <= ((dl.d + dl.due_time)::timestamp at time zone v_tz))) as in_time
    from due_list dl
    left join public.checklist_runs r
      on r.template_id = dl.template_id and r.location_id = dl.location_id
     and r.run_date = dl.d and r.is_scheduled
    -- Today's checklists count once their due time has passed or they are done.
    where dl.d < v_today or r.status = 'completed'
       or (dl.due_time is not null and v_now >= ((dl.d + dl.due_time)::timestamp at time zone v_tz))
  )
  select dr.d, dr.cat, count(*)::int, (count(*) filter (where dr.done))::int,
         (count(*) filter (where dr.in_time))::int
  from due_runs dr
  group by dr.d, dr.cat
  order by dr.d, dr.cat;
end;
$$;

revoke all on function public.dashboard_checks_week(uuid, uuid, date, date) from public, anon;
grant execute on function public.dashboard_checks_week(uuid, uuid, date, date) to authenticated;
