# Project Plan

_Last updated: 03/12/2026 · Current phase: **Phase 5 complete and approved (03/12/2026). Rota board R1–R6 and the 03/12/2026 fixes delivered, awaiting owner review. Next phase not started.** One-page summary: [PROGRESS.md](PROGRESS.md)_

## 1. Phase 0 findings: environment readiness

| Question | Finding |
|---|---|
| What is configured? | Private GitHub repo `Tanzfinity/fb-hub` (default branch `main`). Supabase organisation "Taventra Hub" (Free plan) with project **"Taventra Hub app"** (`eu-west-1`, Postgres 17, healthy). |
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
| **2 – Onboarding & modules** ✔ | Business-type multi-select; business profile; locations/departments setup; module catalogue + enable/disable; dashboard templates & widgets; role/permission editor; invite members | Café, restaurant, pub, hotel and B&B each get a sensible default workspace in < 15 min |
| **3 – Daily Ops & SOPs** (+ recommended additions) ✔ | Checklist templates/versions/runs (incl. temperature items & corrective actions); tasks; SOP library with versioning, approval, publication, targeted acknowledgement; **shift handovers**; **Action Centre lite**; in-app notifications; offline checklist completion (first cut) | End-to-end SOP-change loop works; a site can run opening/closing and temps for a week |
| **4 – Staff & Training** ✔ | Staff profiles, onboarding status, courses/lessons/quizzes, assignments, certificates & expiry, skills matrix, SOP-linked training | SOP change can trigger a training assignment |
| **5 – Food safety & allergens** ✔ | Cleaning schedules, incidents, monitoring; 14 allergens, ingredients, recipes, menu items, allergen change control with mandatory review and acknowledgement; hardened offline | Ingredient change produces flagged items, review, staff acknowledgement, approved export |
| **6 – Management intelligence** ✔ (approved 04/12/2026; email notifications deferred) | Full Action Centre with prioritisation/escalation; reporting; email notifications; trends; multi-location comparison | Manager can run the day from one screen |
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

**Where migrations run:** written and reviewed in the repo. Applying them to the remote "Taventra Hub app" project changes external configuration and therefore **requires owner approval**. Preferred: owner runs the local Supabase stack (Docker) for development; remote apply after review.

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

## 3c. Phase 2 completion report (01/12/2026)

Delivered: invitations by secure link with acceptance flow; people management (role, locations, suspend/restore); locations, departments and outlets; business profile editing; dashboard widgets with recommended sets; custom roles with a permission editor that prevents escalation; module catalogue with recommendations and the enable/disable mechanism (all modules remain "coming soon" until their phase ships). Verified by 14 new + 17 core database checks, 25 unit tests and a committed Playwright end-to-end test.

Known limitations: no automatic invitation emails (needs an approved email provider); modules cannot be switched on yet (by design); no per-user dashboard layouts; permission descriptions are English-only reference data.

## 3d. Phase 3 plan (for approval) — Daily Operations, SOPs, handovers

1. Daily Operations module: checklist templates with versions; item types (tick, text, number, **temperature with limits**, photo, signature); recurring schedules; checklist runs with completion evidence; out-of-range values create corrective actions.
2. Tasks: one-off and recurring tasks, assignment to people or roles, due dates, comments, overdue escalation.
3. SOP Library: categories, drafts, approval workflow, publishing immutable versions, targeted acknowledgement by role/location, outstanding acknowledgements.
4. Shift handovers: structured items (incident, maintenance, stock, guest, task) that carry over until resolved and can become tasks; incoming-manager acknowledgement.
5. Action Centre (lite): overdue checks, out-of-range temperatures, outstanding acknowledgements and corrective actions, most urgent first, each linking to the fix.
6. In-app notifications; private storage bucket for evidence photos.
7. Offline first cut for checklist completion (installable PWA, saved on device, synced with no duplicates).
8. Marking these modules `available` so organisations can switch them on.

## 3e. Phase 3 completion report (01/12/2026)

All eight plan items delivered (see CHANGELOG). Deviations: signature checks, SOP file attachments and email notifications are deferred (signature/attachments to Phase 5 hardening, email to Phase 6 — needs an approved email provider). Schedules use simple daily / selected-days / any-time rules instead of full RRULE. The week-long "site runs opening/closing and temps" exit criterion needs a real pilot site and is not yet proven. Verification: see SECURITY.md §1c. Awaiting owner approval before Phase 4.

## 3f. Phase 4 completion report (01/12/2026)

Delivered: team directory and profiles, onboarding steps, certificates with expiry reminders, skills matrix, training courses with versioned lessons and server-scored quizzes, assignments with due dates and progress, and the exit criterion — approving a procedure change assigns its linked course automatically (proven by `rls_phase4_test.sql` Q11 and `e2e/phase4.spec.ts`). Deferred: certificate document/photo uploads, automatic re-assignment when a training record expires (needs a scheduled job), role-based skill requirements, printable completion certificates, video in lessons. Verification: SECURITY.md §1d. Awaiting owner approval before Phase 5.

