# CLAUDE.md — Taventra Hub permanent project rules

Taventra Hub is a commercial, modular hospitality operations SaaS for the UK market: "One intelligent operational workspace for hospitality teams." Treat every change as production code.

## Locale
- British English everywhere (UI, docs, code comments). GBP (£), stored as integer pence. Dates DD/MM/YYYY, 24-hour time, timezone Europe/London (store `timestamptz` in UTC).

## Process rules
- Work phase by phase (docs/PROJECT_PLAN.md). **Do not start the next phase without presenting the completed phase and getting owner approval.**
- Do not deploy or change hosting yourself. The owner deploys to Vercel (project `fb-hub`, Hobby plan, owner testing only — see docs/ARCHITECTURE.md); pushes to the feature branch trigger those builds. Do not activate paid services, APIs, domains, plugins, templates or subscriptions. Budget is £100 total and all spend needs explicit approval (record in docs/BUDGET.md).
- Do not change external configuration (Supabase project settings, remote database, GitHub settings, integrations) without permission. Applying migrations to the remote Supabase project counts as external change.
- Do not assume a free tier permits commercial use; check terms (Vercel Hobby does not).
- Do not fabricate research, statistics, pricing or competitor capabilities. Tag evidence [V]/[S]/[A].
- Update docs when architecture or product decisions change; add entries to CHANGELOG.md and the migration log in docs/DATABASE_SCHEMA.md.
- Keep docs/COMPLIANCE_CHECKLIST.md current: when a stage adds personal data, legal duties or new vendors, add or update its items (with [V]/[S]/[A] evidence) and tick only with evidence.

## Architecture rules
- Stack: Next.js (App Router) + React + TypeScript (strict) + Tailwind + shadcn/ui; Supabase (Postgres, Auth, Storage, RLS). See docs/ARCHITECTURE.md.
- Core Platform must work without any optional module. Modules live in `src/modules/<module>`; Core never imports from a module.
- Module access only through the central entitlement system (`module_enabled()` in SQL, `requireModule()` on the server). Never hardcode plan/subscription checks. A module needs a grant (`subscription_entitlements`, written only by `admin_*` functions) and to be switched on; SQL test fixtures that switch modules on must insert grants first.
- Permissions are string keys evaluated by `has_permission()`; never check role names in code.
- Department scoping: use the `private.can_access_department()` rules (as the set-based form from `private.rls_rewrite()`) in RLS for any new department-tagged table.
- Department limits: work that carries no department follows the kind of department (`private.rls_department_kind_locations()` and the helpers in SECURITY.md §1an); add every new Action Centre kind to `private.action_kind_departments()`. Never decide by role name or department name.
- RLS performance: never call a helper with the row's own columns in a policy (it runs per row). Use the set-based `private.rls_*` helpers (`organisation_id IN (SELECT private.rls_permission_orgs('perm'))` etc.) or pass the expression through `private.rls_rewrite()`. See SECURITY.md §1u.
- Published/approved records (SOP versions, allergen approvals, checklist responses, audit logs) are immutable; changes create new versions.
- All UI strings go through `next-intl` message files (en-GB).

## Security rules (non-negotiable)
- Every table in an exposed schema: RLS enabled + explicit policies + explicit `GRANT`s; nothing to `anon` unless deliberately public.
- Every tenant table has `organisation_id` and RLS tests proving cross-tenant isolation.
- `SECURITY DEFINER` functions must `set search_path = ''` and fully qualify names.
- Every server action: authenticate → resolve org → check membership/permission/module → validate with Zod → act. UI visibility is never a security control.
- Never expose or commit the Supabase service-role/secret key or any secret. Only `.env.example` is committed. Server-only code imports `server-only`.
- Storage buckets are private; paths prefixed with `org_id`; signed URLs only.
- Never claim the product guarantees food safety or legal compliance. Never auto-certify a dish as safe for an allergic customer; allergen changes require authorised human approval.

