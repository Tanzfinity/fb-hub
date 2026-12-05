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
- Module access only through the central entitlement system (`module_enabled()` in SQL, `requireModule()` on the server). Never hardcode plan/subscription checks.
- Permissions are string keys evaluated by `has_permission()`; never check role names in code.
- Department scoping: use the `private.can_access_department()` rules (as the set-based form from `private.rls_rewrite()`) in RLS for any new department-tagged table.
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
- Database tests: `supabase/tests/rls_core_test.sql` (17/17), `rls_phase2_test.sql` (14/14) and `rls_phase3_test.sql` (15/15), `rls_phase4_test.sql` (8/8), `rls_stage_c_test.sql` (14/14), `push_test.sql` (5/5), `rls_stage_d_test.sql` (10/10), `reports_test.sql` (7/7), `workspace_context_test.sql` (4/4), `rota_test.sql` (8/8), `rota_h1b_test.sql` (7/7), `time_attendance_test.sql` (9/9), `platform_admin_test.sql` (6/6), `hr_pay_test.sql` (12/12), `leave_types_test.sql` (12/12), `payroll_checks_test.sql` (7/7), `workforce_h3c_test.sql` (8/8), `rota_h4_test.sql` (8/8), `rota_days_off_test.sql` (9/9), `rota_versions_test.sql` (11/11), `rota_tags_test.sql` (5/5), `rota_calendar_test.sql` (9/9), `rota_regular_test.sql` (8/8), `allergens_test.sql` (12/12), `food_safety_test.sql` (12/12), `food_safety_5c_test.sql` (9/9), `export_audit_test.sql` (6/6), `action_centre_test.sql` (9/9), `reports_p6c_test.sql` (8/8), `approvals_count_test.sql` (5/5), `assignment_guard_test.sql` (6/6), `table_grants_test.sql` (3/3), `bugfix_scan_test.sql` (3/3), `deleted_people_test.sql` (9/9), `bugfix_round2_test.sql` (7/7), `employment_dates_test.sql` (9/9), `maintenance_test.sql` (12/12), `audits_test.sql` (12/12), `stock_test.sql` (12/12), `events_test.sql` (12/12), `assistant_test.sql` (12/12), `catalogue_test.sql` (8/8, whole-database checks: run after every migration), `access_challenge_test.sql` (9/9), `legal_acceptances_test.sql` (8/8) and `access_demo_test.sql` must pass after any migration that touches those tables; add a suite for every new module's tables.
- Settings server actions use the `run()` wrapper in `src/app/app/[orgSlug]/settings/actions.ts`; module actions use `runAction()` in `src/core/server-action.ts` (workspace → module → permission → Zod → write → revalidate).
- New permission keys go in both a migration and `src/core/permissions.ts`, plus a `permissionGroups` label in the messages file.
- HR & Pay data lives in `private` tables reached only through `hr_*` / `pay_*` functions; anyone other than the person needs `hr.view` / `pay.manage` **and** an `aal2` session (`private.hr_can()`). Never add direct grants on those tables or log values in `private.hr_access_log`.
- Notifications are only created in SQL via `private.notify()`. New notifications are pushed to devices by the `send-push` Edge Function (`supabase/functions/send-push`); its private key is a Supabase secret only.

## Code conventions
- pnpm, Node 22. Small focused PRs. Lint, typecheck and tests must pass.
- SQL migrations in `supabase/migrations`, timestamped, one concern per file, never edit a migration after it has been applied anywhere — write a new one.
- Accessibility target WCAG 2.2 AA. Follow docs/DESIGN_SYSTEM.md tokens; no ad-hoc colours or one-off styles.
- Commit to the designated feature branch; never push to `main` directly.
