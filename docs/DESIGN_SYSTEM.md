# Design System — "Modern Enterprise"

_Last updated: 06/12/2026 · Status: **adopted** (owner approved the palette on 01/12/2026; implemented in `src/app/globals.css`, Stage A of the redesign)_

Full proposal with mock-ups: `docs/design/experience-proposal-2026-12.html`. The logo and product name are unchanged.

## A. Colour tokens (current)

| Token | Light | Dark | Use |
|---|---|---|---|
| background | #F4F6F8 | #101A29 | Page |
| surface | #FFFFFF | #1B293B | Cards, tables, inputs |
| surface-muted | #EDF1F5 | #22344B | Hover, quiet fills |
| border | #E2E8F0 | #344357 | Dividers, card edges |
| input | #7D8CA3 | #6B7C93 | Form control edges (≥3:1, WCAG 1.4.11) |
| foreground | #172435 | #F1F5F9 | Text |
| muted-foreground | #5A6A7E | #A8B6C7 | Secondary text (#64748B fails 4.5:1 on #F4F6F8) |
| primary | #14263D navy, white text | #2BB5A9 teal, #101A29 text (lightened from #1C9B91 on 05/12/2026 so teal text passes AA on dark cards) | Primary buttons, links |
| accent | #21A397 (from #1C9B91, 05/12/2026: 4.9:1 as text on the navy band) | #1C9B91 | AI, active nav, focus ring, progress, highlights |
| accent-text | #137A71 | #3CC2B6 | Teal used as text or small icons |
| ink (navigation) | #14263D | #0D1725 | Landing-page hero and dark bands (the app sidebar is white since 02/12/2026) |
| success / warning / danger / info (text tones) | #127250 / #865810 / #B23B3B / #2B6399 (warning and info darkened 05/12/2026 to pass AA on their own tinted badges) | #4CC895 / #E8B45C / #F08585 / #79AEE3 | Status text, always with an icon and words |
| logo-plate | #FFFFFF | #FFFFFF (same on purpose) | Plate behind vendor logos on /integrations, so dark logos stay readable in dark mode (06/12/2026). Always with a `border` edge |
| table-head | #F4F7FA | #22344B (= surface-muted) | Table header band (`TableHead`), 06/12/2026 |
| tint | #E7F5F3 | #173A3E | Soft teal wash: active tabs, hovered table rows, round icon holders (`IconCircle`), 06/12/2026 |
| tint-foreground | #0F5F58 | #8FE0D6 | Text and icons on `tint`; 4.5:1 or better in both themes (checked in `src/lib/contrast.ts` tests) |
| leave (text tone) | #6B3FA8 | #B79AF0 | People on leave (rota, dashboard); badge tone `leave`, always with words. 6.4:1 on its 8% tint (5.7:1 over `--surface-muted`); every badge tone is tested at 4.5:1 or more on both surfaces in `src/lib/contrast.test.ts` |
| sea-glass | #8FD3CB | #8FD3CB (same on purpose) | Landing page only, on navy surfaces (eyebrows, device accents); never on light backgrounds (06/12/2026) |
| navy-deep | #0E1B2C | #0E1B2C (same on purpose) | Landing page only, the dark end of the navy gradient bands (06/12/2026) |

