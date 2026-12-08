-- Taventra Hub · Daily metrics rollups (09/12/2026).
--
-- public.metrics_daily holds one number per business, property, local day and metric, worked
-- out from the module tables so reports, the health score, AI context and group views can read
-- a few hundred rows instead of aggregating a year of records live. Nothing reads it yet; the
-- report functions are unchanged.
--
-- Metrics (property level, organisation's local day; a missing row means 0):
--   checklists.completed           checklist runs completed, by run date
--   temperature.readings           temperature log readings, by local reading day
--   temperature.out_of_range       of which out of range
--   deliveries.total               deliveries recorded
--   deliveries.rejected            of which rejected
--   incidents.reported             issues reported
--   tasks.completed                tasks done (with a property), by local completion day
--   tasks.completed_on_time        of which done by their due time
--   corrective_actions.opened      corrective actions opened (with a property)
--   shifts.planned_minutes         published, non-training shift minutes less breaks, by start day
--
-- Who can read: members with reports.view in a business with Reports switched on, for a property
-- they can access (locations.access_all or an assignment there) and all of its departments
-- (departments.access_all, or an assignment at that property with no department). A department-only manager does not see property totals, because
-- they would include other departments' records.
--
-- Freshness: business events queue a "metrics.refresh_day" job (private.event_handlers, the
-- outbox); private.metrics_run_jobs() (pg_cron, every 10 minutes) recomputes each affected day
-- once; private.metrics_nightly() recomputes the last two days of every business to catch edits.
-- History is filled by private.metrics_refresh(org, from, to) (up to 400 days a call).
-- Known gaps (nothing reads the table yet): readings and deliveries have no event of their own,
-- so today's temperature.readings, deliveries.* and corrective_actions.opened refresh when another
-- event for that business and day arrives, or at night; edits older than two days are not
-- recomputed unless refreshed by hand.

create table public.metrics_daily (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  day date not null,
  metric text not null check (metric ~ '^[a-z][a-z_]*\.[a-z_]+$' and char_length(metric) <= 64),
  value numeric not null,
  computed_at timestamptz not null default now(),
  primary key (organisation_id, location_id, day, metric)
);
create index metrics_daily_org_metric_day_idx on public.metrics_daily (organisation_id, metric, day);

alter table public.metrics_daily enable row level security;
revoke all on table public.metrics_daily from public, anon, authenticated;
grant select on table public.metrics_daily to authenticated;
comment on table public.metrics_daily is
  'Daily rollups per business, property, local day and metric (counts and minutes only). Written only by private.metrics_refresh().';

create policy metrics_daily_read on public.metrics_daily
  for select to authenticated
  using (
    organisation_id in (select private.rls_module_orgs('reporting'))
    and organisation_id in (select private.rls_permission_orgs('reports.view'))
    -- a property I can access ...
    and (organisation_id in (select private.rls_permission_orgs('locations.access_all'))
         or (organisation_id, location_id) in
            (select a.organisation_id, a.location_id from private.rls_assigned_locations() a))
    -- ... and all of its departments
    and (organisation_id in (select private.rls_all_department_orgs())
         or (organisation_id, location_id) in
            (select a.organisation_id, a.location_id from private.rls_department_assignments() a
             where a.department_id is null))
  );

create function private.metrics_refresh(p_org uuid, p_from date, p_to date)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_start timestamptz;
  v_end timestamptz;
  n integer;
begin
  if p_org is null or p_from is null or p_to is null or p_from > p_to or p_to - p_from > 400 then
    raise exception 'Choose a period of up to 400 days.' using errcode = '22023';
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_org;
  if v_tz is null then
    return 0;
  end if;
  v_start := p_from::timestamp at time zone v_tz;
  v_end := (p_to + 1)::timestamp at time zone v_tz;
  -- One refresh per business at a time (the job runner, the nightly run and a backfill can
  -- overlap); the second waits and then recomputes from the committed records.
  perform pg_advisory_xact_lock(hashtextextended('metrics_daily:' || p_org::text, 0));

  delete from public.metrics_daily where organisation_id = p_org and day between p_from and p_to;

  insert into public.metrics_daily (organisation_id, location_id, day, metric, value)
  select p_org, x.location_id, x.day, x.metric, x.value
  from (
    select r.location_id, r.run_date as day, 'checklists.completed' as metric, count(*)::numeric as value
    from public.checklist_runs r
    where r.organisation_id = p_org and r.status = 'completed' and r.run_date between p_from and p_to
    group by 1, 2
    union all
    select t.location_id, (t.recorded_at at time zone v_tz)::date, m.metric, count(*) filter (where m.all_rows or not t.in_range)
    from public.fs_temperature_logs t
    cross join (values ('temperature.readings', true), ('temperature.out_of_range', false)) m(metric, all_rows)
    where t.organisation_id = p_org and t.recorded_at >= v_start and t.recorded_at < v_end
    group by 1, 2, 3
    union all
    select dl.location_id, (dl.recorded_at at time zone v_tz)::date, m.metric,
           count(*) filter (where m.all_rows or dl.outcome = 'rejected')
    from public.fs_deliveries dl
    cross join (values ('deliveries.total', true), ('deliveries.rejected', false)) m(metric, all_rows)
    where dl.organisation_id = p_org and dl.recorded_at >= v_start and dl.recorded_at < v_end
    group by 1, 2, 3
    union all
    select i.location_id, (i.reported_at at time zone v_tz)::date, 'incidents.reported', count(*)
    from public.incident_reports i
    where i.organisation_id = p_org and i.reported_at >= v_start and i.reported_at < v_end
    group by 1, 2
    union all
    select t.location_id, (t.completed_at at time zone v_tz)::date, m.metric,
           count(*) filter (where m.all_rows or (t.due_at is not null and t.completed_at <= t.due_at))
    from public.tasks t
    cross join (values ('tasks.completed', true), ('tasks.completed_on_time', false)) m(metric, all_rows)
    where t.organisation_id = p_org and t.location_id is not null and t.status = 'done'
      and t.completed_at >= v_start and t.completed_at < v_end
    group by 1, 2, 3
    union all
    select ca.location_id, (ca.created_at at time zone v_tz)::date, 'corrective_actions.opened', count(*)
    from public.corrective_actions ca
    where ca.organisation_id = p_org and ca.location_id is not null
      and ca.created_at >= v_start and ca.created_at < v_end
    group by 1, 2
    union all
    select s.location_id, (s.starts_at at time zone v_tz)::date, 'shifts.planned_minutes',
           sum(greatest(0, extract(epoch from (s.ends_at - s.starts_at)) / 60 - s.break_minutes))
    from public.shifts s
    where s.organisation_id = p_org and s.status = 'published' and not s.is_training
      and s.starts_at >= v_start and s.starts_at < v_end
    group by 1, 2
  ) x
  where x.value > 0;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Outbox consumer: recompute each (business, day) touched by the claimed events once.
create function private.metrics_run_jobs(p_limit integer default 500)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_worker text := 'metrics-' || pg_backend_pid();
  g record;
  v_done integer := 0;
begin
  for g in
    with claimed as (
      select * from private.claim_jobs(v_worker, p_limit, array['metrics.refresh_day'], interval '10 minutes')
    ),
    mapped as (
      select c.id, c.organisation_id,
             coalesce(
               -- The day a metric counts the record on, read from the event when it has one.
               case e.kind
                 when 'checklist.completed' then (e.payload ->> 'run_date')::date
                 when 'shift.published'
                   then ((e.payload ->> 'starts_at')::timestamptz at time zone coalesce(o.timezone, 'Europe/London'))::date
                 when 'shift.unpublished'
                   then ((e.payload ->> 'starts_at')::timestamptz at time zone coalesce(o.timezone, 'Europe/London'))::date
               end,
               ((c.payload ->> 'occurred_at')::timestamptz at time zone coalesce(o.timezone, 'Europe/London'))::date) as day,
             o.id is not null as org_exists
      from claimed c
      left join public.organisations o on o.id = c.organisation_id
      left join public.business_events e
        on e.id = (c.payload ->> 'event_id')::uuid and e.occurred_at = (c.payload ->> 'occurred_at')::timestamptz
    )
    select organisation_id, day, bool_and(org_exists) as ok, array_agg(id) as ids from mapped group by 1, 2
  loop
    if not g.ok or g.day is null then
      -- The business is gone or the job carries no day: nothing to compute, do not retry.
      perform private.fail_job(j, v_worker, 'no business or day for this job', false) from unnest(g.ids) j;
      continue;
    end if;
    begin
      perform private.metrics_refresh(g.organisation_id, g.day, g.day);
      perform private.complete_job(j, v_worker) from unnest(g.ids) j;
      v_done := v_done + 1;
    exception when others then
      perform private.fail_job(j, v_worker, sqlerrm) from unnest(g.ids) j;
    end;
  end loop;
  return v_done;
end;
$$;

-- Nightly safety net: the last two days of every active business (edits, back-dated records).
create function private.metrics_nightly()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  o record;
  n integer := 0;
begin
  for o in select id from public.organisations where archived_at is null loop
    -- One business failing must not undo the others.
    begin
      perform private.metrics_refresh(o.id, private.org_today(o.id) - 2, private.org_today(o.id));
      n := n + 1;
    exception when others then
      raise warning 'metrics_nightly: business % skipped: %', o.id, sqlerrm;
    end;
  end loop;
  return n;
end;
$$;

do $grants$
declare f text;
begin
  foreach f in array array['private.metrics_refresh(uuid, date, date)', 'private.metrics_run_jobs(integer)',
                           'private.metrics_nightly()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $grants$;

insert into private.event_handlers (event_kind, job_kind)
values ('checklist.completed', 'metrics.refresh_day'), ('temperature.out_of_range', 'metrics.refresh_day'),
       ('incident.reported', 'metrics.refresh_day'), ('task.completed', 'metrics.refresh_day'),
       ('shift.published', 'metrics.refresh_day'), ('shift.unpublished', 'metrics.refresh_day');

select cron.schedule('metrics-jobs', '*/10 * * * *', 'select private.metrics_run_jobs()');
select cron.schedule('metrics-nightly', '37 2 * * *', 'select private.metrics_nightly()');
