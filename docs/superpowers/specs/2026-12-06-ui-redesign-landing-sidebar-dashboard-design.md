# UI redesign: landing page, sidebar and dashboard (design)

Status: design approved by the owner on 06/12/2026 (mockups); this document awaits approval before planning.
Mockups: design canvas https://claude.ai/artifact/WW2Pa4nPJZcWFu2v5pUjZY (boards `Landing-Premium*`, `Sidebar-Final`, `Dashboard-Combined`) and the full-page landing preview https://claude.ai/artifact/FFsUTo43A74zuciz54MU5M. The mockup HTML is the visual reference; this document is the specification.

## Intent and why

Taventra is a commercial SaaS and the landing page is the first thing every prospective customer sees; the owner wants it to read as premium enterprise software. Inside the app, the Operations group of the sidebar has grown to 17+ links in one list, and the dashboard shows one fixed set of widgets for the whole business. Managers work differently (a duty manager on one property versus an owner across several), so each manager should be able to choose how the menu looks and what the dashboard shows.

## Goals

1. **Landing page** (`src/app/page.tsx`): same sections and copy as today, redesigned in the approved premium style with a built-in animated dashboard preview, modules shown as tabs by job, and an animated "start small" panel.
2. **Sidebar**: all pages sorted into fixed job groups; three menu styles (List, Rail, Search and shortcuts) chosen per person.
3. **Dashboard**: dashboards A and B combined into one, with an "All properties / one property" switch and a customise mode where each manager shows, hides, orders and sizes cards, starting from preset layouts.

## Non-goals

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
Device frames (owner, 06/12/2026: "make them realistic images (real iphone)"): every preview sits in a realistic device drawn in CSS, so the app screens stay live HTML and accurate. A modern smartphone (graphite frame with side buttons, Dynamic Island-style camera cut-out, status bar with time, signal, wifi and battery, glass glare, home indicator, bottom tab bar); a laptop in a modern pro-laptop style (owner, 06/12/2026: as realistic as the phones, a little smaller; no logo): thin black bezel with a thin aluminium rim, a notch with the camera hanging into a desktop menu bar (app name, File, Edit, View, History; wifi, battery, "Sat 6 Dec 14:20"), browser bar reading "Taventra Hub", and a silver base with a finger notch. Size copies the current live landing page exactly (owner, 06/12/2026): lid 572 px wide with a 10 px bezel (8 px at the bottom), 552 x 337 screen, base 618 x 12 px (108% of the lid); on wider screens the hero is a 48 px gap with the device column fixed at 572 px; below 980 px the laptop is the full content width. The dashboard inside is laid out at a fixed design size and scaled with the screen (container query units), like a screenshot, so it never reflows or clips; a tablet (dark bezel, front camera, status bar). Generic hardware only: no Apple logo, and no product names in alt text or copy. One shared `DeviceFrame` component (`phone` / `laptop` / `tablet`, width set by a CSS variable) in `src/components/marketing/`. Hero phone 194 px wide (34% of the laptop, as live), 4% past the laptop's right edge, bottom aligned 64 px below the base; team phones 230 px, tilted -4 deg and +4 deg; below 980 px the hero phone is 200 px; below 640 px it is 122 px and team phones are 150 px.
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
- **List**: groups with headings that open and close; open state remembered per device (browser storage, convenience only). The group holding the current page is always open.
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

**Which layout is used**: the person's saved layout if any; otherwise the business default; otherwise the template recommendation (as today). Cards the person may no longer see (module switched off, permission removed) are skipped silently; new cards are not added to a saved layout automatically but appear in the panel.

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
- Help guides updated for the new menu and dashboard customisation; screenshots retaken from the Oakmere demo.

## Delivery order

Three plans, shipped and presented one at a time:
1. Landing page (no database change).
2. Sidebar groups and menu styles (adds `member_preferences`).
3. Dashboard combined and customise mode (adds layout columns and new cards).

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
