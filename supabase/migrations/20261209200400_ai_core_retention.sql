-- Taventra Hub · AI Core v0 (5/5): retention. AI runs, their tool calls and proposals are
-- kept for 90 days, the same as the assistant's question log (ai_requests), then deleted.
-- Tool calls and proposals go with their run (foreign key cascade).

create or replace function private.purge_ai_core()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.ai_runs where started_at < now() - interval '90 days';
$$;
revoke all on function private.purge_ai_core() from public;

select cron.schedule('purge-ai-core', '47 3 * * *', 'select private.purge_ai_core()');
