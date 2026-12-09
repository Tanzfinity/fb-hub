-- Taventra Hub · Integration framework: the mock-only sync worker's queue functions.
--
-- The worker (src/core/integrations/worker.ts, wired in the integrations-sync Edge Function
-- stub, which is not deployed) runs with the service role, because the web app deliberately
-- has no service-role client (CLAUDE.md). These four thin wrappers are its only way into the
-- job queue, and they are granted to service_role only (not anon, not authenticated):
--
--  * integration_sync_worker_status() → (enabled, kinds): whether the worker may run and the
--    job kinds it may claim. enabled is false unless every gate is open:
--      - private.app_settings integrations_enabled = 'on' (the kill switch; absent is off);
--      - private.app_settings integrations_allow_mocks = 'on' (this worker runs mocks only);
--      - at least one provider that is a mock and switched on (private.integration_providers).
--    kinds lists integration.sync.<key> for those mock providers only. A real provider is
--    never listed, whatever its switch: real providers need their own reviewed worker.
--  * integration_claim_sync_jobs(worker, limit, kinds) → the claimed jobs (job id, run id,
--    provider, attempts, max attempts). kinds is what the worker asks for (the providers its
--    deployment allows; null for all); only kinds that are also allowed above are claimed. It
--    re-checks the gates in the same call and, while any is shut (or nothing asked for is
--    allowed), returns nothing and touches no job (not even the queue's expired-lease
--    clean-up). Otherwise it calls private.claim_jobs with those kinds, at most 50 jobs and a
--    5-minute lease, so parallel workers never get the same job and a dead worker's job is
--    claimed again.
--  * integration_complete_sync_job(job, worker) and integration_fail_sync_job(job, worker,
--    error, retry): private.complete_job / private.fail_job, but only for integration.sync.*
--    jobs; any other kind is left alone (false / null).
--
-- The worker then runs each job's sync run through integration_claim_run / finish_run /
-- retry_run (20261209400200–400600), unchanged. Nothing here calls another system.

create or replace function private.integration_sync_kinds()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when coalesce((select s.value from private.app_settings s where s.key = 'integrations_enabled'), 'off') <> 'on'
      or coalesce((select s.value from private.app_settings s where s.key = 'integrations_allow_mocks'), 'off') <> 'on'
      then array[]::text[]
    else coalesce((select array_agg('integration.sync.' || p.key order by p.key)
                   from private.integration_providers p
                   where p.enabled and p.is_mock), array[]::text[])
  end;
$$;
revoke all on function private.integration_sync_kinds() from public, anon, authenticated;

create or replace function public.integration_sync_worker_status()
returns table (enabled boolean, kinds text[])
language sql
stable
security definer
set search_path = ''
as $$
  select cardinality(x.k) > 0, x.k from (select private.integration_sync_kinds() as k) x;
$$;
revoke all on function public.integration_sync_worker_status() from public, anon, authenticated;
grant execute on function public.integration_sync_worker_status() to service_role;

create or replace function public.integration_claim_sync_jobs(p_worker text, p_limit integer, p_kinds text[])
returns table (job_id bigint, run_id uuid, provider text, attempts integer, max_attempts integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_kinds text[];
begin
  select coalesce(array_agg(k order by k), array[]::text[]) into v_kinds
  from unnest(private.integration_sync_kinds()) k
  where p_kinds is null or k = any (p_kinds);
  if cardinality(v_kinds) = 0 then
    return;
  end if;
  return query
    select j.id,
           case when (j.payload ->> 'run_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                then (j.payload ->> 'run_id')::uuid end,
           substr(j.kind, char_length('integration.sync.') + 1),
           j.attempts, j.max_attempts
    from private.claim_jobs(p_worker, least(greatest(coalesce(p_limit, 10), 1), 50), v_kinds,
                            interval '5 minutes') j;
end;
$$;
revoke all on function public.integration_claim_sync_jobs(text, integer, text[]) from public, anon, authenticated;
grant execute on function public.integration_claim_sync_jobs(text, integer, text[]) to service_role;

create or replace function public.integration_complete_sync_job(p_job bigint, p_worker text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from private.jobs j where j.id = p_job and j.kind like 'integration.sync.%') then
    return false;
  end if;
  return private.complete_job(p_job, p_worker);
end;
$$;
revoke all on function public.integration_complete_sync_job(bigint, text) from public, anon, authenticated;
grant execute on function public.integration_complete_sync_job(bigint, text) to service_role;

create or replace function public.integration_fail_sync_job(p_job bigint, p_worker text, p_error text, p_retry boolean)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from private.jobs j where j.id = p_job and j.kind like 'integration.sync.%') then
    return null;
  end if;
  return private.fail_job(p_job, p_worker, left(p_error, 200), p_retry);
end;
$$;
revoke all on function public.integration_fail_sync_job(bigint, text, text, boolean) from public, anon, authenticated;
grant execute on function public.integration_fail_sync_job(bigint, text, text, boolean) to service_role;
