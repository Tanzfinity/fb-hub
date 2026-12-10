# Taventra Hub development status

The single execution board for parallel development under the owner's Master Autonomous Development Directive (08/12/2026). Only the lead orchestrator edits this file; agents report to the lead, who records results here.

Source of direction: the Master Assessment of 08/12/2026 (15 deliverables) and the directive. Zero additional spending. Nothing is deployed, purchased or activated without the owner's explicit approval.

## Ground rules for every agent

- Work only in your own git worktree, on your own branch `agent/<name>`, cut from `claude/mint-redesign`. Never push. Never touch `main`. The lead merges.
- Never run SQL, migrations or tests against the live Supabase project (`ydqcnuypokrdcpplzaie`) or the Ireland test project. Database work is tested only on the local disposable database (see "Local database" below).
- Never read `.env`, `.env.local` or `.env.*.local`; never print secrets, cookies or tokens; never commit secrets.
- No new npm dependencies unless essential; say why in your report. No paid services, no real AI, email, SMS or integration calls. Mock providers only.
- Follow CLAUDE.md: British English, RLS + explicit grants + SQL suite for every new table, `set search_path = ''` on definer functions, set-based `private.rls_*` helpers, permission keys in a migration **and** `src/core/permissions.ts` **and** a messages label, module access through entitlements, server writes through `runAction`.
- Do not edit `CHANGELOG.md`, `docs/DATABASE_SCHEMA.md` migration log or this file; put what they need in your report.
- `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` must pass before each commit. Commit trailers as the repository's commits show.
- Never build anything that resembles a learning management system (courses, lessons, quizzes, training delivery, scheduling or progress).

## File ownership (to avoid conflicts)

| Agent | Branch | Owns | Migration timestamps |
| --- | --- | --- | --- |
| A1 Design | `agent/design` | redesign stages N5 onward (`docs/superpowers/plans/2026-12-08-navy-redesign.md`), page components it restyles, `docs/redesign/` | none |
| A2 Backend | `agent/backend` | event spine, outbox and jobs, daily metrics, slow-function fixes; `supabase/migrations` in its range; `src/core/events/`, `src/core/jobs/` | `20261209100000`–`20261209199999` |
| A3 AI Core | `agent/ai-core` | `src/core/ai/`, `src/modules/assistant/` extensions, AI tables | `20261209200000`–`20261209299999` |
| A4 Domains | `agent/domains` | competency compliance, then new domain modules (`src/modules/<new>`) | `20261209300000`–`20261209399999` |
| A5 Integrations | `agent/integrations` | `src/core/integrations/`, `src/core/notify-channels/`, integration tables, `docs/ACTIVATION.md` | `20261209400000`–`20261209499999` |
| A6 Quality | `agent/quality` | `scripts/db-local/`, `.github/workflows/`, `src/lib/log/`, test tooling, reviews | `20261209500000`–`20261209599999` |

Shared files (`src/core/permissions.ts`, `messages/en-GB.json`, `src/lib/supabase/database.types.ts`, navigation data): add only, never reorder or rewrite; new message keys go under your own top-level namespace. The lead resolves merge conflicts.

## Local database

A6 builds `scripts/db-local/` first: a throwaway local Postgres (16, installed in the container) with stand-ins for Supabase's `auth`, `storage`, `vault`, `pg_cron` and `pg_net`, that applies every migration in order and runs the SQL suites. Other agents merge `agent/quality` into their branch once it lands and test there. Results on local Postgres 16 are recorded as such; the live database is Postgres 17.

## Board

