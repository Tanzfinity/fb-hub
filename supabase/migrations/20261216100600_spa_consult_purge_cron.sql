-- Taventra Hub · Spa & Wellness v0 (Task 3): clear consultation answers and notes once their
-- retention date is reached, daily at 04:33 UTC (off the hour, apart from the other jobs).
-- Tests: supabase/tests/spa_consult_test.sql (C10), cron_spread_test.sql.
select cron.schedule('spa-consult-purge', '33 4 * * *', 'select private.spa_consult_purge(current_date)');
