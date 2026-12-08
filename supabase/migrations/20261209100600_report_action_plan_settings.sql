-- Taventra Hub · JIT off for the Action Centre, approvals badge and remaining reports (09/12/2026).
--
-- Settings only: no query, result, grant or security property changes.
--
-- These functions run small aggregations whose estimated costs can pass Postgres's JIT
-- thresholds (jit_above_cost 100,000; optimise/inline 500,000). Where JIT is on, a call can spend
-- longer compiling than running (measured on the local Postgres 16 harness, where JIT is on by
-- default: the old food safety report took 3,270 ms for 7 days with JIT on and 36 ms with it off).
-- The live project already runs with jit = off, so this changes nothing there today; it keeps
-- these functions safe on any database (or future setting) where JIT is on. A SET on a function
-- applies to everything it calls. The two rewritten reports set it in their own definitions
-- (20261209100400, 20261209100500).
--
-- Considered and not done: plan_cache_mode = force_generic_plan for the Action Centre. It was
-- faster in one local measurement and slower in an independent one (escalation sweep 200–230 ms
-- automatic against 260–267 ms generic), so plan choice is left to Postgres.

alter function public.action_centre(uuid) set jit = off;
alter function public.action_items(uuid) set jit = off;
alter function public.approvals_count(uuid) set jit = off;
alter function private.action_escalation_sweep() set jit = off;

alter function public.report_labour(uuid, date, date, uuid) set jit = off;
alter function public.report_audits(uuid, date, date, uuid) set jit = off;
alter function public.report_stock(uuid, date, date, uuid) set jit = off;
alter function public.report_events(uuid, date, date, uuid) set jit = off;
