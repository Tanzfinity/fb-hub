# UI redesign: landing page, sidebar and dashboard (design)

Status: Part 1 (landing page) built 06/12/2026 and awaiting the owner's review; mockups approved by the owner on 06/12/2026 (landing, sidebar, dashboard); `Dashboard-Final` and Part 4 (shared pieces) added 06/12/2026 and await approval before planning; Part 4 built 06/12/2026 (shared pieces, plan 2). Part 2 List style and the Part 3 layout (fixed) built 06/12/2026 (plan 3); Rail and Search styles, menu style choice, shortcuts and customise mode follow in plan 4 with `member_preferences`.
Mockups: design canvas https://claude.ai/artifact/WW2Pa4nPJZcWFu2v5pUjZY (boards `Landing-Premium*`, `Sidebar-Final`, `Dashboard-Final` (layout, replaces `Dashboard-Combined` as the visual reference; customise mode is still as on `Dashboard-Combined`) and `Shared-Pieces`) and the full-page landing preview https://claude.ai/artifact/FFsUTo43A74zuciz54MU5M. The mockup HTML is the visual reference; this document is the specification.

## Intent and why

Taventra is a commercial SaaS and the landing page is the first thing every prospective customer sees; the owner wants it to read as premium enterprise software. Inside the app, the Operations group of the sidebar has grown to 17+ links in one list, and the dashboard shows one fixed set of widgets for the whole business. Managers work differently (a duty manager on one property versus an owner across several), so each manager should be able to choose how the menu looks and what the dashboard shows.

## Goals

1. **Landing page** (`src/app/page.tsx`): same sections and copy as today, redesigned in the approved premium style with a built-in animated dashboard preview, modules shown as tabs by job, and an animated "start small" panel.
2. **Sidebar**: all pages sorted into fixed job groups; three menu styles (List, Rail, Search and shortcuts) chosen per person.
3. **Dashboard**: dashboards A and B combined into one, with an "All properties / one property" switch and a customise mode where each manager shows, hides, orders and sizes cards, starting from preset layouts.
4. **Shared pieces** (added by the owner, 06/12/2026): restyle the shared building blocks every page uses (cards, buttons, labels, inputs, page header, tables, tabs, search box, key-figure tile, empty state, alert) so the whole business account matches the new dashboard without redesigning each page.

## Non-goals

- No page-by-page layout redesign beyond the landing page, sidebar and dashboard. Other pages only pick up the shared pieces; rearranging them (Today, Action Centre, rota, food safety, reports) is a later phase, designed and approved page by page.
- No change to the phone bottom tabs (`buildStaffTabs`, `buildManagerTabs`) or to staff home.
- No new permissions model, no new modules, no change to what data any person may see.
- No customer quote or testimonial section (owner, 06/12/2026: do not add one).
- No marketing analytics, A/B testing or third-party animation libraries.
- No new figures or claims on the landing page beyond those already in the en-GB messages.

## Anti-goals (a failure even if it works)

- A menu style or dashboard layout that shows a page or card the person could not open before. UI visibility is never the security control; RLS and server checks stay as they are.
- Animation that delays content, causes layout shift, or runs for people who ask for reduced motion.
- Dashboard customisation that slows the overview page (it already does one `workspace_context()` call plus parallel queries).
- Drag being the only way to reorder (fails WCAG 2.2 SC 2.5.7, Dragging Movements).

## Constraints

