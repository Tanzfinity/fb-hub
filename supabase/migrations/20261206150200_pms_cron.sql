-- Taventra Hub · Hotel PMS (Guestline RezLynx): scheduled jobs and retention.
--
--  * pms-sync   at :05 every hour: private.pms_queue_sync()
--  * pms-alerts at :20 every hour: private.pms_alert_failures()
--  * pms-purge  at 04:33 (UTC) daily: private.pms_purge() trims the sync log after 30 days,
--    figures after 400 days and sync jobs after 2 days.
-- Re-runnable: any job with the same name is unscheduled first.

create or replace function private.pms_purge()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.pms_sync_log where ran_at < now() - interval '30 days';
  delete from public.pms_daily_figures where day < (now() at time zone 'Europe/London')::date - 400;
  delete from private.pms_sync_jobs where queued_at < now() - interval '2 days';
$$;
revoke all on function private.pms_purge() from public, anon, authenticated;

select cron.unschedule(j.jobid) from cron.job j where j.jobname in ('pms-sync', 'pms-alerts', 'pms-purge');
select cron.schedule('pms-sync', '5 * * * *', 'select private.pms_queue_sync()');
select cron.schedule('pms-alerts', '20 * * * *', 'select private.pms_alert_failures()');
select cron.schedule('pms-purge', '33 4 * * *', 'select private.pms_purge()');
