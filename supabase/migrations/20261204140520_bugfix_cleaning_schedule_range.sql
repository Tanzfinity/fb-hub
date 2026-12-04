-- Bug scan, second round (04/12/2026).
-- 8. Cleaning schedule over long periods --------------------------------------------------
-- The schedule only generated the last 93 days of any range, so Reports over longer
-- periods counted cleaning for the final ~3 months only. It now starts at the later of
-- the range start and the task's start (with a 10-year safety limit).
create or replace function public.fs_cleaning_schedule(p_org uuid, p_from date, p_to date)
returns table (
  task_id uuid, location_id uuid, title text, area text, frequency text,
  period_start date, period_end date, status text,
  signoff_id uuid, signed_by uuid, signed_at timestamptz, note text
)
language sql
stable
set search_path = ''
as $$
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
$$;
revoke execute on function public.fs_cleaning_schedule(uuid, date, date) from public, anon;
grant execute on function public.fs_cleaning_schedule(uuid, date, date) to authenticated;
