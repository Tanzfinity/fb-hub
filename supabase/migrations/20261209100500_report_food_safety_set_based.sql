-- Taventra Hub · Faster food safety report (09/12/2026).
--
-- Findings (local Postgres 16 harness, seeded business of 3 sites, 24 fridges and a year of
-- records, owner; see the A2 report): dates were compared as (recorded_at at time zone)::date,
-- which no index can use; each equipment-day ran two correlated EXISTS probes; the first reading
-- of each fridge was found by reading all of its readings. The resulting cost estimate (about
-- 723,000) also triggers JIT compilation where JIT is on (3,270 ms against 36 ms for 7 days on the
-- harness); the live project runs with jit = off, so that part does not apply there.
--
-- Changes, results identical: periods compared as times (recorded_at >= start of p_from and
-- < start of p_to + 1, the same rows); the days with a reading are read once for the period
-- (DISTINCT equipment and local day) and counted per piece of equipment, and its days in the
-- period are worked out from its first and last day, instead of a row and two EXISTS probes per
-- equipment-day; the first reading is min(recorded_at), which the (equipment_id, recorded_at)
-- index answers directly; JIT off for this function. Measured with JIT off, independent review:
-- 7 days (the dashboard) 48 → 21 ms, 30 days 41 → 20 ms, 365 days 162 → 170 ms (no gain; most of
-- that time is fs_cleaning_schedule). Same signature, SECURITY INVOKER, search_path '' and grants.
-- Everything else is 20261204032334_p6c_food_safety_today.sql.

create or replace function public.report_food_safety(
  p_org uuid, p_from date, p_to date, p_location uuid default null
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
$$;
revoke all on function public.report_food_safety(uuid, date, date, uuid) from public, anon;
grant execute on function public.report_food_safety(uuid, date, date, uuid) to authenticated;
comment on function public.report_food_safety(uuid, date, date, uuid) is
  'Phase 6C: per property, temperatures, equipment-days logged, cleaning, deliveries, food safety issues and corrective actions for a period, as the signed-in person can see them. A summary of records, not a compliance rating.';
