-- Phase 6C: the food safety summary no longer marks down today's unfinished work.
-- Cleaning counts only items with a known outcome (done, late or missed), and today's
-- equipment-days count only once a reading exists. Otherwise unchanged.

create or replace function public.report_food_safety(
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
  v_today date;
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
             -- Today counts only once it has a reading, so a morning report is not marked down.
             count(*) filter (where d.d < v_today or exists (
               select 1 from public.fs_temperature_logs t
               where t.equipment_id = e.id
                 and t.recorded_at >= (d.d::timestamp at time zone v_tz))) as days,
             count(*) filter (where exists (
               select 1 from public.fs_temperature_logs t
               where t.equipment_id = e.id
                 and t.recorded_at >= (d.d::timestamp at time zone v_tz)
                 and t.recorded_at < ((d.d + 1)::timestamp at time zone v_tz))) as logged
      from public.fs_equipment e
      cross join lateral (
        select g::date as d
        from generate_series(
          greatest(p_from, least((e.created_at at time zone v_tz)::date,
            coalesce((select min(t0.recorded_at at time zone v_tz)::date from public.fs_temperature_logs t0
                      where t0.equipment_id = e.id), (e.created_at at time zone v_tz)::date))),
          least(v_to, coalesce((e.archived_at at time zone v_tz)::date - 1, v_to)),
          interval '1 day') as g
      ) d
      where e.organisation_id = p_org
        and (p_location is null or e.location_id = p_location)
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
