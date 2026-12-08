-- Taventra Hub · AI Core v0 review fix (M7): runs left open are closed automatically.
--
-- A run stays "running" if the server stops in the middle of it. Every 10 minutes, runs that
-- started more than 15 minutes ago and are still running are closed with the outcome
-- "error", and their keys are deleted, so nothing can be written into them any more. (A
-- run takes at most a few minutes: 5 turns, 2 attempts of 20 seconds each, 8 tool calls.)
-- Any live cost of such a run was never reported, so it is recorded as 0; the per-run cap
-- (20p) bounds what can go unrecorded.

create or replace function private.ai_close_stale_runs()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  with closed as (
    update public.ai_runs r
    set status = 'closed', outcome = 'error', finished_at = now(),
        tool_calls = (select count(*) from public.ai_tool_calls c where c.run_id = r.id)
    where r.status = 'running' and r.started_at < now() - interval '15 minutes'
    returning r.id
  ), forgotten as (
    delete from private.ai_run_keys k using closed where k.run_id = closed.id returning k.run_id
  )
  select (select count(*) from closed) into n;
  return n;
end;
$$;
revoke all on function private.ai_close_stale_runs() from public;

select cron.schedule('close-stale-ai-runs', '*/10 * * * *', 'select private.ai_close_stale_runs()');
