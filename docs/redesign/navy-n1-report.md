# Navy redesign: Stage N1 report (design foundations)

**Date:** 08/12/2026
**Branch:** `claude/mint-redesign`, commits `a6ffe08` to `0a702a7` (base `a7ae1eb`)
**Status:** waiting for owner approval. N2 has not started.

Plan: `docs/superpowers/plans/2026-12-08-navy-redesign.md`. Spec: `docs/superpowers/specs/2026-12-08-navy-redesign-design.md`. Baseline: `docs/redesign/navy-n0-baseline.md`.

## 1. What changed

N1 sets the design foundations only. The sidebar, the navigation and the Overview layout are unchanged; they belong to N2 and N3.

Each task was built by a fresh agent and checked by a separate reviewer.

| Task | Commits | What it did | Review |
|---|---|---|---|
| N1.1 Colour tokens | `a6ffe08`, `f510f9e`, `201372d` | Navy and turquoise tokens for light and dark (`src/app/globals.css`). Contrast tests for every text and UI pair. | Two fix rounds: department colours put back, and the light link colour adjusted (see §4). |
| N1.2 Shared components | `7886a70`, `60613ee` | See the list below this table. | Approved. Fix round: public badges kept as before, and a visible outline on the selected tab chip. |
| N1.3 Missing-data states | `7b67799` | KPI tiles can show "Not connected", "Unavailable" or "No data" instead of a figure. A real 0 still shows as 0. There is an optional "Set up" link. New message keys in `common`. | Approved. |
| N1.4 Verification | `0a702a7` | Screenshots, comparison, tests. One e2e expectation updated: cards are now 20 px, not 24 px. | – |

What N1.2 changed:
- Cards have 20 px corners, a soft shadow in light and a 1 px edge in dark. Card titles are 18 px.
- Pill-shaped buttons:
  - the primary button is turquoise with navy text;
  - the secondary button has a navy outline.
- Status pills use the board colours and always include a word.
- The hero tile is turquoise.
- Tabs, list rows, search, form fields and icons are restyled to match.

**Files changed:** 31 in total. That is `globals.css`, 13 shared components in `src/components/ui/` with their tests, the assistant panel's corners, the contrast tests, `en-GB.json` (4 new keys), one Overview card test, one e2e spec, `DESIGN_SYSTEM.md` and `CHANGELOG.md`.

**Not touched:** SQL, server actions, routes, permissions, data, integrations, the app shell, navigation, the Overview layout, and the public website's look.

## 2. Comparison with the approved boards

| Element | Board | Now |
|---|---|---|
| Colour tokens: ground, card, text, muted text, lines, soft fill, status pairs | as spec §3 | Match. Four values deliberately differ for contrast (§4). |
| Card radius | 20 px | 20 px |
| Light card shadow / dark edge | spec | Match |
| Buttons, chips and active items | full pill, turquoise with navy text | Match |
| Status pills | tint + text + word | Match |
| Card title | 17–18 px | 18 px |
| Page title | 30 px (26 px on phones) | 30 px / 26 px (measured on Settings) |
| Font | Plus Jakarta Sans | Unchanged (already in use) |
| Sidebar, menu groups, phone bottom bar | boards | **Not yet**: N2 |
| Overview layout: greeting picture, health ring, KPI row, priorities, plan, covers chart | boards | **Not yet**: N3 |

The side-by-side images show:
- **Colours, cards, pills and buttons:** these already follow the boards.
- **Page structure:** the top-bar menu and the current Overview arrangement are still the old ones. That work is N2 and N3.

## 3. Test results

| Check | Result |
|---|---|
| `pnpm format:check`, `lint`, `typecheck` | Pass |
| `pnpm test` (Vitest) | Pass: 129 files, 1,045 tests (N0: 983). The new tests cover contrast, components and missing-data states. |
| `rm -rf .next && pnpm build` | Pass |
| Vercel Preview builds (branch only, not production) | READY for every N1 commit pushed |
| Screenshots: 138 routes, light, 1440 and 390, plus dark for 82 representative routes (440 views), demo account, live database read-only | Same HTTP status as N0 on every route |
| Sideways scroll at 390 px | Same as N0. Only the three known pages scroll: clock-in (+34 px), rota planning (+114 px) and settings/locations (+115 px). No new page scrolls. |
| axe (WCAG 2.2 AA) | Same as N0 after the fix in §4. Two known pre-existing issues remain: the rota print view in dark, and the public landing page. 0 new violations. |
| e2e on the test database (Ireland) | `landing` 17/17 and `access` 1/1 pass. `shared-pieces` could not sign in, because the test database has no business for the test owner (see below). Its three checks (title 30/26 px, card radius 20 px, no sideways scroll at 360 px) were measured directly on the demo account and pass. |
| e2e not run | `dashboard` and the other module specs. They need the test owner temporarily added as platform admin on the test database, and you have not authorised that change. |

Other differences between the N0 and N1 captures are data or time of day, not code:
- Approvals shows one fewer waiting item.
- The Overview's widgets change between morning and later runs.

## 4. Deviations from the boards

Each deviation is recorded with its reason, and all can be reversed by changing one value.

| Item | Board | Now | Why |
|---|---|---|---|
| Light link and small turquoise text | #0B7A6C | #0A7266 (the pre-N1 value) | #0B7A6C fails 4.5:1 on warning and other Alert backgrounds over the mint ground (4.42:1 on Timesheets). Found by the N1 screenshot pass. |
| Warning text | #B26A00 | #945A00 | #B26A00 is 3.8:1 on its tint. #945A00 is 5.05:1. |
| Chart line | #14BFA6 / #2BBFA9 | #0B8F7D / #16997F | The board values are below 3:1 against white or the highlight bar. |
| Focus ring in light | turquoise | navy | Turquoise is below 3:1 on white. |
| Department colours (rota) | – | Unchanged categorical set | A recolour made "Green" look like "Teal", and "Amber" and "Red" look like status colours. |
| Public website | – | Kept exactly as before (guarded) | Spec: the public site is out of scope. |

## 5. Remaining issues and items for later stages

- **For you to decide:** the primary button and the Manager Assistant button now look the same (both turquoise).
- **For N2:**
  - the sidebar must give the focus ring a turquoise colour on navy;
  - some toggles still use the old ink style (template builder, theme switch, Settings section tabs).
- **For N3:**
  - wire the Overview KPI tiles to the new missing-data states (they still show "—");
  - the centred board KPI tile layout.
- **Later page stages:**
  - nine page titles still use `text-2xl font-extrabold` (sign-in, onboarding, invite, demo, role page);
  - the select chevron is a fixed grey;
  - the light chart "sea glass" colour is faint (the information is also in the legend and table);
  - charts take their period label from the card header.
- **Known from N0, unchanged:**
  - sideways scroll on three rota and settings pages at 390 px;
  - the rota print view in dark fails contrast;
  - the 7 failing e2e specs listed in the N0 baseline §8.

## 6. Existing functionality

The checks found no change in behaviour:
- No props, routes, server code, data or permissions changed.
- Every route returns the same status and heading as in N0.
- The element counts on each page (forms, fields, buttons, tables) are the same apart from the live data noted in §3.
- All unit tests pass, and the build is clean.
