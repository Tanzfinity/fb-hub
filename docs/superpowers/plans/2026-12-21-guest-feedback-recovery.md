# Guest complaint and recovery log Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record how each guest complaint was put right (cause, area, recovery, cost, outcome), show weekly patterns, and add recovery cost to the Performance summary.

**Architecture:** Complaints stay Issues (`incident_reports`, kind `guest`; food complaints). New kind `guest_request`. A managers-only one-to-one table `guest_recoveries` written by a definer function; a summary function for patterns; `performance_summary` gains `recovery_pence`. UI in the incidents module and Issues routes.

**Tech Stack:** Supabase Postgres (RLS, definer functions), Next.js 16 App Router, next-intl, Vitest, Playwright (browser check).

**Spec:** `docs/superpowers/specs/2026-12-21-guest-feedback-recovery-design.md` (owner approved 21/12/2026). Execution: native, no subagents (owner rule).

## Global Constraints
- No guest names or contact details anywhere; hint text tells staff not to type them.
- Module `incidents`; no new module and no new permission keys. Recovery read/write needs `incidents.manage` plus the issue's site and department access.
- Money as integer pence; `cost_pence` 0 to 500000. British English, en-GB messages only.
- RLS with set-based helpers (`private.rls_*` / `private.rls_rewrite()`), never a per-row helper on row columns. Definer functions `set search_path = ''`. Anon gets nothing.
- Never edit an applied migration; new timestamped files `20261221120000_…` onwards, one concern each.
- Live migration only with owner approval at the time; on live run only catalogue, table_grants and the touched suites.

## Review Focus
1. A staff reporter who can see their own guest issue must not see its recovery or cost (select on `guest_recoveries` returns nothing) — test G4.
2. Re-saving a recovery updates the one row rather than adding a second — test G6.
3. Changing an issue's kind away from `guest` after a recovery exists keeps the recovery but does not break resolving — test G8.
4. A week with no complaints shows honest zeros and no "repeat" flag; previous week zero and this week 3 flags — Vitest `patterns.test.ts`.
5. Performance summary figure states: recovery cost hidden without `incidents.manage`, "off" without the module — Vitest in `figures.test.ts`.

---

### Task 1: Database — kind, recoveries table, save function, resolve rule, summary, performance_summary

**Files:**
- Create: `supabase/tests/guest_feedback_test.sql`
- Create: `supabase/migrations/20261221120000_guest_feedback_kind.sql`
- Create: `supabase/migrations/20261221120100_guest_recoveries.sql`
- Create: `supabase/migrations/20261221120200_guest_feedback_summary.sql`
- Create: `supabase/migrations/20261221120300_performance_summary_recovery.sql`
- Modify: `supabase/tests/performance_summary_test.sql` (add P14: `recovery_pence`)
- Modify: `src/lib/supabase/database.types.ts` (regenerate or hand-add the new function/table types)

**Interfaces — produces:**
- `incident_reports.kind` allows `'guest_request'` (replace the kind check constraint).
- `public.guest_recoveries(incident_id uuid pk → incident_reports on delete cascade, organisation_id uuid, location_id uuid, department_id uuid null, area text, cause text, recovery text[] (non-empty, each in the list), cost_pence int, outcome text, handled_by uuid, recorded_at timestamptz, updated_at timestamptz)`; area ∈ `restaurant, bar, rooms, spa, events, other`; cause ∈ `food_quality, wait_time, staff, cleanliness, noise, booking, price, other`; recovery ∈ `apology, replacement, discount, free_item, refund, room_move, other`; outcome ∈ `happy, not_happy, unknown`. Select grant only; RLS select via `incidents.manage` + site/department access (set-based).
- `public.guest_recovery_save(p_incident uuid, p_area text, p_cause text, p_recovery text[], p_cost_pence int, p_outcome text) returns void` — definer; 42501 without module/permission/access; 22023 when the issue is not kind `guest`/`guest_request` or a food complaint; upserts by incident; copies org/location/department from the issue; `handled_by = auth.uid()`.
- Resolve rule: before-update trigger on `incident_reports` raises 23514 `guest_recovery_required` when status becomes `resolved`, kind = `guest`, and no recovery row exists.
- `public.guest_feedback_summary(p_org uuid, p_from date, p_to date) returns jsonb` — `{current:{complaints, requests, cost_pence, happy, not_happy, unknown, by_cause:{…}, by_area:{…}, by_weekday:[7 ints Mon..Sun]}, previous:{same}}` for the accessible sites; previous = same length immediately before; complaints = kind `guest` + food complaints, dated by `reported_at` in Europe/London; 42501 without module + `incidents.manage`; 22023 for > 366 days or backwards.
- `performance_summary` recreated with an added `recovery_pence bigint` column (null unless module `incidents` and `incidents.manage`); every existing column and rule unchanged.

