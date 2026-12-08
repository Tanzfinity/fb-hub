-- Taventra Hub · Integration framework: every queued sync run goes on the job queue.
--
-- A sync run (public.integration_sync_runs) that is inserted as 'queued' (Sync now through
-- integration_request_sync, a retry through integration_retry_run, or any later scheduler)
-- also puts one job on the backend job queue (private.jobs, 20261209100000), so a worker
-- claims sync work with private.claim_jobs, its lease and its retry rules, instead of polling
-- the runs table.
--
--  * Job kind integration.sync.<provider>, e.g. integration.sync.mock_pms. The provider is in
--    the kind so a worker claims only the providers it may run (claim_jobs filters by kind):
--    the mock-only worker (20261209410100) never touches a real provider's jobs.
--  * Payload: the run id and the connection id only. No settings, credentials or records.
--  * The job belongs to the run's business (organisation_id), so the queue's per-business
--    erasure and reporting follow the tenant.
--  * Idempotency key integration.sync:<run id>: one job per run, however the run was queued.
--  * Due at the run's due time (not_before for a retry, else queued_at). At most 3 job
--    attempts: a job whose worker died is claimed again, finds the run already claimed
--    (integration_claim_run is single-use) and is completed as skipped; the run's own retry
--    chain (integration_retry_run, at most 5 runs) is separate and unchanged.
--  * Nobody signed in reaches the queue: private.jobs has no grants, private.enqueue_job is
--    not granted, and this trigger function is not granted either. The only signed-in path is
--    integration_request_sync, which checks integrations.manage and the property first.
--  * A job for a provider no worker runs (a real provider, or one switched off) stays queued
--    and untouched; its run is cancelled by integrations-sweep after 5 minutes, and a worker
--    that later takes the job finds the run unclaimable and completes the job as skipped.
--  * Nothing here calls another system, and the Hotel PMS (pms_*) path is untouched.

create or replace function private.integration_enqueue_sync_job()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_provider text;
begin
  select c.provider into v_provider from public.integration_connections c where c.id = new.connection_id;
  if v_provider is null then
    return new;
  end if;
  perform private.enqueue_job(
    'integration.sync.' || v_provider,
    jsonb_build_object('run_id', new.id, 'connection_id', new.connection_id),
    'integration.sync:' || new.id::text,
    new.organisation_id,
    coalesce(new.not_before, new.queued_at),
    3);
  return new;
end;
$$;
revoke all on function private.integration_enqueue_sync_job() from public, anon, authenticated;

create trigger integration_sync_runs_enqueue_job
  after insert on public.integration_sync_runs
  for each row when (new.status = 'queued')
  execute function private.integration_enqueue_sync_job();