## Framework notes (read before coding)
- Next.js 16: read `AGENTS.md` and the bundled docs in `node_modules/next/dist/docs/` before using an API. Middleware is `src/proxy.ts`. `params`/`searchParams` are async. `pnpm typecheck` runs `next typegen` first (provides `PageProps`/`LayoutProps`).
- `cacheComponents` is intentionally off (tenant data must never be cached across sessions).
- Workspace routes live under `/app/[orgSlug]`; resolve them with `getWorkspace()` from `src/core/tenancy.ts` (one `workspace_context()` call; sessions verified locally with `getClaims()`). Keep pages to as few sequential database calls as possible; run independent queries in parallel.
- Supabase returns at most 1,000 rows per request and drops the rest silently. Any query that can exceed that (shifts, time entries or records over weeks, or a whole business) must use `fetchAll()` / `fetchAllInWindows()` from `src/lib/supabase/fetch-all.ts` with a stable order ending in a unique column, or aggregate in SQL.
- Supabase clients: `src/lib/supabase/server.ts` (server) — RLS applies as the signed-in user. There is deliberately no service-role client.
- Cloud sessions: the Next.js server needs `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt` to reach Supabase through the sandbox proxy.
- Database tests: `supabase/tests/rls_core_test.sql` (17/17), `rls_phase2_test.sql` (14/14) and `rls_phase3_test.sql` (15/15), `rls_phase4_test.sql` (8/8), `rls_stage_c_test.sql` (14/14), `push_test.sql` (5/5), `rls_stage_d_test.sql` (10/10), `reports_test.sql` (7/7), `workspace_context_test.sql` (8/8), `rota_test.sql` (8/8), `rota_h1b_test.sql` (7/7), `time_attendance_test.sql` (9/9), `platform_admin_test.sql` (6/6), `hr_pay_test.sql` (12/12), `leave_types_test.sql` (12/12), `leave_contracts_test.sql` (15/15), `leave_contracts_fixes_test.sql` (12/12), `payroll_checks_test.sql` (7/7), `workforce_h3c_test.sql` (8/8), `rota_h4_test.sql` (8/8), `rota_days_off_test.sql` (9/9), `rota_versions_test.sql` (11/11), `rota_tags_test.sql` (5/5), `rota_calendar_test.sql` (9/9), `rota_forecast_meals_test.sql` (5/5), `weather_forecasts_test.sql` (12/12), `rota_regular_test.sql` (8/8), `allergens_test.sql` (12/12), `allergen_menus_test.sql` (8/8), `staff_import_test.sql` (8/8), `sales_store_test.sql` (10/10), `shift_notice_test.sql` (14/14), `sickness_cost_test.sql` (10/10), `waste_week_test.sql` (8/8), `new_starters_test.sql` (16/16), `food_safety_test.sql` (12/12), `food_safety_5c_test.sql` (9/9), `export_audit_test.sql` (14/14), `action_centre_test.sql` (9/9), `reports_p6c_test.sql` (8/8), `approvals_count_test.sql` (5/5), `assignment_guard_test.sql` (6/6), `table_grants_test.sql` (3/3), `bugfix_scan_test.sql` (3/3), `deleted_people_test.sql` (9/9), `bugfix_round2_test.sql` (7/7), `employment_dates_test.sql` (9/9), `maintenance_test.sql` (13/13), `records_without_owner_test.sql` (8/8), `audits_test.sql` (12/12), `stock_test.sql` (12/12), `events_test.sql` (12/12), `assistant_test.sql` (12/12), `catalogue_test.sql` (8/8, whole-database checks: run after every migration), `access_challenge_test.sql` (9/9), `legal_acceptances_test.sql` (8/8), `module_plans_test.sql` (15/15), `module_plans_fixes_test.sql` (6/6), `module_plans_minors_test.sql` (6/6), `module_check_speed_test.sql` (6/6), `events_sheets_test.sql` (17/17), `events_sheets_menus_test.sql` (9/9), `pms_test.sql` (10/10), `pms_sync_test.sql` (13/13), `dashboard_checks_test.sql` (9/9), `action_sweep_test.sql` (6/6), `competency_compliance_test.sql` (16/16), `business_events_test.sql` (14/14), `metrics_daily_test.sql` (8/8), `integrations_framework_test.sql` (18/18), `integrations_sync_jobs_test.sql` (13/13), `housekeeping_test.sql` (22/22), `housekeeping_ops_test.sql` (18/18), `spa_test.sql` (20/20), `spa_consult_test.sql` (10/10), `spa_booking_test.sql` (51/51), `assigned_qualifications_test.sql` (10/10), `ai_core_test.sql` (21/21), `workspaces_test.sql` (17/17), `leave_requests_v2_test.sql` (32/32), `ai_staff_tools_test.sql` (8/8), `ai_tool_level_modules_test.sql` (6/6), `workspace_level_test.sql` (7/7), `header_backgrounds_test.sql` (12/12), `operational_health_test.sql` (12/12), `action_centre_speed_test.sql` (8/8), `action_centre_parts_test.sql` (9/9), `rls_helpers_plpgsql_test.sql` (6/6), `minimum_wage_test.sql` (12/12), `rota_young_workers_test.sql` (8/8), `clock_pins_photos_test.sql` (10/10), `rota_template_save_test.sql` (6/6), `budget_pay_test.sql` (16/16), `shift_reminders_test.sql` (13/13), `haccp_suppliers_test.sql` (25/25), `ai_readiness_test.sql` (28/28), `staff_documents_test.sql` (16/16), `fnb_test.sql` (18/18), `regulatory_test.sql` (30/30), `regulatory_monitor_test.sql` (14/14), `regulatory_r3_test.sql` (13/13), `search_workspace_test.sql` (7/7), `notification_settings_test.sql` (10/10), `setup_progress_test.sql` (6/6), `martyns_law_test.sql` (15/15), `recipe_costing_test.sql` (16/16), `performance_summary_test.sql` (15/15), `staff_roles_test.sql` (13/13), `multi_department_test.sql` (14/14), `spa_department_access_test.sql` (10/10), `department_rota_privacy_test.sql` (148/148), `department_events_hk_test.sql` (18/18), `department_action_centre_test.sql` (18/18), `department_other_limits_test.sql` (30/30), `checklist_departments_test.sql` (14/14), `spa_diary_board_test.sql` (13/13), `department_alerts_match_test.sql` (12/12), `department_security_fixes_test.sql` (32/32), `department_audits_food_safety_test.sql` (23/23), `showcase_demo_test.sql` (4/4, builds the whole demo: local harness and CI only, never live), `cron_spread_test.sql` (3/3, run after any schedule change) and `access_demo_test.sql` must pass after any migration that touches those tables; add a suite for every new module's tables.
- Settings server actions use the `run()` wrapper in `src/app/app/[orgSlug]/settings/actions.ts`; module actions use `runAction()` in `src/core/server-action.ts` (workspace → module → permission → Zod → write → revalidate).
- New permission keys go in both a migration and `src/core/permissions.ts`, plus a `permissionGroups` label in the messages file.
- HR & Pay data lives in `private` tables reached only through `hr_*` / `pay_*` functions; anyone other than the person needs `hr.view` / `pay.manage` **and** an `aal2` session (`private.hr_can()`). Never add direct grants on those tables or log values in `private.hr_access_log`.
- Notifications are only created in SQL via `private.notify()`. New notifications are pushed to devices by the `send-push` Edge Function (`supabase/functions/send-push`); its private key is a Supabase secret only.