- [ ] **Step 1: Write `guest_feedback_test.sql`** (style of `performance_summary_test.sql`, raises `GUEST FEEDBACK TESTS PASSED (10/10)`):
  G1 functions/table exist, anon has nothing, no insert/update/delete grants on `guest_recoveries`;
  G2 `guest_request` kind can be reported;
  G3 manager saves a recovery; row has the issue's org/location, `handled_by` = manager;
  G4 the staff reporter selects 0 rows from `guest_recoveries` and `guest_recovery_save` raises 42501;
  G5 other organisation's manager sees 0 rows and gets 42501;
  G6 a second save updates (count stays 1, cost changes);
  G7 resolving a `guest` issue without a recovery raises 23514; with one it succeeds; a `guest_request` resolves without one;
  G8 saving on a `maintenance` issue raises 22023; an issue changed to `other` after its recovery still resolves;
  G9 `guest_feedback_summary` over fixed dates (Mon 01/06/2026–Sun 07/06/2026 vs the week before) returns the expected counts, cost, outcome split, by_cause, by_weekday;
  G10 summary raises 42501 for staff and 22023 for 367 days.
  Add P14 to `performance_summary_test.sql`: manager sees `recovery_pence` = saved cost; a member without `incidents.manage` sees null; bump to 14/14.
- [ ] **Step 2: Run on the local harness, expect failure**
  Run: `scripts/db-local/up.sh --migrate && scripts/db-local/test.sh guest_feedback_test performance_summary_test`
  Expected: G1 fails (function/table missing); P14 fails.
- [ ] **Step 3: Write the four migrations** to the interfaces above (drop/recreate `performance_summary` with grants re-applied: execute to authenticated only).
- [ ] **Step 4: Run again**
  Run: `scripts/db-local/test.sh guest_feedback_test performance_summary_test catalogue_test table_grants_test rls_stage_c_test food_safety_test action_centre_test`
  Expected: each `… TESTS PASSED (n/n)`; guest 10/10, performance 14/14.
- [ ] **Step 5: Types** — add the table, both functions and `recovery_pence` to `database.types.ts`; `pnpm typecheck` passes.
- [ ] **Step 6: Commit** — "Guest feedback: recovery table, save and summary functions, suite"

### Task 2: Patterns maths and constants (pure, Vitest)

**Files:**
- Modify: `src/modules/incidents/constants.ts` (add `guest_request` to `INCIDENT_KINDS`; add `GUEST_AREAS`, `GUEST_CAUSES`, `GUEST_RECOVERIES`, `GUEST_OUTCOMES`, `MAX_RECOVERY_PENCE = 500000`)
- Create: `src/modules/incidents/guest/patterns.ts`, `patterns.test.ts`
- Create: `src/modules/incidents/guest/schema.ts`, `schema.test.ts` (Zod for the save form)

**Interfaces — produces:**
- `type GuestSummary` matching the jsonb above; `parseGuestSummary(json: unknown): GuestSummary` (missing keys → zeros).
- `repeatCauses(s: GuestSummary): { cause: GuestCause; now: number; before: number }[]` — causes with `now >= 3 && now > before`, sorted by `now` desc.
- `happyShare(p: {happy:number; not_happy:number}): number | null` — whole percent of happy among known outcomes; null when none known.
- `recoverySchema` (Zod): issue id uuid, area/cause/outcome enums, recovery non-empty array of enum, cost in pounds string → pence integer 0..500000.

- [ ] **Step 1: Tests** — `repeatCauses` flags 3 vs 0, not 3 vs 3, not 2 vs 0, orders by count; `happyShare` 3/4 → 75, 0/0 → null; `parseGuestSummary({})` gives zeros and a 7-day weekday array; `recoverySchema` accepts "12.50" → 1250, rejects "-1", "5000.01", empty recovery.
- [ ] **Step 2:** `pnpm vitest run src/modules/incidents/guest` — Expected: FAIL (modules missing).
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** same command — Expected: PASS. Then `pnpm test` all green (fix any test that pins `INCIDENT_KINDS`).
- [ ] **Step 5: Commit** — "Guest feedback: patterns maths and form schema"

### Task 3: Issue form kinds, recovery panel and save action

**Files:**
- Modify: `src/modules/incidents/components/issue-form.tsx` (kinds "Guest complaint" / "Guest request"; hint "Room or table number only — no names or phone numbers" for both)
- Modify: `src/modules/incidents/actions.ts` (add `saveGuestRecovery` via `runAction()`: module `incidents`, permission `incidents.manage`, `recoverySchema`, rpc `guest_recovery_save`, revalidate the issue and guest feedback pages; map 23514/22023 to messages)
- Modify: `src/modules/incidents/actions.ts` `updateIssue`: map 23514 `guest_recovery_required` to `issues.guest.needsRecovery`
- Create: `src/modules/incidents/components/recovery-panel.tsx` ("Putting it right": area, cause, recovery checkboxes, cost £, outcome; shows saved values)
- Modify: `src/app/app/[orgSlug]/issues/[issueId]/page.tsx` (managers only: load the recovery row in parallel with the issue; show the panel for `guest`, `guest_request` and food complaints)
- Modify: `src/messages/en-GB.json` (`issues.kinds.guest` → "Guest complaint", `issues.kinds.guest_request`, `issues.guest.*`)
- Test: `src/modules/incidents/actions.test.ts` or the existing action test pattern — saveGuestRecovery rejects without `incidents.manage` and maps 23514.