## 3g. Experience redesign (approved 01/12/2026)

The owner reviewed the audit and design proposal (`docs/design/experience-proposal-2026-12.html`) and decided:
- **Palette:** the new Modern Enterprise palette is approved, with darker text tones for accessibility.
- **Order:** the redesign comes **before** Phase 5 (food safety and allergens).
- **Rota and HR:** build a rota system, plus onboarding and staff accounts (documents, HR, pay), with scope comparable to workforce.com but adapted for the UK and designed independently.
- **Naming:** "Locations" become **Properties** in the interface; the database is unchanged.
- **AI:** budget not yet decided, so the AI stages are on hold.

| Stage | Scope | Status |
|---|---|---|
| A | Visual system: tokens, Inter, radii, theme preference | ✔ 01/12/2026 |
| B | Grouped collapsible navigation, header (property selector, breadcrumbs, search), Properties naming | ✔ 02/12/2026 |
| C | Staff mobile home, Report an issue / incidents, briefings with acknowledgement, web push (Edge Function) | ✔ Approved 02/12/2026 |
| D | Manager overview, approvals inbox, manager mobile, new role templates, department-level permissions | ✔ Approved 02/12/2026 |
| E | Reports and performance | ✔ Approved 02/12/2026 |
| F–G | Manager Copilot, staff SOP assistant, automation levels | Built as Phase 8A on 04/12/2026 in practice mode (no AI service); the live AI connection is written but off until the owner approves an AI budget and adds the key |
| — | 02/12/2026 owner requests before Stage C: Training removed; access by approval with Request access and /admin; private demo sandbox; landing page with device mock-ups. No online payments | ✔ 02/12/2026 |
| H | Rota, time and attendance, leave, Working Time checks | H1 (rota, open shifts, leave, availability, Working Time warnings) ✔ approved 02/12/2026. H1b (staffing levels, suggestions and auto-fill, drag and drop, templates, swaps, leave balances) ✔ approved 02/12/2026. H2 (clocking by tablet or QR with location, breaks, timesheets, approval) ✔ 02/12/2026. Rota views (department colours, day view, department filter, grouping, printing) ✔ 02/12/2026. H3 (owner request 02/12/2026, from the workforce.com comparison): H3a types of leave and bank holidays ✔ 03/12/2026; H3b payroll checks, rota vs actual, automatic approval ✔ 03/12/2026; H3c more views, staffing chart, availability approval, reports, overview additions ✔ 03/12/2026 — H3 ✔ approved 03/12/2026. H4 (owner request 03/12/2026): department managers plan only their departments, training shifts kept apart in cost, naming someone on an open shift ✔ 03/12/2026 — ✔ approved 03/12/2026. Later: labour cost (needs pay rates, Stage I), shift reminders (needs a scheduled job), holiday pay for irregular hours. H2 (clocking, timesheets, swaps, labour cost) next |
| R1–R6 | Rota board (owner request 03/12/2026): fixed-header grid, unsaved drafts with review and save, drag to move or copy, undo, save checks (block, allow with a reason, warn, off), publish and revert, change history (R1–R3); Spotlight, grouping, staff tags, Stats view (R4); opening hours, time bands, events and blackout dates, hours and cost budgets, covers and sales forecast, comments, week locking (R5); Build week with preview (copy a week, regular shifts, suggestions, spreadsheet import), Excel download, timesheets from the published rota (R6) | ✔ Approved 03/12/2026 (owner will re-check and may ask for changes) |
| — | 03/12/2026: showcase demo rebuilt with R4–R6 planning data; fix for large businesses (Supabase returns at most 1,000 rows per request, so rota, inspection records, payroll checks and overtime now read every page); team members' rota key no longer shows manager-only states | ✔ Approved 03/12/2026 (owner will re-check and may ask for changes) |
| — | 03/12/2026 owner requests: rota board improvements (faster board, drag to move or copy, day off from an empty cell, change person from their name, full screen, several departments in the filter) and the two-step leave window (owner's leave types, Statutory sick leave with no reason or documents, part days, keep / make open / delete overlapping shifts, holiday balance, approved or pending, delete leave). Demo rebuilt at the owner's request | Rota board improvements ✔ approved 03/12/2026; leave window ✔ accepted by the owner 03/12/2026 |
| — | 02/12/2026 owner request before Stage I: platform admin Businesses dashboard (overview, search, modules, demos, suspend/reactivate, audit log) | ✔ approved 02/12/2026 |
| I | Onboarding and staff accounts (documents, pay rates, tips, payslips, payroll export). Taventra Hub will not run payroll itself | Stage I ✔ approved 02/12/2026: HR & Pay module (personal details with encrypted NI, pay rates, payroll export, rota labour cost, HR access log) behind two-step sign-in. Later: documents (deferred by owner), retention and automatic deletion (needs a scheduled job), tips, minimum-wage age checks |

## 3h. Phase 5a completion report (03/12/2026) — allergens and recipe change control
Delivered (staff-facing only): suppliers; ingredients with the 14 allergens (Contains needs the named cereal or nut, May contain needs a reason), source, checked by and date, full ingredient list and a spec-sheet upload; dishes and sub-recipes with lines and kitchen cross-contact; computed suggested allergens; approval into immutable dish versions (blocked while anything is not checked; needs `allergens.approve`); change control ("Needs review", last approved version stays live); staff notification of a new version and read confirmation; staff lookup with "always check" wording; approved-only chart with print and CSV; three Action Centre items. Left out on purpose: customer allergen requirements ("collect less"), menus and PPDS labels, free-from claims. Scotland (Food Standards Scotland) still to review (checklist 4.5). Verification: SECURITY.md §1s. Awaiting owner approval before 5b (food safety records).

**Owner decision 03/12/2026 — Head Chef only:** only the Head Chef adds and changes suppliers, ingredients, dishes and sub-recipes and approves allergen information. Everyone else (owners and managers included) can only read, confirm they have read changes, and print or download the chart. A new **Head Chef** role exists in every workspace; owners and admins appoint it in Settings → People (invite, or change someone's role) through the new `allergens.assign` permission, which does not let them change allergen information. Until a Head Chef is appointed, nobody can change allergen information. "Menus" are dish categories for now. Migration `p5a_head_chef`; tests in SECURITY.md §1s.

**Showcase demo (owner request 03/12/2026, before 5b):** a permanent demo business, "Oakmere House Hotel & Brasserie", with 70 people, five weeks of rotas, tasks, checklists, procedures, incidents, briefings, dishes and allergen approvals. The shared login has every permission, including the Head Chef's, and visitors can change everything. HR & Pay is off (needs two-step sign-in). The dates are fixed at build time. **Owner decision 03/12/2026:** no automatic rebuild; the demo is rebuilt (`select private.build_showcase_demo();`) only when the owner asks. After each approved phase the builder is updated with that phase's features. Migrations `showcase_demo`, `showcase_demo_fixes`; details in SECURITY.md §1t.

## 3i. Phase 5b completion report (03/12/2026) — food safety records
Delivered: equipment register with limits (suggested from FSA guidance, set by the business) and quick temperature logging; out-of-range readings require what was done and open a corrective action; goods-in checks for deliveries with rejection; cleaning schedules (daily, weekly, monthly; method, chemicals, optional procedure link) with sign-off per period, late sign-off with a note, and missed periods in the Action Centre; "no temperature today" reminder in the Action Centre; food safety categories in Report an issue; a printable records page for an inspection that gathers evidence and certifies nothing. Records cannot be edited or deleted. Left out on purpose: probe/sensor integrations (paid hardware), HACCP plan builder, supplier approval, retention settings and automatic deletion (needs a scheduled job; checklist 4.4). Verification: SECURITY.md §1v. The showcase demo has not been changed; it will get food safety data after approval and is rebuilt only when the owner asks. ✔ Approved 03/12/2026. Demo builder updated with food safety records (migration `showcase_demo_food_safety`); the demo will show them after the next rebuild the owner asks for.

## 3j. Phase 5c completion report (03/12/2026) — food safety hardening
Delivered: temperature readings and cleaning sign-offs work offline (kept on the device with their real time, sent when the connection returns, never duplicated); optional photo evidence on out-of-range readings, deliveries and cleaning sign-offs (the photo evidence put off from Phase 3); manager countersigning of completed checklists, with an Action Centre reminder for checklists with out-of-range answers; owners set how long food safety records are kept and delete older ones (with photos) after confirming. Left out on purpose: automatic deletion (needs a scheduled job: owner decision on enabling pg_cron, which is free on Supabase), photos taken offline (uploaded only with a connection), countersigning of food safety records other than checklists. Verification: SECURITY.md §1w. ✔ Approved 03/12/2026. **Owner decision 03/12/2026:** no automatic deletion when the keep period passes; owners delete older records from the Records page (pg_cron not enabled). Demo builder updated with countersigned checklists (migrations `showcase_demo_countersign`, `showcase_demo_countersign_fix`); the demo will show them after the next rebuild the owner asks for.

## 4. Outstanding decisions for the owner

1. ~~Approve Phase 0~~ — approved 01/12/2026. MVP 1 scope change (temperatures + handovers in Phase 3) to be confirmed before Phase 3.
2. ~~Phase 1 database target~~ — reviewed migrations are applied to the remote project as each stage is built, with the owner's go-ahead (now the London project, see 6).
3. **Supabase ↔ GitHub integration:** is automatic migration deployment on `main` enabled? (Affects branch protection and review flow.)
4. ~~Credentials~~ — project URL and publishable key are in the local `.env.local` (never committed).
5. ~~Design reference~~ — five reference sites reviewed and blended into the adopted "Linen & Ink" identity (01/12/2026, owner request).
6. ~~Which Supabase project~~ — owner confirmed **"Taventra Hub app"** (ref `rsunrzmqwyklcxfbjdlz`) is the Taventra Hub project, 01/12/2026. The other project is unrelated and must not be touched. **02/12/2026:** owner chose to move to London: the new project **"Taventra Hub app (London)"** (`ydqcnuypokrdcpplzaie`, eu-west-2, Free plan, £0) is now the Taventra Hub project; the Ireland one is paused (restorable for 90 days).
7. ~~Region~~ — moved to London (eu-west-2) on 02/12/2026, see 6.
8. **Customer interviews:** can you arrange 8–12 operator conversations? (Still open; asked before Phase 3.)
10. ~~R1–R6, the rota board improvements and the 03/12/2026 fixes~~ — approved 03/12/2026; the owner will check them all again and may come back to them. The leave window was accepted on 03/12/2026.
13. **Sick leave records (compliance 1.8, 5.1):** before real staff data, an Article 9 condition, policy document and DPIA covering sickness absence.
11. **Next step:** owner chose on 03/12/2026 to fix the known gaps first and approved the G1–G6 plan ("Yes go ahead with all six"); G1–G6 done on 03/12/2026 and awaiting the owner's review (PROGRESS.md §6). Phase 6 started 04/12/2026 (owner: "Start Phase 6"; scope 6A Action Centre, 6B Today screen, 6C better reports; pg_cron approved; email providers researched only). 6A, 6B and 6C done (CHANGELOG), with demo data, two bug-scan rounds, deleting people and start/end dates. **Phase 6 approved by the owner on 04/12/2026 ("I approve phase 6 for now and let's do phase 7"); email notifications stay deferred until an email provider is chosen.** Phase 7 plan approved 04/12/2026: 7A Equipment & maintenance → 7B Audits & inspections → 7C Stock (basic, no POS link) → 7D Events & banqueting, each presented before the next; 7E integrations = research only (no sign-ups or spend), report to the owner. **7A approved by the owner on 04/12/2026 (to be re-checked later); 7B Audits & inspections approved by the owner on 04/12/2026 (to be re-checked later); 7C Stock (basic, no POS link) approved by the owner on 04/12/2026 (to be re-checked before launch); 7D Events & banqueting approved by the owner on 04/12/2026 (to be re-checked before launch; demo fully rebuilt 04/12/2026); 7E research saved in [INTEGRATIONS_RESEARCH.md](INTEGRATIONS_RESEARCH.md).** **Phase 8 started 04/12/2026 (owner: "Start Phase 8 and lets do everything except the live AI calls"). Plan: 8A AI Stages F–G (staff SOP assistant, Manager Copilot, automation levels) in practice mode with the live connection off → 8B security and performance → 8C mobile and accessibility → 8D help guides and user acceptance test scripts → 8E legal drafts (for a lawyer to review) → 8F pilot onboarding and commercial readiness; each presented before the next. 8A approved by the owner on 04/12/2026 ("I approve 8A but we will come back later to it"); 8B security and performance started 04/12/2026, plan presented first; review done 05/12/2026 (SECURITY.md §1ab), approved by the owner 05/12/2026 ("Yes I approve it for now but we will come back later to 8B"); 8C mobile and accessibility done 05/12/2026 (DESIGN_SYSTEM.md §8.1), approved by the owner 05/12/2026 ("I approve 8C, go ahead with 8D"); 8D help guides and test scripts done 05/12/2026 (Help Centre 22 guides; [UAT_TEST_SCRIPTS.md](UAT_TEST_SCRIPTS.md)), approved by the owner 05/12/2026 ("I approve 8D but we will definitely come back to this one"); 8E legal drafts done 05/12/2026: research report and 13 drafts ([legal/README.md](legal/README.md)), awaiting the owner's approval; nothing goes on the website until approved.** Everything left behind is listed in [LAUNCH_REMINDERS.md](LAUNCH_REMINDERS.md), to review before the pilot.
12. **Before a customer pilot:** commercial hosting (Vercel Hobby is non-commercial), Supabase Pro, an email sender, a domain and a legal review. None is bought; each needs your approval and goes in BUDGET.md. See [PROGRESS.md](PROGRESS.md) §8.
9. ~~Licence~~ — proprietary, all rights reserved (owner confirmed 01/12/2026).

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
