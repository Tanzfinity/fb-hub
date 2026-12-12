# Rota to match the FINAL-rota board: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (owner: no subagents) to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The week rota looks like the owner's FINAL-rota board (layout, colours and content), with every existing rota tool still reachable.

**Architecture:** Stage A is layout only, in `rota-board.tsx`, `view-toolbar.tsx` and the rota page. Stage B adds a pure "busy days" helper over data the page already loads. Stages C and D are the approved header-menu plan's Tasks 10, 11, 13 and 14 (guests per meal, events, Met Office weather). The one change is that weather uses the site position already saved in clock-in settings, instead of a new column and a postcode lookup service.

**Tech Stack:** Next.js 16, React, Tailwind 4, next-intl, Supabase (Postgres, RLS, Edge Functions, pg_cron), Vitest, SQL suites on the local harness.

**Spec:** `docs/superpowers/specs/2026-12-12-header-menu-redesign-design.md` §6 (Rota option A) and its Weather section; board `FINAL-rota` (canvas v26). Owner answers of 12/12/2026:
- tuck the other tools away (nothing lost);
- build weather and guests per meal now;
- build the busy-days note from real data;
- shift boxes show the time only, with the menu on click.

## Global Constraints

- British English, dates DD/MM/YYYY, 24-hour times; all strings in `src/messages/en-GB.json`.
- Every existing rota function keeps working: add, edit, move/copy by drag, delete, day off, leave, publish, revert, lock, build week, templates, Spotlight, stats, full screen, print, CSV/Excel, planning tools and Working Time warnings. Only where they sit changes.
- Real data only: a missing value shows "No data" and is never invented.
- The printed rota stays as it is now.
- Each business keeps its own department colours.
- WCAG 2.2 AA: 0 axe violations, 44 px touch targets on phones, no sideways page scroll at 360 px (the grid scrolls inside its own box, as now).
- Weather credit "Data supplied by the Met Office" wherever weather shows. No Met Office logo. The key is a Supabase secret only (`MET_OFFICE_API_KEY`), saved by the owner.
- Every live migration, Edge Function deploy, secret and cron change needs the owner's approval at the time.
- Push to `claude/mint-redesign` and `claude/fb-hub-product-spec-21oa66` (fast-forward only).

## Review Focus

- A person with no manage rights (staff view) still sees a working read-only rota: no Build/Publish buttons and no menus.
- A department manager sees only their departments' pills and rows; the pill filter never shows other departments.
- With no forecast, no events and no weather, every new cell shows "No data" and the busy-days note is hidden.
- The 2-week, day and month views and grouping by person/role still work from the More menu (only the week view takes the board layout).
- Keyboard: a shift box opens its menu with Enter or Space, and drag still works with the pointer.

---

## Stage A — Layout and colours (no database change)

### Task A1: Page head like the board

**Files:** `src/app/app/[orgSlug]/rota/page.tsx`, `src/modules/rota/components/rota-board.tsx`, `view-toolbar.tsx`, messages.

- The plain title "Rota", with the line "Week of 14/12/2026 · Oakmere Brasserie · Draft/Published" under it. The status comes from the existing publish state.
- On the right: Previous, Next, Build week (pale), Publish rota (dark navy). These are the existing week links and the existing build and publish actions; publish keeps its review dialog.
- A "More" menu beside them holds:
  - Clock in and My shifts;
  - Record leave, Revert unpublished edits, Lock week;
  - Full screen, Print rota and the downloads;
  - the view (Week, Day, 2 weeks, Month), Group by and Sort.
- Below the title: "DEPARTMENTS" and one pill per department, using the existing multi-department filter links (`aria-pressed` on the ones in use). On the right: "Tap a department to show only its shifts · colours are set in Settings".
- Group by department is the standard grouping when the address names none. The address still overrides it.
- Tests (write first):
  - `rotaHeadLine(week, site, status)` formats the line;
  - "pills are links carrying the existing `dept` parameter";
  - "Build and Publish are only shown to people who can manage the rota".

### Task A2: The grid like the board

**Files:** `rota-board.tsx`, `globals.css`.

