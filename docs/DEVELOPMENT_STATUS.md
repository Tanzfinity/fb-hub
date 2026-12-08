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
| 1 | Local disposable database harness running all migrations and SQL suites | A6 | none | started 08/12 |
| 2 | Structured server logging and error capture (no external provider) | A6 | none | queued |
| 3 | CI: SQL suites on the local harness | A6 | 1 | queued |
| 4 | Root cause and fixes for slow `report_*`, `action_centre`, `approvals_count` | A2 | 1 for verification | started 08/12 |
| 5 | Business event spine (`business_events`), outbox and job queue with retries and idempotency | A2 | none | started 08/12 |
| 6 | Daily metrics rollups (`metrics_daily`) | A2 | 5 | queued |
| 7 | AI Core v0: gateway, provider interface, mock provider, routing, tool registry with policy, audit and usage tables, evaluation harness | A3 | none (1 for SQL suite) | started 08/12 |
| 8 | Manager Copilot Level 1 and daily briefing on the AI Core | A3 | 7 | queued |
| 9 | Competency compliance: required qualifications by role, missing, expiring, expired, report | A4 | none | started 08/12 |
| 10 | Training leftovers investigation (certificate source `training`, rota `is_training`) | A4 | none | started 08/12 |
| 11 | Housekeeping and rooms v0 | A4 | 5 | queued |
| 12 | Spa & Wellness v0 with protected consultation store | A4 | 5, owner decision D-P4 | queued |
| 13 | Integration framework: connections, sync runs, external refs, webhook intake (disabled), provider registry, mock adapters | A5 | none | started 08/12 |
| 14 | Email and SMS channel abstraction with development preview | A5 | none | queued |
| 15 | Activation register (`docs/ACTIVATION.md`) and feature flags for every external dependency | A5 | 13, 14 | queued |
| 16 | Redesign N5 (tasks, approvals, actions, issues) then N6, N7a, N7b, N8 | A1 | none | started 08/12 |
| 17 | Redesign N4 (Briefing and Assistant) | A1 | 8 | queued |
| 18 | N3 live verification | lead | live database recovery | blocked: database throttled |
| 19 | Independent review of every agent branch before merge | A6 + lead | each branch | ongoing |

## Capability register

| State | Items |
| --- | --- |
| Fully implemented | Existing platform (see PROGRESS.md) |
| Implemented but disabled | Live AI adapter (`src/modules/assistant/live.ts`); RezLynx PMS sync (needs customer credentials) |
| Awaiting credentials | AI provider key; RezLynx per-customer credentials |
| Awaiting a paid provider | Supabase compute above Free/Nano; commercial hosting (Vercel Hobby is non-commercial) |
| Awaiting external approval or partnership | EPOS, accounting, spa booking and reservation partner programmes |
| Not yet implemented | Everything on the board not marked done |

## Merged work

None yet in this round.
