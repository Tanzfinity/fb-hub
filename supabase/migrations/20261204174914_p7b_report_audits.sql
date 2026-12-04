-- Taventra Hub · Phase 7B · Audit scores in Reports.
-- public.report_audits(org, from, to, location): per property, the audits submitted in
-- the period (average score, passed, below the pass mark, critical failures) and their
-- corrective actions; plus the average score per property per month for the trend chart.
-- Runs as the caller, so RLS shows only audits the person may see.
create or replace function public.report_audits(p_org uuid, p_from date, p_to date, p_location uuid default null)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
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
$$;
revoke all on function public.report_audits(uuid, date, date, uuid) from public, anon;
grant execute on function public.report_audits(uuid, date, date, uuid) to authenticated;
