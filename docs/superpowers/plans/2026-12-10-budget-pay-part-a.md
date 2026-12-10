# Budget pay for salaried staff and holiday pay in the payroll export (Part A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Salaried people reach every labour-cost figure as an hourly equivalent, and the payroll export gains a salary-for-the-period column and a 52-week holiday rate for irregular-hours staff.

**Architecture:** One SQL helper `private.cost_rate_on()` turns a person's dated pay rate and dated contract into pence per hour (or null). The four cost functions switch from "hourly only" to "has a cost rate". A second helper `private.holiday_rate()` averages paid weeks; `payroll_export` is rebuilt with four new columns. The app shows the new columns and a clearer "no rate or contracted hours" note.

**Tech Stack:** PostgreSQL 17 (Supabase), SQL suites under `supabase/tests`, local harness `scripts/db-local`, Next.js 16 / TypeScript, Vitest, next-intl (en-GB).

**Spec:** `docs/superpowers/specs/2026-12-10-budget-pay-and-reports-design.md` (Part A; approved 10/12/2026). Part B (Reports) gets its own plan after Part A is approved.

## Global Constraints

- Salary cost is **for budget and reporting only**; nothing changes what a person is paid. Hourly figures for hourly staff must be identical before and after.
- Hourly equivalent = yearly salary ÷ 52 ÷ contracted weekly hours (pence per hour, unrounded numeric; round per shift/entry to the penny as today).
- No contracted hours (null or ≤ 0) → no cost rate → counted as "uncosted". Never a guess.
- Holiday rate: average hourly pay over the last **52** weeks with pay before the period, skipping weeks with no pay, looking back at most **104** weeks; fewer than 1 paid week → null.
- Pay data stays behind `private.hr_can(org, 'pay.manage')` (needs `aal2`); no new grants on `private` tables; no values in `private.hr_access_log`.
- `SECURITY DEFINER` functions: `set search_path = ''`, fully qualified names, `revoke all … from public, anon` (private helpers also from `authenticated`).
- Money in integer pence, weeks Monday–Sunday in Europe/London, British English, every pay figure labelled "Calculated by Taventra; check with your payroll provider".
- Migrations are new files (never edit an applied one). Live database only with the owner's permission (ask at the end).

## Review Focus

1. A salaried person whose contract changes mid-period: each shift must use the contract in force on that day (`private.contract_on`), not today's.
2. A person whose rate changes from hourly to salary mid-period: each day uses the rate in force that day (`private.rate_on`).
3. An irregular-hours worker on rolled-up holiday pay must get **no** holiday line (they are already paid 12.07%).
4. A person with leave in the period but only unapproved time entries in earlier weeks: unapproved entries never count towards the holiday rate.
5. Contracted hours stored as 0 must behave like "no contracted hours", not divide by zero.

Each is pinned by a test in Task 1 or Task 2.

---

### Task 1: Hourly equivalent for salaried staff in every cost figure

**Files:**
- Create: `supabase/tests/budget_pay_test.sql`
- Create: `supabase/migrations/20261213000400_budget_pay_cost_rate.sql`
- Modify (docs): `docs/DATABASE_SCHEMA.md` (migration log), `CLAUDE.md` (suite list)

**Interfaces:**
- Consumes: `private.rate_on(member uuid, on_date date) returns private.pay_rates`; `private.contract_on(p_membership uuid, p_day date) returns table (contracted_hours numeric, working_days smallint[], holiday_basis text)`.
- Produces: `private.cost_rate_on(p_member uuid, p_day date) returns numeric` — pence per hour, or null. Unchanged signatures of `public.labour_cost`, `public.labour_cost_actual`, `public.labour_cost_breakdown`, `public.training_report` (same `returns table`), now costing salaried staff.

- [ ] **Step 1: Write the failing suite** `budget_pay_test.sql` as a self-rolling-back `do` block in the style of `hr_pay_test.sql` (fixtures: two organisations, an owner with `aal2` claims, module grants before switching `rota` and `time_attendance` on). Tests, raising `BUDGET PAY TESTS PASSED (10/10)`:
  1. `cost_rate_on` for hourly £12.00 → `1200`.
  2. Salary £31,200/yr with 40 h/week contract → `1500` (31,200 × 100 ÷ 52 ÷ 40).
  3. Salary with contracted hours null → null; with 0 → null (Review Focus 5).
  4. Contract changes from 40 h to 30 h on a Wednesday: Monday's shift costed at 1500/h, Thursday's at 2000/h (Review Focus 1).
  5. Rate changes from hourly 1200 to salary on Wednesday: Monday hourly, Thursday salary equivalent (Review Focus 2).
  6. `labour_cost` for a day with one hourly and one salaried 8-hour shift (no break) → `cost_pence = 9600 + 12000`, `costed_shifts = 2`, `uncosted_shifts = 0`.
  7. Salaried person without contracted hours → `uncosted_shifts = 1`, cost unchanged by them.
  8. `labour_cost_actual` and `labour_cost_breakdown` include the salaried person the same way; training shifts still land in `training_pence`.
  9. Hourly-only fixture gives exactly the same figures as before (golden values copied from a run on the current code before the migration).
  10. Cross-tenant: an owner of org B calling any of the four functions for org A → `42501`; a session without `aal2` → `42501`; `anon` has no execute on `private.cost_rate_on`.