## Code conventions
- pnpm, Node 22. Small focused PRs. Lint, typecheck and tests must pass.
- SQL migrations in `supabase/migrations`, timestamped, one concern per file, never edit a migration after it has been applied anywhere — write a new one.
- Accessibility target WCAG 2.2 AA. Follow docs/DESIGN_SYSTEM.md tokens; no ad-hoc colours or one-off styles.
- Commit to the designated feature branch; never push to `main` directly.

## Commands
```bash
pnpm install --frozen-lockfile
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test   # all four must pass before every commit
rm -rf .next && pnpm build                                      # must pass before pushing UI or config changes
NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt pnpm start   # local server (cloud sessions)
pnpm exec playwright test e2e/<spec>.spec.ts --trace off   # Playwright specs; need E2E_OWNER_* / E2E_STAFF_* test accounts in a development project
# Never `pnpm e2e -- …`: the extra `--` makes Playwright drop the file list and run every spec, including ones that write data. Check the "Running N tests" line.
```
Local database harness: `scripts/db-local/up.sh --migrate` (fresh cluster, every migration), `scripts/db-local/test.sh [suite …]` (SQL suites), `scripts/db-local/down.sh` (stop and delete); see `scripts/db-local/README.md`. It runs PostgreSQL 17 when installed (`PG_MAJOR=17` or `PG_BIN`, matching live; 16 is the fallback) with stand-ins for Supabase's auth, storage, Vault, pg_cron and pg_net, so it is not a substitute for checks on real Supabase. CI's `database` job runs it on 17 and 16. To open the app as each kind of manager without live data, see `scripts/local-app/README.md`.

SQL suites (`supabase/tests/*.sql`) are self-rolling-back `do` blocks: run them through the Supabase MCP `execute_sql` and expect `… TESTS PASSED (n/n)` as the raised message.

