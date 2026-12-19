# Performance Summary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (owner rule: native, no subagents). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Reports page showing, per site and for the whole business, labour %, sickness, waste, complaints and missed checks for a week, month or year, against the previous period and the same period last year.

**Architecture:** One `security definer` SQL function `public.performance_summary(p_org, p_from, p_to)` returns one row per site the caller can reach, each figure null when the caller's modules or permissions do not allow it. The page calls it two or three times in parallel (this period, previous, last year) and works out changes with pure, tested TypeScript. No new tables, no cron, nothing stored.

**Tech Stack:** PostgreSQL 17 (Supabase), Next.js 16 App Router, TypeScript strict, next-intl (en-GB), Vitest, the local SQL harness.

**Spec:** `docs/superpowers/specs/2026-12-19-performance-summary-design.md` (owner approved 19/12/2026).

## Global Constraints

- Page path is **`/app/[orgSlug]/reports/performance`** (ruling: the spec's `/reports/summary` already holds the day-based operations summary). Query: `?period=week|month|year&start=YYYY-MM-DD&sofar=1`.
- Week Monday–Sunday (ISO); month calendar; year 1 January–31 December. Default: last complete period. Forward arrow stops at the last complete period; "So far" shows the current period to yesterday and compares the same number of days.
- Last year = ISO week with the same number (week 51 2026 ↔ week 51 2025), same month, previous year. Year view shows one comparison column.
- Change: percentage for money and counts; percentage points for labour %. Lower is better for all five. Better/worse in words as well as colour.
- Dates in the business's time zone (`organisations.timezone`, default Europe/London). Money in integer pence, shown in £.
- Function: `security definer`, `set search_path = ''`, fully qualified names, granted to `authenticated` only; 42501 for not allowed, 22023 for a bad range (to before from, or longer than 366 days).
- Gates (same as the existing reports): page needs Reporting module + `reports.view`; labour cost, labour % and sickness cost need `private.hr_can(org,'pay.manage')` (two-step sign-in) and Time & Attendance; sick days need Rota module + `rota.manage` (as leave-sickness report); waste needs Stock + `stock.manage`; complaints need Incidents module (as the issues report); checks need Daily Operations.
- Sites: only those the caller can access (`locations.access_all` or assignment, as `report_operations` does).
- Copy rules: British English; no claim of compliance; footer "Figures from your records in Taventra Hub. Labour cost uses pay rates; takings are what was entered or imported."
- Live database is Nano: suites run on the local harness; on live only catalogue, table_grants and this suite, after owner approval.

## Review Focus

1. **A site with takings but no labour (or labour but no takings)** — labour % shows "—" with a note, never 0 % or a division error. Test in Task 2 (`labourPercent`).
2. **Previous period that crosses a year (week 1, January)** — previous of ISO week 1 2027 is week 53 or 52 of 2026; last year of week 53 when that year has 52 weeks falls back to week 52. Test in Task 2.
3. **Caller with one site only** — business total equals their site only, never the whole business. SQL test in Task 1 and the total is summed from returned rows in Task 3.
4. **Waste items with no cost at the time** — counted in the top 3 by quantity note, not £0 silently; `waste_uncosted` count returned. SQL test in Task 1.
5. **Timezone edge** — a waste movement at 23:30 UTC on Sunday 29/03/2026 (BST night) falls in the right day. SQL test in Task 1.

---

### Task 1: SQL function and suite

**Files:**
- Create: `supabase/tests/performance_summary_test.sql`
- Create: `supabase/migrations/20261219120000_performance_summary.sql`
- Modify: `CLAUDE.md` (suite list), `docs/DATABASE_SCHEMA.md` (migration log)

**Interfaces:**
- Produces: `public.performance_summary(p_org uuid, p_from date, p_to date) returns table (location_id uuid, takings_pence bigint, labour_pence bigint, labour_uncosted int, sick_days int, sickness_pence bigint, waste_pence bigint, waste_uncosted int, waste_top jsonb, complaints int, checks_due int, checks_missed int)`. `waste_top` = `[{"name": text, "pence": bigint, "quantity": numeric}]`, up to 3, by pence desc. A column is null when its gate fails; counts are 0 (not null) when allowed and empty.

- [ ] **Step 1: Write the suite** (self-rolling-back `do` block, fixtures insert grants before switching modules on). Tests:
  1. anon has no execute (`has_function_privilege('anon', …)` false).
  2. Non-member of org B gets 42501.
  3. Team member without `reports.view` gets 42501.
  4. Owner sees both sites; site-limited manager sees only their site.
  5. Takings: two `sales_records` rows on one day sum to `takings_pence`.
  6. Labour: at aal1 with `pay.manage`, `labour_pence` and `sickness_pence` are null; at aal2 they are filled.
  7. Sick days: approved 3-day sickness leave inside the range → `sick_days` 3 at the person's site; pending leave not counted.
  8. Waste: two waste movements (−2 at 150p, −1 at null cost) → `waste_pence` 300, `waste_uncosted` 1, `waste_top` first name correct.
  9. Waste at 23:30 UTC on 29/03/2026 counts on 30/03 (BST) and is excluded from a range ending 29/03.
  10. Complaints: one `incident_reports` kind `complaint`, one kind other → 1.
  11. Checks: one scheduled daily template over 3 days with 2 completed runs → due 3, missed 1.
  12. Stock module off → `waste_pence` null; Incidents off → `complaints` null.
  13. `p_to < p_from` and a 400-day range give 22023.
  Expected final message: `PERFORMANCE SUMMARY TESTS PASSED (13/13)`.

- [ ] **Step 2: Run it to see it fail**
  Run: `scripts/db-local/up.sh --migrate && scripts/db-local/test.sh performance_summary_test`
  Expected: fails with `function public.performance_summary(uuid, date, date) does not exist`.

- [ ] **Step 3: Write the migration.** Reuse existing logic, set-based, one CTE per figure grouped by location:
  - takings: `sales_records` net, as `sales_daily` sums.
  - labour: `select location_id, sum(cost_pence), sum(uncosted_entries) from public.labour_cost_breakdown(p_org,p_from,p_to)` only when `private.hr_can(p_org,'pay.manage')` and Time & Attendance on.
  - sick days: approved leave with `leave_types.system_key='sick'`, days clipped to range, site from `employee_assignments` (primary first), as `sickness_cost`.
  - sickness cost: `sum(ssp_pence + cover_pence)` from `public.sickness_cost(p_org,p_from,p_to)` grouped by location, same pay gate.
  - waste: `st_movements` kind `waste`, `occurred_at` in the business-time-zone range, `-quantity_change * unit_cost_pence`.
  - complaints: `incident_reports` kind `complaint`, `reported_at` in range.
  - checks: due/completed from the `due` CTE pattern in `20261209100400_report_operations_set_based.sql`, missed = due − completed (not below 0).
  Header comment says what it does and that it stores nothing.

- [ ] **Step 4: Run suite, catalogue and grants on the harness**
  Run: `scripts/db-local/test.sh performance_summary_test catalogue_test table_grants_test`
  Expected: `(13/13)`, `(8/8)`, `(3/3)`.

- [ ] **Step 5: Time a full year on the harness with seeded demo-size data** (`explain analyse select * from performance_summary(org, '2026-01-01', '2026-12-31')`), note the time in the migration log row. Expected: under 1 s locally.

- [ ] **Step 6: Commit** migration, suite, CLAUDE.md suite list line, DATABASE_SCHEMA row ("Not yet applied to live").

### Task 2: Period maths and change logic

**Files:**
- Create: `src/modules/reporting/performance/periods.ts`, `periods.test.ts`
- Create: `src/modules/reporting/performance/compare.ts`, `compare.test.ts`

**Interfaces:**
- Produces:
  - `type PeriodKind = "week" | "month" | "year"`
  - `type Period = { kind: PeriodKind; from: string; to: string; label: string /* "Week 51, 2026" | "November 2026" | "2026" */; soFar: boolean }`
  - `resolvePerformancePeriod(input: { kind?: string; start?: string; soFar?: boolean; today: string }): { current: Period; previous: Period; lastYear: Period | null; canGoForward: boolean }` (dates `YYYY-MM-DD`; invalid input falls back to the last complete week).
  - `stepPeriod(p: Period, dir: -1 | 1): string` (new `start`).
  - `labourPercent(labourPence: number | null, takingsPence: number | null): number | null` (null when either is null or takings ≤ 0; one decimal).
  - `change(now: number | null, before: number | null, unit: "percent" | "points"): { value: number | null; direction: "better" | "worse" | "same" | null }` (lower is better; `before` 0 and `now` > 0 → value null, direction "worse").

- [ ] **Step 1: Write failing tests**, including: today Sat 19/12/2026 → week 14/12–20/12 is incomplete, so default week is 07/12–13/12, previous 30/11–06/12, last year ISO week 50 2025 = 08/12–14/12/2025; default month November 2026, last year November 2025; default year 2025, `lastYear` null and previous 2024; `soFar` week → 14/12–18/12, previous 07/12–11/12; ISO week 1 2027 (04/01/2027) previous = 28/12/2026–03/01/2027; week 53 of 2026 last year → week 52 of 2025; forward from the last complete period disabled; `labourPercent(30000, 100000)` = 30, `(30000, 0)` = null, `(null, 100000)` = null; `change(110, 100, "percent")` = {10, "worse"}; `change(28.5, 30, "points")` = {−1.5, "better"}; `change(5, 0, "percent")` = {null, "worse"}; `change(0, 0, …)` = {0, "same"}.
- [ ] **Step 2: Run** `pnpm vitest run src/modules/reporting/performance` — Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** with plain date arithmetic on UTC dates (no time zone maths needed: inputs are calendar dates).
- [ ] **Step 4: Run** the same — Expected: all pass.
- [ ] **Step 5: Commit.**

### Task 3: Loader, page, messages, Reports hub link

**Files:**
- Create: `src/modules/reporting/performance/load.ts` (`server-only`), `load.test.ts`
- Create: `src/app/app/[orgSlug]/reports/performance/page.tsx`
- Create: `src/modules/reporting/performance/components/performance-table.tsx`
- Modify: `messages/en-GB.json` (namespace `performance`), Reports hub (`src/app/app/[orgSlug]/reports/page.tsx`) link card

**Interfaces:**
- Consumes: Task 1 function; Task 2 `resolvePerformancePeriod`, `labourPercent`, `change`.
- Produces: `type SiteFigures = { locationId: string | "total"; name: string; takings: number | null; labour: number | null; labourPct: number | null; sickDays: number | null; sicknessCost: number | null; waste: number | null; wasteUncosted: number; wasteTop: { name: string; pence: number; quantity: number }[]; complaints: number | null; checksDue: number | null; checksMissed: number | null }`; `loadPerformance(ws: Workspace, periods: ReturnType<typeof resolvePerformancePeriod>): Promise<{ current: SiteFigures[]; previous: SiteFigures[]; lastYear: SiteFigures[] | null }>` — calls run in parallel; total row summed from returned rows (null stays null when every site is null).
- Also `summariseBusiness(rows): SiteFigures` (exported, tested).

- [ ] **Step 1: Failing Vitest** for `summariseBusiness`: sums counts and pence; labour % from summed labour/takings; a figure null on every row stays null; `waste_top` merged by name, top 3.
- [ ] **Step 2: Run** `pnpm vitest run src/modules/reporting/performance/load.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** loader and page: `getWorkspace`, `notFound()` unless Reporting module + `reports.view`; period tabs, back/forward arrows (links), "So far" toggle; total block then one block per site; table on desktop (This period / Previous / Last year / Change), stacked cards under `md`; each figure links to its page for the same dates (Takings, Labour cost report, Sickness cost, Waste, Issues, Checklists report) only when the caller can open it; notes in place of null figures ("No takings entered", "Sign in with two-step sign-in to see labour cost", "Stock is not switched on", …); footer text from Global Constraints. Existing report components and design tokens only.
- [ ] **Step 4: Run** the test and `pnpm typecheck` — Expected: pass.
- [ ] **Step 5: Commit.**

### Task 4: Overview "Last week" card

**Files:**
- Create: `src/app/app/[orgSlug]/(overview)/last-week-card.tsx` (or the existing Overview cards folder — follow where Overview cards live)
- Modify: Overview page to render it for `reports.view` + Reporting module only; messages.

**Interfaces:**
- Consumes: `resolvePerformancePeriod({ kind: "week", today })`, `loadPerformance` (current + previous only), `change`.

- [ ] **Step 1:** Card shows the five business-wide figures with change against the week before and "See the summary" → `/reports/performance?period=week`. Loaded in parallel with the existing Overview queries (no extra sequential round trip); its failure shows the card's "could not load" line, not a page error.
- [ ] **Step 2:** `pnpm typecheck && pnpm test` — Expected: pass.
- [ ] **Step 3: Commit.**

### Task 5: Verification, docs, push; ask before live

- [ ] `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` and `rm -rf .next && pnpm build` — Expected: all pass (2 known lint warnings in `.superpowers/tapmark.mjs`).
- [ ] Browser check (local build, local or live data per owner): `/reports/performance` week, month, year, So far; Overview card; 360 px and 1440 px, light and dark; 0 axe violations; no sideways scroll.
- [ ] Docs: CHANGELOG entry; ARCHITECTURE decisions row ("worked out when opened, no snapshot table"); help guide line for Reports; ROADMAP idea-10 left open until live.
- [ ] Self-review of the branch diff (code-reviewer checklist), record "self-review (no subagents)".
- [ ] Commit, leak check 0, push both branches.
- [ ] Ask the owner to apply the migration live, run the three live suites, read security advisors and time a full-year call (target under 1 s). After live: tick idea-10 in ROADMAP and the checklist artifact.