- [ ] **Step 2: Run it and watch it fail**
  Run: `scripts/db-local/up.sh --migrate && scripts/db-local/test.sh budget_pay_test`
  Expected: FAIL — `function private.cost_rate_on(uuid, date) does not exist`.

- [ ] **Step 3: Write the migration** `20261213000400_budget_pay_cost_rate.sql`:
  - `private.cost_rate_on(p_member uuid, p_day date) returns numeric`, `language sql stable security definer set search_path = ''`: hourly → `amount_pence`; salary → `amount_pence / 52.0 / contracted_hours` when `contracted_hours > 0`; otherwise null. Revoke from public, anon, authenticated.
  - `create or replace` each of the four public functions from its latest definition (`20261203010718_h4_department_rota_training.sql`; check none is redefined later with `grep -l`), changing only the rate source: replace the `left join lateral private.rate_on(...) r` + `r.pay_type = 'hourly'` / `r.amount_pence` pairs with `private.cost_rate_on(<member>, <day>) as rate` and filters `rate is not null` (costed) / `rate is null` (uncosted). Same day expression as today (London date of the shift start or clock-in). Keep grants as they are.

- [ ] **Step 4: Run the suite and the neighbours**
  Run: `scripts/db-local/test.sh budget_pay_test hr_pay_test rota_h4_test workforce_h3c_test payroll_checks_test minimum_wage_test reports_p6c_test catalogue_test table_grants_test`
  Expected: every suite prints `… TESTS PASSED (n/n)`.

- [ ] **Step 5: Docs and commit**
  Migration log entry in `docs/DATABASE_SCHEMA.md`; add `budget_pay_test.sql (10/10)` to the suite list in `CLAUDE.md`.
  ```bash
  git add supabase/tests/budget_pay_test.sql supabase/migrations/20261213000400_budget_pay_cost_rate.sql docs/DATABASE_SCHEMA.md CLAUDE.md
  git commit -m "Cost salaried staff at an hourly equivalent in labour cost (budget only)"
  ```

### Task 2: Salary for the period and the 52-week holiday rate in the payroll export

**Files:**
- Modify: `supabase/tests/budget_pay_test.sql` (add tests 11–16; total 16/16)
- Create: `supabase/migrations/20261213000500_payroll_holiday_rate.sql`

**Interfaces:**
- Consumes: `private.cost_rate_on` (Task 1); `private.rolled_up_on(org uuid, day date) returns boolean`; `private.holiday_basis(member uuid, day date) returns text`; the latest `public.payroll_export` in `20261210500980_facts_and_payroll_dated.sql`.
- Produces: `private.holiday_rate(p_member uuid, p_before date) returns table (rate_pence numeric, weeks int)`; `public.payroll_export(p_org uuid, p_from date, p_to date, p_location uuid default null)` with the existing columns **plus**, at the end: `salary_period_pence bigint, holiday_rate_pence int, holiday_weeks int, holiday_pence bigint`.

- [ ] **Step 1: Add failing tests 11–16**
  11. `holiday_rate` with 52 paid weeks at a steady £12/h → `(1200, 52)`.
  12. Weeks with no pay are skipped: 10 paid weeks spread over 30 weeks → `weeks = 10`; nothing earlier than 104 weeks before `p_before` counts.
  13. Unapproved entries never count (Review Focus 4); no paid weeks → `(null, 0)`.
  14. `payroll_export` for an irregular-hours hourly worker with 8 h approved leave and a holiday rate of 1300 → `holiday_rate_pence = 1300`, `holiday_weeks` as computed, `holiday_pence = 10400`.
  15. Same worker with rolled-up holiday pay on → `holiday_pence = 0` and `holiday_rate_pence` null (Review Focus 3); fixed-hours and salaried staff → `holiday_pence = 0`.
  16. Salaried £31,200/yr: `salary_period_pence = 260000` when the business pays monthly, `60000` weekly (setting `holiday_pay_period`, default monthly); hourly staff → 0; `gross_pence` for the salaried person stays 0 (budget-only rule).

- [ ] **Step 2: Run and watch tests 11–16 fail** (`scripts/db-local/test.sh budget_pay_test`). Expected: FAIL — `function private.holiday_rate(uuid, date) does not exist`.