- CLAUDE.md rules apply: design tokens from DESIGN_SYSTEM.md / `globals.css`, all strings through next-intl (en-GB), WCAG 2.2 AA, 360 px with no sideways scroll, light and dark themes, Core never imports from a module, module access only through entitlements, new tables with RLS, grants and a SQL suite.
- Colours: the project palette only, navy `#14263d`, background `#f4f6f8`, surface `#fff`, ink `#172435`, muted `#5a6a7e`, teal `#21a397` (text `#137a71`), plus one new token, **sea-glass `#8fd3cb`**, used only on navy surfaces (labels, the hero rule, glows, module numbers). Owner rejected gold on 06/12/2026. A deep-navy shade `#0e1b2c` is added for the navy gradient.
- Typeface: the app's current font stays (Inter). The mockup used Manrope; the build uses Inter at the mockup's sizes and weights so marketing and app match. *(Builder's call recorded here; owner may override.)*
- The landing page stays a server component and must remain fast and fully readable without JavaScript.

## Approaches considered

**Saving each manager's menu style and dashboard layout**
- A. New table `public.member_preferences`, one row per person per business (chosen). Works on every device, can differ between businesses, and is private to the person.
- B. Columns on `profiles`. Rejected: profiles are visible to co-workers and are not per business.
- C. Browser storage. Rejected: the owner asked for the choice to follow the person to every device.

**Landing animations**
- A. CSS only (keyframes, `@property` counters), with one small client component for the module tabs (chosen). No new dependency, works with reduced motion, nothing blocks rendering.
- B. An animation library (Framer Motion or similar). Rejected: new dependency and bundle weight for effects CSS already covers.

**Reordering dashboard cards**
- A. Pointer drag on the card's handle plus "Move up / Move down" buttons and keyboard support (chosen). Meets WCAG 2.5.7; follows how the rota already does custom pointer drag (no library in the project).
- B. A drag-and-drop library. Rejected for now: one more dependency for a small list.

## Part 1: Landing page

Replace the body of `src/app/page.tsx`; keep its route, metadata, legal footer links and `CompanyDetails`.

Sections, in order (copy from `marketing.*` messages unless marked new):
1. **Header** on navy: logo, links (Product, Modules, Integrations, Getting started, anchors on the same page except Integrations), Sign in, primary button "Try the demo" (`/demo?start=1`). Links fold away below 640 px; the two buttons stay.
2. **Hero** on navy with a subtle navy-to-deep-navy gradient and a sea-glass glow: animated rule, eyebrow, H1 "Run every shift to your standard.", subtitle, buttons "Try the live demo" (teal) and "Request access" (outline), note. Right side: a **dashboard preview built in HTML** (not a screenshot) matching the approved dashboard: browser bar, rail with the new groups, greeting, four counters (arrivals, covers, on shift, checks done %) that count up, "Needs you now" alerts that slide in (pulse on the fridge alert), a 7-day bar chart that grows, and a phone that floats in showing the briefing with a "Read and confirmed" message. Figures are the Oakmere demo's. The preview is one image to assistive technology (`role="img"` with a full description).
Device frames (owner, 06/12/2026: "make them realistic images (real iphone)"): every preview sits in a realistic device drawn in CSS, so the app screens stay live HTML and accurate. A modern smartphone (graphite frame with side buttons, Dynamic Island-style camera cut-out, status bar with time, signal, wifi and battery, glass glare, home indicator, bottom tab bar); a laptop in a modern pro-laptop style (owner, 06/12/2026: as realistic as the phones, a little smaller; no logo): thin black bezel with a thin aluminium rim, a notch with the camera hanging into a desktop menu bar (app name, File, Edit, View, History; wifi, battery, "Sun 6 Dec 14:20"), browser bar reading "Taventra Hub", and a silver base with a finger notch. Size copies the current live landing page exactly (owner, 06/12/2026): lid 572 px wide with a 10 px bezel (8 px at the bottom), 552 x 337 screen, base 618 x 12 px (108% of the lid); on wider screens the hero is a 48 px gap with the device column fixed at 572 px; below 980 px the laptop is the full content width. The dashboard inside is laid out at a fixed design size and scaled with the screen (container query units), like a screenshot, so it never reflows or clips; a tablet (dark bezel, front camera, status bar). Generic hardware only: no Apple logo, and no product names in alt text or copy. One shared `DeviceFrame` component (`phone` / `laptop` / `tablet`, width set by a CSS variable) in `src/components/marketing/`. Hero phone 194 px wide (34% of the laptop, as live), 4% past the laptop's right edge, bottom aligned 64 px below the base; team phones 230 px, tilted -4 deg and +4 deg; below 980 px the hero phone is 200 px; below 640 px it is 122 px and team phones are 150 px.
3. **Facts cards** (owner, 06/12/2026): the three `facts.*` lines as white cards overlapping the bottom edge of the hero, each with a teal line icon (devices, no signal, shield), the fact as the title and one new supporting line: "Nothing to install. Your team signs in from the phone they already carry."; "Answers are kept on the phone and sent as soon as it reconnects."; "People see only what their role and department allow." Three columns on desktop, stacked below 980 px; they fade up once after the hero.
4. **For managers**: copy as today; right side a tablet showing "All properties": the two property cards (needs attention / on track) and a row of approvals waiting, repairs open and events this week.
5. **For your team**: two phones (temperatures, report an issue) built in HTML; copy as today.
6. **Modules**: new heading copy "Twenty modules, five jobs" (new message) over the existing title, with no intro line beside it (owner removed "Choose a job to see its modules…", 06/12/2026); **tabs by job**: Run the shift (checklists, tasks, briefings, handovers, issues, alerts), Food safety (temperatures, cleaning and deliveries, allergens, audits), People and pay (rota, time, pay, team), Property (maintenance, stock, events), Know-how and reports (procedures, assistant, reports). Each module row: number, title, body from `modules.items.*`. Rows fade in one after another when a tab opens. Accessible tabs (`role="tablist"`, arrow keys), implemented as a small client component; with JavaScript off, all five groups show stacked.
7. **"Start small" panel** on navy: new copy; five switches that turn on in sequence (looping, decorative, `aria-hidden`).
8. **Integrations card**: existing copy and button.
9. **Getting started**: the three `access.steps`.
10. **Closing call to action** on navy: `cta.*` copy, both buttons.
11. **Footer** on navy: name, `CompanyDetails`, the existing legal links.

Page width and hero height (owner, 06/12/2026: "make the height of the blue background smaller and fill up the whole page on desktop"): content runs to 1,600 px wide (side gutters max(5vw, 16 px)), so large desktop screens are filled. The hero is short: 28 px top padding, H1 38-64 px (3.2 vw) set in two balanced lines ("Run every shift / to your standard."), subtitle 17 px at most 46 characters per line, and the text block is vertically centred on the laptop. The laptop column is max(572 px, 46%) of the content width: never smaller than the live page's laptop, and larger on wide screens; the hero phone grows to 220 px from 1,600 px. Section headings may run to 26 characters per line so that, beside their tablet or phones, they sit in two lines.

Section typography (owner, 06/12/2026, "fit better and look cleaner"): section headings 30-42 px, line-height 1.12, at most 20 characters per line with balanced wrapping (no one-word last lines); lead text 17 px, at most 52 characters per line; feature lists use a small teal tick in a tinted circle instead of dashes, at most 50 characters per line; "How to get started" numbers sit in 44 px teal-outlined circles that fill on hover, with the teal rule above each step extending across on hover.

Motion rules: hero entrance animations run once on load, total under 3 s. Below the hero, section headings, lead text, list items, the tablet, the team phones and the steps fade and rise once as they scroll into view, using CSS scroll-driven animations (`animation-timeline: view()`) only where the browser supports them; elsewhere they simply show. All motion uses only `opacity` and `transform` (and the counter custom property), all disabled under `prefers-reduced-motion`, with counters showing their final number. Hover lifts of 1-3 px on buttons and cards.

Dark theme: the landing page uses the light marketing palette with navy bands in both themes (as now), with an explicit background.

The current marketing screenshots (`public/marketing/*.png`) are no longer used on the landing page; keep the files because the sign-in panel uses them.

## Part 2: Sidebar

**Groups** (one definition in `nav-items.ts`, replacing operations / knowledge / administration):

| Group | Pages (existing routes) |
|---|---|
| Pinned, no heading | Overview, Today, Approvals |
| Shift | Checklists & tasks, Briefings, Handovers & issues |
| Safety | Food safety, Allergens, Audits |
| People | Rota & leave, Clock in, Timesheets, Team |
| Property | Repairs, Stock, Events |
| Know-how | SOPs & knowledge, Assistant |
| Reports | Reports |
| Footer | Properties & departments, Settings & permissions, Help |

Each item keeps its current module and permission conditions. A group with no visible items is omitted; a group with one visible item renders as a plain link. Approval counts stay on their item.

**Styles** (person's choice, default List):
- **List**: white sidebar as on `Dashboard-Final` (soft teal fill and a teal edge bar on the current page, navy count badges); groups with headings that open and close; open state remembered per device (browser storage, convenience only). The group holding the current page is always open.
- **Rail**: a 64 px navy rail with one icon and short label per group (Home, Shift, Safety, People, Property, Know-how, Reports, then Settings at the foot). Choosing a group opens its pages in a panel beside the rail; the current page's group is preselected.
- **Search and shortcuts**: a "Jump to" box (Ctrl K / Cmd K) that filters the person's visible pages and goes to the existing `/search` for anything else; pinned Overview, Today, Approvals; "My shortcuts" (up to 8 pages, person's choice, edited in place); "All tools" listing the groups.
- Ctrl K opens the jump box in all three styles.

**Where it is chosen**: a new "My preferences" section in Settings (visible to everyone with a manager shell), "Menu style" with three choices and a short description each. Saved to `member_preferences.nav_style`.

Phones and the bottom tabs are unchanged.

## Part 3: Dashboard

**Header**: date and time, greeting with the person's preferred name, a sentence that counts urgent Action Centre items ("Three things need you." / "Nothing needs you right now."), and a scope switch **All properties / each property** shown only to people who can see more than one property (uses the existing current-property logic).

**Cards** (each is the existing widget where one exists):

| Card | Source | Shown when |
|---|---|---|
| Needs you now | Action Centre (existing `action_centre`) | always; cannot be hidden |
| Property cards | new; one per property in scope: occupancy and arrivals (PMS module), covers, on shift, checklists done, labour vs budget (only with pay permission and aal2 rules as today) | more than one property in scope, or switched on |
| Checks on time, 7 days | new, from checklist runs | daily operations module |
| Who's working now | existing `WorkingToday` | rota module |
| Today's arrivals and departures | existing PMS Today data | PMS module |
| Approvals waiting | existing approvals count | approve permission |
| Labour vs budget | existing `WeeklyCost` | pay permission |
| Existing widgets | getting started, departments, today's checks, cleaning, handovers, allergen changes, maintenance, events, audits, location comparison | as today |

New card keys are added to `WIDGETS` and to the `organisations.dashboard_widgets` CHECK constraint together.

**Customise mode** (button "Customise" in the header; visible to anyone with the manager overview):
- Dashed outlines; each card shows a handle, size choice **S / M / Wide** (4, 6 or 12 of 12 columns on desktop; tablet S and M become half width; phone everything full width) and **Hide**.
- Reorder by dragging the handle, or with "Move up / Move down" buttons; keyboard users use the buttons.
- A side panel: preset layouts **Shift view** (needs you now, who's working, today's checks, handovers, arrivals), **Owner view** (needs you now, property cards, checks 7 days, labour vs budget, approvals), **Compact** (needs you now, property cards at S); a list of every card the person may see with show/hide switches; "Save my layout", "Reset to the business default", and, for people with `org.manage`, "Set as the default for new managers" (writes `organisations.dashboard_widgets` and a new `organisations.dashboard_layout` holding order and sizes).
- "Done" leaves customise mode; unsaved changes are discarded after a confirm.

**Layout (from `Dashboard-Final`, default for the Owner view preset):** white List sidebar; top bar with jump box, property switch, notifications and the person's initials; header with greeting, urgent count, date and time and "Customise"; row of key figures (arrivals with departures, covers, on shift against rota) beside a "Today at a glance" card (checks done, approvals waiting, repairs open, labour against budget); three week charts (checks on time, covers, rooms with arrivals and departures); "Needs you now" as a full-width table with Open / Snoozed / Done today, area filters, search, priority labels and a link to the Action Centre; a calendar of events and leave with the chosen day's list; a food-safety card with the share done on time and a bar per record type. Each of these is a card in the catalogue, so customise mode can hide, move and resize it. New card keys for the pieces not already listed: `key_figures`, `today_glance`, `covers_week`, `rooms_week` (`pms`), `calendar` (`events` and/or `rota` for leave), `food_safety_score` (`food_safety`). Each card is built only from data the app already records; the plan confirms the source of every figure (for example where covers come from) and leaves out any figure with no real source rather than inventing one. No "compared with last week" changes in this round.

**Which layout is used**: the person's saved layout if any; otherwise the business default; otherwise the template recommendation (as today). Cards the person may no longer see (module switched off, permission removed) are skipped silently; new cards are not added to a saved layout automatically but appear in the panel.

## Part 4: Shared pieces

Reference: board `Shared-Pieces` (light and dark, shown on a sample food-safety page). The colour tokens in `globals.css` stay as they are; what changes is shape, depth and the design of each piece. DESIGN_SYSTEM.md sections 5 and 6 are rewritten to match (they still describe the older pill and saffron style).

**Tokens**
- Radius: `sm` 10 px (inputs, buttons, tabs), `md` 12 px (alerts, table header ends), `lg` 16 px (cards), `xl` 20 px (dialogs); `full` for labels and round icons.
- Card depth: light mode `--shadow-md: 0 1px 2px rgb(11 26 46 / 0.05)` plus the hairline border; dark mode keeps no shadow and uses the border.
- New `--table-head` (light #f4f7fa, dark = `--surface-muted`) and `--tint` / `--tint-foreground` for the soft teal of active items (light #e7f5f3 / #0f5f58; dark values chosen in the plan to pass 4.5:1).

**Existing pieces, restyled in place** (every page that uses them changes with no page edits):

| Piece | New look |
|---|---|
| `Card`, `CardHeader`, `CardTitle` | 16 px radius, hairline border, faint shadow; title 16 px bold; header 20 px padding with an optional right-hand slot (period picker, link) |
| `Button` | 10 px radius instead of the current shape, 40 px default height (44 px stays the minimum touch size on phones via `size="md"`); new `outline` variant (teal border, teal text) used for "Customise"-type actions; other variants keep their names |
| `Badge` | Pill with a tinted fill and a matching border, bold 11–12 px; tones unchanged (neutral, success, warning, danger, info, leave, accent) |
| `Input`, `Select`, `Textarea` | 10 px radius, 42–48 px high, border and error behaviour unchanged |
| `Alert` | 12 px radius, tinted fill and border, icon in the tone colour |
| `EmptyState` | Icon in a soft teal circle, one bold line, one sentence, one outline button |
| `PageHeader` | Title 26–28 px bold (from 36 px extra-bold), description muted, actions kept on one line beside the title on desktop and stacked under it on phones; back link in teal |
| `TableScroll` | Unchanged behaviour; tables inside it get the new table styles below |

**New shared pieces** (in `src/components/ui`, used by the dashboard first, available to every page):
- `DataTable` styles (`Table`, `TableHead`, `TableRow`, `TableCell`, `ItemCell`): light header row with rounded ends, sentence-case 12 px headings, row dividers, soft teal hover, and an item cell with a round icon, a bold first line and a muted second line. Existing tables that already sit in `TableScroll` are switched to these components in the shared-pieces plan; tables that do not are listed and left for the later page-by-page phase.
- `Tabs`: two forms, segmented (soft teal active pill) and underline (teal underline, optional count). Built on the Radix tabs primitive already used through `radix-ui`, so arrow keys and roles are correct.
- `SearchField`: input with a leading search icon and a visible label (visually hidden where the design shows none).
- `StatTile`: round tinted icon, label with optional small qualifier, large figure, optional label pill, optional second line. Tiles can sit in a row inside one card with dividers, as on the dashboard.
- `IconCircle`: the round tinted icon used by `StatTile`, `ItemCell` and `EmptyState`.

**Rules**
- Status is never shown by colour alone: every label and icon keeps its text.
- No piece changes what data or actions a person sees; this is presentation only.
- Contrast is checked for every tone in both themes (labels on their tint, teal text, outline buttons) before the plan's work is called done.

## Data

New migration(s):
- `public.member_preferences` (`organisation_id`, `user_id`, `nav_style text check in ('list','rail','search')`, `nav_shortcuts text[]`, `dashboard_layout jsonb`, `updated_at`), primary key (`organisation_id`, `user_id`), FK to membership. RLS: a person reads and writes only their own row in organisations they belong to (set-based `private.rls_*` helpers); nothing for `anon`; explicit grants.
- Writes through `public.set_my_preferences(org, patch)` (security definer, `search_path = ''`) that validates `nav_style`, shortcut hrefs against a fixed list of route keys, and the layout shape (array of `{key, size}` with known widget keys and sizes `s|m|wide`, at most one entry per catalogue key).
- `organisations.dashboard_layout jsonb` for the business default order and sizes, written only by the existing settings action pattern with `org.manage`.
- `dashboard_widgets` CHECK constraint extended with the new card keys.
- SQL suite `member_preferences_test.sql`: cross-tenant isolation, a person cannot read or write another person's row, anon has nothing, invalid layouts and styles rejected; plus `catalogue_test.sql` and `table_grants_test.sql` after the migration. Migrations are applied to the remote project only with the owner's go-ahead, as always.

## Testing and verification

- Vitest: nav grouping (empty and single-item groups, permissions and modules respected), layout resolution (saved, business default, template, removed cards skipped), layout validation.
- SQL suite above.
- Playwright: landing page renders at 360 px, 820 px and 1440 px with no sideways scroll; module tabs work by keyboard; reduced motion shows final counters; menu style switch persists across reload; customise mode reorder by buttons, hide, save, reset.
- axe: 0 violations on the landing page, settings preferences and dashboard in light and dark.
- Shared pieces: Vitest render tests for the new pieces (roles, labels, tab keyboard behaviour); before-and-after screenshots of ten busy pages (Today, Action Centre, rota, food safety, temperatures, timesheets, team, reports, settings, help) at 360 px and 1440 px in light and dark, with no sideways scroll and 0 axe violations.
- Help guides updated for the new menu and dashboard customisation; screenshots retaken from the Oakmere demo.

## Delivery order

Four plans, shipped and presented one at a time:
1. Landing page (no database change).
2. Shared pieces (no database change; restyles the whole business account).
3. Sidebar List style and the `Dashboard-Final` layout, fixed (no database change; built 06/12/2026).
4. Preferences: `member_preferences`, the Rail and Search menu styles, menu style choice, shortcuts and customise mode (adds layout columns and new cards).

## Left to the builder

Icon choices for groups and cards; exact animation timings within the rules above; component boundaries; the copy for new strings (plain British English, reviewed in the plan); how the property cards batch their queries (one query per metric across properties, never per property).

## Decisions from the builder check (my calls, for the owner to check)

1. **One source for layouts.** A layout is an ordered array of `{key, size}`. Which layout shows: the person's `member_preferences.dashboard_layout`, else `organisations.dashboard_layout`, else `organisations.dashboard_widgets` with default sizes, else the template recommendation. The migration backfills `organisations.dashboard_layout` from `dashboard_widgets`; "Set as the default for new managers" and the existing Settings widget page write both columns together so older code keeps working.
2. **New card keys:** `property_cards` (Core; each figure inside appears only when its module is on and the person may see it), `checks_week` (`daily_operations`), `working_now` (`rota`), `arrivals_today` (`pms`), `approvals_waiting` (Core, shown only with an approve permission), `labour_budget` (`hr`). The card registry lives in the page layer (`src/app`), which may import modules; Core still imports none. The catalogue grows from 11 to 17 keys, inside the existing 20-entry cap.
3. **Scope switch** uses the existing current-property cookie, with a new value meaning "All properties". New cards honour it; existing widgets keep their current property behaviour.
4. **Who can customise:** anyone who sees the manager overview (not the frontline staff home). No new permission: a person only ever writes their own row. "Reset to the business default" is disabled when the person has no saved layout.
5. **Shortcuts:** the SQL function checks shape only (at most 8 app paths); the server action checks each against the person's visible menu items.
6. **Rail:** a one-page group goes straight to that page. The rail shows from 768 px wide; below that the existing mobile menu and bottom tabs are unchanged.
7. **Landing figures** in the hero preview are fixed sample copy in the messages (the Oakmere demo's numbers), not read live. The demo link stays `/demo?start=1`.
8. **e2e:** `e2e/phase3.spec.ts`, `e2e/stage-c.spec.ts` and `e2e/phase6a-action-centre.spec.ts` refer to the current menu and will be updated in the sidebar plan.
9. **Needs you now** is always first and cannot be hidden or moved; it can be resized.
10. **Catalogue size:** the `Dashboard-Final` cards bring the catalogue to 23 keys, past the current 20-entry cap; the dashboard plan raises the cap in the same migration that extends the CHECK constraint.
