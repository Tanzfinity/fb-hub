-- Taventra Hub · Job queue with retries, back-off, idempotency and dead letters (09/12/2026).
--
-- private.jobs is a plain-table queue for background work (sending, rollups, syncs, AI batches).
-- It lives in the private schema: no grants to anon or authenticated, RLS on with no policy, so
-- only SECURITY DEFINER functions and the platform reach it. Workers use four functions; none is
-- granted to anyone yet (pg_cron runs as the owner). An Edge Function worker will get thin public
-- wrappers granted to service_role only, as the PMS sync does (pms_claim_job / pms_fail_job):
--   private.enqueue_job(kind, payload, idempotency_key, organisation, run_after, max_attempts)
--     → id. The same idempotency key always gives the same job (a second enqueue is a no-op).
--   private.claim_jobs(worker, limit, kinds, lease) → the claimed rows. FOR UPDATE SKIP LOCKED,
--     so parallel workers never get the same job; a job whose lease ran out (the worker died)
--     can be claimed again, and counts as an attempt.
--   private.complete_job(id, worker) → true when that worker still held it.
--   private.fail_job(id, worker, error, retry) → 'queued' (retry after back-off) or 'dead'.
-- Back-off: 30 s × 2^(attempt − 1), at most 1 hour (30 s, 1 min, 2 min, 4 min, …).
-- Dead jobs stay for 90 days for inspection (private.requeue_job puts one back); finished jobs
-- are removed after 14 days by the daily purge.

create table private.jobs (
  id bigint generated always as identity primary key,
  organisation_id uuid references public.organisations (id) on delete cascade,
  kind text not null check (kind ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' and char_length(kind) <= 64),
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 16384),
  idempotency_key text not null default gen_random_uuid()::text
    check (char_length(idempotency_key) between 1 and 200),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'dead')),
  run_after timestamptz not null default now(),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts between 1 and 25),
  locked_until timestamptz,
  locked_by text check (locked_by is null or char_length(locked_by) <= 100),
  last_error text check (last_error is null or char_length(last_error) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (idempotency_key)
);
create index jobs_organisation_idx on private.jobs (organisation_id);
create index jobs_ready_idx on private.jobs (run_after, id) where status = 'queued';
create index jobs_lease_idx on private.jobs (locked_until, id) where status = 'running';
create index jobs_finished_idx on private.jobs (status, finished_at) where status in ('done', 'dead');
alter table private.jobs enable row level security;
revoke all on table private.jobs from public, anon, authenticated;
comment on table private.jobs is
  'Background job queue (outbox). Reached only through private.enqueue_job / claim_jobs / complete_job / fail_job. Payloads hold identifiers and counts, never personal details.';

-- Which jobs each business event starts (the outbox fan-out). Empty until a consumer is added.
create table private.event_handlers (
  event_kind text not null check (event_kind ~ '^[a-z][a-z_]*\.[a-z_]+$'),
  job_kind text not null check (job_kind ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$'),
  max_attempts integer not null default 5 check (max_attempts between 1 and 25),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (event_kind, job_kind)
);
alter table private.event_handlers enable row level security;
revoke all on table private.event_handlers from public, anon, authenticated;
comment on table private.event_handlers is
  'Outbox fan-out: each enabled row queues one job of job_kind for every business event of event_kind, in the same transaction, keyed "event:<event id>:<job kind>".';

-- Retry delay after the given number of attempts: 30 s doubling, at most an hour.
create function private.job_backoff(p_attempts integer)
returns interval
language sql
immutable
set search_path = ''
as $$
  select least(interval '30 seconds' * power(2, greatest(p_attempts, 1) - 1), interval '1 hour');
$$;

create function private.enqueue_job(
  p_kind text,
  p_payload jsonb default '{}'::jsonb,
  p_idempotency_key text default null,
  p_organisation_id uuid default null,
  p_run_after timestamptz default null,
  p_max_attempts integer default 5
)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id bigint;
  v_key text := coalesce(p_idempotency_key, gen_random_uuid()::text);
begin
  insert into private.jobs (organisation_id, kind, payload, idempotency_key, run_after, max_attempts)
  values (p_organisation_id, p_kind, coalesce(p_payload, '{}'::jsonb), v_key,
          coalesce(p_run_after, now()), coalesce(p_max_attempts, 5))
  on conflict (idempotency_key) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from private.jobs where idempotency_key = v_key;
  end if;
  return v_id;
end;
$$;

create function private.claim_jobs(
  p_worker text,
  p_limit integer default 10,
  p_kinds text[] default null,
  p_lease interval default interval '5 minutes'
)
returns setof private.jobs
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 10), 500));
  v_taken integer;
