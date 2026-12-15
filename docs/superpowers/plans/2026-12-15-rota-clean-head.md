# Rota clean head, view picker and Day-view drag: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (owner: no subagents) to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Notices become small buttons, a visible Day · Week · 2 weeks · Dates picker, and shift bars that can be dragged on the Day view.

**Architecture:** UI only, no database change. Notices are disclosure buttons in the rota head (`RotaHead` gets a `notices` slot). The picker is links to the existing views, and Dates extends the read-only range page with `span=custom&end=`. Day drag is a client timeline holding unsaved moves, saved through the existing `reviewRotaChanges` action and `ReviewDialog`.

**Tech Stack:** Next.js 16, React, Tailwind 4, next-intl, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-rota-clean-head-design.md`

## Global Constraints
- British English; dates DD/MM/YYYY; 24-hour times; every string in `src/messages/en-GB.json`.
- Every existing rota tool stays reachable (`board-layout.test.ts` "every tool … still reachable" keeps passing).
- Practice figures are always labelled when in use.
- WCAG 2.2 AA: 0 axe violations, 44 px targets on phones, no sideways page scroll at 360 px, light and dark.
- No change to saving, publishing, locking, checks, printing or the database.
- Push to `claude/mint-redesign` and `claude/fb-hub-product-spec-21oa66` (fast-forward only).

## Review Focus
- Staff without `rota.manage`: no busy-days button, no drag, no warnings button; the Practice button still shows if practice figures are in use.
- A drag across midnight or over a clock change (last Sunday of March/October) keeps the shift's real length.
- A drag on a locked week, or of a shift in a department the manager does not plan, is not possible.
- Dragging a published shift asks for confirmation in the review, as the week grid does.
- Dates with end before start, or more than 31 days, or a bad date in the address, never errors.

---

### Task 1: Notices as small buttons

**Files:**
- Create: `src/modules/rota/components/notice-button.tsx`
- Modify: `src/modules/rota/components/rota-head.tsx`, `src/modules/rota/components/rota-board.tsx` (busy note, badges row, notes, lines ~1362–1406), `src/app/app/[orgSlug]/rota/page.tsx` (head props; day view), `src/messages/en-GB.json` (`rota.board.notices.*`)
- Test: `src/modules/rota/board-layout.test.ts`, `src/modules/rota/components/notice-button.test.tsx`

**Interfaces:**
- Produces: `NoticeButton({ icon, label, tone: "warning" | "danger" | "info", children })` (client; a `<details>` disclosure like `MoreMenu`, summary ≥ 44 px on phones, panel ≤ 22rem wide). `RotaHead` gains `notices?: React.ReactNode`, shown beside the week line (under it on phones). Board head prop `notices` replaces `busy`, `busyDay`, `badges` and `notes`; the busy panel's "Add a shift" button keeps dispatching `ADD_SHIFT_DAY`.

- [ ] Step 1: tests (fail first):
  - `notice-button.test.tsx`: renders the label in a `summary`; the children are inside the `details`; tone sets the token class.
  - `board-layout.test.ts`: the board no longer has the full-width busy note (`role="note"` with `bg-warning-tint` is gone); the page passes `notices` with a busy button whose label is `notices.busy` with the short weekday names; the warnings button opens the text `warningsBody`; the Practice button is passed whenever `pmsRows` has a practice row (also for staff); the day view uses the same notices.
- [ ] Step 2: run `pnpm vitest run src/modules/rota` → the new tests fail.
- [ ] Step 3: build `NoticeButton`, wire the head, and remove the old busy note, badge row and notes.
- [ ] Step 4: `pnpm vitest run src/modules/rota` → pass.
- [ ] Step 5: browser check of the rota (week and day) at 360 and 1440 px, light and dark: axe 0, no sideways scroll, panels open by mouse and keyboard; commit.

### Task 2: View picker and free date range

**Files:**
- Modify: `src/modules/rota/week.ts` (`rangeDays`), `src/modules/rota/components/view-toolbar.tsx` (new `ViewPicker`; More keeps Month and This week), `src/app/app/[orgSlug]/rota/page.tsx`, `src/app/app/[orgSlug]/rota/range/page.tsx`, `src/messages/en-GB.json` (`rota.views.*`)
- Test: `src/modules/rota/week.test.ts`, `src/modules/rota/board-layout.test.ts`

**Interfaces:**
- Produces: `rangeDays(start, "custom", end)` returns `{ days, prev, next, clipped }`. It swaps end and start if end is earlier, caps at 31 days (`clipped: true`), and `prev`/`next` move by the range's length. `ViewPicker({ current: "day" | "week" | "fortnight" | "custom", hrefs, dates: { start, end, action } })` is links plus a "Dates…" disclosure holding a GET form (`start`, `end`, `span=custom`, `dept`).

- [ ] Step 1: tests (fail first):
  - `week.test.ts`: 01/12–07/12 gives 7 days; 10/12–01/12 is swapped; 01/12/2026–15/02/2027 gives 31 days and `clipped`; `prev` and `next` for a 10-day range.
  - `board-layout.test.ts`: the picker shows on the week view, the day view and the range page with the current view marked `aria-current`; More still has Month.
- [ ] Step 2: run → fail.
- [ ] Step 3: implement. An invalid `start`/`end` falls back to today, as now. The range page shows "Showing the first 31 days" when clipped.
- [ ] Step 4: run → pass; browser check as in Task 1 (range page too); commit.

### Task 3: Drag shifts on the Day view

**Files:**
- Create: `src/modules/rota/day-drag.ts`, `src/modules/rota/day-drag.test.ts`, `src/modules/rota/components/day-timeline.tsx` (client)
- Modify: `src/modules/rota/components/day-view.tsx` (managers get `DayTimeline`; others keep the static bars), `src/app/app/[orgSlug]/rota/page.tsx` (pass `orgSlug`, `locationId`, `week`, `locked`, plannable department ids), `src/messages/en-GB.json` (`rota.dayDrag.*`)
- Test: `src/modules/rota/day-drag.test.ts`, `src/modules/rota/board-layout.test.ts`

**Interfaces:**
- Consumes: `reviewRotaChanges({ orgSlug, locationId, week, changes, save, reasons, confirmed })` and `ReviewDialog` (as the week grid uses them); `RotaShift` from `data.ts`.
- Produces:
  - `moveShift(shift: Pick<RotaShift,"starts_at"|"ends_at"|"break_start">, deltaMinutes: number): { starts_at; ends_at; break_start }`. The delta is snapped to 15 minutes, the real length is kept, a set break start moves with the shift, and London time handles DST.
  - `toUpdateOp(shift: RotaShift, moved, membershipId): ServerOp` with every other field copied.
  - `canDrag(shift, { locked, plannable: Set<string|null>, allDepartments: boolean }): boolean`.

- [ ] Step 1: tests (fail first) in `day-drag.test.ts`:
  - 12:00–21:00 by +120 gives 14:00–23:00;
  - +37 snaps to +30;
  - a shift ending after midnight keeps 9 h;
  - on 29/03/2026 (clocks go forward) a 10:00–18:00 shift moved +60 is still 8 h of real time;
  - the break start moves with the shift;
  - `toUpdateOp` copies role, notes, training, skill and department, and sets the new membership;
  - `canDrag` is false when locked, and false for another department unless all are planned.
- [ ] Step 2: run → fail. Step 3: implement `day-drag.ts`. Step 4: run → pass.
- [ ] Step 5: `DayTimeline`:
  - pointer drag along a row (pixels → minutes from the track width) and onto another person's row; a 15-minute preview label shows while dragging;
  - pending moves are listed in a save bar ("N unsaved changes · Review and save · Discard") that opens `ReviewDialog`;
  - a bar is still a link to the shift page (click without drag), which is the non-drag way to change times;
  - Escape cancels a drag in progress.

  `board-layout.test.ts`: the day view uses `DayTimeline` only for managers, and passes `locked`.
- [ ] Step 6: browser check:
  - drag a shift 2 h later and to another person, review, then save;
  - the saved times show after reload;
  - a published shift asks for confirmation;
  - axe 0 at 1440 px light and dark;
  - the phone still gets the agenda list.

  Then commit.

### Task 4: Docs, full checks, push
- [ ] DESIGN_SYSTEM "Rota board" section (notice buttons, picker, day drag), ARCHITECTURE decision (approach A), CHANGELOG, help guide for the rota if it names the old busy note.
- [ ] Update `e2e/rota-quick.spec.ts` and `e2e/stage-h-views.spec.ts` where they look for the old badges or links. Run them only with the owner's approval, when the database is quiet.
- [ ] `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, `rm -rf .next && pnpm build`, leak check 0, push both branches, then a short report to the owner.
