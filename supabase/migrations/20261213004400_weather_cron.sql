-- Taventra Hub · Met Office weather: run the sync every 3 hours at :17 (UTC), 8 runs a day.
-- Applied separately, once the owner has saved MET_OFFICE_API_KEY and weather-sync is deployed.
-- Re-runnable: a job with the same name is unscheduled first.
select cron.unschedule(j.jobid) from cron.job j where j.jobname = 'weather-sync';
select cron.schedule('weather-sync', '17 */3 * * *', 'select private.weather_queue()');
