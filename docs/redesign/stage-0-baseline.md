# Mint redesign — Stage 0 baseline (07/12/2026)

The "before" record for the mint redesign (plan: `docs/superpowers/plans/2026-12-07-mint-redesign.md`). Nothing in the product was changed in this stage.

## 1. Checkpoint

| Item | Value |
|---|---|
| Starting commit | `d81e0cb` (plan approved by the owner, 07/12/2026), tagged `pre-mint-redesign` locally |
| Tag on GitHub | Not pushed: this environment cannot push tags (git push and the GitHub API both refused). The commit itself is on GitHub on both branches, so the rollback point is safe. The owner can add the tag on GitHub at `d81e0cb` if wanted. |
| Redesign branch | `claude/mint-redesign`, created from `d81e0cb` and pushed. All redesign work goes here. |
| Original branch | `claude/fb-hub-product-spec-21oa66` stays at `d81e0cb`; nothing is pushed to it until the owner approves a stage merge. Branch protection rules on GitHub are a repository setting and were not changed. |
| Vercel | No preview yet for the redesign branch: its only commit was already deployed. The first redesign commit creates the first preview. Previews and the production domain use Vercel sign-in protection, so the owner reviews them while signed in to Vercel. |

## 2. Baseline checks (all on `d81e0cb`)

| Check | Result |
|---|---|
| `pnpm format:check` | Pass (17 s) |
| `pnpm lint` | Pass, 0 warnings (37 s) |
| `pnpm typecheck` | Pass (route types + `tsc --noEmit`) |
| `pnpm test` (Vitest) | Pass: 113 files, 749/749 tests |
| `rm -rf .next && pnpm build` | Pass (57 s), 0 warnings |
| E2E `landing.spec.ts` | Pass: 18/18 |
| E2E, the other 27 specs | **Not run.** They need the `E2E_OWNER_*` / `E2E_STAFF_*` test accounts in a development project, which this session does not have, and they create data. Recorded as a gap, not a failure. |
| SQL suites | Not run: Stage 0 changes no SQL and the redesign plans none. |

## 3. Page inventory and coverage

138 routes (`page.tsx` files) in all. Every route was opened once with the Oakmere demo account at 1440 px and 390 px and checked for HTTP status, sideways scroll, axe (WCAG 2.2 AA) and console errors. Its page title, sub-headings and a component count were recorded, and a light-mode screenshot taken at both widths. 48 representative pages, covering every module and every layout type (dashboard, list, detail, form, editor, board, print, settings, public, sign-in), were also captured in dark mode at both widths.

| Where it is redesigned | Routes |
|---|---|
| Stage 2 shell pages | 4 |
| Stage 3 Overview, Today | 2 |
| Stage 4 Assistant, briefings, handovers | 10 |
| Stage 5 Approvals, Action Centre, tasks, issues | 7 |
| Stage 6 Food safety, allergens, checklists, audits, SOPs | 29 |
| Stage 7a Rota, clock, staff | 21 |
| Stage 7b Maintenance, stock, events | 27 |
| Stage 8 Reports, settings | 11 |
| **Business workspace total** | **111** |
| Stage 8 light refresh: sign-in, account, admin | 18 |
| Public site, kept navy (decision D2) | 8 |
| `/app` redirect | 1 |
| **All routes** | **138** |

How the screenshots are taken: one page load per route, then the same page is resized to 390 px and switched to dark mode in place. Loading every view separately overloaded the database (section 5), so each page is loaded only once. Screenshots (372 images), the raw results (`check.json`) and contact sheets are kept outside the repository in the session scratchpad. They are the comparison set for every later stage.

## 4. Findings in the original application

None of these is caused by the redesign. They are recorded so they are not blamed on it later.