- The header row is pale blue, showing "Team", the days ("Mon 14") and "Hours".
- Each department group row is a full-width band in the department's colour, reading "MANAGEMENT · 2 PEOPLE · 64 H". Its hours are the sum of the shift hours the board already computes.
- The person cell shows the name in bold and the job in muted text. Hours bars and badges move into the person's menu and a hover title, so nothing is lost.
- An Hours column on the right shows each person's week hours (already computed).
- A shift box shows only the time, in bold: a rounded box with the department edge and tint. Clicking or tapping it, or pressing Enter, opens the existing shift menu. The job and department show in its title and its screen-reader label. Drag behaves as now.
- A day off is a grey "Day off" box. Empty cells show no "…" until you point at them or move focus there.
- The Open shifts row shows only when there are open shifts.
- Tests (write first):
  - "a shift box's visible text is the time only, and its accessible name includes job and department";
  - "a group row reads NAME · N PEOPLE · H H";
  - "Hours column equals the person's week hours";
  - print snapshot classes unchanged (`print:` variants keep the old row and cell look).

### Task A3: Tools tucked under the table

**Files:** `rota-board.tsx`.

- Working Time warnings and "Changes to publish" become a small badge row above the grid, for example "2 Working Time warnings" and "10 changes to publish". Each opens what it opens now.
- One slim bar under the table holds:
  - Grid/Stats and Spotlight;
  - the Key;
  - Planning tools;
  - Add a shift and Templates, which open the existing panels.
- Tests: "every tool from today's page is reachable", as a list of labels checked against the rendered page.

### Task A4: Check and commit Stage A

- Browser checks: `/rota` at 1440 px light and dark and at 360 px, axe 0, no page scroll; print emulation unchanged; staff view read-only.
- Update CHANGELOG, commit, push to both branches and send screenshots.

## Stage B — Busy days note

### Task B1: `busyDays(week, events, forecasts, staffing)`

**Files:** `src/modules/rota/busy-days.ts` and its test, `rota-board.tsx`, messages.

- A pure function over the events, forecasts and planned staffing the page already loads.
- It returns the days with a confirmed event, or with forecast covers at least 25% above the week's average. Each day carries the event names and guests, and the people planned in the evening for the busiest department.
- With no such days it returns nothing, and the note is hidden.
- The orange note reads, for example, "Busy days this week: …". Its "Add a shift" link opens the existing Add a shift panel.
- Tests:
  - an event day is listed;
  - a covers threshold day is listed;
  - nothing → hidden;
  - no invented numbers when the forecast is missing.

## Stage C — Guests per meal and events in the day header

This is header-menu plan Task 10, as written there:
- migration adding `breakfast_covers`, `lunch_covers` and `dinner_covers` to `rota_forecasts`;
- SQL suite first, on the local harness;
- Zod rules;
- three inputs in the week-plan form;
- `mealGuests()`: PMS in-house guests win for breakfast, then the manual entry, then "No data".

Then header-menu plan Task 11 (events on the day header) and the "Guests expected" row exactly as on the board, with events marked ★. The live migration waits for the owner's approval.

## Stage D — Met Office weather

This is header-menu plan Tasks 13 and 14, with one change:
- Site position comes from the existing `clock_settings.latitude/longitude`, so there is no new column and no postcode service.
- A site without a saved position shows "No data" for weather, plus a manager-only link to Clock-in settings to set it.

The work:
- `weather_forecasts` table, with reads under RLS and writes only through `weather_store()`, run by the service role;
- SQL suite first;
- `weather-sync` Edge Function, which never logs the key and stops for the day on a 429;
- a cron job every 3 hours;
- `weatherSymbol()` and `dayWeather()` with Vitest tests;
- the day header shows the symbol, "9° 4°" and the credit line.

Owner steps, each approved at the time:
1. Apply the live migrations.
2. The owner saves `MET_OFFICE_API_KEY`.
3. Deploy the function.
4. Switch on the cron job.
5. One manual run.

## Stage E — Docs and review

- `DESIGN_SYSTEM.md`, the `ARCHITECTURE.md` decisions (rota layout, Met Office vendor, weather using the clock-in position), the `DATABASE_SCHEMA.md` migration log, the `COMPLIANCE_CHECKLIST.md` Met Office terms, CHANGELOG and ROADMAP plus the checklist artifact.
- Self-review of the whole branch, then report.
