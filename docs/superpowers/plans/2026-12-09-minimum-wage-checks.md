# Minimum-wage age checks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Block the payroll CSV when an hourly rate on a paid day is below the legal minimum for the person's age that day, and warn when the age or apprenticeship year is unknown.

**Architecture:** A dated table of official rates (`private.minimum_wage_rates`) and an optional `staff_profiles.apprenticeship_start`. `public.payroll_checks` gains three new branches. The Pay page and the export route already render checks and refuse a download on any `block`, so the app only needs messages and the new profile field.

**Tech Stack:** Postgres 17 (local harness 16/17), Supabase, Next.js 16 server actions, Zod, next-intl, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-minimum-wage-checks-design.md` (owner approved 09/12/2026).

## Global Constraints

- Owner decision: below the minimum is a **block** (stops the CSV export, like `no_rate`).
- Never block on a guess: no date of birth → warn `min_wage_no_dob`; apprentice 19+ with no start date → warn `apprentice_year`.
- Rates come only from the table, never from app code. April 2026 rows [V] GOV.UK:
  - `adult` (21+): 1271
  - `age_18_20`: 1085
  - `under_18`: 800
  - `apprentice`: 800
- April 2025 rows are copied from the GOV.UK rates page (previous years) during Task 1, with the URL in a comment.
- Bands are by age on the day: 21+ adult; 18–20; 16–17 under_18; under 16 never checked. The apprentice rate applies when employment type is `apprentice` and (age < 19, or the day falls within the first 12 months after `apprenticeship_start`).
- Hourly rates only (`pay_type = 'hourly'`); salaried staff are ignored.
- The days checked are the same as `no_rate`: approved time entries (London date) plus `private.paid_leave_days`, with the same location filter.
- `payroll_checks` keeps its signature, return columns, SECURITY DEFINER, `search_path ''`, the `hr_can(p_org, 'pay.manage')` gate, grants and existing branches word for word.
- Return values for the new branches:
  - `below_minimum` (block): `work_date` = first day below; `detail` = the minimum in pence on that day.
  - `min_wage_no_dob` (warn): `work_date` = first such day; `detail` = the adult minimum in pence.
  - `apprentice_year` (warn): `work_date` = first such day; `detail` = the age-band minimum in pence.
  - One line per person per key.
- Messages in en-GB, British English, £ with two decimals. Under the checks, the line: "This check uses the official minimum wage rates. It is not legal advice; your payroll provider remains responsible for paying correctly."
- Ruling: the spec says the block names "how many days"; `payroll_checks` has a single `detail` column, which carries the minimum. The message names the first day and the minimum, not a count.
- Migrations: new file only; nothing on live until the owner says yes.

## Review Focus

1. **A birthday inside the period** (turns 21 mid-month): days before use the 18–20 rate, days after the adult rate. Pinned by M4.
2. **1 April inside the period:** days from 1 April use the new rates. Pinned by M5.
3. **A pay rate exactly equal to the minimum** must not block. Pinned by M2.
4. **A paid leave day** at a low rate blocks like a worked day. Pinned by M6.
5. **The property filter:** a person checked at another property is not reported when a location is chosen. Pinned by M10.

---

### Task 1: Rates table, apprenticeship start and the checks (SQL, test first)

**Files:**
- Create: `supabase/tests/minimum_wage_test.sql`
- Create: `supabase/migrations/20261211000200_minimum_wage_checks.sql`

**Interfaces:**
- Produces:
  - `private.minimum_wage_rates(band text check in ('adult','age_18_20','under_18','apprentice'), effective_from date, rate_pence int > 0, primary key (band, effective_from))`: RLS on, revoke all from public, anon and authenticated.
  - `private.minimum_wage_on(p_dob date, p_apprentice boolean, p_app_start date, p_day date) returns table (min_pence int, adult_pence int, band_pence int, certain boolean)`: SQL, stable, SECURITY DEFINER, `search_path ''`, execute revoked from all.
    - `min_pence` is the minimum that applies.
    - `band_pence` is the age-band minimum ignoring apprenticeship.
    - `certain` is false when the date of birth is null, or when the person is an apprentice aged 19+ with no start date.
    - It returns no row for under-16s.
  - `public.staff_profiles.apprenticeship_start date`, with insert and update grants alongside the existing column grants.
  - `payroll_checks` keys `below_minimum`, `min_wage_no_dob`, `apprentice_year`.

- [ ] **Step 1: Write `minimum_wage_test.sql`.** It is a self-rolling-back `do` block in the style of `hr_pay_test.sql`. Its fixture:
  - an org with time_attendance and HR on, and an owner with an aal2 claim;
  - people with hourly rates and approved time entries in March–April 2026, all dates written out.

  Raises `MINIMUM WAGE TESTS PASSED (12/12)`. Checks:
  - M1: rates table and helper are private (no grants to anon or authenticated; RLS on).
  - M2: a 22-year-old on 1271 from 01/04/2026 gives no `below_minimum` line.
  - M3: a 22-year-old on 1270 gives `block`, `below_minimum`, the first day, detail 1271.
  - M4: a person turning 21 on 10/04/2026, on 1100 for 06–15/04: first below day 10/04, detail 1271.
  - M5: a 25-year-old on 1250 for 30/03–02/04/2026 (adult 1221 before 1 April per the 2025 row): first below day 01/04, detail 1271.
  - M6: a paid leave day at a rate below the minimum blocks.
  - M7: apprentice aged 17 on 800: no line. Apprentice aged 20 with a start date 3 months earlier, on 800: no line.
  - M8: apprentice aged 20 with a start date 14 months earlier, on 800: block, detail 1085.
  - M9: apprentice aged 20 with no start date, on 800: `warn` `apprentice_year`, detail 1085, and no block.
  - M10: no date of birth, on 900: warn `min_wage_no_dob`, detail 1271. A 15-year-old on 500: no line. Salaried staff: no line. With `p_location` set to another property: no line for that person.
  - M11: another business's people never appear; a caller without `pay.manage` gets 42501.
  - M12: `staff_profiles.apprenticeship_start` is selectable and updatable by authenticated, and anon has nothing.

- [ ] **Step 2: Run it before the migration.**
  Run: `scripts/db-local/test.sh minimum_wage_test`
  Expected: FAIL at M1 (relation does not exist).

- [ ] **Step 3: Check the April 2025 rates on the GOV.UK rates page.** Fetch https://www.gov.uk/national-minimum-wage-rates and note the April 2025 figures with the URL in the migration header. If they differ from the 1221 that M5 assumes, change M5 to the published figure.

- [ ] **Step 4: Write the migration.**
  - The header explains the rules and sources.
  - Create the table and insert the 2025 and 2026 rows.
  - Add the column (`check (apprenticeship_start is null or apprenticeship_start >= date '1990-01-01')`) and its grants.
  - Write `private.minimum_wage_on`. The age on a day is `extract(year from age(p_day, p_dob))`. Rates come from the newest row per band with `effective_from <= p_day`.
  - Rebuild `public.payroll_checks` from 20261203000605 word for word (grep first that no later migration redefines it), adding one CTE: `mw`, the day list of `no_rate` joined to `private.rate_on` (hourly only), `staff_personal.date_of_birth`, and `staff_profiles` (employment_type, apprenticeship_start), lateral `minimum_wage_on`. From it add three `union all` branches, each grouped per person with `min(day)` and the detail of that first day (`(array_agg(x order by day))[1]`):
    - `below_minimum` when certain and rate < min;
    - `min_wage_no_dob` when the date of birth is null and rate < adult;
    - `apprentice_year` when not certain, the date of birth is known, and rate < band.

- [ ] **Step 5: Apply locally and run the suite.**
  Run: `source /tmp/taventra-db-36101/env && psql -U supabase_admin -v ON_ERROR_STOP=1 -f supabase/migrations/20261211000200_minimum_wage_checks.sql && scripts/db-local/test.sh minimum_wage_test payroll_checks_test hr_pay_test catalogue_test table_grants_test`
  Expected: all PASS, with `MINIMUM WAGE TESTS PASSED (12/12)` and `payroll_checks_test` 7/7.

- [ ] **Step 6: Commit** the test and the migration.

### Task 2: App: messages, apprenticeship start field, types

**Files:**
- Modify: `src/messages/en-GB.json`: `staffPay.checks` (or whatever namespace holds `checks.no_rate`) gets the new keys plus `notLegalAdvice`; staff details get `details.apprenticeshipStart`.
- Modify: `src/app/app/[orgSlug]/staff/pay/page.tsx`: `checkText` passes `minimum` (detail ÷ 100, formatted as £0.00); show `notLegalAdvice` under the checks list when any check is shown.
- Modify: `src/modules/staff/actions.ts`: `profileSchema.apprenticeshipStart: optionalDate`, saved as `apprenticeship_start` (null when the type is not `apprentice`).
- Modify: `src/app/app/[orgSlug]/staff/[membershipId]/page.tsx`: a date field shown when the current type is apprentice, and a read-only row.
- Modify: `src/lib/supabase/database.types.ts`: add `apprenticeship_start: string | null` to the staff_profiles Row/Insert/Update.
- Test: `src/modules/hr/min-wage-message.test.ts` (or next to the existing pay page test, if there is one).

**Interfaces:**
- Consumes: the keys and detail meanings from Task 1.
- Produces:
  - `formatPence(p: number): string` in `src/modules/hr/payroll.ts`, returning "£12.71". Reuse an existing money formatter if one exists.
  - Messages:
    - `below_minimum`: "paid below the minimum wage for their age ({minimum} an hour) from {date}"
    - `min_wage_no_dob`: "add a date of birth to check the minimum wage (rate below {minimum} an hour from {date})"
    - `apprentice_year`: "check the apprenticeship year: below {minimum} an hour from {date} unless in the first year"

- [ ] **Step 1: Write the Vitest.**
  - `formatPence(1271) === "£12.71"` and `formatPence(800) === "£8.00"`.
  - The three messages render with ICU values. Load en-GB.json and format it with the project's existing next-intl test helper.
- [ ] **Step 2: Run it.** Run: `pnpm vitest run src/modules/hr`. Expected: FAIL.
- [ ] **Step 3: Implement the files above.**
- [ ] **Step 4: Run** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass.
- [ ] **Step 5: Browser check on the local server against the local database** (or live read-only after Task 3):
  - the Pay page shows the block and the not-legal-advice line;
  - the apprentice field appears only for apprentices;
  - 390 and 1440 px, light and dark, 0 axe violations.
- [ ] **Step 6: Commit.**

### Task 3: Full harness, docs, review, ask before live

- [ ] **Step 1:** Run `scripts/db-local/up.sh --migrate && scripts/db-local/test.sh`. Expected: 74 passed, 0 failed.
- [ ] **Step 2: Update the docs.**
  - CHANGELOG entry.
  - DATABASE_SCHEMA migration row.
  - CLAUDE.md suite list: `minimum_wage_test.sql` (12/12).
  - COMPLIANCE_CHECKLIST:
    - 5.9: age-band rules built.
    - 3.9: note that the checks read records, not keep them.
    - A new line: rates updated by migration each April (owner reminder).
  - LAUNCH_REMINDERS: "add April 2027 rates once final".
  - ROADMAP and checklist item ticked only after live.
- [ ] **Step 3: Self-review** of the migration and app diff against the Review Focus list. Run `rm -rf .next && pnpm build`.
- [ ] **Step 4:** Leak check, commit, push to both branches.
- [ ] **Step 5: Ask the owner** before applying to live. Once approved:
  - apply;
  - run `minimum_wage_test.sql`, `catalogue_test.sql` and `table_grants_test.sql` on live;
  - read the advisors;
  - tick the roadmap and the checklist;
  - push.
