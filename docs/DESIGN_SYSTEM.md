# Design System — Sunrise (signed-in app and public pages)

_Last updated: 27/12/2026 (soft 3D from 768 px, section A000). Earlier 24/12/2026 (Sunrise on the rota grid and the spa diary). Earlier 15/12/2026 (rota board section, then notice buttons, view picker and Day drag; landing style in the app, section A00). Earlier 09/12/2026 (owner's leaf logo: three turquoise leaves forming a "T"; real app screenshots in the landing device frames). Earlier 09/12/2026 (owner: no yellow anywhere — cool light ground #F1F5F8, orange warnings, Brown department colour, turquoise logo dot). Earlier: 08/12/2026 (Stage N1 tokens: navy redesign). Earlier: 07/12/2026 · Status: **adopted** (owner approved the mint identity on 07/12/2026; tokens and shared components landed in Stage 1 of the mint redesign, `docs/superpowers/plans/2026-12-07-mint-redesign.md`). The visual reference is the approved design canvas (Rules board). The earlier "Modern Enterprise" navy palette is now used only when a public page is printed (see "Public site" below)._

**Logo (owner's design, 09/12/2026).** `LogoMark` in `src/components/brand/logo.tsx`: three leaves forming a "T" — a bright crown leaf (`--logo-leaf` #2EE6C8) over two deeper ones (`--logo-leaf-deep` #19BFA2), transparent background, decorative (`aria-hidden`; the wordmark or a label names the product). Wordmark: bold display "Taventra" and a turquoise "Hub". Tones: `default` (light pages; its words have their own `--logo-word` and `--logo-hub` tokens, so no look recolours them), `sidebar` (app sidebar and phone header, larger, "Hub" in `accent`), `onDark` (navy panels outside the app — landing header, sign-in panel — standard size, "Hub" in `accent`). App and install icons: the leaves on a navy #102C40 rounded tile.

## A000. Sunrise: the signed-in app (owner approved 24/12/2026)

These rules win over every older section below, inside `/app/[orgSlug]` and the two account pages. The public pages take the same colours but keep their own shape (see "Public site" below). From 24/12/2026 the admin pages, spa booking pages and embed, the clock-in tablet and the general error page take the colours too (`data-look="sunrise-colours"`); a spa's own button colour still wins. The rota grid and the spa diary take the colours too (owner, 24/12/2026: "add Sunrise to rota grid, spa diary"); department colours and print are unchanged. Spec: `docs/superpowers/specs/2026-12-23-sunrise-simpler-app-design.md`. The owner's drawings are binding: copy them, add nothing.

- **Scope:** `data-look="sunrise"` on the layout switches the token block in `globals.css` (light, dark, and dark by system; `src/lib/sunrise-scope.test.ts` keeps the copies equal). `.rota-shape` keeps the rota's corners, pills and button sizes; it holds no colour.
- **Rota:** `--rota-head` is the peach of the box strips, `--rota-today` cream, `--rota-mark` rose (the ring of an unsaved change), `--leave` mauve; `--meal-*` are gold (breakfast), peach (lunch) and mauve (dinner), always with their letter; rain, snow and cloud pictures are plum, rose and mauve-grey. `--dept-*` never changes: each business picks those; the solid blocks have a stronger value of the same colour (see "Soft 3D").
- **Spa diary:** booked peach (`--diary-booked`; solid, raised blocks from 768 px on screen, flat on phones), confirmed mauve (`--diary-confirmed`), checked in green (`--diary-checked-in`), completed plain with a thick green edge, cancelled and no-show pale with a dashed edge, clash a red edge, blocked dark stripes, closed the neutral tint, "getting the room ready" thin plum stripes (`--diary-turnover`). The word is always written too. Lists show the word alone, in bold, like every Sunrise status.
- **These tones are approved Sunrise values, or a mix of two of them** (`src/lib/sunrise-scope.test.ts` lists the mixes). `src/lib/contrast.test.ts` checks words, edges, and that the diary statuses stay apart for colour-blind people.
- **Page:** `PageHeader` with a title, one quiet line and at most one plum button; then one row of `LinkTabs`; then boxes. No banner panels, cards in cards, symbols, pills or progress bars. (Phones have 3D symbols on their first page, menus and lists: see "Phones" below.)
- **Two kinds of button (owner, 01/01/2027):** the page's main action is `Button` with no variant (the business's main colour), Publish rota too; Download is `variant="secondary"` everywhere, also when it is the only button. `src/components/ui/button-kinds.test.ts` checks both.
- **One row of tabs on a staff phone:** the row above the page is the area's. Restaurant, Kitchen and Bar, Food safety and Stock put their own pages in it (`withServicePages`, `withOpenSection`, `section-pages.ts`) and hide their own row below 768 px.
- **Box:** `TintBox` (peach, mauve or cream strip with the name and its count). A list is `ListRows title count` with `ListRow`: bold title, quiet line, one word on the right, red only when something is wrong. `BoxRow` when a row has buttons.
- **Tables on paper** are never cut: `TableScroll` and every box round a table stop clipping ("Tables on paper" in `globals.css`), a report table with more than 12 columns prints in parts (`ReportView`), and the allergen chart prints as two tables (`ChartPaper`). Check a new wide table with `e2e/print-tables.spec.ts`.
- **Long lists:** 25 rows, then "Show more" (`ShowMoreRows`). Print and `#id` links still reach every row.
- **Empty:** one sentence (`EmptyState`), never a picture or a second copy of the page's button.
- **Soft 3D (owner approved the pictures on 27/12/2026; from 768 px on screen only):** plan and pictures in `docs/superpowers/plans/2026-12-27-desktop-3d.md`. It is light and shade over the same page: no word, size of a figure, order or button changes. No yellow, no tilt, no blur, no pictures, no script.
  - **Where:** every rule is in `src/app/raised.css`, inside `@media screen and (min-width: 48rem)` and under `:where([data-look="sunrise"])`: the workspace and the two account pages. Phones, print, public, guest and admin pages, the clock-in tablet and guest booking pages never get it. One change shows on paper: Home's four figures print with a plain box.
  - **Cards:** `Card` and `TintBox` set `data-raised`: a 6 px edge in the card's own tone and a soft shadow. One edge a box: a box inside another stays flat. A coloured line that means something stays (`data-line`).
  - **Figure cards:** `data-lift` has the light in its lower half. Only a card that opens a page lifts under the pointer and goes down when pressed, and then the whole card is the link. One that opens nothing stays still.
  - **Charts:** `data-bar3d={bar3d(value)}` on a bar made of boxes, `Shade` in SVG, `data-shade` with the class `SHADE` on rings and gauges. The shade is drawn inside the bar, so its height or length is still the figure. Bars under 8 px stay plain; a lying bar's dark edge is a quarter of its height, 5 px at most. Lines, budgets, forecasts and guests' money stay flat.
  - **Rota:** a shift is a solid block in a stronger value of its department's colour, a department a tab with a picture (`DepartmentIcon`, always hidden from screen readers: the name is beside it). Words on a block keep 4.5:1 in all nine colours. A draft is pale with a dashed edge, an unsaved change has a ring, a warning a mark on white: never colour alone.
  - **Spa diary:** the same solid blocks in the status colours below, with the word always written.
  - **More contrast and forced colours:** no light, shade or movement. On the rota the kind of line tells states apart: dotted for changed, double for unsaved, thick for Spotlight, dashed for a draft; a clash has a second line inside in forced colours. Less movement: cards and blocks do not move.
  - **Tests:** `src/app/raised.test.ts` (scope, no new motion) and `src/app/raised-states.test.tsx` (works out which rule wins when an element has several states).
- **Tabs, filters and open forms** are in the address, so Back works.
- **`Card`, `Badge` and `Button`** take this look by CSS, so older pages match. Buttons with words hide their symbol; icon-only buttons keep it.
- **Phones (owner approved the pictures on 27/12/2026; below 768 px only, nothing changes from 768 px):** plan and pictures in `docs/superpowers/plans/2026-12-27-sunrise-phone.md`. Everything is decoration over the same menus: tiles and rows come only from `loadMenus` and `buildNav`, so nobody sees a page that the computer's menu would not show them.
  - **Header (`phone-header.tsx`):** 60 px. The first page (Home, or Today for staff) has the light from the top right (`.phone-glow`), the person's initials (their account), the page's name over the property, search (staff: alerts) and the plum star of Manager Assistant. Other pages keep the leaf, the property, New and search. Round buttons of 44 px.
  - **3D symbols (`PhoneIcon`, `phone-icon-map.ts`):** drawn by `scripts/phone-icons/render.mjs` into `public/phone-icons/{light,dark}`, in silver, plum and copper from the Sunrise colours, never yellow. Always `alt=""`: the name is written beside or under it. At most 150 KB of symbols on a first page (Home, Today); long lists fetch theirs as they are scrolled to.
  - **Tiles (`PhoneTiles`):** three across (two with very large text), at least 100 px high. An area opens its list; before JavaScript it is a link to All pages.
  - **Lists (`PhoneRow`, All pages, Me):** symbol, name, one line (`app.menus.lines`), 80 px high, 10 px apart, under small headings.
  - **Cards (`PhoneCards`):** three cards in peach, mauve and cream that slide sideways; one big figure or a short text each. A read that fails says so with "Try again" and never shows a zero.
  - **The menu (`phone-menu-sheet.tsx`, `phone-menu-state.ts`):** it fills the page behind the bar. Where it is open is in the address (`#menu`, `#menu-fnb`), so the phone's Back closes it. While it is open it is the page's `main`, and the page behind it is out of reach. A second quick tap on the same spot is ignored.
  - **Bottom bar (`phone-bar.tsx`, `.phone-capsule`; replaces the clear glass bar of 26/12/2026):** one floating solid capsule, 64 px high, 12 px from the sides and the bottom edge (or on top of the home indicator), at most 512 px wide. Each tab is a 24 px icon over its name; the open one is plum (`.phone-tab-open`); the count is the red `CountPill` on the icon's corner. The first page and the menu fade out behind it. The lit tab is the one the page belongs to (`activePhoneTab`; owner, 01/01/2027): everything under /rota and the menu's "Rota and time" column light Rota, a person's own pages light Me, and a page that belongs to none (Stock, Settings) lights nothing.
  - **Room for it:** it ends 4.75rem from the bottom edge. `main`, toasts and sticky save bars keep `6.5rem` plus the safe area; `scroll-padding-bottom` is `5.5rem` plus the safe area. The menu keeps `7rem` below its last item. The New list and the account end 8 px above it and scroll inside (`useAboveBar`).
  - **Text and movement:** words at least 4.5:1 in both themes. With 200% text nothing scrolls sideways; a long page name in the header shortens. Tiles shrink a little when pressed, not with reduced motion. More contrast and forced colours take the light and the shadows away and keep the edges.
- **One way back:** the path on a computer, the back link on a phone. Every page below a menu page gives `back` to `PageHeader` with the name of the page above it (never "Back to …"); the path reads it from there, so a booking's sheet has the booking as a step. A page without a header uses `BackLink`. `way-back.test.ts` fails when a page brings its own link back, or has none.
- **Drop-down:** the arrow is the `.select-arrow` class in `globals.css`, used by `Select`; forced colours fall back to the browser's own. Not a Tailwind background class with the picture in it: a value with spaces makes no class at all. A narrow select sets `--select-arrow-gap`.
- **Moving between dates:** `DateSteps` (`components/ui/date-steps.tsx`): arrow, the date or period, arrow, and "Today", "This week", "This month" or "Latest" only when somewhere else. An arrow at the end of what can be opened is grey. With `pick` the date is a button that opens a date field. Use `WeekSteps`, `DaySteps`, `MonthSteps` or Finance's `MonthBar` where they fit; the rota and the spa diary use them too. `date-steps.test.tsx` fails when a page draws its own. "Load earlier" in a list is paging and stays.
- **Empty because of the property:** `OtherPropertyLine` under the tabs, rendered only when the page is empty (it reads then, and only then). For modules kept per property.
- **Lines of an action:** `ActionMeta` says what a number or date is; only "Overdue" and "Critical" are red.
- **Names:** a page's title is its name in the menu.
- **Long words in a row on a phone:** `phoneFit` on `OpenRow`, `ActionRow`, `FactRows` and `ListRow` puts a long value or status under the text below 768 px; an amount stays in one piece. With `className={FACT_UNDER}` a long fact goes under its name. Opt-in per page, because it makes some rows taller.
- **`CardTitle as="h1"`** when the card is the whole page; `OpenRow openLabel` when "Open" does not say what happens.
- **Checking a page:** `scripts/redesign/page-snapshot.mjs` lists every button, field and sentence before and after a change and says what was lost.

### Colours a business chooses (owner, 29/12/2026)

- **What changes:** colour tokens only, inside `/app/[orgSlug]`, when a business has chosen in Settings, Colours. `src/core/business-colours/theme.ts` writes them; without a choice nothing is written and the page is plain Sunrise.
- **What never changes:** status, department, allergen, leave, meal, weather and spa diary colours, covers in charts, the logo, sizes, corners and layout. `theme.test.ts` holds the list. A new Sunrise colour token must be added to `themeTokens()` or to that list, or the test fails.
- **Use tokens, never a colour of your own** (`rgb(63 36 52 / …)` in a class would stay plum in every business). For the shadow and the dimmed page behind a sheet or panel: `--sheet-shadow` and `--sheet-backdrop`.
- **Contrast is worked out, not picked by eye:** words 4.5:1, control edges and bars 3:1, buttons, links and bars at least 25 (colour difference) from danger red. A pale button (Golden Amber) gets a darker line round it through `--rim-shadow`.
- **Phones:** the 3D symbols turn silver; their plum and copper parts belong to Sunrise.

## A00. Landing style in the app (plan 2026-12-13, owner approved stage by stage L1–L9, 13–15/12/2026)

The app pages follow the landing page: boards APP0–APP5 and G1 on canvas version 76. Spec: `docs/superpowers/specs/2026-12-13-app-landing-style-design.md`. Plan: `docs/superpowers/plans/2026-12-13-app-landing-style.md`. These rules win over older sections below.

- **Tokens** (`src/app/globals.css`):
  - `--sky` and `--mist` are the light blue grounds;
  - `--cta`, `--cta-hover` and `--cta-foreground` are the main action: deep teal with white text (5.9:1); in dark, light teal with navy text (board D1);
  - `--band` is the header top row. Its stops are deepened so white labels stay at 4.5:1 (`src/lib/contrast.test.ts`);
  - `--strip-1` to `--strip-4` are the feature card top strips, and `--icon-disc` is the blue-to-teal icon disc.
- **`PageHeader`** (`src/components/app-shell/page-header.tsx`): a white-to-sky hero panel.
  - `kicker` sits above the title: the date from `formatLongDate(new Date())`, then `· property` where the page has one.
  - `eyebrow` is a quiet line under the title, for a date range, a version or a place. The business name is already in the top bar, so pages do not pass it.
  - `visual` is the right-hand slot for a clear-glass panel.
- **`GlassPanel`, `GlassRows` and `GlassRow`** (`src/components/ui/`): the clear-glass "next up" panel. Each row is a 44 px link with an icon disc, a title, a meta line and an optional status badge.
  - The panel is filled only from data the page already loads, at most 3 rows, with a `SeeMoreLink` to the full list.
  - Pages without a natural "next up" list show no visual.
- **`FeatureCard`** (`src/components/ui/feature-card.tsx`): a white card with a gradient top strip and an optional icon disc. A summary shows at most 3 rows (2 on phones) and a `SeeMoreLink`.
- **`SeeMoreLink`**: "See more (n)", where n is total − shown from the same data. It renders nothing when every row is shown.
- **Full list pages** keep their full lists and paging. "See more" is only for summaries.
- **Unchanged:** the logo, the rota grid and its department colours, and every link and button. Each stage compares a snapshot of the controls on each page (`scripts/redesign/controls-snapshot.mjs`, baseline `docs/redesign/landing-style/controls-before.json`).

## A0. Calm colour rules (Option A, owner 12/12/2026)

The owner chose Option A ("I like option A") to make the app tidier and more professional. Mock-up: claude.ai artifact DiRYFwsZMWJj5wWWkqPVK9. Spec: `docs/superpowers/specs/2026-12-12-tidy-colours-design.md`. These rules win over older sections below.

- **Cards** are white (`bg-surface`, `--card-edge`) on the grey ground. The headline card (`HeroCard`) and `StatTile variant="hero"` are white with a dark figure: there is no blue band.
- **Buttons:** `primary` and `accent` are one solid blue (`bg-primary`, white text) with the iPhone-style rim and shadow (`glass-rim`). Use one per page, for the main action. All other buttons are clear glass (`glass-button`).
- **Selected tab, page tab or filter pill:** navy (`bg-ink text-ink-foreground`) in `SectionTabList`, `SettingsNav`, `LinkTabs`, `Tabs`, the Action Centre chips and the stock and report filters.
- **Icon squares:** grey (`IconCircle` `accent`, `neutral` and `area` are all `bg-neutral-tint`). Page headers have no coloured left edge, and their icon square is grey.
- **Counts on sub-menu tabs:** grey (`CountPill tone="neutral"`). They turn soft red (`tone="late"`) only when a counted Action Centre item of a deadline kind (`DEADLINE_KINDS`) is past its due time. Menu-bar counts stay solid red.
- **Problems:** "Critical" is soft red (`bg-danger-tint text-danger`, bold), not solid red. Amber means reorder or important; green means within limits.
- **Charts and progress bars:** blue (`bg-primary`), not mint.
- **Unchanged:** the top bar and area menu bar (colours and red counts), rota and department colours, the logo, the demo banner, the sign-in panel, the public site and the Manager Assistant look.

## A. Colour tokens (current)

Every text pair below is measured in `src/lib/contrast.test.ts` (4.5:1 for text, 3:1 for field borders, the focus ring and chart marks), in both themes.

| Token | Light | Dark | Use |
|---|---|---|---|
| background / ground | #F1F5F8 (flat, no gradient; cool light grey, was mint #E8F7F3 until 09/12/2026) | #0A1C2A (flat) | Page ground (`--ground` on `body`) |
| frame | #F4FBF9 | #0E2333 | The floating app panel, kept until Stage N2 replaces the shell |
| surface | #FFFFFF | #112C40 | Cards, tables, inputs |
| card-edge | transparent | #1D3D55 | 1px edge that carries dark cards in place of a shadow |
| surface-muted, table-head | #EEF5F4 | #173B53 | Soft surface: table headers, quiet fills, pill-switch track |
| border | #E6EFED | #21425A | Dividers |
| input | #70878A | #6F8DA1 | Field borders (≥3:1) |
| foreground | #102C40 | #EAF4F2 | Text |
| muted-foreground | #4F6676 | #A9C0CB | Secondary text |
| primary | #0A7266 teal, white text | #3FE3CC turquoise, #102C40 text | Primary buttons (one per view), links |
| accent | #20D6BE, #102C40 text | #20D6BE, #102C40 text | Highlights only; never text on white, never white text on it |
| accent-text | #0A7266 | #3FE3CC | Teal used as text or small icons |
| hero / hero-foreground | #20D6BE / #102C40 | #20D6BE / #102C40 | The one hero card per page, the active item |
| tint / tint-foreground | #D7F6EC / #0B5F54 | #124449 / #9AF3E3 | Selected states, Done and On time badges, icon circles |
| ink / ink-foreground | #102C40 / #FFFFFF | #EAF4F2 / #0A1C2A | Selected chip of a pill switch (inverts in dark mode) |
| panel / panel-foreground | #102C40 / #EAF4F2 | same | Sign-in brand panel |
| sidebar / sidebar-foreground | #102C40 / #FFFFFF | #06141F / #EAF4F2 | Navy sidebar (used from Stage N2) |
| sidebar-muted | #9DB4C2 | #8FA9B8 | Group labels on the sidebar |
| sidebar-active / sidebar-active-foreground | #20D6BE / #102C40 | same | Active menu item |
| ai-surface, ai-border | #F3FBF9, gradient #20D6BE → #BDEFE4 → #E6EFED | #12354A, gradient #20D6BE → #1D4A55 → #21425A | Manager Assistant panel only |
| success / warning / danger / info / leave | #0B6B4F / #A5410C / #C42B23 / #1F5F99 / #6B3FA8 | #6FF0DA / #FFB38F / #FFB3B6 / #8CC4F0 / #C4AAF5 | Status text, always with words |
| success-tint, warning-tint, danger-tint | #D7F6EC, #FDECE3, #FDECEC | #123F3A, #4A2718, #4A1F24 | Good, Due soon and Overdue badges, rows outside a limit |
| diary-booked, diary-confirmed, diary-checked-in | #E0E5EA, #CBE5FC, #C6ECD0 | #3D4854, #1C5488, #1B5A3A | On paper only; Sunrise has its own (section A000). Spa diary bookings (grey, light blue, green), edged with `diary-booked-edge` (#6B7785 / #A3B0BD), `info` and `success`. The status is always written too |
| neutral-tint / neutral-foreground | #EEF2F4 / #102C40 | #1A3E58 / #CFE3EA | Neutral chips |
| danger-solid | #C42B23, white text | #C2414D, white text | Critical badge |
| chart-line / chart-highlight | #0B8F7D / #102C40 | #16997F / #EAF4F2 | Chart bars (striped) and lines / today's bar and the second series |
| chart-track | #E3EEEC | #173B53 | Ghost track behind bars and gauge segments; both chart colours keep 3:1 on it |
| chart-covers | #2E6FA3 | #7FC7E6 | The covers line and its area (blue; was yellow) |
| sea-glass | #8FE3D3 | #3FE3CC | Third chart series (always with a legend and table) |
| ring | #102C40 | #20D6BE | Focus outline, 3px, 2px offset |
| shadow-card | `0 1px 2px rgb(16 44 64 / .05), 0 10px 28px rgb(16 44 64 / .08)` | none | Light cards; dark cards use the edge |
| logo-plate | #FFFFFF | #FFFFFF | Plate behind vendor logos on /integrations |
| logo-leaf | #2EE6C8 | #2EE6C8 | Crown leaf of the logo mark (decorative) |
| logo-leaf-deep | #19BFA2 | #19BFA2 | Arm and stem leaves of the logo mark (decorative) |

Deviations from the boards (contrast): light link colour (`primary`, `accent-text`) is #0A7266, not #0B7A6C, which is under 4.5:1 on Alert tints over the mint ground (4.1–4.2); warning text is #A5410C, orange (5.4:1 on its tint; no yellow anywhere in the app since 09/12/2026); light chart-line is #0B8F7D (board bar #14BFA6 was under 3:1); dark chart-line is #16997F (board #2BBFA9 is too close to the light highlight bar); light ring is navy (turquoise is 1.7:1 on white).

### Department colours (rota, 02/12/2026)
Department colours are a categorical set that businesses pick by name, so they are exempt from the navy/turquoise brand palette rule; none may equal a status colour (tested).
Nine colours a business can give each department: teal, blue, violet, pink, red, orange, amber (shown as "Brown", #8A5A3C, since 09/12/2026), green, slate (shown as "Grey").
- **Tokens:** `--dept-<name>` in `globals.css`, with lighter values in dark mode. Light values have at least 3:1 contrast against white.
- **Use them only for edges, bars, swatches and light tints** (the `.dept-<name>` class plus `dept-edge`, `dept-tint` or `dept-swatch`), and, on the rota from 768 px on screen, for solid shift blocks and department tabs (27/12/2026; `raised.css`). Phones and print keep the tints.
- **Text stays in `--foreground`** on tints; on a solid block it is the dark or light word colour that keeps 4.5:1 on it (tested for all nine, light and dark). It never depends on the colour alone, and the department name is always shown with the colour (never colour alone).
- Tints print, using `print-color-adjust: exact`.

### Rota board (FINAL-rota, 12/12/2026)
The week rota follows the owner's FINAL-rota board (canvas v26). Plan: `docs/superpowers/plans/2026-12-12-rota-board-match.md`; tests: `src/modules/rota/board-layout.test.ts`.
- **Page head:** the "Rota" title, one line (week · site · status), then the week between its two arrows, Build week, Publish, Print and More. Build week and Publish show only for people who can manage the rota. Every other tool sits in the More menu (views, grouping and sort, clock in, my shifts, downloads, and for managers record leave, revert, lock and full screen) or in the tools bar under the grid. Nothing was removed.
- **Department pills:** "All departments" first, then one pill per department, plus "No department". Several can be chosen. Managers see only the departments they plan.
- **Grid:** the header row is Sunrise peach (`--rota-head`, #ffe4d1 light, #4a2f28 dark; screen only, print keeps the old look). Group rows read "FRONT OF HOUSE · 6 PEOPLE · 123 H". Shift boxes show the time only and are buttons, so a click, tap, Enter or Space opens the shift menu. Their accessible name gives the time, job, department and state. Department colours stay each business's own (see above).
- **Guests expected row:** the first row of the grid body, with B/L/D per meal (`--meal-*` tokens: gold, peach, mauve), confirmed events marked ★ with guests and start time, and the week's dinners. A missing value shows "No data" and is never invented.
- **Weather in the day headers:** high and low first, then a small picture in a rounded box, drawn from the `--wx-*` tokens (light, dark and print values). Wind and gusts show on windy days. The credit "Data supplied by the Met Office" sits under the tools bar wherever weather shows. There is no Met Office logo. With no forecast, the header says "No weather data"; managers instead get a link to set the site's Clock-in position.
- **Notices as small buttons (15/12/2026, owner):** busy days, check warnings, Practice and Locked no longer take a full-width line. Each is a small pill (`NoticeButton`, `src/modules/rota/components/notice-button.tsx`: warning, danger or info tone, 44px tall on phones) beside the week line; it opens the full text. `NoticeButton` is a server component, so the server page can pass it an icon.
- **View picker (15/12/2026, owner chose approach A):** Day, Week, 2 weeks and "Dates…" sit beside the week line as one group of links ("Show the rota as"), the current one marked. "Dates…" opens a From/To form. 2 weeks and Dates open the read-only range page, which links back to the editable Day and Week views; a free range shows at most 31 days and says so. Month stays in More.
- **Drag on the Day view (15/12/2026, owner):** on desktop, managers drag a shift bar along the timeline to move it (15-minute steps; the length and break move with it) or onto another person's row to give it to them. A time chip shows while dragging; Escape cancels. Moves wait in a save bar ("N unsaved changes", Review and save, Discard) and go through the usual review dialog. Locked weeks, cancelled shifts and departments the manager does not plan cannot be dragged. Phones keep the list; selecting a bar still opens the shift.
- **Busy days note:** rota managers only, worked out from real data (`src/modules/rota/busy-days.ts`). A day counts as busy if it has a confirmed event or its dinners are at least 25% above the week's average. It now shows as the "Busy: …" notice button. It lists at most 3 days and names the department with the fewest people on the busiest evening. "Add a shift" opens on the busiest day. The note is hidden when no day is busy.

### Public site (Sunrise colours, owner 24/12/2026)
Public pages have the Sunrise colours and keep the layout, corners and lettering they had before:
- **`data-look="sunrise-colours"`** switches them on, light and dark, from the same block in `globals.css` as the app. It is on the sign-in layout (sign-in, sign-up, passwords, request access), onboarding, verify, invitations, suspended, "Page not found", `/demo`, the help layout and `PublicShell` (legal, integrations). `src/lib/sunrise-scope.test.ts` lists these files. It takes none of the app's shape rules (card strips, plain badges, button sizes).
- **Parts only these pages have**, the same in light and dark, all from Sunrise's light values:
  - sign-in panel: ground `--panel` (`--ink`), `--panel-glow` (`--accent` at 30%), and `public/auth/panel-lines-sunrise.svg` (`--ink` to `--primary-hover`, lines in `--highlight`; peach lines were too light behind the words);
  - numbers on help pictures: `--marker` (`--primary`, white text), because the pictures are light in both themes.
- **Headers** of help, legal and integrations use `--header`, as in the app and on the landing page.
- **`--info`** (tips and "In development") is Sunrise's plum, as in the app.
- **`.brand-navy`** (help layout, `PublicShell`, `/demo`) now holds only what Sunrise does not set: Inter, the 10/12/16/20px corners, flat buttons, and the logo's colours. Its navy colours are used on paper only (`@media print`).
- **Landing page root (`.page`)** in `src/components/marketing/lp/lp.module.css` pins the light Sunrise colours, so a saved dark theme cannot darken it. It does not use `data-look="sunrise"`, which would also change the shape of cards and buttons. `lp/palette.test.ts` checks every colour against the Sunrise block in `globals.css`, and that shape, lettering and logo colours still match the other public pages. Its rules use Sunrise tokens only (no loose colours):
  - header `--header`, opening section `--home-band`, section grounds `--background` and `--sky`, feature cards `--box-peach`, `--box-mauve` and `--box-cream` with `--strip-1` to `--strip-4`;
  - plum bands `--band`, closing band `--ink`, photo circles `--home-band` (plain cream in the opening section);
  - derived from Sunrise for this page: `--lp-deep` (the phone band, ink to plum) and the raised shadows `--lp-shadow-*`.
- **Phone screens** (`public/marketing/shots/`, 780 × 1688) are real screens of the Oakmere demo at 390 × 844. Retake them when the app's look changes.
- Device drawings use `--hw-*`, screens inside them `--screen-*`; `--navy-deep` and the navy `--sea-glass` exist only in these scopes (`--navy-deep`, and the navy `--sea-glass` on paper only).

## B. Type, shape, theme (current)

- **Type:** Plus Jakarta Sans 400–800 (`--font-jakarta` via `next/font`). Page title 32px/800 (28px on phones); card title 18px/600; KPI value 28px/700 with tabular figures under a 13px/500 label; body and table rows 15px on desktop, 14px on phones; labels 13px/600; badges and chart axes 12px. Sentence case everywhere; `.eyebrow` is a muted 13px context line, never capitals (`PageHeader` shows its `eyebrow` under the title).
- **Shape:** fields 12px (`rounded-sm`); search boxes are pills; tables and alerts 16px (`rounded-md`); cards, `ListRows` frames, the hero `StatTile` and `HeroCard` 20px at every width (`rounded-[20px]`, navy boards, Stage N1.2; the public site keeps 16px cards); dialogs 20px (`rounded-xl`); buttons, chips, badges and tabs are pills (`--radius-button`, 999px in the app). 4px spacing grid, card padding 24px (16px on phones), touch targets at least 44px.
- **Depth:** light cards are borderless on `--shadow-card` (a soft two-layer navy shadow); dark cards have a 1px #1D3D55 edge (`--card-edge`) and no shadow (`--shadow-card: none`).
- **Theme:** Light, Dark or System, chosen in the account menu or on the More page, saved on the device (`fbhub-theme`) and applied before first paint.

### Shared components (navy boards, Stage N1.2, 08/12/2026)
- `Button`: pills. `primary` turquoise with navy text in both themes (`bg-accent text-accent-foreground`; never white text on turquoise); on public pages `primary` is Sunrise's plum. `accent` is the same turquoise; `secondary` is the card background with a navy (`foreground`) outline; `outline` teal outline; `ghost` teal text; `destructive` on the danger tokens and names the action.
- `Button` `assistant` (N2.0, owner 08/12/2026): the Manager Assistant entry style, distinct from the turquoise main action. Light: `--ai-surface` soft mint, navy text, 1px `--ai-edge`; dark: `--ai-surface` navy, `--foreground` text, turquoise edge at 50% (`--ai-edge`, 3.3:1 on the card and 3.95:1 on the page). Icon is turquoise (`--accent`) in both themes and decorative (`aria-hidden`); hover is `--tint`, never a turquoise fill; focus ring unchanged. Always followed by `AiLabel` (`src/components/assistant/ai-label.tsx`): a decorative 11px "AI" chip, `--accent-text` on `--ai-chip` (4.9:1 light, 5.4:1 dark). Use only for buttons and links that open the Manager Assistant; main operational actions stay `primary`/`accent`. The turquoise icon is 1.75:1 on the light mint, which is acceptable only because it is decorative beside the text.
- Status pills (`Badge`): `success` (good), `warning`, `danger` and `neutral` use the board pairs `success-tint`/`success`, `warning-tint`/`warning`, `danger-tint`/`danger`, `neutral-tint`/`neutral-foreground`, with no border, and always carry their word. `StatusBadge` Done and On time use the good pair; Draft the neutral pair. `IconCircle` and `ListRow` icons use the same tint pairs.
- `TabsList` `segmented` and `LinkTabs`: the selected chip is turquoise with navy text (`accent`), on a soft pill track.
- `StatTile`: 13px medium label, 28px bold figure; the `hero` tile is turquoise with navy text and 20px corners. `HeroCard`: 20px corners. `CardTitle`: 18px semibold.
- `StatTile` missing data (never an invented figure or a misleading 0): **Not connected** = the source integration is not set up; **Unavailable** = it is set up but failed or cannot be reached now; **No data** = connected but nothing recorded for the period (also the default for a `null` value). The word is 17px semibold and replaces the figure, the pill is hidden, and a real 0 still shows as 0. Pass `unavailableHref` ("Set up" link) only to people who can manage integrations.

### Shared components (Stage 1, 07/12/2026; superseded where N1.2 above differs)
- `Button`: pills. `primary` teal (dark: turquoise with dark text), `accent` turquoise for the assistant only, `secondary` outline with the field border, `ghost` teal text, `destructive` names the action.
- `Badge` tones add `critical` (solid red), `draft`, `dueSoon`, `overdue`; `StatusBadge` shows a dot, the colour and the word (Done, On time, Due soon, Overdue, Critical, Draft).
- `Card`: 24px radius, 24px padding; `StatTile` has `period` (Now, Today, Last 7 days…) and a `hero` variant (turquoise, once per page).
- Fields: 16px text on phones (no iOS zoom), 15px from 640px, 2px red border when invalid, 13px bold labels above.
- `TabsList` `segmented` is a pill switch with the selected chip in `ink`; `underline` has a 3px teal line. `LinkTabs` is the same pill switch made of links (changing the view of one page); `SectionTabList` (pages of one module) uses the underline look.
- Tables: header band on the soft surface, bold 12px labels, tabular figures, `TableRow tone="danger"` for rows outside a limit (with a word in the row).
- `ListRow` / `ListRows` / `RowChevron` (`src/components/ui/list-row.tsx`): the one list row for the dashboard, Action Centre and module lists; the whole row is the link; one icon per list, tinted by status.
- Charts: striped `chart-line` bars, today's bar in `chart-highlight` with a turquoise "Today" pill, `LineChart` `limit` (dashed red line with its label), `period` caption on bar and line charts; ids are unique per chart.
- `AssistantPanel` and `InsightLine` (`src/components/assistant/`): presentational; gradient border, spark mark, "Practice mode" label, recorded facts linked to their source, and a question box that opens the assistant page with `?q=`.

### Tables not yet on the shared parts

Tables inside `TableScroll` use the parts in `src/components/ui/data-table.tsx`. These twelve files still have plain `<table>` markup outside `TableScroll`; they are left for the page-by-page phase:

- `src/modules/reporting/components/daily-chart.tsx`
- `src/modules/hr/components/hr-panel.tsx`
- `src/modules/rota/components/staffing-chart.tsx`
- `src/modules/rota/components/leave-dialog.tsx`
- `src/modules/rota/components/rota-board.tsx`
- `src/modules/rota/components/build-dialog.tsx`
- `src/components/legal/legal-markdown.tsx`
- `src/app/app/[orgSlug]/audits/runs/[runId]/page.tsx`
- `src/app/app/[orgSlug]/rota/print/page.tsx`
- `src/app/app/[orgSlug]/reports/page.tsx`
- `src/app/app/[orgSlug]/stock/stocktakes/[stocktakeId]/page.tsx`
- `src/app/app/[orgSlug]/stock/order/page.tsx`

---

_The sections below describe the previous "Linen & Ink" identity (superseded 01/12/2026) and are kept for history._

Taventra Hub's visual identity is an **original blend** of five owner-selected references. Principles were borrowed; no logos, copy, images, layouts or exact colour values were copied.

## 1. Reference synthesis

All five sites were reviewed on 01/12/2026 with a headless browser (desktop 1440 px and iPhone 13), reading computed fonts, colours, radii and shadows.

| Reference | What we took (principle) | How Taventra Hub expresses it |
|---|---|---|
| **glowsince.com** | Calm premium mood; dark hero; huge light-weight headline with one italic serif accent word; uppercase tracked eyebrows; wave transitions | Dark **ink** hero on the landing page, `.eyebrow` (the italic serif accent word and wave divider are no longer used) |
| **sirvoy.com** | Warm blush page background, charcoal text, coral highlight, pill buttons, large rounded cards, soft deep shadows | Cool grey page background, ink text, 10 px buttons, 16 px card radius, a faint light-mode shadow (pill buttons, linen, paprika and 20 px cards were superseded 06/12/2026) |
| **hopsoftware.com** | Geometric sans with light + extra-bold weights mixed inside one headline; bright yellow angular band | Bold page titles in Inter (Plus Jakarta Sans and the saffron ribbon were dropped) |
| **elinapms.com** | Clean Inter body text, crisp outlined inputs, soft tinted glow on cards | **Inter** body, 1.5 px input borders (the button glow was dropped 06/12/2026) |
| **fusemetrix.com** | Bold uppercase statements, angled image tiles, wave divider | Uppercase tracked eyebrows (angled ribbon geometry and the wave are no longer used in the app) |

## 2. Principles

1. **Calm over busy.** Generous whitespace, few colours, one primary action per screen.
2. **Readable in a kitchen.** Touch targets ≥ 44 px (48 px on employee flows), high contrast, short labels.
3. **Status is never colour-only.** Every state pairs colour with an icon and words.
4. **Dark for brand, light for work.** Ink is used for the marketing hero, auth panel and footer; work areas stay on a light surface for legibility (the app has no sidebar since Stage 2b, 07/12/2026).
5. **Plain headlines.** Titles are bold Inter; the italic serif accent word is no longer used.
6. **Decoration is not information.** Decorative shapes never carry status; status uses the status palette only.

## 3. Colour tokens

Defined in `src/app/globals.css` (light + dark). All text/background pairs must meet **WCAG 2.2 AA**. The values in this older table are superseded: section A at the top of this file lists the current ones.

| Token | Light | Dark | Use |
|---|---|---|---|
| `background` | `#F7F1EC` linen | `#121A19` | Page canvas |
| `surface` | `#FFFFFF` | `#1A2423` | Cards, sheets |
| `surface-muted` | `#F1E9E2` | `#223030` | Secondary panels |
| `border` / `input` | `#E7DDD4` / `#CFC4BA` | `#2F3D3C` / `#445452` | Hairlines / field borders |
| `foreground` | `#1F2A30` ink | `#F4EFE9` | Primary text |
| `muted-foreground` | `#5F6B70` | `#A3B0AE` | Secondary text |
| `primary` | `#1F5C55` harbour teal | `#6FC3B4` | Primary actions, links, focus |
| `accent` | `#F2B33D` saffron | `#F4C262` | Brand accent, accent CTA on dark, active-nav marker |
| `highlight` | `#E8684A` paprika | `#F08A70` | Decorative shapes only — never status |
| `ink` / `ink-foreground` / `ink-muted` | `#16201F` / `#F4EFE9` / `#9AA7A5` | darker | Dark sections, counts, account button |
| `success` · `warning` · `danger` · `info` | `#23794B` · `#9A5B00` · `#B42318` · `#2B5C8A` | lighter variants | Status, always with icon + text |

## 4. Typography

Inter is the only font in the app (section B); the Plus Jakarta Sans and Instrument Serif rows are kept for history. Fonts are self-hosted via `next/font` (no runtime cost):

| Role | Font | Weights | Notes |
|---|---|---|---|
| Display (h1–h3) | **Plus Jakarta Sans** | 300, 400, 600, 800 | −2% tracking, line height 1.1. Signature: light lead + extra-bold end ("Good afternoon, **Alex**") |
| Accent word | **Instrument Serif** *italic* | 400 | `.accent-word`, one per headline, usually saffron on ink or primary on light |
| Body / UI | **Inter** | 400, 500, 600 | 16 px base, line height 1.55; tabular numerals for times and temperatures |
| Eyebrow | Inter | 700 | `.eyebrow`: 12 px, uppercase, +0.16em tracking, primary (or saffron on ink) |

| Token | Size | Use |
|---|---|---|
| Marketing hero | 44 / 60 / 72 px (mobile / tablet / desktop) | Landing hero |
| Section title | 36 px | Marketing sections |
| Page title | 26 px (28 px from `sm`), bold | App pages (`PageHeader`) |
| Card title | 16 px bold | Cards |
| Body / small / caption | 16 / 14 / 12 px | Text |

## 5. Shape, depth and motion

Rewritten 06/12/2026 for the shared pieces redesign. The earlier pill and saffron look is gone.

- **Radius:** `sm` 10 px (inputs, buttons, tabs) · `md` 12 px (alerts, table header ends) · `lg` 16 px (cards) · `xl` 20 px (dialogs) · `full` (badges, round icons, switches).
- **Depth:** cards get the hairline border plus `shadow-md` (`0 1px 2px rgb(11 26 46 / 0.05)`) in light mode; dark mode keeps `shadow-md: none` and relies on the border. Menus and dialogs use the larger shadows. No glows.
- **Tints:** `--tint` and `--tint-foreground` give the soft teal of active and highlighted items; `--table-head` is the table header band. Use tokens only, never ad-hoc colours.
- **Motion:** 150–200 ms ease-out; respects `prefers-reduced-motion`.
- **Never colour alone:** every status, tone and active state keeps its text or icon as well as its colour.

## 6. Components

Everything lives in `src/components/ui` unless noted. Variant and tone names are unchanged from before the redesign.

| Component | What it is and when to use it |
|---|---|
| `Button` | 10 px radius. Variants `primary` (navy in light, teal in dark), `accent`, `ink`, `inverse`, `secondary`, `ghost`, `destructive`, `link`, and `outline` (teal border and teal text): use `outline` for secondary actions such as "Customise" or the single action in an `EmptyState`. Sizes `sm`, `md` (44 px on phones, 40 px from the `sm` breakpoint), `lg` 48 px, `icon`. Outline text passes 4.5:1 in both themes |
| `Card`, `CardHeader`, `CardTitle` | 16 px radius, hairline border, faint light-mode shadow. Title 16 px bold, header padding 20 px. `CardHeader` takes an optional `action` slot on the right (period picker, link). Group related content in one card rather than nesting cards |
| `Input`, `Select`, `Textarea` | 10 px radius, 1.5 px border, 44 px high (`Textarea` at least 112 px); border turns primary on focus and red on error, with the error message in text |
| `Badge` | Pill with a tinted fill and matching border, bold 11–12 px, never wraps. Tones `neutral`, `success`, `warning`, `danger`, `info`, `leave`, `accent`. Always carries words |
| `Alert` | 12 px radius, tinted fill and border, icon in the tone colour. Tones `info`, `success`, `warning`, `danger`. `live={false}` for stored messages that should not be announced on every visit |
| `EmptyState` (`feedback.tsx`) | `icon` (a Lucide icon) in a soft teal `IconCircle`, one bold line, one sentence and at most one `outline` button. Use for lists with nothing in them yet; loading uses skeletons and errors use a plain-English `Alert` with a retry |
| `PageHeader` (`components/app-shell`) | Title 26 px (28 px from `sm`) bold, muted description, actions on the same line on desktop and stacked on phones, back link on phones, optional eyebrow. Every page title is an `h1` of this size, including the Settings layout |
| `IconCircle` | Round tinted icon holder, `tone` and `size` 34 / 44 / 52 px. The icon is decorative: pair it with visible text |
| `StatTile`, `StatTileRow` | One figure with icon, label, optional qualifier, pill and footnote. Put a `StatTileRow` (four tiles at most, a single row that never wraps, stacked below 640 px) inside one `Card` with dividers |
| `SearchField` | Input with a leading search icon and a visible label (visually hidden where the design shows none). The caller supplies the translated label |
| `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` | Built on Radix, so arrow keys, roles and focus are correct. `variant="segmented"` (soft teal active pill) for switching views; `variant="underline"` (teal underline) for page sections; `count` shows a number chip. The overview's Open items list uses both variants (Open and Snoozed, then the area tabs); the tab list is `relative` so the screen-reader-only counts stay inside it |
| `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableRowHead`, `TableCell`, `ItemCell` (`data-table.tsx`) | Light header band with rounded ends, sentence-case 12 px headings, row dividers, soft teal hover. `ItemCell` is a round icon, a bold first line and a muted second line. Use inside `TableScroll`; use `TableRowHead` for a row's first cell so screen readers read the row header. Tables not yet converted are listed above |
| `TableScroll` | Wraps wide tables so only the table scrolls sideways, never the page |
| Top tabs (desktop) | Pill tabs in the top bar; the current page (or the group holding it) is a turquoise pill; groups open a panel of pages (see App layout, Stage 2b) |
| Bottom tabs (mobile) | Floating surface bar, max 5 items, current tab a turquoise pill (see App layout, Stage 2) |
| Auth pages | Split screen on desktop: ink brand panel with a headline, form card beside it; single column on mobile |
| Action item | Left colour bar + status icon + title + meta + status badge |
| Icons | Lucide, 1.5–2 px stroke, 20/24 px |

## 7. Writing style

British English (organisation, colour, licence). DD/MM/YYYY, 24-hour times, °C, £. Sentence case. Verbs on buttons ("Create workspace"). Headlines may use the light/bold split and one accent word.

## 8. Accessibility

WCAG 2.2 AA: keyboard navigation, 2 px focus ring in primary, semantic HTML, labelled controls, live regions for status, 200% zoom without horizontal scrolling (verified: no horizontal overflow at 390 px on landing and auth pages), no information by colour alone.

### 8.1 Accessibility review (Phase 8C, 05/12/2026)

An automated review with axe-core 4.10.3 plus scripted keyboard checks in Chromium. **This is not a full WCAG audit.** Automated tools find only part of the problems. Manual testing with screen readers (NVDA, VoiceOver, TalkBack) and with disabled users is still needed before launch (LAUNCH_REMINDERS.md).

**What was checked**
- 65 pages (public, auth and every module) in four modes: desktop light, desktop dark, phone (360 px) light, phone dark. Rules: WCAG 2.0/2.1 A and AA, plus WCAG 2.2 AA.
- About 20 detail pages and states: checklist run, task, handover, maintenance job, audit, stocktake, event, staff profile, dish; the sign-in error, open Action Centre panels and open rota panels.
- 59 app pages and 4 public pages at 320 px (WCAG 1.4.10 reflow).
- Keyboard: the first Tab reaches "Skip to main content", which moves to `#main`. Tabbing through five main pages found no focused element without a visible focus ring. Rota "Record leave" and "Build week" are native modal dialogs: focus stays inside and Escape closes them, returning focus to the button. The rota cell menu opens from the keyboard, Tab moves into it, and Escape closes it and returns focus.
- Forms already link errors to fields (`aria-invalid`, `aria-describedby`); error messages use `role="alert"`, other messages `role="status"`.

**What was fixed**
- Contrast (WCAG 1.4.3), 234 elements on 25 pages: light `--warning` #865810, `--info` #2b6399, `--accent` #21a397; dark `--primary` #2bb5a9 (hover #3cc2b6); new `--danger-foreground` so the destructive button meets 4.5:1 in dark mode (white on light red was 2.5:1).
- Wide tables can now be scrolled by keyboard (WCAG 2.1.1): new `TableScroll` component (a labelled, focusable region) used for 23 tables in 17 files.
- Target size (WCAG 2.5.8): rota tool links are at least 24 px tall.
- Reflow at 320 px: the rota "Show" switch no longer overflows (smaller padding, icons hidden on phones).

**Result:** 0 axe violations and no sideways scrolling on every page and mode above.

**Known limits:** drag and drop on the rota board has keyboard alternatives (cell menu, shift page) but needs a manual review. Charts give their numbers in text or tables, but a screen reader check is still needed. PDF and Excel exports were not checked.

## 9. Open items

- Run the axe page scan (§8.1) in CI rather than by hand.
- Validate employee mobile flows with real staff in Phase 3.
- Trademark check of the "Taventra Hub" name and mark before launch.

### App layout (Stage 2, 07/12/2026; superseded by the N2 shell below)
Superseded by the N2 shell: from 768px see Stage N2.2 (navy sidebar, icon rail and top bar), below 768px see Stage N2.3 (navy phone header and flush bottom bar; sign-out is in the account menu). Kept for history; where it differs, N2.2 and N2.3 win.
- **Sidebar:** replaced by top tabs in Stage 2b (below).
- **Top bar (desktop):** see Stage 2b. The 44px pill jump box stays in the top bar from 768 to 1023px; notifications are a round 44px button with a solid red count (`danger-solid`).
- **Phone header:** white band with a line under it; the property pill takes the free width; search, notifications and sign-out are round 44px buttons.
- **Phone tab bar:** floats 12px in from the sides and 14px above the bottom (plus the safe area), 66px high, 22px corners, deep shadow; the current tab is a turquoise pill; counts are ink pills. Tab labels are 11px with no side padding so "Approvals" and "Overview" fit at 360px. The rota save bar sits above the tab bar on phones. Page content and toasts sit above it (`main` bottom padding and the notice stack use `6.5rem` plus the safe area).
- **Shell pages:** More, Search, Notifications and Me have no business-name line under the title. They use the N1 list rows (`ListRow`/`ListRows`: 20px frames, 56px rows, a tinted icon circle, teal chevrons) and 20px cards. More lists the menu pages (`NavRow`) under eyebrow group headings, with a "Find a page" box (`SearchField`) that filters as you type; Search groups results under eyebrow headings. An unread notification has a bold title, an accent icon circle and the word "Unread" (an accent pill from 640px; on phones a `bg-primary` dot, teal at 5.8:1 since turquoise on white is under 3:1, with the word for screen readers). Me opens with a summary card (initials, name, role, where you work). The theme switch and sign-out share `PreferencesCard`: a pill track of 44px options with the choice in ink.

### App layout (Stage N2.2, 08/12/2026): navy sidebar, icon rail and top bar
Supersedes Stage 2b below for widths of 768px and up (`src/components/app-shell/`). Phones (below 768px): see Stage N2.3.
- **Breakpoints:** 1280px and up, the navy sidebar (`Sidebar`, 262px); 768–1279px, the icon rail (`NavRail`, 72px); below 768px, the phone header and bottom bar. Both columns are flush left, full height and sticky (`h-dvh`), and hidden in print. No outer frame: the top bar and the page sit on `--ground` beside them. The demo banner is the first row of the content column, above the top bar.
- **Sidebar:** `--sidebar` (#102C40 light, #06141F dark) with `--sidebar-foreground` text. Brand at the top: the current logo mark with "Taventra" and a turquoise "Hub" (`Logo tone="sidebar"`). Then one `nav` ("Main"): Overview, the groups and the single pages, from `NavModel`. A group is a disclosure button (icon, label, muted chevron, `aria-expanded`, `aria-controls`); the group holding the current page starts open (and opens when you reach one of its pages), the others toggle; its pages are indented rows without icons. Rows are 44px, 12px corners, 15px medium (group pages 36px, 14px); hover is `sidebar-foreground` at 10%. The current page is a turquoise pill (`--sidebar-active`) with navy text and icon and `aria-current="page"`. The Approvals count is a `danger-solid` pill with the count also read out.
- **Sidebar foot:** the menu scrolls on its own (`overflow-y-auto`); while pages are hidden above or below, a 40px fade in `--sidebar` shows at that edge (`data-scroll-cue`, decorative and `aria-hidden`, driven by scroll position and size changes; no transition with reduced motion). The foot stays at the bottom behind a 15% `sidebar-foreground` line and is compact: Properties & departments, Settings & permissions and Help (new tab, announced) as 36px rows with 18px icons (above the 24px WCAG 2.2 target minimum; the focus ring is unchanged), inside the Main navigation; then, after the navigation, the person's 32px initials circle (turquoise, navy text) with name (14px) and role (12px, `--sidebar-muted`), truncated with the full text as a `title`. The account menu, theme switch and sign-out stay in the top bar. With the menu's 44px rows and 36px group pages, Approvals stays in view at 1440×900 with the largest demo group (Operations, five pages) open.
- **Icon rail:** 48px icon buttons (12px corners) with the name in sr-only text and as a tooltip (Radix `Tooltip`, ink on hover or keyboard focus). Overview, one-page groups, single pages and the foot are links. A group is a Radix `Popover` fly-out of its pages: Enter or Space opens it and focuses the first page, the arrow keys, Home, End and Tab move through it, Escape closes it and returns focus to the icon, a click outside closes it, and it closes after a page opens. The group icon holding the current page is lit turquoise with `aria-current="true"`.
- **Focus on navy:** both columns set `[--ring:var(--accent)]`, so the 3px focus ring is turquoise on navy.
- **Top bar (768px up, 80px, `bg-surface` with a line under it):** the property picker (a long name is cut short with the full name as a `title`), today's date with a calendar icon, the round search button (jump box popover), notifications and the account menu. The old top tabs (`top-tabs.tsx`) and the date and picker row under the top bar are gone.
- **Page:** `main` up to 1280px wide, 32px side padding, 32px top padding from 768px.
- **Header height token (N2 fix pass):** `--app-header-h` in `globals.css` is 4rem (the 64px phone header) below 768px and 5rem (the 80px top bar) from 768px. Both headers take their height from it (`h-(--app-header-h)`), and sticky page parts under the header use it as their offset (`top-(--app-header-h)`: checklist and audit progress; the rota stats panel from 1024px adds 1rem).

### App layout (Stage N2.3, 08/12/2026): navy phone header and bottom bar
Supersedes the Stage 2 phone header and tab bar below 768px (`phone-header.tsx`, `phone-bar.tsx`, `phone-tabs.ts`).
- **Phone header:** `--sidebar` navy, 64px and sticky (its height is `--app-header-h`, which sticky page parts such as a checklist's progress use as their `top`): the current logo mark with "Taventra" and a turquoise "Hub" (`Logo tone="sidebar" compact`, 18px), then round 44px search, notifications (red count, over 9 reads "9+") and the account menu (initials in an outlined circle; the menu adds **Me**, since phones have no Me tab; its panel ends 8px above the bottom bar and scrolls inside on short phones, and the header stacks above the bar). Under it, a navy strip with the property picker (`tone="navy"`: light text on a translucent pill, turquoise initials chip; truncated with the full name as a `title`) that scrolls away with the page. The demo banner stays above both. The turquoise focus ring is set on each navy control (`[--ring:var(--accent)]`), not on the header, so the account menu's white panel keeps the dark ring.
- **Bottom bar:** flush with the bottom edge, `bg-surface` with a line above, 72px plus the safe area. Up to five tabs from the menu model (`phoneTabs`): Overview; Briefing (the first page of the Briefing group: Briefings, otherwise Today, otherwise Manager Assistant; labelled "Briefing" only for Briefings, otherwise with its page's own label; left out when the group is empty); Tasks, or "Action Centre" without the Tasks module; Approvals (anyone with it in their menu, with the `CountPill` count) or, for everyone else, Rota; More. The main column is capped at 1280px except on the data-dense pages in `wide-routes.ts`, which use the full width. Each tab fills its share of the width (66px at 360px) and is 60px tall; labels are 11px (12px from 400px) and may wrap to two lines. The current tab is `bg-primary` with `text-primary-foreground` (teal with white text in light, 5.8:1; the brighter dark-mode teal with navy text, 9:1) and `aria-current="page"`; any workspace page without a tab of its own lights More with `aria-current="true"` (the section, not the page). Board order is Overview, Briefing, Approvals, Tasks, More; the app uses the brief's order (Tasks before Approvals).
- **Never covers content:** `main` keeps `6.5rem` plus the safe area of bottom padding (bar 4.5rem plus 2rem), and the rota save bar and toasts sit at `6.5rem` plus the safe area below 768px (`md:` resets them where the bar ends), so the last item on a page is always above the bar (e2e: `design-reference.spec.ts`).
- **Count pill:** one `CountPill` (`count-pill.tsx`, over 99 reads "99+", `aria-hidden` with the count in the link's words): red `danger-solid` in the sidebar, the rail and the phone bar; `tone="ink"` on the More and Me rows.

### App layout (Stage 2b, 07/12/2026): top tabs and the floating panel (superseded by N2.2 above)
- **Ground and panel:** the page ground is `--ground` (a flat colour since Stage N1: cool light grey #F1F5F8 light (mint #E8F7F3 until 09/12/2026), navy #0A1C2A dark). From 1024px the app sits in one panel: `bg-frame`, up to 1320px wide, 32px corners, `shadow-frame`, 16px from the window edge (24px from 1280px). Phones have no panel. Cards are borderless with `shadow-card`; dark mode keeps a faint `--card-edge`. `PageHeader` titles are 30px (26px on phones), weight 600, −0.025em.
- **Top bar (desktop, 80px):** logo mark (full logo from 1536px), the tabs centred, then a round 44px search button, notifications and the account button.
- **Tabs:** 40px pills with 14px text and 12px side padding. Overview, then each group (since N2.1: Briefing, Operations, People, F&B, Rooms, Safety & Compliance) as a button with a chevron, one-page groups as links, then the single pages (Tasks, Approvals with an ink count pill, Reports) as links. Empty groups are hidden. The current page's tab, or the group tab holding it, is a turquoise pill with dark ink; `aria-current="page"` sits on the link itself, and the group tab (or More) holding it has `aria-current="true"` so the current section is announced while its panel is closed. Group panels are disclosures (`aria-expanded`, `aria-controls`, a list of links with icons), not ARIA menus: one opens at a time, Escape closes it and returns focus to its tab, a click outside or tabbing away closes it.
- **1024–1279px:** the first three group tabs show; the rest fold into a "More" tab whose panel lists their pages under the group names (`VISIBLE_AT_LG`). From 1280px every tab shows.
- **Search:** the round search button opens the jump box in a 420px popover; Ctrl K (⌘ K) opens it and focuses the field. Escape first closes the list or clears the field, then closes the popover.
- **Context row:** under the top bar on desktop: today's date in words (London) on the left, the business picker on the right. Phones keep the picker in the header.
- **Account menu:** theme, security, legal, then Properties & departments, Settings & permissions and Help (moved from the old sidebar foot), then switch business and sign out.

### Hero cards and turquoise touches (Stage 3, 07/12/2026)
- **Hero card (`HeroCard`, `src/components/ui/hero-card.tsx`):** one per page, at the top of the content, holding the page's single most important number. Solid `bg-hero` with `text-hero-foreground` (dark ink, never white), 22px corners, title 15px weight 600, figure 52px (40px on phones) weight 600 with -0.03em tracking, an optional unit ("of 12"), an ink or `danger-solid` pill, one note line and an optional period pill. The top-right corner is cut out with a mask (`.hero-notch`), so the ground shows through, and a round 44px arrow link sits in the notch with an `aria-label`. A zero keeps the card and says so in words (`zeroNote`). Every figure comes from data the page already loads; the sums live in `src/core/hero-figures.ts` (tested).
- **Where:** Today (Checks to do today), Approvals (Waiting for you, "N+" when a kind reaches its list limit; largest kind as the note), Food safety temperatures (Not checked yet, with a Today pill; out of range in the last 7 days), Rota (Changes to publish / Week published), Reports (Checklists completed for the chosen period), Maintenance (Open jobs, overdue), Stock (Low or out), Events (Upcoming, next event), Audits (Audits to do: due in the next 7 days, overdue or started; overdue). Where the page had the same figure as a tile, the hero replaces it.
- **Title:** the card title is an `h2`, so screen readers can jump to it. The Overview has no hero card since N3.2: the open count is the Key Priorities count line (a link to the Action Centre), with no count sentence under the greeting, and the full list below is titled "Open items".
- **Overview:** (N3.1, 08/12/2026; header and tiles replaced 09/12/2026) from 768 px the greeting (30px, 38px from 1280 px, weight 600) and a one-line subtitle sit in white over the person's chosen header background, a 300px band behind the top of the grid; "Change background" and "Dashboard settings" are glass pills on the right. Below 768 px a navy hero continues the phone header with the same background in its phone shape, the date, the page title, the greeting, two 44px glass icon buttons and the area tiles (Rooms, F&B, People, Safety: glass tiles, 84px, `bg-sidebar-foreground/[0.13]` with `backdrop-blur-md`, a light edge, an inner highlight and a drop shadow, the icon in a 38px turquoise disc, the name in white; each opens the first page of that group in the person's menu; a hidden group has no tile; no figures).
- **Header backgrounds:** nine drawn SVGs in `public/backgrounds/` (`{id}-wide.svg` 1440×300, `{id}-phone.svg` 390×330), generated by `scripts/backgrounds/generate.py` (seeded, so the files do not change unless the script does); the list is `HEADER_BACKGROUNDS` in `src/components/brand/header-backgrounds.ts`. They use the Sunrise colours and mixes of them (24/12/2026): dark plum, mauve and rose where text sits, and peach and cream only at the far right and the top right of the wide shape, where there is none; the phone shape is dark all over. Text on them is always white: after any change to a scene, measure white against the lightest pixel in the text area and keep it at 4.5:1 or more. Shown with CSS `background-image`, never `<img>`, and hidden when printing. A person's own photo (part 2) is drawn under a dark shade made from `var(--sidebar)` with `color-mix` (90% at the text side, 72% at 55%, 30% at the far side, plus an even 45% veil in the phone shape), built by `headerBackgroundImage()`, so white text stays readable on any photo. The Manager Assistant card uses the assistant surface (`AI_SURFACE`) with the board's waves (`--ai-wave-1`, `--ai-wave-2`), the AI chip and the Practice mode label; its main action is the ink "Open Briefing" button, beside the assistant-style Ask Manager Assistant button. It replaced the header's Ask pill (same gate). The date shows once: in the top bar from 768 px, in the hero below. (N3.2, 08/12/2026) The KPI row is the Operational Health ring card (1.62fr; from 09/12/2026 the approved score: a `chart-track` ring with an arc in the status colour, the whole percentage in the middle, the status in words in a tinted pill (90+ On track `success`, 75–89 Needs attention `warning`, below 75 At risk `danger`), the change as "+4 pts vs last week" only when both weeks have a score, and the line saying it is not an inspection rating; with no score, "No data yet" and an empty ring, never 0% or 100%) and four white figure cards (StatTile stacked and centred, 20px corners; a missing figure is a word, never a sample number). Then Key Priorities (top three Action Centre items as `ListRow`s, tone by severity) beside Today's Plan (time, icon, title; events on `warning-tint`; done checks a ticked `success-tint` circle); then Operational Health by Area (11px `chart-track` tracks filled in the status colour, the percentage at the end; "Not enough data yet" below 5 due items, "No data" with none) beside the Covers Forecast (`BarChart` per day with weekday labels, today highlighted, a "Total" chip). The board's section titles keep its capitals (Key Priorities, Today's Plan, Covers Forecast, On Shift). The full "Open items" list stays below; its rows are borderless, with Critical as a solid red pill.
- **Section tabs:** pills; the current section is turquoise with dark ink and keeps `aria-current="page"`. Segmented switches (Open/Snoozed, the Reports property switch, list views) stay ink, so the two kinds look different.
- **Charts:** periods ("Today", "Last 7 days") are pale turquoise pills (`bg-tint text-tint-foreground`); bars stand on pale ghost tracks (`--chart-track`, never `--tint`, which is below 3:1 under `chart-line`); the covers line and its area use `--chart-covers` (yellow, at least 3:1 on the card in both themes); the food safety score is a row of ten pills (one per 10%) with the figure written above. The Reports period pills mark the chosen period in turquoise.

### Assistant, briefings and handovers (Stage 4, 07/12/2026)
- **Assistant surface in use:** the Ask and Copilot question box is the `AI_SURFACE` panel (gradient border, `SparkMark`, "Manager Assistant" heading). The mode note sits inside it as one quiet line with a Practice or Live pill; it keeps the AI notice link and, for people with `assistant.manage` in Practice mode, the settings link. Example questions are tint pills that fill the box; the Ask button is `accent`. Answers use soft `bg-surface-muted` sections, sources are pills, and a safety answer keeps its warning title in words. The gradient border is used nowhere else.
- **Linked questions (`?q=`):** a link may pre-fill the Ask or Copilot box (trimmed, cut to 500 characters, by `linkedQuestion()`); it is never sent by itself. Briefings use it for "Ask the assistant about this briefing", shown only when `gates.copilot` holds (module on and `assistant.copilot`, as the Copilot tab).
- **Reading view:** long text people read (briefing bodies, handover summaries, handover issues) is 16px with 1.75 leading and lines no longer than 70 characters (`max-w-[70ch] text-base leading-7`).
- **Heroes:** Briefings (To read: briefings that need confirming and that you haven't read, arrow to today's, else the latest missed, else the next upcoming (`firstToRead`); zero "You've read every briefing") and Handovers (Open issues, "50+" at the list's limit, red "N urgent" pill, "N+ urgent" at the limit, arrow to `#open-issues`). The Assistant pages, forms and detail pages have no hero.
- **Lists:** the assistant log, briefings (grouped Coming up / Today / Earlier), "Read by", open issues and recent handovers are `ListRows`. Status is a tone plus a word: unread briefings orange with "To read"; urgent issues red, important orange, normal neutral, with the severity word leading the meta line; handovers "Awaiting acknowledgement" or "Acknowledged". Handover issues on the detail page need their full text and actions, so they use the `ListRows` frame with a two-line row and `LIST_ICON_TONE`; their actions are pills, 44px tall on phones. The assistant log uses `ListRow` with `fullTitle`, which wraps the title and meta instead of cutting them, because a logged question has no other page.
- **Heroes and failed reads:** a hero is hidden when any read it summarises failed (`allLoaded()`), so it never says "You've read every briefing" or "0 open issues" on missing data. A person's own briefings never count as "To read": authors cannot confirm them, and the Action Centre leaves them out too.

## Navigation and charts (plan 3, 06/12/2026)

- **Side menu:** replaced by top tabs (Stage 2b, above).
- **Jump box:** an ARIA 1.2 combobox; Ctrl K (⌘ K) focuses it unless another field has focus; the key hint uses `rounded-sm`.
- **Account menu:** a round ink button with initials opens a panel (theme, security, legal, workspace pages, switch business, sign out).
- **Charts:** server-rendered SVG in `src/components/charts/` (bar, line, grouped bar, gauge), always with `role="img"`, an `aria-label` summary and a "Show as a table" `<details>`. Ordinary bars use `fill-foreground`, today's bar `fill-accent`; the rooms chart uses foreground, accent and sea-glass series. Foreground and accent are at least 3:1 on the surface in both themes (tested). Departures (sea-glass) against the other two series is not 3:1 in dark mode, so the legend, gaps and the table carry the difference. Never use colour alone: "Today" is written, values are text.
- **Arbitrary sizes kept** (no scale equivalent): `text-[11px]` and `text-[13px]` (menu, badges, calendar and list text), `text-[26px]` and `sm:text-[28px]` page titles, `size-[30px]` calendar avatar, `ring-[5px]` glance halo, `w-[360px]` jump box, `w-[420px]` search popover, `max-w-[1320px]` and `rounded-[32px]` app panel, `max-w-[240px]` gauge and `max-h-[260px]` chart.


### Work queues: Action Centre, tasks, issues and approvals (Stage 5, 07/12/2026)
- **Urgent rows** (Overview treatment): critical is the solid red `critical` Badge; an overdue row has a red icon tone, a `bg-danger/8` tint on task rows and the words "Overdue · 3 h late"; "Escalated" and "Done" are always words. Colour is never the only signal.
- **How late:** `lateBy(due, now)` in `src/core/late-by.ts` gives "under 1 h" below an hour, whole hours below 48, then days; nothing when not overdue or with no due time. `overdueLabel` turns it into "Overdue · 3 h late" from `common.late`. In the Action Centre only kinds whose time is a real deadline (`DEADLINE_KINDS` in `src/core/action-centre.ts`) can be late; for the rest the time is when the item started, so it is never called late.
- **Row helpers:** `actionRowView` (Action Centre), `taskRowView` (`src/modules/tasks/row-view.ts`) and `issueRowView` (`src/modules/incidents/row-view.ts`) decide tone and pill in one tested place.
- **Heroes:** Action Centre "Open items" (property scope, red "N urgent" for severity 1); Tasks "My open tasks" (Mine view, red "N overdue"); Issues "Active issues" (manager Active view, "N critical", "1000+" at the read limit). All come from `queueFigures` and hide when their read failed. Detail and form pages have no hero.
- **Filter chips** use the section-tab pill style (chosen one turquoise, `aria-current` kept, chips wrap). Issues moved from the ink segmented switch to `LinkTabs` in N5.
- **Approvals:** each kind is a section with an `h2`, its icon once and a count pill, then `ListRows` of two-line rows with decision pills; every field (send-back note, leave note, availability checkboxes and note) is kept. Phone targets are 44px (`h-11 sm:h-9`).
- **Detail pages:** text in the 16px reading view (70 characters a line), details in a soft `bg-surface-muted` panel, comments on `ListRows`, actions as pills.

### Page stage N4: Briefing and Assistant (navy boards, 09/12/2026)
Supersedes Stage 4 above where they differ.
- **Assistant card:** the Ask and Copilot question box uses the Overview card's look: `AI_SURFACE` with `shadow-card`, `AssistantWaves` (the board's mint waves, decorative, bottom right), `AssistantMark` (turquoise sparkle in a white circle with a soft ring), the title with `AiLabel` and `ModePill` (the answer mode in words: "Practice mode" or "AI answers are on"). `SparkMark` remains only on `AssistantPanel`. The mode note (`ModeBanner pill={false}`) is full width under the title on phones and lines up with the title from 768px; its links are 44px tall. The submit button reads **Send** (accent, full width on phones, 44px). No microphone until decision V1.
- **Answers:** paragraphs are 16px with 1.75 leading and at most 70 characters a line, like briefings.
- **Honest failed reads:** a failed read says it could not be loaded (`Alert` danger), never an empty state or a 0: briefings, read-by, open issues, recent handovers, handover issues, the assistant log and assistant usage ("Unavailable" tiles).
- **Back links:** `PageHeader`'s back link is 44px tall (`inline-flex min-h-11 -my-3`); the negative margin keeps the spacing.

### Page stages N5–N8 (navy boards, 08/12/2026)
- **`SectionHeading`** (`src/components/ui/section-heading.tsx`): the `h2` of a page section at the card-title size (18px semibold), optional tinted icon, count pill, description and an action that wraps below on phones. Replaces the old `text-lg font-extrabold` section titles.
- **`ListRow` `status`**: the row's status word as a pill before the chevron (Critical solid red, Overdue, High…). Urgent rows always carry it, so the tone is never the only signal; the Overview Key Priorities rows use it too.
- **View switches** (changing the view of one page: Mine/Team/Done, Active/Resolved, Upcoming/Past, This property/All properties, the report periods, the rota Week/Day/Fortnight/Month switch, stock filters) are `LinkTabs`: turquoise chip with a navy outline on a soft pill track, 44px on phones. **Section tabs** (pages of one area, including Settings via `SettingsNav`) are turquoise pills without a track. No page view switch uses ink any more. Ink (`bg-ink`) is still used outside view switches: the theme switch, the rota drag ghost, the `ink` button variant, the hero-card arrow (`hero-card.tsx`), the shell count pill (`count-pill.tsx`), the account-menu button (`account-menu.tsx`), the shell controls (`shell-controls.tsx`), the nav-rail tooltip (`nav-rail.tsx`) and the avatar on My profile (`me/page.tsx`).
- **Card look for working panels:** checklist and audit question boxes, rota toolbars and panels, stock tiles and admin tiles use the card classes (`bg-surface shadow-card rounded-[20px] border border-(--card-edge)`). Nested bordered lists inside a card use the 16px list radius (`rounded-md`).
- **Selected tiles** (choice tiles, `CheckboxTile`) fill with `tint`; in-card link rows hover on `surface-muted`.
- **Print:** the dark token blocks apply on screens only, so every printout uses the light tokens. On-screen previews of print and poster pages sit in `.paper`, which restates the light values (tested to match `:root`).
- **Standalone titles** (auth, onboarding, invite, verify, account) use the page-title size: 26px, 30px from 640px, semibold.
