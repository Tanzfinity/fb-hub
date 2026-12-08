-- Taventra Hub · Faster operations report (09/12/2026).
--
-- Root cause (local Postgres 16 harness, seeded business of 3 sites and a year of records, owner;
-- see the A2 report): for a 365-day period most of the time went on the daily checklist series,
-- which counted the materialised due_runs list twice for every day (365 × about 4,400 rows,
-- twice); briefing acknowledgements were counted with one correlated query per briefing (1,095
-- queries, each running the acknowledgements' row-level security).
--
-- Changes, results identical: the per-day counts are one GROUP BY joined to the days; the
-- acknowledgements are one GROUP BY over this period's briefings. Measured with JIT off (as the
-- live project runs), independent review: 365 days 253 → 74 ms, 30 days 48 → 23 ms, 7 days
-- 25 → 22 ms. JIT is also switched off for this function (no effect live, where it is already
-- off). Same signature, SECURITY INVOKER, search_path '' and grants. Everything else is the query
-- of 20261204104358_p6c_report_operations_today.sql.

create or replace function public.report_operations(
  p_organisation_id uuid, p_from date, p_to date, p_location_id uuid default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
set jit = off
as $$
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
$$;

revoke all on function public.report_operations(uuid, date, date, uuid) from public, anon;
grant execute on function public.report_operations(uuid, date, date, uuid) to authenticated;
