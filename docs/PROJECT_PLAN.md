# Project Plan

_Last updated: 01/12/2026 · Current phase: **Phase 1 complete (01/12/2026) — awaiting approval for Phase 2**_

## 1. Phase 0 findings: environment readiness

| Question | Finding |
|---|---|
| What is configured? | Private GitHub repo `Tanzfinity/fb-hub` (default branch `main`). Supabase organisation "F&B Hub" (Free plan) with project **"F&B Hub app"** (`eu-west-1`, Postgres 17, healthy). |
| What is missing? | All application code; `supabase/` config and migrations; environment variable template; CI; licence decision. |
| Does it run locally? | No — there is no code yet. Node 22 and pnpm are available in the dev container. Docker daemon is **not** available in the cloud container, so the local Supabase stack cannot run there (it can on the owner's machine). |
| Are Supabase credentials available? | Not in the dev environment (no env vars). The Supabase management connection is available read-only for inspection. Phase 1 needs the project URL + publishable key (public, safe for browser) — **no service-role key**. |
| Do migrations exist? | No (`list_migrations` empty; no `supabase/migrations` folder). |
| Existing code? | None. Repository has zero commits on any branch. |
| Is it secure? | Yes at this stage: private repo, no secrets, Supabase advisors clean, no public tables. See SECURITY.md for the GitHub-integration and free-tier caveats. |

## 2. Roadmap

| Phase | Scope | Exit criteria |
|---|---|---|
| **0 – Research & definition** ✔ | Research, competitor analysis, opportunities, MVP matrix, architecture, schema, design system, budget, docs | This document set approved |
| **1 – Foundation** ✔ | Next.js + TS + Tailwind + shadcn/ui; design tokens; i18n scaffold (en-GB); Supabase clients (`@supabase/ssr`); auth (sign-up, sign-in, reset, sign-out); core migrations (orgs, profiles, locations, departments, outlets, roles, permissions, memberships, assignments, modules, entitlements, notifications, audit_logs) with RLS + tests; `create_organisation` RPC; app shell with responsive nav; marketing landing placeholder; CI (lint, typecheck, tests); PWA manifest | User can sign up, create an org, see an empty workspace; RLS tests prove isolation; CI green; no secrets committed |
| **2 – Onboarding & modules** | Business-type multi-select; business profile; locations/departments setup; module catalogue + enable/disable; dashboard templates & widgets; role/permission editor; invite members | Café, restaurant, pub, hotel and B&B each get a sensible default workspace in < 15 min |
| **3 – Daily Ops & SOPs** (+ recommended additions) | Checklist templates/versions/runs (incl. temperature items & corrective actions); tasks; SOP library with versioning, approval, publication, targeted acknowledgement; **shift handovers**; **Action Centre lite**; in-app notifications; offline checklist completion (first cut) | End-to-end SOP-change loop works; a site can run opening/closing and temps for a week |
| **4 – Staff & Training** | Staff profiles, onboarding status, courses/lessons/quizzes, assignments, certificates & expiry, skills matrix, SOP-linked training | SOP change can trigger a training assignment |
| **5 – Food safety & allergens** | Cleaning schedules, incidents, monitoring; 14 allergens, ingredients, recipes, menu items, allergen change control with mandatory review and acknowledgement; hardened offline | Ingredient change produces flagged items, review, staff acknowledgement, approved export |
| **6 – Management intelligence** | Full Action Centre with prioritisation/escalation; reporting; email notifications; trends; multi-location comparison | Manager can run the day from one screen |
| **7 – Additional modules** | Stock, events, maintenance, audits, integrations | Per-module criteria |
| **8 – Pilot & launch prep** | Security/performance/mobile testing, UAT, documentation, legal, pilot onboarding, commercial readiness | Approved pilot with spend approval |

## 3. Phase 1 implementation plan (for approval)

1. **Scaffold** — `create-next-app` (App Router, TS strict, ESLint, Tailwind, `src/`), add Prettier, shadcn/ui init, Lucide, `next-intl`, Zod, Vitest, Playwright. Pin Node 22 (`.nvmrc`), use pnpm.
2. **Design tokens** — `tokens.css` from DESIGN_SYSTEM.md, Tailwind theme mapping, Inter + Fraunces via `next/font`, base components (Button, Input, Card, Badge, Skeleton, Toast, Sheet, Dropdown).
3. **Supabase setup** — `supabase init` (config only, no link yet), `.env.example` with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; server/browser/middleware clients; `server-only` guard pattern.
4. **Migrations** (one concern per file):
   1. `extensions_and_helpers` (citext, `updated_at` trigger fn)
   2. `core_reference` (modules, permissions, business_templates + seed)
   3. `core_tenancy` (organisations, profiles + auth trigger, locations, departments, outlets)
   4. `core_access` (roles, role_permissions, memberships, employee_assignments)
   5. `core_entitlements` (organisation_modules, subscription_entitlements)
   6. `core_security_functions` (is_org_member, has_permission, module_enabled, can_access_location)
   7. `core_rls_policies` + explicit grants
   8. `core_audit` (audit_logs + triggers)
   9. `core_notifications`
   10. `rpc_create_organisation`
5. **RLS tests** — SQL tests for cross-tenant read/write denial and role escalation denial.
6. **Auth flows** — sign-up (email confirmation), sign-in, forgot/reset password, sign-out, protected routes via middleware.
7. **App shell** — `/[orgSlug]` layout, sidebar + mobile bottom nav, location switcher placeholder, empty dashboard, settings stub; marketing landing page placeholder.
8. **CI** — GitHub Actions: install, lint, typecheck, unit tests, build. (No deployment job.)
9. **Docs** — update DATABASE_SCHEMA migration log, CHANGELOG, README setup instructions.

**Where migrations run:** written and reviewed in the repo. Applying them to the remote "F&B Hub app" project changes external configuration and therefore **requires owner approval**. Preferred: owner runs the local Supabase stack (Docker) for development; remote apply after review.

## 3a. Phase 1 completion report (01/12/2026)

Delivered: everything in §3, verified by lint, typecheck, 21 unit tests, 17 database security checks and a browser end-to-end walkthrough (see SECURITY.md §1a). Remote migrations applied with owner approval. A personal cloud environment "fb-hub" was created (owner-approved) allowing only the project's Supabase API host.

Not in Phase 1 (by design): invitations, location management UI, module activation, service worker/offline, email delivery (custom SMTP).

## 3b. Phase 2 plan (for approval)

1. Invitations (`invitations` table, email link, accept flow, role selection limited to roles the inviter fully holds).
2. People screen: list, change role, suspend (using the RLS rules already tested).
3. Locations, departments and outlets management.
4. Business profile editing; business-type recommendations surfaced as a module catalogue with **enable/disable** (first modules marked `available` only when their Phase 3 build lands — Phase 2 ships the mechanism).
5. Dashboard templates driven by `business_templates.dashboard_widgets`.
6. Custom roles and permission editor.
7. Committed Playwright smoke test against a disposable test organisation.

## 4. Outstanding decisions for the owner

1. ~~Approve Phase 0~~ — approved 01/12/2026. MVP 1 scope change (temperatures + handovers in Phase 3) to be confirmed before Phase 3.
2. **Phase 1 database target:** may I apply reviewed migrations to the remote "F&B Hub app" project, or should development stay local-only for now?
3. **Supabase ↔ GitHub integration:** is automatic migration deployment on `main` enabled? (Affects branch protection and review flow.)
4. **Credentials:** provide the project URL and publishable key for local `.env.local` (never committed), when ready.
5. **Design reference:** allow glowsince.com in the environment's network settings, or share screenshots, so the design direction can be reconciled.
6. ~~Which Supabase project~~ — owner confirmed **"F&B Hub app"** (ref `rsunrzmqwyklcxfbjdlz`) is the F&B Hub project, 01/12/2026. The other project is unrelated and must not be touched.
7. **Region:** stay on eu-west-1 (Ireland) or create a London (eu-west-2) project later? (Free plan allows only 2 active projects; both are in use.)
8. **Customer interviews:** can you arrange 8–12 operator conversations before Phase 3?
9. **Licence:** proprietary ("All rights reserved") assumed for a commercial product — confirm.

## 5. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Building table-stakes features that do not win against Trail/SafetyCulture | High | Lead with the connected loop; validate with interviews and free competitor trials |
| Allergen liability | High | Mandatory human approval, conservative wording, legal review before launch |
| Free-tier limits (pausing, storage, backups) | Medium | No real customer data on Free tier; pilot spend approval |
| £100 budget insufficient for a commercial pilot | Medium | Spend £0 until a pilot customer commits; then time-boxed budget request |
| Scope creep across 14 modules | High | Strict phase gates; MVP matrix |
| Single developer/AI-built codebase quality | Medium | RLS tests, CI, code review, small PRs |
| Offline sync bugs causing lost records | High | Idempotent client IDs, append-only responses, explicit sync state, e2e tests |