| # | Work | Agent | Depends on | Status |
| --- | --- | --- | --- | --- |
| 1 | Local disposable database harness running all migrations and SQL suites | A6 | none | done, merged 08/12 |
| 2 | Structured server logging and error capture (no external provider) | A6 | none | done, merged 08/12 |
| 3 | CI: SQL suites on the local harness | A6 | 1 | done, merged 08/12 (job `database`; not yet run on GitHub, as CI does not run on `claude/mint-redesign` pushes) |
| 4 | Root cause and fixes for slow `report_*`, `action_centre`, `approvals_count` | A2 | 1 for verification | done, merged 08/12: set-based rewrites and plan settings, faster locally; the live slowness is not explained (EXPLAIN on live needs owner permission) |
| 5 | Business event spine (`business_events`), outbox and job queue with retries and idempotency | A2 | none | done, merged 08/12; not applied to live |
| 6 | Daily metrics rollups (`metrics_daily`) | A2 | 5 | done, merged 08/12; not applied to live; no reader or backfill yet |
| 7 | AI Core v0: gateway, provider interface, mock provider, routing, tool registry with policy, audit and usage tables, evaluation harness | A3 | none (1 for SQL suite) | done, merged 08/12 (886c332, b6ad4e2) after three review rounds; disabled; not applied to live |
| 8 | Manager Copilot Level 1 and daily briefing on the AI Core | A3 | 7 | done in AI Core v0 (practice mode; live waits for owner activation); Copilot UI polish and tools for tasks, events, stock and handovers queued |
| 9 | Competency compliance: required qualifications by role, missing, expiring, expired, report | A4 | none | done, merged 08/12; not applied to live; browser checks pending |
| 10 | Training leftovers investigation (certificate source `training`, rota `is_training`) | A4 | none | done 08/12 (report only; options await owner decision D-P6) |
| 11 | Housekeeping and rooms v0 | A4 | 5 | design draft merged 08/12 (`docs/superpowers/specs/2026-12-09-housekeeping-rooms-design.md`), not built; five owner questions open |
| 12 | Spa & Wellness v0 with protected consultation store | A4 | 5, owner decision D-P4 | queued |
| 13 | Integration framework: connections, sync runs, external refs, webhook intake (disabled), provider registry, mock adapters | A5 | none | done, merged 08/12: implemented and disabled (mocks only); not applied to live |
| 14 | Email and SMS channel abstraction with development preview | A5 | none | done, merged 08/12 (preview only; nothing is sent) |
| 15 | Activation register (`docs/ACTIVATION.md`) and feature flags for every external dependency | A5 | 13, 14 | done, merged 08/12 |
| 16 | Redesign N5 (tasks, approvals, actions, issues) then N6, N7a, N7b, N8 | A1 | none | done, merged 08/12; signed-in browser and axe checks pending (no database) |
| 17 | Redesign N4 (Briefing and Assistant) | A1 | 8, owner approval of N3 | done, merged 09/12 |
| 18 | N3 live verification | lead | live database recovery | done 08/12 (7c3e208): 14 views, 0 axe violations, no sideways scroll; eight small phone tap targets open; awaiting owner approval |
| 19 | Independent review of every agent branch before merge | A6 + lead | each branch | ongoing |
| 20 | Role-based workspaces (master requirement 09/12): W foundation, A role-aware AI, L leave and unavailability requests (v2, v3), U workspaces UI, S whole-feature security pass and fixes, C leave by contract type, sick reports, SSP estimate, absence types | lead + agents | owner requirement | done, merged into `claude/mint-redesign` at b335f3a (10/12): 1973 tests, 69/69 local SQL suites, build OK; every stream independently reviewed. Applied to live 09/12 (row 22). Signed-in browser check on the live demo 10/12: manager, department manager and staff views at 1280 and 360 px, light and dark, 0 axe violations, no sideways scrolling, no page errors; one fix (the property note on the Overview). Demo updated for these features and rebuilt on live 10/12 (step 28: job positions, requests at every stage, sickness, contracts, default layouts) |
| 21 | From 10/12 the owner asked for no more agents: the lead does all work directly | lead | — | in force |
| 22 | Publish to live (owner request 09/12): 36 migrations applied to the live database, function bodies checked identical to the local harness, `catalogue_test` 8/8, `table_grants_test` 3/3 and `workspace_level_test` 7/7 run on live, security advisors only the known accepted warnings; deployed by pushing the feature branch. Ireland test project not updated: it is 234 migrations behind (stopped at 02/12/2026) and copying about 2 MB of SQL by hand is not practical; it needs a fresh project or a CLI with its database password | lead | owner request | done 09/12 |

## Capability register

| State | Items |
| --- | --- |
| Fully implemented | Existing platform (see PROGRESS.md); local database harness and CI database job; structured server logging with redaction; redesign N5–N8 (signed-in browser checks pending) |
| Implemented, not yet applied to the live database | Qualification compliance; business event spine and job queue; daily metrics rollups (no reader yet); report speed-ups (migrations 20261209100000–20261209300400; applying needs owner approval) |
| Implemented but disabled | Live AI adapter (`src/modules/assistant/live.ts`) and the AI Core live path (needs key, `AI_CORE_LIVE`, server secret and its hash; migrations 20261209200000–201100 not applied); RezLynx PMS sync (needs customer credentials); integrations framework with mock providers only (database kill switch `integrations_enabled` off, every provider off; Connections settings screen and a mock-only sync worker, not deployed; migrations 20261209400000–400600 and 410000–410300 not applied); email and SMS channels (development preview only) |
| Awaiting credentials | AI provider key; RezLynx per-customer credentials; any integration provider's credentials and webhook secrets |
| Awaiting a paid provider | Supabase compute above Free/Nano; commercial hosting (Vercel Hobby is non-commercial); email and SMS providers (none chosen) |
| Awaiting external approval or partnership | EPOS, accounting, spa booking and reservation partner programmes; the integrations framework's real providers (each also needs a DPA, COMPLIANCE_CHECKLIST 14.4) |
| Not yet implemented | Everything on the board not marked done |