| Finding | Where | Handling |
|---|---|---|
| Sideways scroll at 390 px | `/rota/clocking` (+38 px), `/rota/planning` (+115 px), `/settings/locations` (+108 px) | Fix in their stages (7a, 8), as the plan requires no sideways scroll at 360–390 px |
| "Page not found" by design | `/admin/*` (5): the demo account is not a platform admin. `/clock/[code]`, `/suspended/[slug]`: no valid sample code or suspended business. `/rota/clocking/poster`: the demo location does not use QR clocking. | Expected. Before and after shots of the admin pages need a platform-admin account (owner) |
| Redirects by design | `/sops/[id]/edit` → the SOP (published version), `/account/terms` → workspace (terms already accepted), `/verify` → `/account/security`, `/app` → workspace | Expected |
| axe colour contrast on the landing page | `#managers-title` measured mid-reveal (1.88:1 while fading in) | Not a defect: the landing e2e, which measures after the reveal, passes 18/18 |
| axe colour contrast on `/rota/print` | Seen once during the run, not reproduced on a second check | Recorded only |
| All other routes | 122 of 138 routes had no finding at all | – |

Load times with one page at a time: median 2.4 s, 90 % under 3.4 s, slowest 28 s.

## 5. Database incident during the baseline

While the screenshots were being taken, the Supabase dashboard showed about 44 % database errors. Findings (read-only investigation):

- **What the errors are.** 757 statements cancelled by the 8-second statement limit between 06/12 13:00 and 07/12 13:30, and nothing else. They come in bursts whenever the app is browsed heavily: 20:00–04:00 on 06/12 (155 in one hour) and 12:00–13:30 on 07/12 (this baseline run, which at first opened four pages at a time).
- **Busiest queries** (`pg_stat_statements`):

  | Query | Calls | Average | Longest |
  |---|---|---|---|
  | `workspace_context` (every page) | 71,837 | 50 ms | 7.8 s |
  | `action_centre` | 1,214 | 2.3 s | 8.0 s (timeout) |
  | `approvals_count` (menu badge, every page) | 4,163 | 0.6 s | 8.0 s (timeout) |
  | `report_food_safety` / `report_operations` | ~335 each | 1.6 s | 8.0 s |
  | `private.action_escalation_sweep()` (every 15 min) | 313 | 1.4 s | 44 s |

- **The database is short of CPU, not disk.** The database holds 128 MB and every read is served from memory (cache hit 100 %). The instance has 60 connections and about 224 MB of shared buffers, which matches the smallest compute size. Under load even Supabase's own catalogue queries took 10–50 s, scheduled jobs failed to start ("job startup timeout", 20 times), and sign-in returned 504.
- **It recovers on its own.** The database was idle and answering within minutes of the load stopping, and a one-tab run afterwards completed with only 5 timeouts.
- **Options for the owner. None was taken: each changes the database or costs money.**
  1. Speed up `action_centre` and `approvals_count`, and make the escalation sweep lighter (new migrations; already open as a pending speed task).
  2. Move the project to a larger compute size (paid; needs a BUDGET.md entry).
  3. Both. The redesign does not depend on either. During the redesign, browser checks run one page at a time to avoid overloading the database.

## 6. Route table

Columns: stage that redesigns the route; screenshots taken; page title at 1440 px light; structure counted inside `main` at 1440 px (tables, forms, fields, buttons, charts); time to load; findings.