The approved semantic fills (#16845B, #D99A32, #D65353, #4285C5) are too light for small text on white (2.4–4.0:1), so text uses the darker tones above. White text on teal is 3.4:1, so light-mode primary buttons are navy.

### Department colours (rota, 02/12/2026)
Nine colours a business can give each department: teal, blue, violet, pink, red, orange, amber, green, slate (shown as "Grey").
- **Tokens:** `--dept-<name>` in `globals.css`, with lighter values in dark mode. Light values have at least 3:1 contrast against white.
- **Use them only for edges, bars, swatches and light tints** (the `.dept-<name>` class plus `dept-edge`, `dept-tint` or `dept-swatch`).
- **Text stays in `--foreground`**, so it never depends on the colour, and the department name is always shown with the colour (never colour alone).
- Tints print, using `print-color-adjust: exact`.

### Landing page colours (06/12/2026)
The landing page uses the light palette with navy bands in both themes. All of its colours are in `src/components/marketing/landing.module.css`:
- **Page root (`.page`):** re-declares every themed token from `globals.css` with its exact light value, so a saved dark theme cannot darken the page. Shared components such as `Logo` and `Button` read these values inside the page. When a token changes in `globals.css`, change it here too.
- **Device drawings:** hardware colours (graphite, black glass, aluminium) are `--hw-*`.
- **Inside device screens:** fixed colours are `--screen-*`.
- **Landing-only tokens:** `--sea-glass` and `--navy-deep` in `globals.css` (see the tokens table), used only on navy surfaces.
- **Marketing devices:** the phone, laptop and tablet drawings on the landing page are CSS in `DeviceFrame` (`src/components/marketing/`), generic hardware with no logo or product name; the app screens inside them are live HTML.

## B. Type, shape, theme (current)

- Inter only, with system sans-serif fallback. Sizes: page title 26px/700, section 17px/600, card title 16px/700, body 14px, secondary 12px, table 13px, KPI (`StatTile` value) 26px/700; staff mobile body 16px.
- Radius (06/12/2026): `sm` 10px (inputs, buttons, tabs), `md` 12px (alerts, table header ends), `lg` 16px (cards), `xl` 20px (dialogs); `full` for labels and round icons. Cards have a 1px border and, in light mode only, `--shadow-md: 0 1px 2px rgb(11 26 46 / 0.05)`; dark mode uses the border alone (`--shadow-md: none`). Menus and modals have a stronger shadow.
- Focus: 3px teal outline, 2px offset.
- Theme: Light, Dark or System, chosen in the account menu (your initials, top right) or on the More page. It's saved on the device (localStorage `fbhub-theme`) and applied before first paint. Saving it to the user's profile comes later.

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
4. **Dark for brand, light for work.** Ink is used for the marketing hero, auth panel, footer and app sidebar; work areas stay on a light surface for legibility (the app sidebar has been white since 02/12/2026).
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
| `ink` / `ink-foreground` / `ink-muted` | `#16201F` / `#F4EFE9` / `#9AA7A5` | darker | Dark sections and sidebar |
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
| `PageHeader` (`components/app-shell`) | Title 26 px (28 px from `sm`) bold, muted description, actions on the same line on desktop and stacked on phones, teal back link, optional eyebrow. Every page title is an `h1` of this size, including the Settings layout |
| `IconCircle` | Round tinted icon holder, `tone` and `size` 34 / 44 / 52 px. The icon is decorative: pair it with visible text |
| `StatTile`, `StatTileRow` | One figure with icon, label, optional qualifier, pill and footnote. Put a `StatTileRow` (four tiles at most, a single row that never wraps, stacked below 640 px) inside one `Card` with dividers |
| `SearchField` | Input with a leading search icon and a visible label (visually hidden where the design shows none). The caller supplies the translated label |
| `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` | Built on Radix, so arrow keys, roles and focus are correct. `variant="segmented"` (soft teal active pill) for switching views; `variant="underline"` (teal underline) for page sections; `count` shows a number chip. The overview's Needs you now list uses both variants (Open and Snoozed, then the area tabs); the tab list is `relative` so the screen-reader-only counts stay inside it |
| `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableRowHead`, `TableCell`, `ItemCell` (`data-table.tsx`) | Light header band with rounded ends, sentence-case 12 px headings, row dividers, soft teal hover. `ItemCell` is a round icon, a bold first line and a muted second line. Use inside `TableScroll`; use `TableRowHead` for a row's first cell so screen readers read the row header. Tables not yet converted are listed above |
| `TableScroll` | Wraps wide tables so only the table scrolls sideways, never the page |
| Sidebar (desktop) | White surface, nav items with a teal active mark; organisation switcher as an outlined control |
| Bottom tabs (mobile) | Surface background, max 5 items, active in primary |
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

## Navigation and charts (plan 3, 06/12/2026)

- **Side menu (List style):** pinned items (Overview, Today, Approvals), then groups as buttons with `aria-expanded` that open a list of pages (indented 40 px with a hairline left border), then the foot (Properties & departments, Settings & permissions, Help). Item text 13 px; icons `size-4.5` (18 px); the top row of the sidebar and the top bar are `h-19` (76 px) on desktop. Open groups are remembered in `localStorage` (`fbhub-nav-groups`); the page works without it.
- **Jump box:** an ARIA 1.2 combobox in the top bar; Ctrl K (⌘ K) focuses it unless another field has focus; the key hint uses `rounded-sm`.
- **Account menu:** a round ink button with initials opens a panel (theme, security, legal, switch business, sign out).
- **Charts:** server-rendered SVG in `src/components/charts/` (bar, line, grouped bar, gauge), always with `role="img"`, an `aria-label` summary and a "Show as a table" `<details>`. Ordinary bars use `fill-foreground`, today's bar `fill-accent`; the rooms chart uses foreground, accent and sea-glass series. Foreground and accent are at least 3:1 on the surface in both themes (tested). Departures (sea-glass) against the other two series is not 3:1 in dark mode, so the legend, gaps and the table carry the difference. Never use colour alone: "Today" is written, values are text.
- **Arbitrary sizes kept** (no scale equivalent): `text-[11px]` and `text-[13px]` (menu, badges, calendar and list text), `text-[26px]` and `sm:text-[28px]` page titles, `size-[30px]` calendar avatar, `ring-[5px]` glance halo, `w-[3px]` active marker, `w-[72px]` collapsed menu, `w-[360px]` jump box, `max-w-[240px]` gauge and `max-h-[260px]` chart.