## Engineering workflow (owner, 05/12/2026)
Use the installed plugins where they fit; skill names are in brackets.
- **Plan before complex work.** For a new feature, schema change or anything touching several modules: brainstorm the design, then write a step-by-step plan and present it for approval before coding (`superpowers:brainstorming`, `superpowers:writing-plans`). Small fixes do not need a written plan.
- **Test-driven for critical paths.** Write the failing test first for: permissions and RLS, authentication and sessions, money/pay/time calculations, allergen and food-safety records, legal acceptance, data export and deletion (`superpowers:test-driven-development`). New tables get a SQL suite (cross-tenant isolation, role limits, anon has nothing, no direct writes where functions own them); pure logic gets Vitest tests next to the file.
- **Debug systematically.** Reproduce, find the root cause with evidence, then fix; no guess-and-retry (`superpowers:systematic-debugging`). Check whether an old server is still holding port 3000 before trusting a browser result.
- **Auth and authorisation.** Follow the security rules above: server-side checks in every action, `has_permission()` keys, RLS as the real boundary, `aal2` for HR and pay. The `security-guidance` plugin hooks review edits and commits; address or explain every finding it raises.
- **RLS checks after every migration.** Run the new suite, `catalogue_test.sql` and `table_grants_test.sql`, and read `get_advisors` (security). Known, accepted advisor warnings: the deliberate anon functions, signed-in definer functions (all check the caller), private tables with no policy, `pg_net` in `public`, leaked-password protection (owner settings; LAUNCH_REMINDERS §1).
- **Frontend.** Use the design tokens and existing components; check new screens at 360 px and desktop in light and dark, with no sideways scrolling and 0 axe violations (WCAG 2.2 AA). Use `frontend-design` only for new screens or redesigns, within DESIGN_SYSTEM.md.
- **Go easy on the live database (owner, 09/12/2026).** It is a free-plan Nano instance (shared CPU, burst then baseline); heavy bursts made it stall for minutes ("job startup timeout"). Run SQL suites on the local harness (`scripts/db-local/test.sh`), not live; on live run only `catalogue_test.sql`, `table_grants_test.sql` and the suite for the tables a migration touched. Run demo rebuilds, migration batches and e2e specs one at a time, only when needed, never together. Keep monitoring queries light (no repeated `pg_stat_statements` scans). When a page looks slow, check `cron.job_run_details` for startup timeouts before blaming the code.
- **Browser testing.** Verify user-facing changes in a real browser: the Playwright plugin MCP for quick checks, or a Node script using the pre-installed Chromium. Keep e2e specs in `e2e/` updated when a flow changes. The Playwright MCP writes `.playwright-mcp/`, which must not be committed.
- **Verify before claiming done.** Run the commands above and quote the results; say plainly what was not run (`superpowers:verification-before-completion`).
- **Review significant changes.** Before committing a migration, a security-relevant change or a change of more than a few files, run a code review (`code-review` or `superpowers:requesting-code-review`) and handle the findings (`superpowers:receiving-code-review`).
- **Library facts come from Context7.** Look up current docs before using a Next.js 16, Supabase, next-intl, Tailwind 4 or Playwright API you have not already used here.
- **Roadmap checklist (owner, 09/12/2026).** What is left lives in `docs/ROADMAP.md` and on the shared checklist page (claude.ai artifact XSjoVdmbq7Fbnd1VhnFa5z, collection `items`). When an item is finished, tick it in both (set `done` and `doneAt` with `ArtifactData`, change `[ ]` to `[x]` with the date); add new items to both.
- **Record decisions.** Architecture or product decisions go in the decisions table in docs/ARCHITECTURE.md, with a CHANGELOG entry; new duties go in COMPLIANCE_CHECKLIST.md.

## Integrations (read-only unless the owner approves a change)
- **GitHub:** `tanzfinity/fb-hub` (private). The default branch is `claude/fb-hub-product-spec-21oa66`. CI (`.github/workflows/ci.yml`) runs on pull requests and on pushes to `main` and to this feature branch (failures email the owner). Still run the checks locally before pushing. SQL suites must not depend on the time of day: CI runs at any hour.
- **Supabase:** project `ydqcnuypokrdcpplzaie` (London, Postgres 17), through the Supabase MCP. Never touch the other project ("ai-act-ready").
- **Vercel:** team `tanzfinity-fb-hub`, project `fb-hub`. Every push to the feature branch makes a production deployment (`lhr1`). Check builds with the Vercel MCP; never deploy, promote or change settings yourself.