- [ ] **Step 1:** Write the action tests; run `pnpm vitest run src/modules/incidents` — Expected: FAIL.
- [ ] **Step 2:** Implement action, panel, form and page changes.
- [ ] **Step 3:** Same command — Expected: PASS; `pnpm typecheck && pnpm lint` clean.
- [ ] **Step 4: Commit** — "Guest feedback: complaint/request kinds and Putting it right panel"

### Task 4: Guest feedback page (list + Patterns)

**Files:**
- Create: `src/app/app/[orgSlug]/issues/guest/page.tsx` (`getWorkspace()`, module `incidents`, `incidents.manage` else not found; `?tab=list|patterns`, `?week=YYYY-MM-DD` Monday; list = guest issues and food complaints in the week, newest first, with cause, recovery, cost, outcome; Patterns = complaints, requests, recovery cost with change vs last week (`change()` from performance/compare.ts), happy share, cause/area/weekday bars as simple lists, repeat-cause callouts)
- Create: `src/modules/incidents/guest/load.ts` (server-only; issues + recoveries + `guest_feedback_summary` in parallel; `fetchAll` for the issue list)
- Modify: `src/app/app/[orgSlug]/issues/page.tsx` (a "Guest feedback" link for managers)
- Modify: nav/search entry if Issues sub-pages are listed there (follow existing pattern for `issues`)
- Modify: `src/messages/en-GB.json` (`issues.guest.page.*`)
- Test: `src/app/app/[orgSlug]/issues/guest/page.test.tsx` only if the existing Issues pages have page tests; otherwise covered by Task 6 browser check.

- [ ] **Step 1:** Implement; `pnpm typecheck && pnpm lint && pnpm test` — Expected: all pass.
- [ ] **Step 2: Commit** — "Guest feedback: list and weekly patterns page"

### Task 5: Performance summary recovery cost

**Files:**
- Modify: `src/modules/reporting/performance/figures.ts` (`SiteFigures.recoveryCost`, `toSiteFigures`, `summariseBusiness`, `MEASURES` gains `{key:"recoveryCost", unit:"pence"}` after complaints, `figureStates.recoveryCost`: module off → "off", no `incidents.manage` → "hidden", else "shown"; not added to the Overview card keys)
- Modify: `src/modules/reporting/performance/figures.test.ts`
- Modify: `src/messages/en-GB.json` (`performance.measures.recoveryCost` "Recovery cost" and its note)

- [ ] **Step 1:** Tests: `toSiteFigures` maps `recovery_pence`; states hidden/off/shown as above; `cardMeasures` unchanged. Run `pnpm vitest run src/modules/reporting/performance` — Expected: FAIL.
- [ ] **Step 2:** Implement. Same command — Expected: PASS.
- [ ] **Step 3: Commit** — "Performance summary: recovery cost"

### Task 6: Verify, docs, push

**Files:**
- Modify: `CLAUDE.md` (suite list: `guest_feedback_test.sql (10/10)`, `performance_summary_test.sql (14/14)`), `CHANGELOG.md`, `docs/DATABASE_SCHEMA.md` (migration rows, not yet live), `docs/ARCHITECTURE.md` (decision: recovery in a managers-only table beside Issues), `docs/COMPLIANCE_CHECKLIST.md` (note: guest log designed to hold no guest personal data), `src/help/guides.ts` + help messages (one step on logging and putting right a guest complaint).

- [ ] **Step 1:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` and `rm -rf .next && pnpm build` — Expected: pass (2 known lint warnings).
- [ ] **Step 2:** Full local harness: `scripts/db-local/test.sh` — Expected: every suite passes.
- [ ] **Step 3:** Browser check (local server against live DB is not possible before the live migration): run against the local harness only if the app can point at it; otherwise defer the browser check to after the live migration and say so.
- [ ] **Step 4:** Self-review of the whole branch against the spec and Review Focus; fix Critical/Important with a failing test first.
- [ ] **Step 5:** Commit; push `claude/mint-redesign` only (the feature branch would deploy code needing the new columns); ask the owner to approve the live migration, then apply, run live suites (catalogue, table_grants, guest_feedback, performance_summary), advisors, push the feature branch, browser check at 360/1440 light/dark with 0 axe, tick the roadmap item in both places.
