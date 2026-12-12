# Rota board extras: implementation plan (12/12/2026)

> Owner asked 12/12/2026: "add wind …, build the "Busy days" banner and the header and sub-menu
> changes. Also add an option to see all departments in the rota or choose any 2, 3, 4 … or only one."
> Done already: Oakmere Front of house blue (migration `20261213004600`, live, commit a104bb9).
> Reference: FINAL-rota board (design canvas, design 11). Waiting for owner approval of the proposals below.

## Global constraints
- British English; all strings in `src/messages/en-GB.json`; design tokens only; WCAG 2.2 AA; 360 px and desktop, light and dark, axe 0, no sideways scroll.
- Every route keeps its address. No change to permissions or who sees what.
- Live migration and Edge Function redeploy only after this plan is approved (owner approved "a database change" for wind).
- Go easy on the Nano database: nothing that adds a slow query to every page.
- Checks before each commit: format, lint, typecheck, test; build for UI; push to both branches.

## Task 1: Departments: All, several or one
- `view-toolbar.tsx` `DeptPills`: add an "All departments" pill first (on when the filter is all; links to `dept=all`). Existing tap-to-add / tap-again-to-remove stays (already supports any number). Hint text: "Choose one or more departments to show".
- Test: `board-layout.test.ts` (pill present, `dept=all` link); `dept-filter.test.ts` unchanged behaviour.

## Task 2: Wind (database + weather job + picture)
- Migration: `weather_forecasts` add `wind_mph smallint`, `gust_mph smallint` (0–200 checks); `weather_store()` accepts them; `weather_forecasts_test` new W11 (stores and returns wind; out-of-range rejected), written first.
- `parse.ts`: read midday 10 m wind speed and the day's maximum gust (m/s → mph, rounded); unknown or missing fields give null, never fail. Field names are [A] (not confirmed in Met Office docs found today); confirmed after the first live run by checking stored values; if null, the job logs the reply's field names (names only, no data, no key).
- App: `DayWeather` gets `windMph`/`gustMph`; **windy** = gusts ≥ 40 mph or wind ≥ 25 mph (proposal). Then the windy picture (board's wind lines) shows, and the label reads e.g. "Windy, gusts 45 mph".
- Live: apply migration, redeploy `weather-sync`, one manual run, check stored rows.

## Task 3: "Busy days this week" banner (managers only)
- Pure function `busyDays(days, guests, events, shifts)` in `src/modules/rota/busy-days.ts` with Vitest tests first.
- **Busy** (proposal) = the day has an event, or its expected dinners are ≥ 25% above the week's average. Shows at most 3 days, in date order, e.g. "Wednesday has the Christmas party (40 guests) and Saturday has 160 dinners plus the wine tasting." Plus, for the busiest evening, "Front of house has 2 people on Saturday evening." (people whose shift covers 19:00).
- "Add a shift" opens the existing add-shift for that day. Hidden when no guest data, or no busy day. Uses data the page already loads: no new query.

## Task 4: Top bar search box
- Desktop: the search icon becomes a box "Search…" with a "Ctrl K" key hint (⌘K on Mac); opens the existing search. Ctrl K / ⌘K opens it from any page (new keyboard shortcut). Phone keeps the icon.

## Task 5: Counts on the area tabs
- Proposal: each area tab shows the number of its open Action Centre items (same items, same permissions), loaded after the page shows (like the Approvals count), so pages are not slowed. Areas with 0 show no count. Mapping of item kinds to areas lives in `nav-model.ts` with tests.

## Task 6: Sub-menu row
- Location picker moves into the start of the sub-menu row (as on the board); the separate row with the date goes.
- Labels: "Overview" → "{Area} dashboard" (e.g. "People dashboard"); "My requests" → "Requests" with the count of requests waiting for the viewer; "Clock in" → "Clock in and out"; "Team" → "Staff". Same addresses. Labels change everywhere they are used (menus, phone).

## Order and review
Tasks 1 → 6, one commit each, browser check per task, self-review before the live steps, docs (CHANGELOG, DATABASE_SCHEMA, ARCHITECTURE decisions) at the end.
