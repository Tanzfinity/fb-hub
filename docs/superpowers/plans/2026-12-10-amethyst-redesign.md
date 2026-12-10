# Amethyst redesign: technical assessment and implementation plan

_10/12/2026 · Status: **awaiting owner approval**. No application code until the owner approves this plan; each stage then needs its own approval._

**Master reference:** `docs/redesign/amethyst-reference.png` (owner, 10/12/2026). It replaces the navy master reference of 08/12/2026 (`docs/superpowers/plans/2026-12-08-navy-redesign.md`) as the visual specification for the signed-in app. The only branding exception: the existing Taventra logo (`LogoMark` in `src/components/brand/logo.tsx`) stays exactly as it is.

**Owner requirement added with the reference:** every page is full width.

---

## 1. What exists today (inspection, 10/12/2026)

| Area | Today | Reuse |
|---|---|---|
| Tokens | `src/app/globals.css` + `docs/DESIGN_SYSTEM.md`: navy/turquoise/mint, Plus Jakarta Sans, light and dark, contrast pairs tested in `src/lib/contrast.test.ts` | Same token names, new values. Every component that uses tokens follows automatically. |
| Shell | `src/components/app-shell/`: navy `sidebar.tsx`, `nav-rail.tsx` (collapsed), `shell-controls.tsx` (top bar), `phone-header.tsx`, `phone-bar.tsx` (role-aware, max 5 tabs), `main-column.tsx` (1280 px cap, `wide-routes.ts` exceptions) | Restyle in place. The menu model (`nav-model.ts`: groups, permissions, modules) stays. |
| Overview | `src/app/app/[orgSlug]/_dashboard/`: card registry (`registry.tsx`: 15 cards with visibility gates), `grid.tsx`, `header.tsx` (greeting, per-person background), `key-figures.tsx`, `key-priorities.tsx`, `todays-plan.tsx`, `health-panel.tsx` (Operational Health and areas), `week-charts.tsx` (covers forecast, checks, rooms week), `assistant-card.tsx`, `needs-you-now.tsx` | Most of the reference's cards already exist with real data; they get the new layout and look. |
| Personal dashboards | **Already built:** `public.member_preferences` (per person, per surface, `doc` JSON ≤ 16 KB, RLS to the member's own memberships, `save_my_preference()`) and `public.workspace_templates` (defaults by organisation, role, department kind or job position, `org.manage` only, mandatory cards). Overview customise mode saves order and hidden cards per person; phone order follows. | Stage 3 extends the existing `doc`. No new tables expected (see §6). |
| Manager Assistant | `src/modules/assistant/`: Practice mode (answers built from the business's records, no AI service), live adapter off, record readers, tools with permission and module checks | The AI Daily Briefing card reads from this; no second assistant. |
| Data | PMS (`pms_daily_figures`: arrivals, departures, in-house, occupancy per property per day, practice or RezLynx); events covers; rota and time (who is on shift); Action Centre; tasks; approvals; food safety; housekeeping; maintenance; Operational Health per area | See §4 for figure-by-figure sources. |
| Pages | 133 signed-in pages (`src/app/app/**/page.tsx`); 26 public pages (landing, help, legal, integrations, sign-in) | Public site keeps navy unless the owner says otherwise (§8, question 5). |

## 2. Reading the reference

Measured from the image (1672 × 941, so about 1.15× a 1440 px desktop):

- **Sidebar** about 285 px (≈ 248 px at 1440), full height, with rounded outer corners. Base #6720B5 → #430B70 vertical. At the top, the logo on clear glass. The menu is white text with white line icons; the active item is a white pill at about 85 % opacity with deep-purple text and icon. Below the menu, faceted crystal geometry: angular translucent planes in lavender and violet, brightest in the lower third. At the bottom, a white glass "Manager Assistant AI" card.
- **Ground** soft lavender #F1EAFE fading to mint #DDF8F1 at the lower right. A purple-to-mint wave sits behind the greeting band.
- **Top bar** with no bar of its own: white rounded pills (property selector, date) and round white buttons (search, notifications), plus a purple avatar circle.
- **Greeting** about 40 px at 1440, weight 800, #17152E; subtitle about 17 px in #626579. On the right, a white "Customise" pill (outline icon) and a solid purple "Add widget" pill.
- **AI Daily Briefing:** a wide pale-lavender glass card. Left: large sparkle disc and title. Centre divider. Right: three lines (focus, risks, recommendations) with coloured icons. A solid deep-purple "Open Manager Assistant" pill with an arrow.
- **KPI row:** six white cards, about 20 px radius, soft violet-tinted shadow, purple line icons. Occupancy is wider and carries a turquoise ring. Comparisons are green with ▲.
- **Row 3:** Key Priorities (checkbox list with arrows), Today's Plan (time, icon, activity), Operational Performance (purple gradient bars, turquoise line, legend).
- **Row 4:** Department Status (2 × 3 tiles with status dots), Insights & Alerts (list with coloured status icons and arrows), Performance at a Glance (three figure tiles and an MTD period pill).
- **Type:** a geometric sans with heavy headings. Plus Jakarta Sans matches it closely, so it stays (no new font to load).

## 3. Design tokens (Stage 1)

The owner's starting values, tuned against the image:

| Token | Light | Notes |
|---|---|---|
| primary | #6D28D9, white text | 7.1:1. Buttons, links, active elements |
| primary-deep | #430B70 | Gradient ends, "Open Manager Assistant" |
| crystal | #6720B5 | Sidebar base |
| accent-purple | #8B3FE0 | Highlights, chart bars (gradient #8B3FE0 → #B98AF0) |
| ground | #F1EAFE → #DDF8F1 | Soft diagonal; flat colour behind dense tables |
| surface-soft | #F8F5FF | AI card, table headers, quiet fills |
| surface | #FFFFFF | Cards |
| turquoise | #20CDB7 | Occupancy ring, chart line, positive dots. **Never as text on white** (2.0:1); positive text uses a darker green that passes |
| foreground / muted | #17152E / #626579 | 16.9:1 / 5.6:1 on white |
| shadow-card | violet-tinted, two layers | e.g. `0 1px 2px rgb(67 11 112 / .05), 0 12px 32px rgb(67 11 112 / .08)` |
| radius | cards 20 px, pills full, tiles 14 px | |

- Status colours keep their meaning: danger red, warning orange (no yellow, owner 09/12/2026), success green, info blue, each with words.
- Department colours stay a separate categorical set.
- Every text pair goes into `contrast.test.ts`. Where an image colour fails 4.5:1 (for example light-grey text on lavender), I darken it as little as needed and say so in the stage report.

**Dark mode.** The reference is light only. I will derive a dark version: deep aubergine ground, the same crystal sidebar a little deeper, cards #1E1433 with a 1 px edge. I'll show it as screenshots in the Stage 1 report for approval. No invented features, only the same layout in dark colours.

## 4. Overview figure by figure: where the data comes from

Rule (owner): real data only. With no source the card says "Not connected", "Unavailable" or "No data", never a false zero.

| Reference element | Source | When missing |
|---|---|---|
| Greeting "Good morning, Alex." | The signed-in person's first name; morning / afternoon / evening from London time | – |
| Property selector | Existing property scope (`getPropertyScope`, workspace switcher) | – |
| Date | Today's date (London) | A selector for other days is new functionality: §8, question 3 |
| AI Daily Briefing | Built from records through the Assistant's record readers (Practice mode): focus = today's biggest items (arrivals, covers, events); risks = critical and overdue Action Centre items; recommendations = open actions the person can take | Wording says "From your records" while no AI provider is on. The reference's "generated by Taventra AI" appears only when a live provider is switched on. Nothing is claimed as done. |
| Occupancy (ring) | `pms_daily_figures.occupancy_pct`, plus in-house / total rooms | Not connected (PMS module off or never synced) |
| Arrivals / Departures | `pms_daily_figures` arrivals_rooms / departures_rooms | Not connected |
| "vs last Tue" comparisons | The same weekday last week, from stored daily figures | Hidden when that day was not stored (never estimated) |
| Covers (F&B) | Events and covers forecast (existing `covers_forecast` card data) | No data |
| On-Shift Staff | Rota shifts covering now, with clock-ins where Time & Attendance is on ("94 % of rota" = clocked in ÷ rostered) | Hidden without the rota module |
| Revenue (OTB) | **No source today.** The PMS integration stores counts only, no money. | Not connected. Bringing revenue in is new integration work (§8, question 4). |
| Key Priorities | Existing card (Action Centre, tasks, approvals, incidents), with checkboxes where an item can be completed in place (tasks); others link to their page | – |
| Today's Plan | Existing card (briefings, events, arrivals, shifts) | – |
| Operational Performance (7 days) | Occupancy (PMS) and covers per day, from the existing week charts | Single series when only one source exists; "No data" when neither |
| Department Status | Operational Health areas (`health.ts`): only enabled modules and real areas. A hotel gets Front Office, F&B, Rooms, People, Maintenance; a restaurant gets Kitchen / Food safety, People, Stock, Maintenance. **No Spa tile:** there is no Spa module yet. | – |
| Insights & Alerts | Notifications and Action Centre items (expiring certificates, overdue checks, PMS sync failures) | – |
| Performance at a Glance (Revenue, ADR, RevPAR) | **No source today** (same as Revenue OTB) | §8, question 4 |

## 5. Sidebar

- **Structure:** the existing permission- and module-driven menu model (`nav-model.ts`). The reference's group names map onto it:
  - Daily Briefing = Briefings
  - Operations
  - Food & Beverage
  - Rooms & Housekeeping
  - People & Workforce
  - Safety & Compliance
  - Maintenance & Facilities
  - Intelligence & Reports
  - Settings
- **Groups with no module are not shown.** That covers Guests & Front Office (beyond the PMS figures), Spa & Wellness, Finance & Commercial and Marketing, as the owner's rule says ("do not show irrelevant departments or empty modules"). The demo sidebar is therefore shorter than the picture. I will not add placeholder entries.
- **Crystal finish, built in code (no bitmap), sharp at any size:**
  - a vertical gradient base;
  - an inline SVG of angular facets (polygons with linear gradients at 6–30 % white and lavender), strongest in the lower third, faint behind the menu;
  - a 1 px luminous inner edge;
  - a soft top highlight;
  - no animation;
  - `backdrop-filter` only on the Assistant card.
  - Labels sit on the darker middle band so white text keeps ≥ 4.5:1 everywhere (checked by sampling the rendered pixels behind each label in the Stage 1 test).
- **Collapsed rail and phone menu** use the same crystal treatment.
- **Logo** unchanged, at the top.

## 6. Personal dashboards (Stage 3): architecture

These already exist; Stage 3 makes them complete and gives them the reference's look.

- **Storage:** `member_preferences` (surface `dashboard`) for each person; `workspace_templates` for defaults by organisation, role, department kind and job position. Both are tenant-isolated with RLS and covered by tests. The person's own layout always wins over the template; mandatory cards from the template cannot be hidden.
- **New in the `doc` (JSON, no schema change):**
  - widget size (`s`, `m`, `l` where a card supports it);
  - the KPI choice (which of the six figures) and the departments shown;
  - the chart choice for Operational Performance;
  - up to 3 named saved layouts with one active;
  - Reset to default (deletes the person's doc, falls back to the template).
  - `schema_version` 2 with a reader that still understands version 1, so nobody's saved layout breaks.
- **Security:** a widget is listed only when its existing gate passes (module, permission, connected data). Adding a widget never widens access: each card still reads under the person's own RLS. Server actions validate the doc with Zod against the registry's known keys.
- **Migration:** none expected. `save_my_preference` accepts any JSON object up to 16 KB; three layouts fit comfortably. If testing shows a check that must change, I will stop and bring a migration proposal for approval before writing it.
- **UI:**
  - **Customise** turns the board into edit mode: drag handles, size control, hide, then Save / Cancel / Reset.
  - **Add widget** opens a sheet with widgets grouped by category (Operations, People, Rooms, Food & Beverage, Safety & Compliance, Reports, AI Insights; Spa and Finance only once those modules exist).
  - Keyboard: move up/down buttons as well as drag (WCAG 2.2 dragging alternative).

## 7. Stages

Each stage: build on `claude/mint-redesign` only → my review pass → screenshots at 1440 px and 360 px, light and dark, side by side with the reference → tests → report → **stop for approval**.

| Stage | Scope | Done when |
|---|---|---|
| **A1** | Tokens (§3), dark derivation, crystal sidebar + rail + phone menu, top bar pills, ground gradient, full-width page column (remove the 1280 px cap and `wide-routes.ts`; forms keep a readable field width inside full-width cards) | Sidebar and shell side by side with the reference; contrast tests green; 0 axe violations; no sideways scroll |
| **A2** | Desktop Overview reproduction: greeting band and wave, AI Daily Briefing card, six KPI cards, the three middle cards, the three bottom cards, with the data rules in §4 | Screenshot comparison on the demo (Oakmere) and on a restaurant business |
| **A3** | Customisation (§6): Customise, Add widget sheet, sizes, KPI/department/chart choice, saved layouts, reset, role defaults in Settings | Vitest + e2e for save / reload / another user unaffected; SQL suites for preferences still green |
| **A4** | Phone Overview: role-aware priority order (urgent actions first, short briefing, 2–4 KPIs, compact departments, the rest behind "More for today"), hide widgets, 44 px targets | Phone mock-up approved first (one board, light), then build |
| **A5** | All other pages: shared components (page header, cards, tables, forms, tabs, badges, empty states) first, then module by module in groups (Operations, People, F&B, Rooms, Safety, Reports, Settings, Account) | Each group with screenshots |
| **A6** | Full checks: every route at 360 / 768 / 1440, light and dark, axe, keyboard, e2e specs one at a time, `pnpm build` | Report with anything that differs from the reference and why |

## 8. Questions for the owner (answers change what gets built)

1. **Branches.** Your rule of 10/12/2026 is to push every change to both branches, which puts it on the live demo straight away. This plan says the redesign stays on `claude/mint-redesign` (Vercel previews) until you approve a merge. I propose: redesign work only on `claude/mint-redesign`; other fixes still go to both branches and are merged into the redesign branch. Is that right?
2. **Separate review per stage.** Your standing rule is no agents ("you do everything"). Should the per-stage review be my own separate review pass (as now), or may I use one reviewer agent per stage?
3. **Date selector.** Today the Overview shows today only. A selector for other days changes what every card reads, which is new functionality. Show the date only (my recommendation for A2), or build the selector?
4. **Revenue, ADR, RevPAR, Revenue OTB.** Nothing in the app holds money figures from the hotel system. For the demo, should these cards show "Not connected" (honest, and the layout matches the picture), or be hidden until a revenue source exists? Bringing revenue in from RezLynx would be a separate integration project.
5. **Public site** (landing, help, legal, sign-in): keep navy for now, or move to Amethyst too?
6. **Full width.** I read it as: every page's frame uses the full width beside the sidebar; long forms keep their fields at a readable width inside full-width cards, because 2,000 px-wide text fields are hard to use. Is that right?

## 9. Testing strategy

- **Visual:** a Playwright script captures each stage's pages at 1440 × 900 and 360 × 780, light and dark, next to the reference crop. Reports show both images and list the differences.
- **Accessibility:** axe (WCAG 2.2 AA) on every captured page; contrast token tests; pixel sampling behind sidebar labels; keyboard paths through Customise.
- **Function:** `pnpm test`, typecheck, lint, format, `pnpm build`; SQL suites for preferences and templates on the local harness; e2e specs for the Overview, customise and navigation, run one at a time.
- **Data honesty:** unit tests for each KPI's missing-data states (Not connected / No data, never 0).

## 10. Not changing

Routes, database structures, RLS, permissions, business logic, integrations, records, the Manager Assistant infrastructure (Practice mode and provider configuration), the logo.