begin
  if p_worker is null or btrim(p_worker) = '' then
    raise exception 'A worker name is required.' using errcode = '22023';
  end if;
  -- A job whose lease ran out after its last allowed attempt goes to the dead letters.
  update private.jobs j
     set status = 'dead', locked_until = null, finished_at = now(), updated_at = now(),
         last_error = coalesce(j.last_error || ' | ', '') || 'lease expired on the last attempt'
   where j.status = 'running' and j.locked_until < now() and j.attempts >= j.max_attempts
     and (p_kinds is null or j.kind = any (p_kinds));

  -- Two index-friendly passes: first jobs whose worker's lease ran out (jobs_lease_idx), then
  -- jobs that are due (jobs_ready_idx), up to the limit in all.
  return query
  with picked as (
    select j.id
    from private.jobs j
    where j.status = 'running' and j.locked_until < now()
      and (p_kinds is null or j.kind = any (p_kinds))
    order by j.locked_until, j.id
    limit v_limit
    for update skip locked
  )
  update private.jobs j
     set attempts = j.attempts + 1,
         locked_until = now() + coalesce(p_lease, interval '5 minutes'),
         locked_by = left(p_worker, 100), updated_at = now()
    from picked
   where j.id = picked.id
  returning j.*;
  get diagnostics v_taken = row_count;
  if v_taken >= v_limit then
    return;
  end if;

  return query
  with picked as (
    select j.id
    from private.jobs j
    where j.status = 'queued' and j.run_after <= now()
      and (p_kinds is null or j.kind = any (p_kinds))
    order by j.run_after, j.id
    limit v_limit - v_taken
    for update skip locked
  )
  update private.jobs j
     set status = 'running', attempts = j.attempts + 1,
         locked_until = now() + coalesce(p_lease, interval '5 minutes'),
         locked_by = left(p_worker, 100), updated_at = now()
    from picked
   where j.id = picked.id
  returning j.*;
end;
$$;

create function private.complete_job(p_id bigint, p_worker text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update private.jobs
     set status = 'done', locked_until = null, finished_at = now(), updated_at = now()
   where id = p_id and status = 'running' and locked_by = p_worker;
  return found;
end;
$$;

-- Returns the job's new status: 'queued' (retry later), 'dead', or null if the worker no longer
-- held the job (its lease ran out and another worker claimed it).
create function private.fail_job(p_id bigint, p_worker text, p_error text, p_retry boolean default true)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  update private.jobs j
     set status = case when not coalesce(p_retry, true) or j.attempts >= j.max_attempts
                       then 'dead' else 'queued' end,
         run_after = case when not coalesce(p_retry, true) or j.attempts >= j.max_attempts
                          then j.run_after else now() + private.job_backoff(j.attempts) end,
         finished_at = case when not coalesce(p_retry, true) or j.attempts >= j.max_attempts
                            then now() end,
         last_error = left(coalesce(p_error, 'failed'), 2000),
         locked_until = null, locked_by = null, updated_at = now()
   where j.id = p_id and j.status = 'running' and j.locked_by = p_worker
  returning j.status into v_status;
  return v_status;
end;
$$;

-- Platform team: put a dead job back in the queue with fresh attempts.
create function private.requeue_job(p_id bigint)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update private.jobs
     set status = 'queued', attempts = 0, run_after = now(), finished_at = null,
         locked_until = null, locked_by = null, updated_at = now()
   where id = p_id and status = 'dead';
  return found;
end;
$$;

create function private.purge_jobs()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from private.jobs
   where (status = 'done' and finished_at < now() - interval '14 days')
      or (status = 'dead' and finished_at < now() - interval '90 days');
  get diagnostics n = row_count;
  return n;
end;
$$;

do $grants$
declare f text;
begin
  foreach f in array array[
    'private.job_backoff(integer)',
    'private.enqueue_job(text, jsonb, text, uuid, timestamptz, integer)',
    'private.claim_jobs(text, integer, text[], interval)',
    'private.complete_job(bigint, text)',
    'private.fail_job(bigint, text, text, boolean)',
    'private.requeue_job(bigint)',
    'private.purge_jobs()']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $grants$;

select cron.schedule('purge-jobs', '51 3 * * *', 'select private.purge_jobs()');
