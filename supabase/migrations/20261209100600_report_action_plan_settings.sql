-- Taventra Hub · Plan settings for the Action Centre, approvals badge and remaining reports (09/12/2026).
--
-- Settings only: no query, result, grant or security property changes. A SET on a function
-- applies to everything it calls (so private.action_items_for, redefined in 20261209300300, runs
-- under its callers' settings and is not altered here).
--
-- plan_cache_mode = force_generic_plan (Action Centre, approvals badge, escalation sweep): the
-- Action Centre's 37-part UNION ALL is otherwise re-planned with row-level security on most calls.
-- Measured on the local harness with JIT off (as the live project runs), independent review, mean
-- of 5 after a warm-up: action_centre 89–102 ms automatic against 71–90 ms generic, escalation sweep
-- 260–267 against 200–230 ms, approvals_count 4.2–4.6 against 3.5–4.6 ms (within noise). A modest
-- gain, not a fix for the live averages, which this branch does not explain. Cached plans are per
-- role, so generic plans do not weaken row-level security. Verify on live (with the owner's
-- permission) before relying on it; reset with `alter function … reset plan_cache_mode`.
--
-- jit = off (all of them): their estimated costs can pass Postgres's JIT thresholds, and where JIT
-- is on a call can spend longer compiling than running (on the harness, where JIT is on by default,
-- the old food safety report took 3,270 ms for 7 days with JIT on and 36 ms with it off). The live
-- project already runs with jit = off, so this changes nothing there today. The two rewritten
-- reports set it in their own definitions (20261209100400, 20261209100500).
--
-- A later CREATE OR REPLACE of any of these functions drops these settings: repeat them there.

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
