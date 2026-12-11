# Area dashboards: click an area, land on its dashboard, then go into its sections

Status: **design, awaiting owner approval.** Date 11/12/2026. Branch `claude/mint-redesign`.

## 1. Intent

From the "Guests & Front Office" prompt (11/12/2026) the owner adopted **one** idea only, for the whole app: every business area in the sidebar opens its own dashboard, and from there the person goes into the area's sections. The rest of that prompt is not adopted.

Goals:

- One pattern for every area (Food & Beverage, Operations, People & Workforce, Safety & Compliance…).
- Each area dashboard has a real purpose: what needs attention in this area today, its key figures, and a way into each section.
- Real data only (no false zeros); the person sees only sections and figures their permissions and modules allow.
- Each person can customise each area dashboard (add, hide, move, resize), like the Overview.

Non-goals: new modules, new data, new database tables, changes to existing pages' content or routes.
Anti-goal: dashboards that repeat the Overview with a different heading.

## 2. What exists today

- The sidebar has 12 areas (`nav-model.ts`). An area with several pages expands in place to list them; an area with one page is a plain link; areas not built yet are "Soon" rows.
- Restaurant, Kitchen and Bar & drinks already have hub dashboards (`_hubs/`), the Reports hub is a dashboard, and Today is the property's day view.
- The Overview's cards come from one registry (`_dashboard/registry`) with Customise (order, hide, width) saved per person in `member_preferences`. Its surface pattern already allows `page:area/<key>`, so per-area layouts need **no migration**.
- The Action Centre already knows which module each item belongs to, so "needs attention in this area" is a filter, not new logic.

## 3. Approaches

| | How it works | Trade-off |
|---|---|---|
| **A. Areas as links + section tabs on the page (recommended)** | The sidebar lists only the 12 areas. Clicking one opens its dashboard; a row of section tabs at the top of every page in that area ("Overview · Restaurant · Kitchen · Bar · Events · Allergens · Stock · Suppliers") moves between sections. On phones the tabs scroll sideways. | Shortest sidebar: all 12 areas plus footer fit on a 768 px laptop without scrolling, so it also solves the sidebar question. Sections are one click further from the sidebar. |
| B. Area link + expandable sections in the sidebar | Clicking the area name opens its dashboard and expands its sections underneath; a chevron expands without navigating. | Closest to today; the sidebar still scrolls on laptops; two click targets per row. |
| C. Dashboard only, no tabs | Sections are reached only from tiles on the area dashboard. | Simplest, but moving between sections always goes back through the dashboard. |

## 4. Design (approach A unless the owner chooses otherwise)

### Routes

- New route `/app/[orgSlug]/areas/[area]` for areas with their own dashboard. Existing routes stay exactly as they are.
- Areas that already have a natural dashboard land on it instead of a new one: Daily Briefing → Today, Intelligence → Reports hub.
- Areas with a single section (Rooms & Housekeeping, Maintenance & Facilities today) go straight to that section (owner question 1).
- "Soon" areas stay as they are: no link, no empty dashboard.

### Area dashboard (one shared component, content per area)

1. **Header**: area name, property, date (same crystal header as the Overview).
2. **Needs attention**: the person's Action Centre items for this area's modules, most urgent first, with a link to the full Action Centre filtered to the area.
3. **Key figures**: 3–5 figures chosen per area from existing loaders (e.g. Food & Beverage: checks done today, open food-safety issues, deliveries today, items below reorder level, events today).
4. **Sections**: one tile per section the person can open, each with one live count and a link (e.g. "Kitchen · 2 temperature checks overdue").
5. **Cards**: existing Overview cards that belong to the area (e.g. Safety & Compliance: Food safety, Audits).
6. **Customise**: add, hide, move and resize, saved per person on `page:area/<key>`; never shows anything the person cannot access.

Content per area (first version, from data already in the app):

| Area | Sections | Key figures |
|---|---|---|
| Operations | Checklists, Handovers, Tasks, Issues, Action Centre, Approvals, Departments, SOPs | Checklists done/due, overdue tasks, open issues, approvals waiting |
| Food & Beverage | Restaurant, Kitchen, Bar & drinks, Events, Allergens, Stock, Suppliers | Checks today, temperatures overdue, deliveries today, low stock, events today |
| People & Workforce | Rota, Requests, Clock, Timesheets, Staff | On shift now, requests waiting, timesheets to approve, certificates expiring |
| Finance & Commercial | Labour planning, Pay | Labour cost vs budget this week (only with pay permission and two-step sign-in, as today) |
| Safety & Compliance | Food safety, HACCP, Audits | Overdue checks, open food-safety incidents, audits due, HACCP reviews due |

### Section tabs

- Drawn once in the app shell from the menu model and the current path, so no existing page is edited.
- `nav` landmark labelled with the area name, `aria-current="page"` on the active tab, 44 px targets, horizontal scroll on phones with no page-wide sideways scrolling.

### Phone

- The phone Overview's area tiles and the More menu open the area dashboards.
- On the area dashboard, Needs attention comes first, then figures, then section tiles; cards follow the person's order.

## 5. Testing

- Vitest first: the area → sections mapping from the menu model (permissions and modules respected, single-section and Soon areas, active tab from the path), the per-area plan (which figures and cards for which permissions).
- Browser: each area dashboard and a section page with tabs at 360 px and desktop, light and dark, no sideways scrolling, 0 axe violations; the sidebar fits without scrolling at 1366 × 768.
- Full checks and build before each push; push to `claude/mint-redesign` only.

## 6. Phases

1. **Shell**: area routes, sidebar change, section tabs, phone entry points, shared area dashboard with Needs attention and section tiles.
2. **Content**: key figures and cards per area (table above), Customise per area.

Each phase ends with screenshots and a report; the second starts after the owner approves the first.

## 7. Questions for the owner

1. Sidebar: A (areas only, sections as tabs on the page; fits without scrolling), B (expandable sections in the sidebar) or C (dashboard only)?
2. Areas with one section today (Rooms & Housekeeping, Maintenance & Facilities): go straight to the page, or have a dashboard too?
3. Daily Briefing lands on Today and Intelligence on the Reports hub, rather than new dashboards: agreed?
