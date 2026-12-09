-- Taventra Hub · Operational Health score (owner approval 09/12/2026).
-- docs/superpowers/specs/2026-12-08-operational-health-score.md, approved as proposed.
--
-- One row per area the caller may see, with this week's and last week's counts:
--   food_safety  each piece of equipment in use is due one reading a day by 12:00 (the time
--                after which the Action Centre lists it as missing); done = a reading that day
--                before 12:00. Today counts once it is past 12:00 or a reading is in.
--   cleaning     cleaning periods (day, week or month) that ended in the window; done = signed
--                off (late sign-offs included). A period still open counts once signed off.
--   staffing     published shifts that started in the window (5 minutes' grace); done = someone
--                assigned and, when Time & Attendance is on and the caller manages clocking,
--                clocked in no more than 5 minutes after the start (the app's lateness rule).
--   maintenance  open jobs with a due date as at the end of the window; done = not overdue
--                (due today or later). Jobs with no due date and cancelled jobs are left out.
-- "This week" is the last 7 days up to now (today and the 6 days before, Europe/London or the
-- organisation's time zone); "last week" is the 7 days before that. A score is the whole
-- percentage done of due, only when at least 5 items were due; otherwise null (never 0).
--
-- Gates: food safety and cleaning need Food Safety and Reporting on and reports.view; staffing
-- needs the rota on and rota.view; maintenance needs the module on. An area the caller cannot
-- see is not returned. Security invoker: every row is read under the caller's RLS (property
-- scoping included), so the figures are "based on what you can see". Reads existing tables
-- only; nothing is stored.

create function public.operational_health(p_org uuid, p_location uuid default null)
returns table (area text, due int, done int, score int, prev_due int, prev_done int, prev_score int)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_tz text;
  v_now timestamptz := now();
  v_today date;
  v_from date;
  v_prev_from date;
  v_fs boolean;
  v_rota boolean;
  v_clock boolean;
  v_mt boolean;
begin
  if p_org is null or not private.is_org_member(p_org) then
    raise exception 'You are not a member of this business.' using errcode = '42501';
  end if;
  select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = p_org;
  v_tz := coalesce(v_tz, 'Europe/London');
  v_today := private.org_today(p_org);
  v_from := v_today - 6;
  v_prev_from := v_today - 13;

  v_fs := private.module_member(p_org, 'food_safety') and private.module_member(p_org, 'reporting')
          and private.has_permission(p_org, 'reports.view');
  v_rota := private.module_member(p_org, 'rota') and private.has_permission(p_org, 'rota.view');
  v_clock := private.module_enabled(p_org, 'time_attendance') and private.has_permission(p_org, 'time.manage');
  v_mt := private.module_member(p_org, 'maintenance');

  return query
  with
  days as (
    select g.d::date as d
    from generate_series(v_prev_from::timestamp, v_today::timestamp, interval '1 day') as g(d)
  ),
  items as (
    -- Food safety: one reading per piece of equipment per day, by 12:00.
    select 'food_safety'::text as a, dy.d >= v_from as cur,
           exists (select 1 from public.fs_temperature_logs tl
                   where tl.equipment_id = e.id
                     and tl.recorded_at >= (dy.d::timestamp at time zone v_tz)
                     and tl.recorded_at < ((dy.d + time '12:00') at time zone v_tz)) as ok
    from days dy
    join public.fs_equipment e
      on e.organisation_id = p_org
     and (p_location is null or e.location_id = p_location)
     and e.created_at < ((dy.d + time '12:00') at time zone v_tz)
     and (e.archived_at is null or (e.archived_at at time zone v_tz)::date > dy.d)
    where v_fs
      and (dy.d < v_today
           or v_now >= ((v_today + time '12:00') at time zone v_tz)
           or exists (select 1 from public.fs_temperature_logs tl
                      where tl.equipment_id = e.id
                        and tl.recorded_at >= (v_today::timestamp at time zone v_tz)
                        and tl.recorded_at < ((v_today + time '12:00') at time zone v_tz)))

    union all
    -- Cleaning: periods that ended in the window (or are already signed off).
    select 'cleaning', c.period_end >= v_from, c.status in ('done', 'late')
    from public.fs_cleaning_schedule(p_org, v_prev_from - 31, v_today) c
    where v_fs
      and (p_location is null or c.location_id = p_location)
      and c.period_end between v_prev_from and v_today
      and (c.period_end < v_today or c.status in ('done', 'late'))

    union all
    -- Staffing: published shifts that started (5 minutes' grace) in the window.
    select 'staffing', s.starts_at >= (v_from::timestamp at time zone v_tz),
           s.membership_id is not null
           and (not v_clock or exists (
                 select 1 from public.time_entries te
                 where te.membership_id = s.membership_id
                   and (te.shift_id = s.id
                        or (te.clock_in_at >= s.starts_at - interval '3 hours' and te.clock_in_at < s.ends_at))
                   and te.clock_in_at <= s.starts_at + interval '5 minutes'))
    from public.shifts s
    where v_rota
      and s.organisation_id = p_org
      and s.status = 'published'
      and (p_location is null or s.location_id = p_location)
      and s.starts_at >= (v_prev_from::timestamp at time zone v_tz)
      and s.starts_at + interval '5 minutes' <= v_now

    union all
    -- Maintenance: open jobs with a due date at the end of each window, not overdue.
    select 'maintenance', w.cur, j.due_on >= w.d
    from (values (true, v_now, v_today),
                 (false, (v_from::timestamp at time zone v_tz), v_from - 1)) as w(cur, t, d)
    join public.mt_jobs j
      on j.organisation_id = p_org
     and (p_location is null or j.location_id = p_location)
     and j.due_on is not null
     and j.status <> 'cancelled'
     and j.reported_at <= w.t
     and (j.status <> 'fixed' or j.fixed_at is not null)
     and (j.fixed_at is null or j.fixed_at > w.t)
    where v_mt
  ),
  shown as (
    select v.a, v.ord
    from (values ('food_safety', 1), ('cleaning', 2), ('staffing', 3), ('maintenance', 4)) as v(a, ord)
    where (v.a in ('food_safety', 'cleaning') and v_fs)
       or (v.a = 'staffing' and v_rota)
       or (v.a = 'maintenance' and v_mt)
  ),
  counted as (
    select sh.a, sh.ord,
           (count(i.a) filter (where i.cur))::int as due,
           (count(i.a) filter (where i.cur and i.ok))::int as done,
           (count(i.a) filter (where not i.cur))::int as prev_due,
           (count(i.a) filter (where not i.cur and i.ok))::int as prev_done
    from shown sh
    left join items i on i.a = sh.a
    group by sh.a, sh.ord
  )
  select c.a, c.due, c.done,
         case when c.due >= 5 then round(100.0 * c.done / c.due)::int end,
         c.prev_due, c.prev_done,
         case when c.prev_due >= 5 then round(100.0 * c.prev_done / c.prev_due)::int end
  from counted c
  order by c.ord;
end;
$$;

comment on function public.operational_health(uuid, uuid) is
  'Operational Health: per area, items due and done this week and last week, with a score only from 5 due items. A summary of records kept in Taventra Hub; not an inspection rating.';
revoke all on function public.operational_health(uuid, uuid) from public, anon;
grant execute on function public.operational_health(uuid, uuid) to authenticated;
