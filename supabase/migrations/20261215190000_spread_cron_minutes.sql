-- Taventra Hub · Scheduled jobs on minutes of their own (15/12/2026).
--
-- Six frequent jobs all started on :00 and :30 (four every 10 minutes, one every 15, one
-- every 30). On the free Nano database that made pg_cron fail to start them ("job startup
-- timeout", 15/12 14:30 and 15:30) and pages that read the Action Centre then timed out.
-- Each job keeps its interval and its command; only its start minute moves, so no two jobs
-- that run at least hourly share a minute (hourly jobs already sit at :04, :05, :07, :20,
-- :23 and :17 every 3 hours). Every job uses rolling time windows, so behaviour is unchanged.
-- cron.schedule with an existing job name updates that job in place.
-- Test: supabase/tests/cron_spread_test.sql.

select cron.schedule('metrics-jobs', '1,11,21,31,41,51 * * * *', 'select private.metrics_run_jobs()');
select cron.schedule('close-stale-ai-runs', '2,12,22,32,42,52 * * * *', 'select private.ai_close_stale_runs()');
select cron.schedule('shift-notices', '6,16,26,36,46,56 * * * *', 'select private.shift_notice_sweep()');
select cron.schedule('integrations-sweep', '8,18,28,38,48,58 * * * *', 'select private.integration_sweep_runs()');
select cron.schedule('action-escalations', '14,29,44,59 * * * *', 'select private.action_escalation_sweep()');
select cron.schedule('reg-monitor', '27,57 * * * *', 'select private.reg_queue_checks()');
