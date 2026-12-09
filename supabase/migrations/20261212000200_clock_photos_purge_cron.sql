-- Taventra Hub · Clock photos: daily deletion after 60 days.
-- clock-photos-purge at 04:47 (UTC) daily asks the clock-photo Edge Function (pg_net) to delete
-- photos older than 60 days and mark their records "deleted". Skipped while functions_base_url
-- is not set (local databases). Re-runnable: a job with the same name is unscheduled first.

create or replace function private.clock_photos_purge()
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
  if not exists (select 1 from public.clock_photos p
                 where p.path is not null and p.purged_at is null and p.taken_at < now() - interval '60 days') then
    return;
  end if;
  perform net.http_post(
    url := v_url || '/clock-photo',
    body := jsonb_build_object('mode', 'purge'),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 30000
  );
end;
$$;
revoke all on function private.clock_photos_purge() from public, anon, authenticated;

select cron.unschedule(j.jobid) from cron.job j where j.jobname = 'clock-photos-purge';
select cron.schedule('clock-photos-purge', '47 4 * * *', 'select private.clock_photos_purge()');
