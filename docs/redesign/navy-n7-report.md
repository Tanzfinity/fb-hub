# Navy redesign: Stages N7a and N7b report (people and time; rooms, stock, events)

**Date:** 08/12/2026
**Branch:** `agent/design`, commits `c09b21e` (N7a) and `48671de` (N7b)
**Status:** built and checked without a database. Signed-in browser checks are pending (no database available).

## 1. N7a: people and time (21 pages)

| Area | Change |
|---|---|
| Print and poster previews | New `.paper` scope in `globals.css` restates the light tokens (tested to match `:root`). It replaces raw `bg-white text-black` on the rota print sheet, the clock-in poster and the clock-in QR plate, so lines, muted text and department tints in the on-screen preview stay light in the dark theme (the N1 report's known "rota print view in dark fails contrast"). Print itself uses the light tokens since N6. |
| Rota board | Toolbar, panels (templates, add shift, stats, tools row, day sections) and the grid frame use the card look (20 px, card shadow, dark edge). |
| Touch targets | Claim, Assign and "Add person" buttons and the person search are 44 px on phones (32 px from 640 px as before); the search field is 16 px text on phones. |
| Sentence case | The person-menu group labels and the leave dialog label no longer use capitals. The rota print header line and the poster's business name likewise. |
| Rota print and poster titles | Board weights (bold / semibold) instead of extra-bold. |
| Staff reports | Filter bar uses the card look. |

HR and pay (`aal2`) checks, data and actions are untouched.

**Plan step 1:** `src/modules/rota/dept-colours.test.ts` › "rota grid keeps department colours as border and tint, with names readable in light/dark" (56 cases): for all nine department colours, names (foreground) and times (muted text) are at least 4.5:1 on the 14 % cell tint and the edge at least 3:1 on the card, in both themes; shift cells use the colour only as edge and tint. **It passed on first run**, so it pins current behaviour; no colour needed changing.

## 2. N7b: rooms, stock, events (27 pages)

| Area | Change |
|---|---|
| `/events`, `/maintenance` | View switches are `LinkTabs` (were 36 px ink chips; 44 px on phones). The events switch keeps its `#views` anchor. |
| `/stock` | Filter chips take the same turquoise chip and 44 px height; quick links and figure tiles use the card look; the count sheet too. |
| Event settings, event page, sheet editors, menu card, fields manager | Nested bordered lists and details inside cards take the 16 px list radius instead of 24 px. |
| PMS today card | Figure bold instead of extra-bold. |

**Plan step 1:** `src/lib/print-theme.test.ts` › "event sheet print view stays light in dark mode" guards the event sheet page, the issued sheet, the allergen chart, the rota print and the poster against raw colours and `dark:` overrides, so they print with the light tokens.

**PMS "Rooms to sell" failure (found 08/12):** not the redesign. The field is optional, so its accessible name is "Rooms to sell (optional)" and `getByLabel("Rooms to sell", { exact: true })` never matches (N0 baseline, proven). `e2e/pms.spec.ts` now matches the label's start (`/^Rooms to sell/`).

## 3. Checks (both stages)

| Check | Result |
|---|---|
| `pnpm format:check`, `lint`, `typecheck` | Pass |
| `pnpm test` | Pass: 147 files, 1,320 tests (after N7b) |
| `rm -rf .next && pnpm build` on `48671de` (placeholder public env values) | Pass, 82/82 |
| Leak check | 0 on each commit |
| Static review | No new fixed widths; existing `min-w-[…]` tables sit inside `TableScroll` or `overflow-x-auto`; tokens only |
| **Screenshots, axe, column widths at 1280 px; e2e `rota-quick`, `rota-timesheets`, `stage-h*`, `stage-e`, `stage-i`, `events-sheets`, `pms`** | **Pending: no database** |

## 4. Left for later

- Plain `<table>` markup still outside the shared table parts (listed in DESIGN_SYSTEM.md): rota board grids, staffing chart, leave and build dialogs, HR pay history. They render on tokens and are readable; converting them touches drag-and-drop and HR code, so it was not done in a restyle-only pass.
- The auth panel's phone drawing still uses two raw navy values (`#0b1420`); it is decorative.
- Data changes needed: none.
