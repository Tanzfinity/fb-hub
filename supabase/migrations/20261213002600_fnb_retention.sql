-- Taventra Hub · Food & Beverage tools 6/6: the 12-month retention job.
-- Design: docs/superpowers/specs/2026-12-11-fnb-prep-86-refusals-design.md §3 and §8 (approved 11/12/2026).
--
-- private.fnb_retention_sweep() deletes refusals (with their notes) whose occurred_at is more than
-- 12 months ago, and 86 entries marked more than 12 months ago. It is the only way a refusal is
-- removed: the refusal guard lets a delete through only while taventra.fnb_retention is 'on' for
-- this transaction. Deletes are done in batches of 5,000 so one run stays short on a small database.
-- pg_cron job fnb-retention, daily at 02:47 (UTC). Re-runnable: a job with the same name is
-- unscheduled first.
-- Tests: supabase/tests/fnb_test.sql (F17).

create function private.fnb_retention_sweep()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cutoff timestamptz := now() - interval '12 months';
begin
  perform set_config('taventra.fnb_retention', 'on', true);
  delete from public.fnb_refusals r
   where r.id in (select x.id from public.fnb_refusals x where x.occurred_at < v_cutoff limit 5000);
  delete from public.fnb_eighty_six e
   where e.id in (select x.id from public.fnb_eighty_six x where x.marked_at < v_cutoff limit 5000);
  perform set_config('taventra.fnb_retention', 'off', true);
end;
$$;
revoke all on function private.fnb_retention_sweep() from public, anon, authenticated;

select cron.unschedule(j.jobid) from cron.job j where j.jobname = 'fnb-retention';
select cron.schedule('fnb-retention', '47 2 * * *', 'select private.fnb_retention_sweep()');