## Merged work

Merged into `claude/mint-redesign` on 08/12/2026, each after an independent review and its fixes. Nothing is pushed, deployed or applied to the live database. On the merged branch, the local harness applied all 208 migrations and passed 59 of 59 SQL suites (local PostgreSQL 16.15, 08/12/2026), before the integrations follow-up f7c3982 (migration 20261209400600) was merged; that migration was not run in this check.

| Area | Branch | What | Tests | Open items |
| --- | --- | --- | --- | --- |
| Quality | `agent/quality` (fast-forward: d7eb7c5, 0b2e83c, 6423756) | `scripts/db-local/` harness; `src/lib/log/` logger with redaction, used by `runAction` and `throwDbError`; CI job `database` | Harness runs every suite; logger and `runAction` unit tests | CI job not yet run on GitHub; optional PostgreSQL 17 in CI; `push_test.sql` depends on existing data; `LOG_LEVEL` not in `.env.example` |
| Domains | `agent/domains` (merge b052a5b) | Qualification compliance (types, requirements, Compliance view, CSV, Action Centre kinds); training-leftovers report; Housekeeping & Rooms design draft | `competency_compliance_test.sql` 16/16 | Browser checks; linking existing certificates to a type from the screen (M7); live check of `certificates.source <> 'manual'`; owner decision D-P6; showcase demo update after approval |
| Design | `agent/design` (merge 33f5333) | Redesign N5, N6, N7a, N7b and N8 | Unit tests; `e2e/auth-reflow.spec.ts` 9/9 locally | Signed-in browser, 360 px, dark and axe checks; `e2e/print-dark.spec.ts` not run; N4 waits for AI Core |
| Integrations | `agent/integrations` (merge 2b3c02b) | Framework (connections, runs, external refs, signed webhook intake), mock providers, RezLynx adapter, email and SMS preview, `docs/ACTIVATION.md` | `integrations_framework_test.sql` 18/18 | Pre-activation: edge rate limit, secret-rotation window, Vault on real Supabase; re-review follow-ups N1–N4 fixed in f7c3982 (migration 20261209400600: one retry per failed run, wider settings check, `saveIntegrationSettings` action); no worker or settings screen; vendor DPAs |
| Backend | `agent/backend` (merge 705fb8e) | Business event spine, job queue, `metrics_daily`, set-based `report_operations` and `report_food_safety`, plan settings | `business_events_test.sql` 14/14, `metrics_daily_test.sql` 8/8 | Known behaviours N2, N3, N5 (ARCHITECTURE decisions); live EXPLAIN; metrics backfill and readers; partition and event retention; service-role worker wrappers |
| AI Core | `agent/ai-core` (merge 886c332), `agent/ai-core-2` (merge b6ad4e2) | AI Core v0: providers, gateway, tool registry and policy, Copilot with labelled cited statements, daily briefing, audit tables, live proof | `ai_core_test.sql` 21/21; Vitest golden and red-team cases; on the merged branch 221 migrations, 60/60 suites, 1667 unit tests, build OK | Owner activation (spend, DPA, DPIA, key, secret hash, migrations to live); practice runs can be self-started (cost 0); figures guard is a heuristic; settings screen for pause and budget; AI audit browser; browser checks |
| Integrations 2 | `agent/integrations-2` (merge c4ddb6f) | Settings → Integrations → Connections; sync runs on the job queue; mock-only worker and Edge Function stub (not deployed); sync-job cleanup after review | `integrations_sync_jobs_test.sql` 13/13; 1498 unit tests on the branch | Stub not checked with Deno; JWT verification vs secret keys (M2); no in-batch kill-switch re-check (M4); no retry after a worker crash (M6); retire step should skip locked rows (N1); leased jobs of closed runs never retired (N2); suite should cover the retire function's grants (N4) |
