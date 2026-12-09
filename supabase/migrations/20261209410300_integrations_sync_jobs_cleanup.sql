-- Taventra Hub · Integration framework: no sync jobs while switched off, and no jobs left
-- behind (review of 20261209410000–410200, findings I1 and I2).
--
--  * I1. integration_request_sync refuses while the integrations_enabled kill switch is off
--    (P0001, hint integration_platform_off), so Sync now cannot queue runs (and jobs) that
--    nothing may run. The enqueue trigger also skips a run queued any other way while the
--    kill switch or the provider's own switch is off; such a run is cancelled by the sweep.
--  * I1/I2. private.integration_retire_sync_jobs(kinds) marks done every queued
--    integration.sync.* job whose run can no longer be claimed: the run is gone (its
--    connection was deleted), closed (succeeded, partial, failed, cancelled), already taken
--    (running), or more than 5 minutes past its due time (integration_claim_run refuses it).
--    last_error says why. Done jobs are deleted after 14 days by the existing purge-jobs job.
--      - integrations-sweep (every 10 minutes) now retires them for every provider, real ones
--        included, whatever the switches: it only closes jobs that can never run.
--      - integration_claim_sync_jobs retires them for the kinds it may claim before claiming,
--        so a closed run's job never takes a place in the batch. It still does this only when
--        every gate is open: while one is shut it touches no job (unchanged).
--  * The worker is meant to run every minute: a run is claimable only for 5 minutes after it
--    is due. See docs/ACTIVATION.md §1 and supabase/functions/integrations-sync.

create or replace function private.integration_retire_sync_jobs(p_kinds text[] default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update private.jobs j
     set status = 'done', finished_at = now(), updated_at = now(),
         locked_until = null, locked_by = null,
         last_error = 'sync run closed, gone or overdue before the job ran'
   where j.status = 'queued'
     and j.kind like 'integration.sync.%'
     and (p_kinds is null or j.kind = any (p_kinds))
     and not exists (
       select 1 from public.integration_sync_runs r
       where r.id = case when (j.payload ->> 'run_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                         then (j.payload ->> 'run_id')::uuid end
         and r.status = 'queued'
         and coalesce(r.not_before, r.queued_at) > now() - interval '5 minutes');
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function private.integration_retire_sync_jobs(text[]) from public, anon, authenticated;

-- The enqueue trigger: nothing goes on the queue while the kill switch or the provider is off.
create or replace function private.integration_enqueue_sync_job()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_provider text;
begin
  if coalesce((select s.value from private.app_settings s where s.key = 'integrations_enabled'), 'off') <> 'on' then
    return new;
  end if;
  select c.provider into v_provider
  from public.integration_connections c
  join private.integration_providers p on p.key = c.provider
  where c.id = new.connection_id and p.enabled;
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

-- Sync now (20261209400200) with the kill switch checked first.
create or replace function public.integration_request_sync(p_connection uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.integration_connections := private.require_integration_connection(p_connection);
  v_id uuid;
  v_run uuid;
begin
  if coalesce((select s.value from private.app_settings s where s.key = 'integrations_enabled'), 'off') <> 'on' then
    raise exception 'Integrations are switched off for Taventra Hub at the moment.'
      using errcode = 'P0001', hint = 'integration_platform_off';
  end if;
  if v.status not in ('active', 'error')
     or not exists (select 1 from private.integration_providers p where p.key = v.provider and p.enabled) then
    raise exception 'Switch the connection on first.' using errcode = 'P0001';
  end if;
  update public.integration_connections
  set last_sync_requested_at = now()
  where id = v.id
    and (last_sync_requested_at is null or last_sync_requested_at <= now() - interval '1 minute')
  returning id into v_id;
  if v_id is null then
    raise exception 'Wait a minute before syncing again' using errcode = 'P0001', hint = 'integration_rate_limited';
  end if;
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger, requested_by)
  values (v.organisation_id, v.id, 'manual', (select auth.uid()))
  returning id into v_run;
  return v_run;
end;
$$;
revoke all on function public.integration_request_sync(uuid) from public, anon;
grant execute on function public.integration_request_sync(uuid) to authenticated;

-- The sweep (20261209400400), then retire the jobs of every run it could not run.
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

  perform private.integration_retire_sync_jobs(null);
  return v_cancelled + v_failed;
end;
$$;
revoke all on function private.integration_sweep_runs() from public, anon, authenticated;

-- The claim (20261209410100), retiring dead jobs of the allowed kinds first.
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
  perform private.integration_retire_sync_jobs(v_kinds);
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
