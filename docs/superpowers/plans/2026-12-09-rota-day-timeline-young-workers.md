# Rota day timeline, split shifts, young-worker checks and quick break editing — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A person-per-row day timeline (desktop) and day agenda (phone) with click-to-add second shifts, split-shift-aware rest checks, eight young-worker rota checks fed by a privacy-safe age-band function, and −/+/"No break taken" editing on timesheets.

**Architecture:** Pure logic in `src/modules/rota/*.ts` and `src/modules/time/break-edit.ts` (Vitest), one SQL migration adding `public.rota_young_workers()` and widening the two rule-key checks, server components for the timeline and agenda, and a small client component that sends a one-shift draft through the existing `ReviewDialog` so every check, block and override applies.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Tailwind 4 tokens, next-intl (en-GB), Supabase Postgres 17, Vitest, local SQL harness.

**Spec:** `docs/superpowers/specs/2026-12-09-rota-day-timeline-young-workers-design.md`

## Global Constraints

- British English; every new string in `src/messages/en-GB.json`; dates DD/MM/YYYY, 24-hour time, Europe/London.
- Young-worker values: 8 h a day (sum of shifts on a date, breaks excluded); 40 h a week, no averaging, opt-out ignored; 12 h between working days; 48 h weekly rest, "below the reduced minimum" under 36 h; 30 min break when a shift is over 4.5 h; never 00:00–04:00; 22:00–00:00 and 04:00–06:00 only with a reason naming the supervisor; any shift for an under-16 needs a reason.
- Default levels: `young_night_core` block; the other seven override.
- Owner 09/12/2026: a short rest between working days is flagged but never stops the rota. `rest_between` default changes from `override` to `warn` (shown on the shift and in the review, saves without a reason). A business can still raise it in Rota → Planning → Checks; a level it already saved is kept.
- A split shift is two or more shifts for one person starting on the same London date; no new table.
- The rota never receives a date of birth; `rota_young_workers` returns only `u16`/`u18` bands and needs `rota.manage`.
- Every rota rule goes through `RULES` / `DEFAULT_RULES` / `checkRota()`; every rota write from the new UI goes through `reviewRotaChanges` (via `ReviewDialog`).
- 44 px touch targets, WCAG 2.2 AA, design tokens only (warnings use `--warning`, never yellow); check 360 px and desktop, light and dark, 0 axe violations.
- Migration to live only with the owner's permission; run the SQL suite on the local harness, never live.
- Messages say "check"; never claim legal compliance.

## Review Focus

1. Overnight shift (22:00–02:00) followed by a next-day shift: rest must be measured from 02:00, and the overnight shift counts for the date it starts. → Task 2 test `overnight shift then next day`.
2. A young worker who turns 18 mid-week: shifts before the birthday are checked as under-18, shifts after are not; weekly young rules apply because at least one shift in the week is under-18. → Task 4 test `birthday mid-week`.
3. A person with no date of birth: no band, no young checks, no error. → Task 3 SQL test Y6 and Task 4 test `no band`.
4. Removing a break on a timesheet without a note must be refused on the server even if the browser skips the check. → Task 9 test `reducing without a note is refused`.
5. Click-to-add on the timeline for a department manager: the new shift must default to one of their departments (the server already refuses others). → Task 7 step 3 (department default) and browser check in Task 10.

---

### Task 1: Check the young-worker values against the law

**Files:**
- Modify: `docs/COMPLIANCE_CHECKLIST.md`

- [ ] **Step 1:** With WebSearch (no agents), confirm each Global Constraints value against the Working Time Regulations 1998 on legislation.gov.uk (regs 5A, 6A, 10(2), 11(3), 12(4), 27A) and GOV.UK "Employing young workers". Note the URL for each.
- [ ] **Step 2:** If any value differs from the approved design, stop and ask the owner before Task 4. Otherwise add a "Young workers on the rota" section to `COMPLIANCE_CHECKLIST.md` with one item per rule, tagged [V] with the URL, unticked until Task 10.
- [ ] **Step 3: Commit** `docs: young-worker rota rules checked against the Working Time Regulations`.

### Task 2: Split shifts do not break the rest check