- [ ] **Step 3: Write the migration** `20261213000500_payroll_holiday_rate.sql`:
  - `private.holiday_rate`: approved `time_entries` of the person before `p_before` and on or after `p_before - 104 weeks`, priced with `private.cost_rate_on` per entry day, grouped by Monday-starting London week; keep weeks with pay > 0; take the latest 52; `rate_pence = sum(pay) / sum(hours)`, `weeks = count`. Revoke from public, anon, authenticated.
  - `drop function public.payroll_export(uuid, date, date, uuid)` and recreate from its latest definition with the four new columns. `holiday_*` filled only when the person's basis on `p_from` is `irregular`, rolled-up is off on `p_from`, and leave minutes > 0: `holiday_pence = round(leave_minutes / 60.0 * rate)`. `salary_period_pence` from the rate in force on `p_to`: yearly ÷ 12 (monthly) or ÷ 52 (weekly). Re-grant execute to authenticated, revoke from public, anon. Keep the existing access check and the export log line unchanged.

- [ ] **Step 4: Run the suites** — same command as Task 1 Step 4. Expected: all pass, `budget_pay_test` 16/16.

- [ ] **Step 5: Commit**
  ```bash
  git add supabase/tests/budget_pay_test.sql supabase/migrations/20261213000500_payroll_holiday_rate.sql docs/DATABASE_SCHEMA.md CLAUDE.md
  git commit -m "Payroll export: salary for the period and 52-week holiday rate"
  ```

### Task 3: App wiring, wording and the hourly-equivalent hint

**Files:**
- Create: `src/modules/hr/pay-math.ts`, `src/modules/hr/pay-math.test.ts`
- Modify: `src/lib/supabase/database.types.ts` (regenerate), `src/modules/hr/payroll.ts`, the payroll table and its CSV/Excel output (`src/app/app/[orgSlug]/staff/pay/page.tsx`, `src/app/app/[orgSlug]/staff/pay/export/route.ts`), `src/modules/hr/components/hr-panel.tsx`, `src/modules/hr/components/labour-cost.tsx`, `src/messages/en-GB.json`

**Interfaces:**
- Consumes: the new `payroll_export` columns (Task 2).
- Produces: `salaryHourlyPence(yearPence: number, weeklyHours: number | null): number | null` and `salaryForPeriodPence(yearPence: number, period: "weekly" | "monthly"): number` in `pay-math.ts`; `PayrollRow` gains `salaryPeriodPence: number`, `holidayRatePence: number | null`, `holidayWeeks: number`, `holidayPence: number`.

- [ ] **Step 1: Failing Vitest** `pay-math.test.ts`: `salaryHourlyPence(3_120_000, 40) === 1500`; `salaryHourlyPence(3_120_000, 0) === null`; `salaryHourlyPence(3_120_000, null) === null`; `salaryForPeriodPence(3_120_000, "monthly") === 260_000`; `salaryForPeriodPence(3_120_000, "weekly") === 60_000`. Run `pnpm vitest run src/modules/hr/pay-math.test.ts` → FAIL (module missing).
- [ ] **Step 2: Implement `pay-math.ts`** (pure, no rounding in `salaryHourlyPence` beyond `Math.round` to the penny for display). Re-run → PASS.
- [ ] **Step 3: Wire the app.** Regenerate types; map the four columns in `loadPayroll`; payroll table and CSV/Excel get "Salary for the period", "Holiday rate (weeks used)" and "Holiday pay" columns with the existing disclaimer; the pay form under the salary field shows "About £X an hour for budgets, from N contracted hours" (or "Add contracted hours to include this person in budgets"); the labour-cost "uncosted" note reads "N shifts have no pay rate or contracted hours". All strings in `en-GB.json`. Update any existing component tests that assert the old wording.
- [ ] **Step 4: Checks.** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, then `rm -rf .next && pnpm build`. Browser check of `/staff/pay` and the rota timesheets cost panel on the local server with the demo account: 360 px and desktop, light and dark, 0 axe violations, no sideways scroll.
- [ ] **Step 5: Commit**
  ```bash
  git add src
  git commit -m "Show salary hourly equivalent, salary for the period and holiday pay"
  ```

### Task 4: Docs, review and the live-database question

**Files:** `CHANGELOG.md`, `docs/COMPLIANCE_CHECKLIST.md` (item 3.5 / 17.3: holiday rate with [S] GOV.UK "Calculating holiday pay for workers without fixed hours" and [A] not checked by a payroll professional), `docs/ARCHITECTURE.md` (decision row: salary hourly equivalent for budgets only), `docs/ROADMAP.md` + shared checklist (tick "holiday pay for irregular hours" only after live).

- [ ] **Step 1:** Write the docs above.
- [ ] **Step 2:** Code review of the branch range (`code-review`), handle findings with a failing test first for anything real.
- [ ] **Step 3:** Leak check (`git diff --cached | grep -acF -f $S/demo_pw.txt` → 0), commit, push to `claude/mint-redesign` only.
- [ ] **Step 4:** Report to the owner (what changed, files, tests, outstanding) and **ask permission** to apply the two migrations to the live database. After a yes: apply one at a time, run `budget_pay_test`, `catalogue_test`, `table_grants_test` on live, read `get_advisors` (security), then tick the roadmap.
