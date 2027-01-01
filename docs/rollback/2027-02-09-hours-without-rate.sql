-- Rollback of 20270209100010_hours_without_rate.sql: no warning before somebody with unpriced hours is deleted.
drop function if exists public.hours_without_rate(uuid);