**Files:**
- Modify: `src/modules/rota/working-time.ts:90-103`
- Test: `src/modules/rota/working-time.test.ts`

**Interfaces:**
- Produces: `workingDate(iso: string): string` (London date of a shift's start), exported from `working-time.ts`; `rest_between` is reported only between shifts with different `workingDate`.

- [ ] **Step 1: Write the failing tests** in `working-time.test.ts`:
  - `split shift gap is not a rest breach`: shifts 11:00–15:00 and 18:00–22:00 on 15/12/2026 for one person → no `rest_between`.
  - `split shift then early start next day is a breach`: add 07:00–15:00 on 16/12/2026 → one `rest_between` on the 16/12 shift with `value` 9.
  - `overnight shift then next day`: 22:00 15/12 – 02:00 16/12, then 10:00–18:00 16/12 → `rest_between` value 8 on the second shift.
- [ ] **Step 2:** `pnpm vitest run src/modules/rota/working-time.test.ts` → the first test FAILS (a 3 h breach is reported).
- [ ] **Step 3:** In the daily-rest loop, compare `shifts[i]` with the latest-ending earlier shift whose `workingDate` differs, and skip pairs on the same `workingDate`.
- [ ] **Step 4:** Same command → PASS, and the rest of `working-time.test.ts` and `checks.test.ts` still pass.
- [ ] **Step 5: Commit** `fix(rota): split shifts on one day are not a rest-between breach`.

### Task 3: Age bands for the rota (SQL)

**Files:**
- Create: `supabase/tests/rota_young_workers_test.sql`
- Create: `supabase/migrations/20261211000300_rota_young_workers.sql`
- Modify: `src/lib/supabase/database.types.ts` (Functions: `rota_young_workers`)
- Modify: `CLAUDE.md` (suite list), `docs/DATABASE_SCHEMA.md` (migration log)

**Interfaces:**
- Produces: `public.rota_young_workers(p_org uuid, p_from date, p_to date) returns table (membership_id uuid, band text, from_date date, to_date date)`; `band in ('u16','u18')`; rows are the parts of `[p_from, p_to]` where the person is under 16 / 16–17; `security definer`, `set search_path = ''`, `stable`; raises `42501` unless `private.has_permission(p_org, 'rota.manage')`; raises `22023` if `p_to < p_from` or the range is over 62 days; granted to `authenticated` only.
- Produces: `private.valid_rota_rules` and the `rota_overrides.rule` check accept the eight new keys: `young_daily_hours, young_weekly_hours, young_rest_between, young_weekly_rest, young_break, young_night_core, young_night_edge, under_16`.

- [ ] **Step 1: Write the suite** (style of `minimum_wage_test.sql`; success message `ROTA YOUNG WORKERS TESTS PASSED (8/8)`):
  - Y1 function exists, `security definer`, `search_path=''`; anon has no execute.
  - Y2 manager of org A gets a 17-year-old as one `u18` row covering the range.
  - Y3 a person turning 16 inside the range gets a `u16` row up to the day before and a `u18` row from the birthday.
  - Y4 a person turning 18 inside the range gets `u18` up to the day before and nothing after.
  - Y5 adults (25) get no row.
  - Y6 a person with no date of birth gets no row.
  - Y7 manager of org B calling for org A → `42501`; a staff member without `rota.manage` → `42501`; a range over 62 days → `22023`.
  - Y8 the result has no `date_of_birth` column (check `pg_get_function_result`), `valid_rota_rules('{"young_night_core":"block"}')` is true, and inserting a `rota_overrides` row with rule `under_16` is allowed.
- [ ] **Step 2:** `scripts/db-local/up.sh --migrate && scripts/db-local/test.sh rota_young_workers_test` → FAILS at Y1.
- [ ] **Step 3: Write the migration:** the function (dates of birth from `private.staff_private`, active memberships of `p_org` only, band ranges cut with `greatest`/`least`); `create or replace function private.valid_rota_rules` with the 20 keys; drop and re-add the `rota_overrides` rule check with the 20 keys (look up its generated name with `\d public.rota_overrides` in the harness); `revoke all … from public, anon; grant execute … to authenticated`.
- [ ] **Step 4:** Re-run the suite → `ROTA YOUNG WORKERS TESTS PASSED (8/8)`; then `scripts/db-local/test.sh catalogue_test table_grants_test rota_versions_test minimum_wage_test` → all pass.
- [ ] **Step 5:** Add the function to `database.types.ts` by hand (same shape as the other `Functions` entries), add the suite to CLAUDE.md and the migration to the DATABASE_SCHEMA log (marked "not yet applied to live"). `pnpm typecheck` passes.
- [ ] **Step 6: Commit** `feat(rota): age bands for young-worker checks without dates of birth`.

### Task 4: Young-worker checks (pure logic)

**Files:**
- Create: `src/modules/rota/young-workers.ts`
- Test: `src/modules/rota/young-workers.test.ts`

**Interfaces:**
- Consumes: `WtShift`, `workedHours`, `londonParts`, `workingDate` from `working-time.ts` (Task 2).
- Produces:
  ```ts
  export type YoungBand = { membershipId: string; band: "u16" | "u18"; fromDate: string; toDate: string };
  export const YOUNG_RULES = ["young_daily_hours","young_weekly_hours","young_rest_between","young_weekly_rest","young_break","young_night_core","young_night_edge","under_16"] as const;
  export type YoungRule = (typeof YOUNG_RULES)[number];
  export const YOUNG = { DAILY_HOURS: 8, WEEKLY_HOURS: 40, REST_BETWEEN_HOURS: 12, WEEKLY_REST_HOURS: 48, WEEKLY_REST_MIN_HOURS: 36, BREAK_AFTER_HOURS: 4.5, MIN_BREAK_MINUTES: 30 } as const;
  export function bandOn(bands: YoungBand[], membershipId: string, date: string): "u16" | "u18" | null;
  export type YwWarning = { kind: YoungRule; membershipId: string; shiftId?: string; date?: string; value?: number; detail?: "reduced" };
  export function youngWorkerWarnings(input: { weekStartIso: string; weekEndIso: string; shifts: WtShift[]; bands: YoungBand[] }): YwWarning[];
  ```
  A shift is young when `bandOn(…, workingDate(startsAt))` is not null. Daily and per-shift rules use that shift's band; weekly rules apply to a person with at least one young shift in the week and count all their shifts in the week. `young_daily_hours` is reported on the shift that takes the date over 8 h, `value` = the day's hours. `young_weekly_rest` carries `detail: "reduced"` when under 36 h.

- [ ] **Step 1: Write the failing tests** (one `it` each; 17-year-old unless stated): `9 h on one date`, `split 4 h + 4.5 h on one date` (one `young_daily_hours`, value 8.5), `41 h in the week`, `11 h between days` (`young_rest_between` value 11), `split-shift gap is not young rest`, `weekly rest 40 h` (no `reduced`), `weekly rest 30 h` (`reduced`), `5 h shift with 20 min break`, `shift 23:00–01:00` (core and edge), `shift 05:00–09:00` (edge only), `under 16 any shift` (`under_16`), `no band` (nothing), `birthday mid-week` (18 on Wednesday: Monday 9 h shift flagged, Thursday 9 h shift not).
- [ ] **Step 2:** `pnpm vitest run src/modules/rota/young-workers.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement `young-workers.ts`.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5: Commit** `feat(rota): young-worker working-time checks`.

### Task 5: Young-worker rules on the rota

**Files:**
- Modify: `src/modules/rota/checks.ts` (`RULES`, `DEFAULT_RULES`, `checkRota` input `youngBands: YoungBand[]`)
- Modify: `src/modules/rota/board-actions.ts` (load bands with the other queries)
- Modify: `src/modules/rota/data.ts:250-270` (page warnings include young warnings for managers)
- Modify: `src/modules/rota/components/review-dialog.tsx` (`WT_KEYS` and message lookup)
- Modify: `src/messages/en-GB.json` (`rota.warnings.*`, `rota.board.explain.*`, `rota.history.rules.*` for the eight keys, plus any other place `grep -rn rest_between src` shows a per-rule message map)
- Test: `src/modules/rota/checks.test.ts`

**Interfaces:**
- Consumes: Task 3 RPC and Task 4 exports.
- Produces: `RULES` gains the eight `YOUNG_RULES`; `DEFAULT_RULES` sets `young_night_core: "block"`, the other seven `"override"`, and `rest_between: "warn"` (owner 09/12/2026); `checkRota({ …, youngBands })`.

- [ ] **Step 1: Write the failing tests** in `checks.test.ts`: `young worker 9 h gets young_daily_hours at override`; `young worker short rest gets young_rest_between and not rest_between`; `young worker gets young_break, not break`; `00:30 start is blocked by default`; `adult unaffected` (same shifts with no band give only adult rules); `readRules keeps a saved young rule level`; `adult short rest is a warning by default and the gate lets it save` (`gate(issues, {}, false).ok` is true); `a saved override level for rest_between is kept`.
- [ ] **Step 2:** `pnpm vitest run src/modules/rota/checks.test.ts` → FAIL.
- [ ] **Step 3:** In `checkRota`, run `youngWorkerWarnings` on the same touched people's shifts as `workingTimeWarnings`, add each through `add()` (only touched shifts, as today), and drop adult `rest_between`, `break`, `weekly_rest`, `over_48_week`, `average_48` warnings for a person on dates (or, for weekly ones, weeks) where they are young. In `board-actions.ts`, call `supabase.rpc("rota_young_workers", { p_org, p_from: d.week, p_to: addDays(d.week, 6) })` in the existing `Promise.all`; on error treat as no bands (log nothing personal) so a missing migration never blocks saving. Same load in `data.ts` for managers, mapping young warnings into the page's warning list.
- [ ] **Step 4:** Messages, all en-GB, short and saying "check":
  - warnings: `young_daily_hours` "{value} h on this day: over 8 h for an under-18"; `young_weekly_hours` "{value} h this week: over 40 h for an under-18 (no averaging or opt-out)"; `young_rest_between` "Only {value} h rest before this shift (12 h for under-18s)"; `young_weekly_rest` "Longest rest this week is {value} h (48 h for under-18s{detail, select, reduced {, below the 36 h minimum} other {}})"; `young_break` "Over 4½ hours with a {value}-minute break (30 minutes for under-18s)"; `young_night_core` "Under-18s must not work between midnight and 4am"; `young_night_edge` "Under-18 working late or early: only in exceptional cases, supervised. Say who supervises."; `under_16` "Under 16: check their council work permit and the hours they may work".
  - explain and history labels: one plain sentence / two-word label each, same tone as the existing ones.
- [ ] **Step 5:** `pnpm vitest run src/modules/rota` → PASS; `pnpm typecheck` → PASS.
- [ ] **Step 6: Commit** `feat(rota): young-worker rules in the rota checks`.

### Task 6: Day timeline, one row per person

**Files:**
- Create: `src/modules/rota/day-rows.ts`
- Test: `src/modules/rota/day-rows.test.ts`
- Modify: `src/modules/rota/components/day-view.tsx` (timeline layout)
- Modify: `src/app/app/[orgSlug]/rota/page.tsx:603-650` (pass `sort`, `bands`, `warnings`, manager flag)
- Modify: `src/messages/en-GB.json` (`rota.view.*`: sort labels, "Split", "Under 18", "{time} off", bar label)

**Interfaces:**
- Produces:
  ```ts
  export const DAY_SORTS = ["start", "finish", "first", "last", "department", "length"] as const;
  export type DaySort = (typeof DAY_SORTS)[number];
  export type DayRow = { membershipId: string | null; name: string; shifts: RotaShift[]; split: boolean; young: "u16" | "u18" | null; firstStart: string; lastEnd: string; workedMinutes: number };
  export function dayRows(input: { day: string; shifts: RotaShift[]; names: Map<string, string>; departments: Map<string, string>; bands: YoungBand[]; sort: DaySort }): DayRow[];
  ```
  One row per person with their shifts in time order; each open shift is its own row with `membershipId: null`, after the people. `split` when a person has two or more shifts. `department` sorts by the first shift's department name then start.

- [ ] **Step 1: Write the failing tests**: `two shifts make one split row`, `open shifts come last`, `sort by finish`, `sort by last name` ("Ade Okafor" before "Tom Hughes"), `sort by length uses worked minutes`, `young band shown for the day`.
- [ ] **Step 2:** `pnpm vitest run src/modules/rota/day-rows.test.ts` → FAIL.
- [ ] **Step 3:** Implement `dayRows`.
- [ ] **Step 4:** Rewrite the timeline part of `DayView` (≥ md only, `hidden md:block`): left columns (department tag in the department colour from `deptClass`, start–finish lines, name with chips) in a 290 px column; the track keeps today's hour range and `pct()`; bars labelled `"{worked} + {break} break · {department}"`; bars with a warning for that shift use `--warning` and carry the message as `title` plus visually hidden text; the gap between split bars is a dashed accent line with "{n}h off". Sort control: links that set `?sort=` (keep other params). Leave and unavailability lists stay below. Keep `StaffingChart` above, on the same hour range.
- [ ] **Step 5:** In the week board (`rota-board.tsx`, the cell that renders `byCell`), show a small "Split" chip when a person has two or more shifts in one cell (spec: the week grid's only change).
- [ ] **Step 6:** Tests pass; `pnpm typecheck && pnpm lint` pass.
- [ ] **Step 7: Commit** `feat(rota): day timeline with one row per person`.

### Task 7: Add another shift from a person's row

**Files:**
- Create: `src/modules/rota/components/row-add-shift.tsx` (client)
- Create: `src/modules/rota/row-add.ts` + `src/modules/rota/row-add.test.ts`
- Modify: `src/modules/rota/components/day-view.tsx`, `src/messages/en-GB.json`

**Interfaces:**
- Consumes: `ReviewDialog` (mode `"save"`, `changes: [insert]`), `DayRow`.
- Produces: `snapStart(fraction: number, fromHour: number, toHour: number): string` (HH:MM rounded down to 30 min, clamped so the 4 h default ends by `toHour`); `insertChange(input: { ref: string; locationId: string; membershipId: string | null; day: string; start: string; end: string; breakMinutes: number; departmentId: string | null }): ServerOp` (London local → ISO; an end at or before the start rolls to the next day).

- [ ] **Step 1: Write the failing tests**: `snapStart(0.5, 6, 24)` → "15:00"; `snapStart(0.99, 6, 24)` → "20:00"; `insertChange` 18:00–22:00 on 15/12/2026 gives ISO times in UTC (GMT in December) and `op: "insert"`; 22:00–02:00 ends on 16/12.
- [ ] **Step 2:** `pnpm vitest run src/modules/rota/row-add.test.ts` → FAIL; implement; → PASS.
- [ ] **Step 3:** `RowAddShift`: an invisible full-track button behind the bars (managers only) that, on click, opens a small popover form (start from `snapStart`, end = start + 4 h, break 0, department defaulting to the person's other shift that day, else the first plannable department); "Check and save" opens `ReviewDialog` with the one insert change; `onDone` → `router.refresh()`. Each row also has a visible-on-focus "Add shift for {name}" button (keyboard and screen readers). 44 px targets.
- [ ] **Step 4:** `pnpm typecheck && pnpm lint && pnpm vitest run src/modules/rota` → PASS.
- [ ] **Step 5: Commit** `feat(rota): add another shift from a person's row on the day timeline`.

### Task 8: Phone day agenda

**Files:**
- Create: `src/modules/rota/components/day-agenda.tsx`
- Modify: `src/modules/rota/components/day-view.tsx` (render agenda `md:hidden`), `src/messages/en-GB.json`

**Interfaces:**
- Consumes: `dayRows` (sort `"start"`), warnings, `RowAddShift` (its popover reused from a "+ Add shift" button with no person preselected).

- [ ] **Step 1:** Agenda list: per shift (split parts as separate entries with "Split" chip), start time 18 px bold with finish under it in a 58 px column, name, department, chips, warnings in words; day strip of the rota week linking `?view=day&day=`; "+ Add shift" full-width primary button for managers.
- [ ] **Step 2:** `pnpm typecheck && pnpm lint` → PASS.
- [ ] **Step 3: Commit** `feat(rota): day agenda on phones`.

### Task 9: Quick break editing on timesheets

**Files:**
- Create: `src/modules/time/break-edit.ts` + `src/modules/time/break-edit.test.ts`
- Create: `src/modules/time/components/break-stepper.tsx` (client)
- Modify: `src/modules/time/actions.ts` (new `setBreak`)
- Modify: `src/app/app/[orgSlug]/rota/timesheets/page.tsx:320-330` (stepper on completed entries, not own entry)
- Modify: `src/messages/en-GB.json` (`time.timesheets.*`)

**Interfaces:**
- Produces:
  ```ts
  export const BREAK_STEP = 5;
  export function breakEdit(input: { current: number; next: number; spanMinutes: number; young: boolean }): { needsNote: boolean; noBreakWarning: boolean; next: number };
  export async function setBreak(_: ActionResult, fd: FormData): Promise<ActionResult>; // fields orgSlug, entryId, minutes, note
  ```
  `next` clamped 0–600; `needsNote` when `next < current`; `noBreakWarning` when `next === 0` and `spanMinutes > (young ? 270 : 360)`.

- [ ] **Step 1: Write the failing tests** (`break-edit.test.ts`): `adding needs no note`; `reducing needs a note`; `removing on a 7 h shift warns`; `removing on a 5 h shift warns only for under-18s`; `clamps to 0–600`.
- [ ] **Step 2:** Run → FAIL; implement `breakEdit`; run → PASS.
- [ ] **Step 3:** `setBreak` via `runAction(fd, MANAGE, …)`: Zod `{ entryId: uuid, minutes: int 0–600, note: trimmed ≤ 300 }`; read the entry's current effective break (`break_minutes_override ?? break_minutes`) and status; refuse unless `status = 'completed'` and not the caller's own entry; if `breakEdit(...).needsNote` and `note.length < 3` → `ActionError(t("errors.breakNote"))`; update `break_minutes_override` and `manager_note`; revalidate.
- [ ] **Step 4:** Add a test file case `reducing without a note is refused` for `setBreak` using the module's existing action-test pattern if one exists in `src/modules/time`; if none exists, cover it in Task 10's browser check and record a ruling in the ledger.
- [ ] **Step 5:** `BreakStepper`: − / value ("None" at 0) / + (5 min) and a "No break taken" checkbox (unticking restores the last non-zero value, else the shift's planned break, else 30); paid hours on the line update live; when the value drops, a note field appears (required); "Save break" submits `setBreak`; the warning chip from `noBreakWarning`. Young flag from `rota_young_workers` for the page's date range when the viewer has `rota.manage`, otherwise adult threshold.
- [ ] **Step 6:** `pnpm vitest run src/modules/time && pnpm typecheck && pnpm lint` → PASS.
- [ ] **Step 7: Commit** `feat(time): quick break editing on timesheets`.

### Task 10: Verify, document, review, push

**Files:**
- Modify: `CHANGELOG.md`, `docs/ARCHITECTURE.md` (decision row: split shift = same-date shifts; age bands not dates of birth), `docs/COMPLIANCE_CHECKLIST.md` (tick Task 1 items with evidence), `docs/ROADMAP.md` + checklist artifact XSjoVdmbq7Fbnd1VhnFa5z (add and tick the item), help guide for the rota day view if one exists.

- [ ] **Step 1:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` → all pass; `rm -rf .next && pnpm build` → passes.
- [ ] **Step 2:** `scripts/db-local/test.sh` (all suites) → every suite passes.
- [ ] **Step 3:** Browser check with the pre-installed Chromium against a local server on the development data: day timeline at 1280 px and agenda at 360 px, light and dark, 0 axe violations, no sideways scroll; click-to-add an evening shift for someone with a morning shift saves through the review with no rest warning; a timesheet break removed with a note saves and the paid time changes.
- [ ] **Step 4:** Run `code-review` on the branch diff; fix Critical/Important findings test-first; ledger the rest.
- [ ] **Step 5:** Leak check (`git diff --cached | grep -acF -f …/demo_pw.txt` → 0), commit, fast-forward check, push to `claude/mint-redesign` and `claude/fb-hub-product-spec-21oa66`.
- [ ] **Step 6:** Ask the owner for permission to apply `20261211000300_rota_young_workers.sql` to the live database; on yes, apply, then run `rota_young_workers_test.sql`, `catalogue_test.sql`, `table_grants_test.sql` live (one at a time) and read `get_advisors` (security); update the DATABASE_SCHEMA log.
