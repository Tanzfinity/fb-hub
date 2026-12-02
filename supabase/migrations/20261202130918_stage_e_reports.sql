-- F&B Hub · Redesign Stage E · Reports and performance
-- Reports are computed from records F&B Hub already holds. The function is
-- SECURITY INVOKER: every figure counts only rows the person can see, so
-- property and department scoping apply automatically.

update public.modules
  set status = 'available', name = 'Reports and Performance',
      description = 'Checklist completion, temperatures, corrective actions, tasks, issues, handovers and briefings over time.'
  where key = 'reporting';

insert into public.permissions (key, module_key, description) values
  ('reports.view', 'reporting', 'View reports for the properties and departments they can see');

insert into public.role_template_permissions (role_key, permission_key)
select r.key, 'reports.view'
from (values ('owner'), ('admin'), ('manager'), ('general_manager'), ('department_manager'),
             ('duty_manager'), ('supervisor')) as r(key);

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, 'reports.view'
from public.roles r
where r.is_system and r.key in ('owner', 'admin', 'manager', 'general_manager', 'department_manager',
                                'duty_manager', 'supervisor')
on conflict do nothing;

update public.business_templates
  set recommended_modules = array_append(recommended_modules, 'reporting')
  where not ('reporting' = any (recommended_modules));
insert into public.organisation_modules (organisation_id, module_key)
select o.id, 'reporting' from public.organisations o
on conflict do nothing;

-- One call returns every section for a period (dates are the organisation's local
-- dates, inclusive) and optionally one property.
create or replace function public.report_operations(
  p_organisation_id uuid, p_from date, p_to date, p_location_id uuid default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_tz text;
  v_today date;
  v_to date;
  v_start timestamptz;
  v_end timestamptz;
  v_result jsonb;
begin
  if not (private.module_member(p_organisation_id, 'reporting')
          and private.has_permission(p_organisation_id, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = 'P0001';
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_organisation_id;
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
  br as (
    select b.id, b.requires_ack,
           (select count(*) from public.briefing_acknowledgements a where a.briefing_id = b.id) as acks
    from public.briefings b
    where b.organisation_id = p_organisation_id
      and (p_location_id is null or b.location_id = p_location_id or b.location_id is null)
      and b.briefing_date between p_from and p_to
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'today', v_today,
    'checklists', jsonb_build_object(
      'due', (select count(*) from due_runs),
      'completed', (select count(*) from due_runs where status = 'completed'),
      'on_time', (select count(*) from due_runs where on_time),
      'daily', coalesce((
        select jsonb_agg(jsonb_build_object('date', dy.d,
          'due', (select count(*) from due_runs x where x.d = dy.d),
          'completed', (select count(*) from due_runs x where x.d = dy.d and x.status = 'completed'))
          order by dy.d)
        from days dy), '[]'::jsonb),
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
$$;

revoke all on function public.report_operations(uuid, date, date, uuid) from public, anon;
grant execute on function public.report_operations(uuid, date, date, uuid) to authenticated;
