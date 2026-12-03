# Taventra Hub

**One intelligent operational workspace for hospitality teams.**

Taventra Hub is a modular hospitality operations SaaS for the UK — helping cafés, restaurants, pubs, bars, hotels, B&Bs, caterers and multi-site groups manage daily operations, procedures, training, food safety, handovers and management visibility in one place.

> Status: **Phase 2 (onboarding and modules) complete.** Organisations, locations, people, invitations, custom roles, module catalogue and configurable dashboards are working. Phase 3 awaits approval.

## Documentation

| Document | Purpose |
|---|---|
| [CLAUDE.md](./CLAUDE.md) | Permanent project and development rules |
| [docs/PROJECT_PLAN.md](./docs/PROJECT_PLAN.md) | Environment findings, roadmap, Phase 1 plan, outstanding decisions |
| [docs/MARKET_RESEARCH.md](./docs/MARKET_RESEARCH.md) | UK market context and problem validation |
| [docs/COMPETITOR_ANALYSIS.md](./docs/COMPETITOR_ANALYSIS.md) | Trail, Fourth, SafetyCulture, Toast, MAPAL and specialists |
| [docs/PRODUCT_OPPORTUNITIES.md](./docs/PRODUCT_OPPORTUNITIES.md) | Differentiators with evidence and phasing |
| [docs/MVP_PRIORITY_MATRIX.md](./docs/MVP_PRIORITY_MATRIX.md) | Prioritisation and recommended MVP scope |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | Technical architecture |
| [docs/DATABASE_SCHEMA.md](./docs/DATABASE_SCHEMA.md) | Data model and migration log |
| [docs/SECURITY.md](./docs/SECURITY.md) | Security rules, GDPR considerations, environment assessment |
| [docs/DESIGN_SYSTEM.md](./docs/DESIGN_SYSTEM.md) | Design tokens and components (provisional) |
| [docs/BUDGET.md](./docs/BUDGET.md) | Services, costs and free-tier limits |
| [CHANGELOG.md](./CHANGELOG.md) | Change history |

## Tech stack

Next.js · React · TypeScript · Tailwind CSS · shadcn/ui · Supabase (Postgres, Auth, Storage, RLS) · PWA

## Local development

Requirements: Node 22 and pnpm 10.

```bash
pnpm install
cp .env.example .env.local   # fill in the project URL and publishable key (public values)
pnpm dev                      # http://localhost:3000
```

| Command | Purpose |
|---|---|
| `pnpm dev` / `pnpm build` / `pnpm start` | Run, build, serve |
| `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm format:check` | Quality checks (all run in CI) |
| `pnpm e2e` | Browser end-to-end test against a running app (needs `E2E_OWNER_*` and `E2E_STAFF_*` test accounts in a **development** project — see `playwright.config.ts`) |

Database: migrations live in `supabase/migrations` and are documented in `docs/DATABASE_SCHEMA.md`. Security tests: run `supabase/tests/rls_core_test.sql`, `rls_phase2_test.sql`, `rls_phase3_test.sql`, `rls_phase4_test.sql` and `access_demo_test.sql` in the Supabase SQL editor against a **development** project — each rolls itself back and ends with a "TESTS PASSED" message.

New workspaces need approval: add the email to `public.access_grants` (or use /admin as a platform admin) before testing onboarding; the e2e owner account needs a grant too. Signing up requires email confirmation. Supabase's built-in email sender only delivers to the project's team members, so use your own address while testing.

## Licence

Proprietary. All rights reserved. See [LICENSE](./LICENSE).