| # | Route | Stage | Screenshots | Page title (h1) | Structure (desktop) | Load | Result |
|---|---|---|---|---|---|---|---|
| 001 | `[orgSlug]/` | 3 | 4 views | Good afternoon, Alex. | 3 tbl, 0 form, 0 fld, 32 btn, 5 chart | 16 s | OK |
| 002 | `[orgSlug]/actions` | 5 | 4 views | Action Centre | 0 tbl, 3 form, 10 fld, 3 btn, 0 chart | 4 s | OK |
| 003 | `[orgSlug]/allergens` | 6 | light, desktop + phone | Allergens | 0 tbl, 1 form, 1 fld, 1 btn, 0 chart | 3 s | OK |
| 004 | `[orgSlug]/allergens/chart` | 6 | 4 views | Allergen chart | 1 tbl, 0 form, 0 fld, 1 btn, 0 chart | 2 s | OK |
| 005 | `[orgSlug]/allergens/dishes` | 6 | light, desktop + phone | Dishes | 0 tbl, 1 form, 4 fld, 1 btn, 0 chart | 2 s | OK |
| 006 | `[orgSlug]/allergens/ingredients` | 6 | light, desktop + phone | Ingredients | 0 tbl, 1 form, 5 fld, 1 btn, 0 chart | 2 s | OK |
| 007 | `[orgSlug]/allergens/suppliers` | 6 | light, desktop + phone | Suppliers | 0 tbl, 5 form, 12 fld, 5 btn, 0 chart | 2 s | OK |
| 008 | `[orgSlug]/approvals` | 5 | 4 views | Approvals | 0 tbl, 14 form, 37 fld, 20 btn, 0 chart | 3 s | OK |
| 009 | `[orgSlug]/assistant` | 4 | 4 views | Ask about SOPs | 0 tbl, 1 form, 2 fld, 4 btn, 0 chart | 3 s | OK |
| 010 | `[orgSlug]/assistant/copilot` | 4 | 4 views | Manager Copilot | 0 tbl, 1 form, 2 fld, 5 btn, 0 chart | 2 s | OK |
| 011 | `[orgSlug]/assistant/log` | 4 | light, desktop + phone | Assistant log | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 3 s | OK |
| 012 | `[orgSlug]/assistant/settings` | 4 | light, desktop + phone | Assistant settings | 0 tbl, 1 form, 5 fld, 1 btn, 0 chart | 2 s | OK |
| 013 | `[orgSlug]/audits` | 6 | light, desktop + phone | Audits | 0 tbl, 2 form, 8 fld, 2 btn, 0 chart | 3 s | OK |
| 014 | `[orgSlug]/audits/actions` | 6 | light, desktop + phone | Audit actions | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 015 | `[orgSlug]/audits/templates` | 6 | light, desktop + phone | Audit templates | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 3 s | OK |
| 016 | `[orgSlug]/audits/templates/new` | 6 | light, desktop + phone | New template | 0 tbl, 1 form, 12 fld, 5 btn, 0 chart | 2 s | OK |
| 017 | `[orgSlug]/briefings` | 4 | light, desktop + phone | Daily briefings | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 018 | `[orgSlug]/briefings/new` | 4 | light, desktop + phone | Publish a briefing | 0 tbl, 1 form, 7 fld, 1 btn, 0 chart | 3 s | OK |
| 019 | `[orgSlug]/checklists` | 6 | light, desktop + phone | Today's checklists | 0 tbl, 1 form, 3 fld, 1 btn, 0 chart | 2 s | OK |
| 020 | `[orgSlug]/checklists/history` | 6 | light, desktop + phone | History | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 4 s | OK |
| 021 | `[orgSlug]/checklists/templates` | 6 | light, desktop + phone | Checklist templates | 0 tbl, 8 form, 16 fld, 8 btn, 0 chart | 2 s | OK |
| 022 | `[orgSlug]/checklists/templates/new` | 6 | light, desktop + phone | New checklist | 0 tbl, 1 form, 16 fld, 9 btn, 0 chart | 2 s | OK |
| 023 | `[orgSlug]/clock` | 7a | 4 views | Clock in & out | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 024 | `[orgSlug]/events` | 7b | 4 views | Events | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 025 | `[orgSlug]/events/new` | 7b | light, desktop + phone | New booking | 0 tbl, 1 form, 28 fld, 1 btn, 0 chart | 3 s | OK |
| 026 | `[orgSlug]/events/rooms` | 7b | light, desktop + phone | Rooms | 0 tbl, 3 form, 15 fld, 3 btn, 0 chart | 2 s | OK |
| 027 | `[orgSlug]/events/settings` | 7b | light, desktop + phone | Event settings | 0 tbl, 23 form, 65 fld, 23 btn, 0 chart | 2 s | OK |
| 028 | `[orgSlug]/events/tasks` | 7b | light, desktop + phone | My event tasks | 0 tbl, 1 form, 3 fld, 1 btn, 0 chart | 2 s | OK |
| 029 | `[orgSlug]/food-safety` | 6 | 4 views | Temperatures | 1 tbl, 4 form, 4 fld, 4 btn, 0 chart | 3 s | OK |
| 030 | `[orgSlug]/food-safety/cleaning` | 6 | light, desktop + phone | Cleaning | 0 tbl, 11 form, 25 fld, 11 btn, 0 chart | 3 s | OK |
| 031 | `[orgSlug]/food-safety/deliveries` | 6 | light, desktop + phone | Deliveries | 0 tbl, 1 form, 18 fld, 1 btn, 0 chart | 2 s | OK |
| 032 | `[orgSlug]/food-safety/equipment` | 6 | light, desktop + phone | Equipment | 0 tbl, 9 form, 38 fld, 9 btn, 0 chart | 2 s | OK |
| 033 | `[orgSlug]/food-safety/records` | 6 | 4 views | Records for an inspection | 3 tbl, 2 form, 4 fld, 3 btn, 0 chart | 3 s | OK |
| 034 | `[orgSlug]/handovers` | 4 | light, desktop + phone | Shift handovers | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 3 s | OK |
| 035 | `[orgSlug]/handovers/new` | 4 | 4 views | Write handover | 0 tbl, 1 form, 10 fld, 11 btn, 0 chart | 2 s | OK |
| 036 | `[orgSlug]/issues` | 5 | light, desktop + phone | Issues and incidents | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 037 | `[orgSlug]/issues/new` | 5 | light, desktop + phone | Report an issue | 0 tbl, 1 form, 18 fld, 1 btn, 0 chart | 2 s | OK |
| 038 | `[orgSlug]/maintenance` | 7b | light, desktop + phone | Maintenance | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 039 | `[orgSlug]/maintenance/new` | 7b | light, desktop + phone | Report a fault | 0 tbl, 1 form, 16 fld, 1 btn, 0 chart | 2 s | OK |
| 040 | `[orgSlug]/maintenance/equipment` | 7b | light, desktop + phone | Equipment | 0 tbl, 1 form, 1 fld, 1 btn, 0 chart | 2 s | OK |
| 041 | `[orgSlug]/maintenance/equipment/new` | 7b | light, desktop + phone | Add equipment | 0 tbl, 1 form, 16 fld, 1 btn, 0 chart | 2 s | OK |
| 042 | `[orgSlug]/me` | 2 | 4 views | Alex Taylor | 0 tbl, 2 form, 3 fld, 5 btn, 0 chart | 2 s | OK |
| 043 | `[orgSlug]/more` | 2 | 4 views | More | 0 tbl, 1 form, 0 fld, 4 btn, 0 chart | 2 s | OK |
| 044 | `[orgSlug]/notifications` | 2 | 4 views | Notifications | 0 tbl, 1 form, 1 fld, 1 btn, 0 chart | 2 s | OK |
| 045 | `[orgSlug]/reports` | 8 | 4 views | Reports | 5 tbl, 1 form, 3 fld, 1 btn, 0 chart | 9 s | OK |
| 046 | `[orgSlug]/rota` | 7a | 4 views | Rota | 1 tbl, 4 form, 29 fld, 234 btn, 0 chart | 28 s | OK |
| 047 | `[orgSlug]/rota/clocking` | 7a | light, desktop + phone | Clocking set-up | 0 tbl, 1 form, 9 fld, 2 btn, 0 chart | 5 s | sideways scroll phone-light +38px |
| 048 | `[orgSlug]/rota/clocking/poster` | 7a | 4 views | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 3 s | OK |
| 049 | `[orgSlug]/rota/history` | 7a | light, desktop + phone | Rota history | 1 tbl, 0 form, 0 fld, 0 btn, 0 chart | 3 s | OK |
| 050 | `[orgSlug]/rota/leave` | 7a | light, desktop + phone | Leave and absence | 0 tbl, 45 form, 216 fld, 45 btn, 0 chart | 3 s | OK |
| 051 | `[orgSlug]/rota/me` | 7a | 4 views | My shifts | 0 tbl, 3 form, 16 fld, 3 btn, 0 chart | 3 s | OK |
| 052 | `[orgSlug]/rota/people` | 7a | light, desktop + phone | Working Time settings | 0 tbl, 39 form, 246 fld, 39 btn, 0 chart | 3 s | OK |
| 053 | `[orgSlug]/rota/planning` | 7a | light, desktop + phone | Staffing levels and settings | 0 tbl, 82 form, 421 fld, 82 btn, 0 chart | 2 s | sideways scroll phone-light +115px |
| 054 | `[orgSlug]/rota/print` | 7a | 4 views | Print the rota | 1 tbl, 1 form, 9 fld, 2 btn, 0 chart | 2 s | axe: color-contrast (serious) |
| 055 | `[orgSlug]/rota/range` | 7a | light, desktop + phone | Two weeks: 07/12/2026 – 20/12/2026 | 1 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 056 | `[orgSlug]/rota/timesheets` | 7a | 4 views | Timesheets | 0 tbl, 2 form, 10 fld, 2 btn, 0 chart | 3 s | OK |
| 057 | `[orgSlug]/rota/week-plan` | 7a | light, desktop + phone | Week plan | 1 tbl, 2 form, 31 fld, 2 btn, 0 chart | 2 s | OK |
| 058 | `[orgSlug]/search` | 2 | 4 views | Search | 0 tbl, 1 form, 1 fld, 0 btn, 0 chart | 2 s | OK |
| 059 | `[orgSlug]/settings` | 8 | 4 views | Settings | 0 tbl, 3 form, 22 fld, 3 btn, 0 chart | 2 s | OK |
| 060 | `[orgSlug]/settings/integrations` | 8 | light, desktop + phone | Settings | 0 tbl, 4 form, 12 fld, 8 btn, 0 chart | 3 s | OK |
| 061 | `[orgSlug]/settings/locations` | 8 | light, desktop + phone | Settings | 0 tbl, 25 form, 83 fld, 17 btn, 0 chart | 2 s | sideways scroll phone-light +108px |
| 062 | `[orgSlug]/settings/modules` | 8 | light, desktop + phone | Settings | 0 tbl, 19 form, 57 fld, 19 btn, 0 chart | 2 s | OK |
| 063 | `[orgSlug]/settings/modules/departments` | 8 | 4 views | Settings | 0 tbl, 8 form, 130 fld, 8 btn, 0 chart | 2 s | OK |
| 064 | `[orgSlug]/settings/people` | 8 | light, desktop + phone | Settings | 0 tbl, 1 form, 8 fld, 1 btn, 0 chart | 3 s | OK |
| 065 | `[orgSlug]/settings/people/deleted` | 8 | light, desktop + phone | Settings | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 3 s | OK |
| 066 | `[orgSlug]/settings/roles` | 8 | light, desktop + phone | Settings | 0 tbl, 1 form, 4 fld, 1 btn, 0 chart | 3 s | OK |
| 067 | `[orgSlug]/sops` | 6 | light, desktop + phone | Procedures | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 3 s | OK |
| 068 | `[orgSlug]/sops/new` | 6 | light, desktop + phone | New procedure | 0 tbl, 1 form, 19 fld, 1 btn, 0 chart | 3 s | OK |
| 069 | `[orgSlug]/staff` | 7a | 4 views | Team | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 3 s | OK |
| 070 | `[orgSlug]/staff/hr-log` | 7a | light, desktop + phone | HR access log | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 071 | `[orgSlug]/staff/onboarding` | 7a | light, desktop + phone | Onboarding steps | 0 tbl, 8 form, 15 fld, 8 btn, 0 chart | 2 s | OK |
| 072 | `[orgSlug]/staff/pay` | 7a | light, desktop + phone | Pay & payroll | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 073 | `[orgSlug]/staff/reports` | 7a | light, desktop + phone | Workforce reports | 2 tbl, 1 form, 2 fld, 1 btn, 0 chart | 3 s | OK |
| 074 | `[orgSlug]/staff/skills` | 7a | light, desktop + phone | Skills matrix | 1 tbl, 1 form, 2 fld, 1 btn, 0 chart | 3 s | OK |
| 075 | `[orgSlug]/stock` | 7b | 4 views | Stock | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 076 | `[orgSlug]/stock/deliveries` | 7b | light, desktop + phone | Deliveries | 0 tbl, 1 form, 5 fld, 2 btn, 0 chart | 2 s | OK |
| 077 | `[orgSlug]/stock/items/new` | 7b | light, desktop + phone | New item | 0 tbl, 1 form, 12 fld, 1 btn, 0 chart | 2 s | OK |
| 078 | `[orgSlug]/stock/order` | 7b | light, desktop + phone | Order list | 2 tbl, 0 form, 0 fld, 1 btn, 0 chart | 2 s | OK |
| 079 | `[orgSlug]/stock/stocktakes` | 7b | light, desktop + phone | Stocktakes | 0 tbl, 1 form, 4 fld, 1 btn, 0 chart | 3 s | OK |
| 080 | `[orgSlug]/stock/suppliers` | 7b | light, desktop + phone | Suppliers | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | OK |
| 081 | `[orgSlug]/stock/suppliers/new` | 7b | light, desktop + phone | New supplier | 0 tbl, 1 form, 8 fld, 1 btn, 0 chart | 2 s | OK |
| 082 | `[orgSlug]/stock/waste` | 7b | light, desktop + phone | Waste | 0 tbl, 1 form, 6 fld, 1 btn, 0 chart | 2 s | OK |
| 083 | `[orgSlug]/tasks` | 5 | 4 views | Tasks | 0 tbl, 1 form, 8 fld, 1 btn, 0 chart | 3 s | OK |
| 084 | `[orgSlug]/today` | 3 | 4 views | Today at Oakmere Brasserie | 0 tbl, 0 form, 0 fld, 1 btn, 0 chart | 4 s | OK |
| 085 | `[orgSlug]/allergens/dishes/[recipeId]` | 6 | 4 views | Apple and almond crumble | 1 tbl, 10 form, 44 fld, 10 btn, 0 chart | 2 s | OK |
| 086 | `[orgSlug]/allergens/ingredients/[ingredientId]` | 6 | light, desktop + phone | Beef sirloin | 0 tbl, 3 form, 96 fld, 3 btn, 0 chart | 2 s | OK |
| 087 | `[orgSlug]/audits/actions/[actionId]` | 6 | light, desktop + phone | The age-check policy (for example Challenge 25) is on display and refusals are r | 0 tbl, 3 form, 14 fld, 3 btn, 0 chart | 3 s | OK |
| 088 | `[orgSlug]/audits/runs/[runId]` | 6 | 4 views | Front-of-house walk-round | 0 tbl, 1 form, 2 fld, 1 btn, 0 chart | 3 s | OK |
| 089 | `[orgSlug]/audits/templates/[templateId]` | 6 | light, desktop + phone | Bar and cellar check | 0 tbl, 2 form, 63 fld, 30 btn, 0 chart | 3 s | OK |
| 090 | `[orgSlug]/briefings/[briefingId]` | 4 | 4 views | Today: wedding show-round and 140 covers tonight | 0 tbl, 2 form, 4 fld, 2 btn, 0 chart | 2 s | OK |
| 091 | `[orgSlug]/checklists/runs/[runId]` | 6 | 4 views | Kitchen opening checks | 0 tbl, 4 form, 10 fld, 7 btn, 0 chart | 2 s | OK |
| 092 | `[orgSlug]/checklists/templates/[templateId]` | 6 | 4 views | Bar closing checks | 0 tbl, 1 form, 28 fld, 18 btn, 0 chart | 2 s | OK |
| 093 | `[orgSlug]/events/[eventId]` | 7b | light, desktop + phone | Patel family celebration | 0 tbl, 9 form, 47 fld, 9 btn, 0 chart | 2 s | OK |
| 094 | `[orgSlug]/events/[eventId]/edit` | 7b | 4 views | Edit booking | 0 tbl, 1 form, 27 fld, 1 btn, 0 chart | 2 s | OK |
| 095 | `[orgSlug]/events/[eventId]/sheet` | 7b | 4 views | Function sheet | 0 tbl, 0 form, 0 fld, 1 btn, 0 chart | 2 s | OK |
| 096 | `[orgSlug]/events/[eventId]/sheet/edit` | 7b | light, desktop + phone | Edit function sheet | 0 tbl, 2 form, 83 fld, 24 btn, 0 chart | 3 s | OK |
| 097 | `[orgSlug]/events/settings/templates/[templateId]` | 7b | light, desktop + phone | Edit template | 0 tbl, 1 form, 34 fld, 14 btn, 0 chart | 2 s | OK |
| 138 | `[orgSlug]/handovers/[handoverId]` | 4 | light, desktop + phone | Night | 0 tbl, 7 form, 17 fld, 7 btn, 0 chart | 3 s | OK |
| 099 | `[orgSlug]/issues/[issueId]` | 5 | 4 views | Guest found a small piece of plastic in a salad | 0 tbl, 1 form, 6 fld, 1 btn, 0 chart | 4 s | OK |
| 100 | `[orgSlug]/maintenance/[jobId]` | 7b | 4 views | Ice machine leaking onto the floor | 0 tbl, 3 form, 14 fld, 3 btn, 0 chart | 8 s | OK |
| 101 | `[orgSlug]/maintenance/equipment/[assetId]` | 7b | light, desktop + phone | Bain-marie | 0 tbl, 2 form, 20 fld, 2 btn, 0 chart | 2 s | OK |
| 139 | `[orgSlug]/rota/shifts/[shiftId]` | 7a | light, desktop + phone | Edit shift | 0 tbl, 2 form, 16 fld, 2 btn, 0 chart | 3 s | OK |
| 103 | `[orgSlug]/settings/people/[membershipId]` | 8 | light, desktop + phone | Settings | 0 tbl, 5 form, 19 fld, 5 btn, 0 chart | 3 s | OK |
| 104 | `[orgSlug]/settings/roles/[roleId]` | 8 | 4 views | Settings | 0 tbl, 1 form, 57 fld, 0 btn, 0 chart | 3 s | OK |
| 105 | `[orgSlug]/sops/[docId]` | 6 | 4 views | Accepting deliveries | 0 tbl, 3 form, 9 fld, 3 btn, 0 chart | 2 s | OK |
| 106 | `[orgSlug]/sops/[docId]/edit` | 6 | light, desktop + phone | Accepting deliveries | 0 tbl, 3 form, 9 fld, 3 btn, 0 chart | 3 s | → /app/oakmere-demo/sops/b938e7a6-8405-4980-bd8d-60ea5c73f425 |
| 107 | `[orgSlug]/staff/[membershipId]` | 7a | 4 views | Alice Collins | 0 tbl, 17 form, 71 fld, 17 btn, 0 chart | 3 s | OK |
| 108 | `[orgSlug]/stock/items/[itemId]` | 7b | light, desktop + phone | Brioche buns | 0 tbl, 3 form, 21 fld, 3 btn, 0 chart | 2 s | OK |
| 109 | `[orgSlug]/stock/stocktakes/[stocktakeId]` | 7b | 4 views | Stocktake: Alcohol | 1 tbl, 0 form, 0 fld, 0 btn, 0 chart | 3 s | OK |
| 110 | `[orgSlug]/stock/suppliers/[supplierId]` | 7b | light, desktop + phone | CleanLine Supplies | 0 tbl, 2 form, 12 fld, 2 btn, 0 chart | 2 s | OK |
| 140 | `[orgSlug]/tasks/[taskId]` | 5 | light, desktop + phone | Fix the leaking tap in room 214 | 0 tbl, 3 form, 9 fld, 3 btn, 0 chart | 2 s | OK |
| 112 | `/account/security` | 8 (light refresh) | 4 views | Two-step sign-in | 0 tbl, 0 form, 0 fld, 1 btn, 0 chart | 2 s | OK |
| 113 | `/account/terms` | 8 (light refresh) | light, desktop + phone | Good afternoon, Alex. | 4 tbl, 0 form, 2 fld, 39 btn, 4 chart | 7 s | → /app/oakmere-demo |
| 114 | `/onboarding` | 8 (light refresh) | 4 views |  | 0 tbl, 1 form, 1 fld, 1 btn, 0 chart | 2 s | OK |
| 115 | `/verify` | 8 (light refresh) | light, desktop + phone | Two-step sign-in | 0 tbl, 0 form, 0 fld, 1 btn, 0 chart | 4 s | → /account/security |
| 116 | `/admin` | 8 (light refresh) | 4 views | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | HTTP 404; 1 console error(s) |
| 117 | `/admin/access` | 8 (light refresh) | light, desktop + phone | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | HTTP 404; 1 console error(s) |
| 118 | `/admin/businesses` | 8 (light refresh) | light, desktop + phone | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | HTTP 404; 1 console error(s) |
| 119 | `/admin/plans` | 8 (light refresh) | light, desktop + phone | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | HTTP 404; 1 console error(s) |
| 120 | `/app` | – (redirect) | light, desktop + phone | Good afternoon, Alex. | 4 tbl, 0 form, 2 fld, 39 btn, 4 chart | 6 s | → /app/oakmere-demo |
| 121 | `/invite/baseline-sample-token` | 8 (light refresh) | light, desktop + phone |  | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | OK |
| 122 | `/clock/baseline-sample-code` | 8 (light refresh) | light, desktop + phone | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | HTTP 404; 1 console error(s) |
| 123 | `/kiosk/baseline-sample-token` | 8 (light refresh) | 4 views |  | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | OK |
| 124 | `/suspended/oakmere-demo` | 8 (light refresh) | light, desktop + phone | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | HTTP 404; 1 console error(s) |
| 125 | `/` | Kept navy (D2) | 4 views | Run every shift to your standard. | 0 tbl, 0 form, 0 fld, 5 btn, 0 chart | 1 s | axe: color-contrast (serious) |
| 126 | `/demo` | Kept navy (D2) | light, desktop + phone |  | 0 tbl, 0 form, 0 fld, 1 btn, 0 chart | 1 s | OK |
| 127 | `/help` | Kept navy (D2) | light, desktop + phone | How can we help? | 0 tbl, 0 form, 1 fld, 0 btn, 0 chart | 1 s | OK |
| 128 | `/integrations` | Kept navy (D2) | light, desktop + phone | Integrations | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | OK |
| 129 | `/legal` | Kept navy (D2) | light, desktop + phone | Legal information | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | OK |
| 130 | `/sign-in` | 8 (light refresh) | 4 views |  | 0 tbl, 1 form, 8 fld, 1 btn, 0 chart | 1 s | OK |
| 131 | `/sign-up` | 8 (light refresh) | light, desktop + phone |  | 0 tbl, 1 form, 8 fld, 1 btn, 0 chart | 1 s | OK |
| 132 | `/forgot-password` | 8 (light refresh) | light, desktop + phone |  | 0 tbl, 1 form, 5 fld, 1 btn, 0 chart | 1 s | OK |
| 133 | `/reset-password` | 8 (light refresh) | light, desktop + phone |  | 0 tbl, 1 form, 5 fld, 1 btn, 0 chart | 1 s | OK |
| 134 | `/request-access` | 8 (light refresh) | light, desktop + phone |  | 0 tbl, 1 form, 13 fld, 1 btn, 0 chart | 2 s | OK |
| 135 | `/help/[slug]` | Kept navy (D2) | 4 views | Find your way around | 0 tbl, 0 form, 0 fld, 0 btn, 3 chart | 2 s | OK |
| 136 | `/integrations/[key]` | Kept navy (D2) | light, desktop + phone | Guestline RezLynx | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | OK |
| 137 | `/legal/[slug]` | Kept navy (D2) | 4 views | Company information | 2 tbl, 0 form, 0 fld, 0 btn, 0 chart | 1 s | OK |
| 141 | `/admin/businesses/[id]` | 8 (light refresh) | light, desktop + phone | Page not found | 0 tbl, 0 form, 0 fld, 0 btn, 0 chart | 2 s | HTTP 404; 1 console error(s) |
