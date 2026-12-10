-- Taventra Hub · Daily storage clean-up.
-- storage-purge at 05:43 (UTC) daily asks the storage-purge Edge Function (pg_net) to delete the
-- files queued in private.storage_purge_queue (staff documents removed or past retention; the
-- staff-documents-sweep runs at 05:13). Skipped while functions_base_url is not set (local
-- databases) or when nothing is queued. Re-runnable: a job with the same name is unscheduled first.

create or replace function private.storage_purge()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text := (select s.value from private.app_settings s where s.key = 'functions_base_url');
begin
  if v_url is null then
    return;
  end if;
  if not exists (select 1 from private.storage_purge_queue q where q.done_at is null) then
    return;
  end if;
  perform net.http_post(
    url := v_url || '/storage-purge',
    body := '{}'::jsonb,
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;
revoke all on function private.storage_purge() from public, anon, authenticated;

select cron.unschedule(j.jobid) from cron.job j where j.jobname = 'storage-purge';
select cron.schedule('storage-purge', '43 5 * * *', 'select private.storage_purge()');
