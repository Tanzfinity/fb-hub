-- Taventra Hub · Integration framework: stuck sync runs, the retry cap and housekeeping jobs
-- (review I2, M10, M11).
--
--  * private.integration_sweep_runs(): closes runs that can never finish normally.
--      - queued runs more than 5 minutes past their due time (the claim refuses them) become
--        'cancelled' with error_detail 'not claimed in time';
--      - running runs claimed more than 15 minutes ago (finish refuses them) become 'failed'
--        with error_code 'timeout' and error_detail 'worker did not finish'; an active
--        connection is marked 'error', as integration_finish_run does.
--    Returns how many runs it closed. It only touches rows that are already stuck, so it is
--    harmless while integrations are off (there are none).
--  * integration_retry_run: an open run blocks a retry only while it can still be claimed or
--    finished (the same time limits as the claim and the finish), so a stuck row no longer
--    stops retries for good.
--  * Retry cap (M10): a failure chain makes at most 5 provider attempts in all: attempt 1 plus
--    up to 4 queued retries (attempt < 5), and the runner makes one provider call per run
--    (src/core/integrations/runner.ts, MAX_RUN_ATTEMPTS). Auth, config and validation failures
--    are never retried.
--  * pg_cron, as the pms jobs (20261206150200):
--      integrations-sweep  every 10 minutes  private.integration_sweep_runs()
--      integrations-purge  04:47 UTC daily   private.integration_purge() (deliveries after 30
--                          days, payloads included; finished runs after 90 days)
--    Re-runnable: jobs with the same names are unscheduled first.

create or replace function private.integration_sweep_runs()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cancelled integer;
  v_failed integer;
begin
  update public.integration_sync_runs r
  set status = 'cancelled', finished_at = now(), error_detail = 'not claimed in time'
  where r.status = 'queued'
    and coalesce(r.not_before, r.queued_at) <= now() - interval '5 minutes';
  get diagnostics v_cancelled = row_count;

  with stale as (
    update public.integration_sync_runs r
    set status = 'failed', finished_at = now(), error_code = 'timeout', error_detail = 'worker did not finish'
    where r.status = 'running'
      and (r.claimed_at is null or r.claimed_at <= now() - interval '15 minutes')
    returning r.connection_id
  ), marked as (
    update public.integration_connections c
    set status = case when c.status = 'active' then 'error' else c.status end, last_error_code = 'timeout'
    where c.id in (select s.connection_id from stale s)
    returning c.id
  )
  select count(*) into v_failed from stale;

  return v_cancelled + v_failed;
end;
$$;
revoke all on function private.integration_sweep_runs() from public, anon, authenticated;

create or replace function public.integration_retry_run(p_run uuid, p_delay_seconds integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.integration_sync_runs;
  v_id uuid;
begin
  if p_delay_seconds is null or p_delay_seconds not between 0 and 3600 then
    raise exception 'The retry delay is not valid.' using errcode = '22023';
  end if;
  select * into r from public.integration_sync_runs x where x.id = p_run;
  if r.id is null or r.status <> 'failed' or r.error_code in ('auth', 'config', 'validation') or r.attempt >= 5
     or exists (select 1 from public.integration_sync_runs n
                where n.connection_id = r.connection_id
                  and ((n.status = 'queued'
                        and coalesce(n.not_before, n.queued_at) > now() - interval '5 minutes')
                       or (n.status = 'running' and n.claimed_at > now() - interval '15 minutes'))) then
    return null;
  end if;
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger, attempt, requested_by, not_before)
  values (r.organisation_id, r.connection_id, 'retry', r.attempt + 1, r.requested_by,
          now() + make_interval(secs => p_delay_seconds))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.integration_retry_run(uuid, integer) from public, anon, authenticated;
grant execute on function public.integration_retry_run(uuid, integer) to service_role;

select cron.unschedule(j.jobid) from cron.job j where j.jobname in ('integrations-sweep', 'integrations-purge');
select cron.schedule('integrations-sweep', '*/10 * * * *', 'select private.integration_sweep_runs()');
select cron.schedule('integrations-purge', '47 4 * * *', 'select private.integration_purge()');
