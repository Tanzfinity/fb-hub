-- Taventra Hub · Plan settings for the Action Centre, approvals badge and remaining reports
-- (09/12/2026).
--
-- Evidence (local Postgres 16, seeded business of 3 sites and a year of records; see the A2
-- report). Settings only: no query, result, grant or security property changes.
--
-- 1. JIT off. These functions run small aggregations whose estimated costs pass Postgres's JIT
--    thresholds (jit_above_cost 100,000; optimise/inline 500,000), so where JIT is on (the
--    Postgres default) a call can spend longer compiling than running. Measured with JIT on vs
--    off: action_centre 138 vs 106 ms. A SET on a function applies to everything it calls.
--
-- 2. Generic plans for the Action Centre and the badge. private.action_items_for is one
--    37-part UNION ALL whose row-level security expands into many sub-plans. PL/pgSQL plans it
--    afresh for each call's parameters (custom plans), about 20 ms of planning per call even
--    when one kind returns nothing; with a generic plan, kinds not asked for are skipped by
--    one-time filters at run time. Measured per call (owner): one kind 20–30 ms → 3–9 ms;
--    every kind 122 → 99 ms; approvals_count 9 → 5 ms. The escalation sweep asks for its kinds
--    once per person per business every 15 minutes, so it benefits most.
--    private.action_items_for itself is not altered (another migration redefines it, and
--    CREATE OR REPLACE would drop the setting); the callers' settings apply to it.

alter function public.action_centre(uuid) set jit = off;
alter function public.action_centre(uuid) set plan_cache_mode = force_generic_plan;
alter function public.action_items(uuid) set jit = off;
alter function public.action_items(uuid) set plan_cache_mode = force_generic_plan;
alter function public.approvals_count(uuid) set jit = off;
alter function public.approvals_count(uuid) set plan_cache_mode = force_generic_plan;
alter function private.action_escalation_sweep() set jit = off;
alter function private.action_escalation_sweep() set plan_cache_mode = force_generic_plan;

alter function public.report_labour(uuid, date, date, uuid) set jit = off;
alter function public.report_audits(uuid, date, date, uuid) set jit = off;
alter function public.report_stock(uuid, date, date, uuid) set jit = off;
alter function public.report_events(uuid, date, date, uuid) set jit = off;
