-- Taventra Hub · Scheduled jobs start on different minutes (15/12/2026).
-- On the free Nano database, jobs that all started at :00 and :30 stalled it ("job startup
-- timeout") and pages timed out. Every job that runs at least every hour must have a start
-- minute of its own.
-- Run: scripts/db-local/test.sh cron_spread (expects "CRON SPREAD TESTS PASSED (3/3)").
do $$
declare
  passed int := 0;
  n int;
  clash text;
begin
  -- S1 The six frequent jobs run on their new minutes, with the same commands
  select count(*) into n from cron.job j
  join (values
    ('metrics-jobs', '1,11,21,31,41,51 * * * *', 'select private.metrics_run_jobs()'),
    ('close-stale-ai-runs', '2,12,22,32,42,52 * * * *', 'select private.ai_close_stale_runs()'),
    ('shift-notices', '6,16,26,36,46,56 * * * *', 'select private.shift_notice_sweep()'),
    ('integrations-sweep', '8,18,28,38,48,58 * * * *', 'select private.integration_sweep_runs()'),
    ('action-escalations', '14,29,44,59 * * * *', 'select private.action_escalation_sweep()'),
    ('reg-monitor', '27,57 * * * *', 'select private.reg_queue_checks()')
  ) v(name, sched, cmd) on v.name = j.jobname and v.sched = j.schedule and v.cmd = j.command;
  if n <> 6 then raise exception 'CRON SPREAD TEST FAILED: S1 % of 6 jobs on their new minutes', n; end if;
  passed := passed + 1;

  -- S2 No two jobs that run every hour (or more often) start on the same minute
  with hourly as (
    select jobname, split_part(schedule, ' ', 1) as m
    from cron.job
    where active
      and (split_part(schedule, ' ', 2) = '*' or split_part(schedule, ' ', 2) like '*/%')
      and split_part(schedule, ' ', 3) = '*'
  ), minutes as (
    select jobname, g as minute from hourly, generate_series(0, 59) g
    where (m like '*/%' and g % split_part(m, '/', 2)::int = 0)
       or (m = '*')
       or (m ~ '^[0-9,]+$' and g::text = any (string_to_array(m, ',')))
  )
  select string_agg(minute || ': ' || names, '; ') into clash
  from (select minute, string_agg(jobname, ', ' order by jobname) names
        from minutes group by minute having count(*) > 1) x;
  if clash is not null then raise exception 'CRON SPREAD TEST FAILED: S2 shared minutes %', clash; end if;
  passed := passed + 1;

  -- S3 Every frequent job uses a minute form the clash check understands (no ranges)
  select count(*) into n from cron.job
  where active
    and (split_part(schedule, ' ', 2) = '*' or split_part(schedule, ' ', 2) like '*/%')
    and split_part(schedule, ' ', 3) = '*'
    and not (split_part(schedule, ' ', 1) ~ '^([0-9,]+|\*|\*/[0-9]+)$');
  if n <> 0 then raise exception 'CRON SPREAD TEST FAILED: S3 % schedules the check cannot read', n; end if;
  passed := passed + 1;

  raise exception 'CRON SPREAD TESTS PASSED (%/3)', passed;
end $$;
