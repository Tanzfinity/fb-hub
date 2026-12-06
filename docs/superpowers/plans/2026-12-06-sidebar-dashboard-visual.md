# Sidebar (List style) and Dashboard-Final Layout Implementation Plan (plan 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the approved design visible: the grouped List-style sidebar and new top bar on every business page, and the manager overview rebuilt in the `Dashboard-Final` layout, as a fixed default layout, with every figure read from data the app already records.

**Architecture:** No database migration is needed for Tasks 1–6. Navigation becomes one grouped model (`buildNav`) in `src/components/app-shell`, shaped by a pure function that Vitest covers; the sidebar renders it with small client pieces (group toggles remembered in `localStorage`, a "Jump to" combobox). The overview page keeps one `workspace_context()` call, resolves the property scope once, then streams each card in its own `Suspense` boundary from request-cached loaders. The card registry, loaders and pure data shaping live in the page layer (`src/app/app/[orgSlug]/_dashboard/`), which may import modules; Core never does. Charts are server-rendered SVG with a "Show as a table" alternative, no chart library. One optional SQL function (Task 7) upgrades "checks done" to "checks on time"; it needs the owner's go-ahead before it is applied, and the page works without it.

**Tech Stack:** Next.js 16 App Router (server components, private `_folders`), React 19, TypeScript strict, Tailwind 4 tokens, next-intl en-GB, `radix-ui` Tabs (via `src/components/ui/tabs.tsx`), `lucide-react`, Supabase (RLS as the signed-in user), Vitest (node, `renderToStaticMarkup`), Playwright + axe-core.

**Spec:** `docs/superpowers/specs/2026-12-06-ui-redesign-landing-sidebar-dashboard-design.md`, Part 2 (List style only), Part 3 (layout from `Dashboard-Final`, fixed), Data and "Decisions from the builder check". Visual references: `Sidebar-Final` and `Dashboard-Final` boards (approved 06/12/2026) and the dashboard screenshot. Shared pieces from plan 2 (`Card` with `action`, `Button variant="outline"`, `Badge`, `StatTile`/`StatTileRow`, `SearchField`, `Tabs` segmented/underline with `count`, `Table` parts with `ItemCell`, `IconCircle`, `PageHeader`) are used as built.

**Out of scope (plan 4, needs `member_preferences`):** Rail and Search menu styles, the per-person style choice, "My shortcuts", customise mode (reorder, sizes, presets, saved layouts), new `dashboard_widgets` keys and the CHECK constraint change, `organisations.dashboard_layout`, property cards.

**Shipping order for speed:** Tasks 1–3 change only the shell and can be pushed and shown on their own (every page gets the new menu and top bar). Tasks 4–5 then replace the overview. Task 6 closes with checks and docs. Task 7 is optional and waits for the owner.

---

## Data sources (audit of every figure in the approved image)

"Kept" = shown as designed from a real source. "Replaced" / "Dropped" = no real source; what is shown instead. All reads run as the signed-in person under RLS. `scope` = one property (`current.id`) or every property the person can use (`All properties`, see Task 3). Week windows: checks look back (6 days ago … today); covers and rooms look ahead (today … +6), because both are forecasts and the demo's hotel figures exist only from today onwards (`private.pms_fill_practice` fills today to +13).

| Figure (image) | Source | Module gate | Permission / aal2 | Cost and row limit | Status |
|---|---|---|---|---|---|
| Arrivals today (23) | `pms_daily_figures.arrivals_rooms` for today, via `getFigures()` (`src/modules/pms/queries.ts`, already `fetchAll`) — read once for the 7-day window and reused | `pms` | `pms.view` or `pms.manage` (RLS policy; check `can()` first) | 1 query, 7 × properties rows | Kept |
| "8 checked in" pill | none: `pms_daily_figures` has no checked-in count (only `departures_left_rooms`) | — | — | — | **Replaced** by occupancy: one property `occupancy_pct` → "72% occupied" (omitted when null); All properties → sum of `inhouse_rooms` → "N rooms occupied" |
| Departures (18) | `pms_daily_figures.departures_rooms` today (same read) | `pms` | as above | none extra | Kept |
| Covers tonight (140) | `rota_forecasts.covers` for today (manager-typed forecast for the whole day) | `rota` | `rota.manage` (RLS `rota_managed_locations()`) | 1 query (7-day window, `fetchAll`, order `location_id, day`) | Kept, **relabelled** "Covers (forecast today)": there is no "tonight" split |
| "Wedding 96" pill | `ev_events` starting today, status not `cancelled`: largest event's `event_type` label + `coalesce(final_guests, guests)` | `events` | RLS (managers see all; team sees confirmed/completed and shared sheets) | 1 query, today only, `.limit(50)` | Kept |
| "Lunch today: 62" | none: forecasts are per day, no service periods | — | — | — | **Replaced** by "Events today: N, G guests" from the same `ev_events` rows |
| On shift now (37) | `shifts` published, scope, `starts_at <= now < ends_at`, `membership_id` not null | `rota` | `rota.view` | 1 query, today's shifts (`fetchAll`, order `starts_at, id`) | Kept |
| "2 late" pill | `time_entries` today: on shift now with no clock-in entry (the "not in" rule of `WorkingToday`, extracted in Task 4) | `rota` + `time_attendance` | `time.manage` | 1 query (`fetchAll`) | Kept; pill hidden without time & attendance |
| On the rota today (41) | distinct `membership_id` of today's published shifts (as the Today page counts people) | `rota` | `rota.view` | same shifts read | Kept |
| Checks done (86%) | `todays_checklists` RPC via cached `getTodaysChecklists()` (`src/components/overview/todays-checklists.ts`), completed ÷ total in scope | `daily_operations` | RLS | cached; shared with the food safety card | Kept |
| Approvals waiting (13) | `approvals_count` RPC via cached `countApprovals()` (also feeds the menu badge) | Core | `canApprove()` | cached, 0 extra calls | Kept (business-wide, not per property; as today) |
| Repairs open (6) | `mt_jobs` head count: `kind = 'fault'`, `status in ('reported','assigned','waiting')`, scope | `maintenance` | RLS | 1 head-count query | Kept |
| Labour £610 of £720 | `labour_cost` RPC (rota estimate, hourly pay only, Mon–Sun) summed + `rota_budgets.cost_budget_pence` for this Monday | `rota` + `hr_pay` | `pay.manage` **and** `aal2` (same rule as `WeeklyCost`); budget needs `rota.manage` (RLS) | 1 RPC + 1 row | Kept **for one property only**: the RPC is per property, and a call per property is not allowed. All properties → tile shows "Choose a property". No budget readable → "No budget set" |
| Checks on time, per day, 7 days | `report_operations` jsonb `checklists.daily[]` (`due`, `completed`) — it has no per-day on-time count | `reporting` | `reports.view` | 1 RPC, jsonb (no row limit) | **Replaced** by "Checks done" % per day; Task 7 (optional migration) restores "on time". Card hidden without reporting |
| Covers per day, 7 days | `rota_forecasts.covers` today … +6 (same read as the key figure) | `rota` | `rota.manage` | shared | Kept (forecast, labelled) |
| Rooms occupied / arrivals / departures per day | `pms_daily_figures.inhouse_rooms`, `arrivals_rooms`, `departures_rooms` today … +6 (same read) | `pms` | `pms.view` / `pms.manage` | shared | Kept |
| "Oakmere House, 48 rooms" | `pms_connections.rooms_to_sell` is readable only with `pms.manage` | — | — | — | **Replaced** by the scope name ("Oakmere House" / "All properties") |
| Needs you now rows | `action_centre` RPC via cached `getActionItems()` (`fetchAll`, already used) | Core | RLS + function rules | cached; shared with the header | Kept |
| — Property column | `location_id` → name from `listMyProperties()` (cached); null → "All" | | | none extra | Kept |
| — Department column | none: `ActionItem` has no department | — | — | — | **Replaced** by Area (`areaOf(kind)`: Food safety, Rota and time, Tasks and issues, Team) |
| — Due / Owner | `due_at` (overdue shown in words, not colour alone) / `owner_name` or "Unassigned" | | | | Kept |
| — Priority | `severity` 1/2/3 with the existing labels Critical / Important / To do | | | | Kept, **existing wording** (not Urgent/High/Normal) so the overview and the Action Centre use one vocabulary |
| — Open / Snoozed tabs | `snoozed_until` | | | | Kept |
| — "Done today" tab | none: items disappear when done; there is no completion log across kinds | — | — | — | **Dropped** |
| — Row "assign" button | `ManagePanel` actions | | `actions.manage` | | **Not on the overview**: rows link to the item; owner and snooze stay in the Action Centre |
| — "New task" button | link to `/tasks` (its New task form) | `tasks` | as `createTask` (`src/modules/tasks/actions.ts`): any member for themselves | none | Kept |
| "(7 open, 3 urgent)" and "Three things need you." | open (not snoozed) items in scope; urgent = `severity = 1` | Core | | shared | Kept (numerals: "3 things need you.") |
| "Everything else is on track across both properties." | not derivable | — | — | — | **Replaced** by "{open} open in the Action Centre." |
| Calendar: events per day | `ev_events` overlapping the shown month, status not `cancelled`, scope; `ev_spaces(name)` embedded | `events` | RLS | 1 query, `fetchAll` (order `starts_at, id`) | Kept |
| Calendar: leave per day | `leave_requests` `status = 'approved'` overlapping the month; names from cached `listTeam()`; type from `leave_types` | `rota` | RLS: own leave, plus the team's for `rota.manage` | 1 query `fetchAll` (order `starts_on, id`) + 1 small query | Kept |
| — "Bar" on the leave item | person's department is not on the leave row | — | — | — | **Dropped**; item shows leave type and dates |
| Food safety "Done on time" (92%) | `report_food_safety` (7 days) summed over scope: (`equipment_days_logged` + `cleaning_done`) ÷ (`equipment_days` + `cleaning_due`) [+ checks on time ÷ due with Task 7] | `food_safety` + `reporting` | `reports.view` | 1 RPC, jsonb | Kept (defined as "recorded on the day it was due") |
| — Temperatures bar | `equipment_days_logged ÷ equipment_days` | | | | Kept |
| — Cleaning bar | `cleaning_done ÷ cleaning_due` (late excluded) | | | | Kept |
| — Deliveries bar | deliveries have no due time | — | — | — | **Replaced** by a line "N deliveries, M rejected or with an issue" (`deliveries`, `deliveries_rejected`, `deliveries_with_issue`) |
| — Opening / Closing checks bars | `todays_checklists` rows with `category = 'opening' / 'closing'`, completed ÷ total, **today** | `daily_operations` | RLS | cached | **Replaced** by today's figure, labelled "today"; Task 7 gives the 7-day on-time figure |
| — Allergen changes bar | no on-time source | — | — | — | **Replaced** by a line "Dishes approved: X of Y" (`allergen_recipes`, `is_sub_recipe = false`, not archived; two head counts) — `allergens` module |
| "Open the inspection pack" | link to `/food-safety/records` | `food_safety` | `food_safety.manage` | — | Kept (shown only with the permission) |
| Greeting name, date and time | `workspace.user.fullName` (preferred name first) first word; London date/time | Core | — | none | Kept |
| Bell count (3) | `workspace.unreadCount` | Core | — | none | Kept (count badge instead of the dot) |
| Initials avatar "PS" | `workspace.user.fullName` / email | Core | — | none | Kept; the green presence dot is **dropped** (no source) |
| "OH" chip on the property switch | initials of the scope name | Core | — | none | Kept |
| "This week" pickers on charts | — | — | — | — | **Replaced** by a static period label ("Last 7 days" / "Next 7 days"); choosing periods is plan 4 |
| "Customise" button | — | — | — | — | **Replaced** by an outline link "Dashboard settings" to `settings#dashboard` for `org.manage` only; customise mode is plan 4 |

**Migration needed?** No, for Tasks 1–6. Task 7 adds one read-only function (`public.dashboard_checks_week`) for checks on time; it is optional and needs the owner's go-ahead before it is applied to the remote project.

**Overview query plan (one property or All properties):**
1. `getWorkspace(orgSlug)` — the one `workspace_context()` call (request-cached, shared with the layout).
2. `getPropertyScope(ws)` — `listMyProperties()` (cached, already run by the layout) + two cookies; no extra round trip in practice.
3. Then, in parallel, each card in its own `Suspense` (independent streaming, as today): `getActionItems` (header sentence + Needs you now, one call), PMS window (key figures + rooms chart, one call), forecasts window (key figures + covers chart, one call), today's events, today's shifts + time entries, `getTodaysChecklists` (glance + food safety, one call), `countApprovals` (shared with the menu), repairs head count, labour RPC + budget row, `report_operations`, `report_food_safety`, allergen head counts, calendar events + leave + `listTeam` + leave types, plus the existing lower cards. No query depends on another card's result; no query runs per property.

## Global Constraints

- CLAUDE.md rules apply: design tokens only, all strings through next-intl en-GB (plain British English), WCAG 2.2 AA, 360 px with no sideways scroll, light and dark themes, Core never imports a module, module access only through `ws.enabledModules` / `requireModule`, permissions only through `can()` / `has_permission()` keys.
- No database change in Tasks 1–6. No new dependency. No new permission key.
- No piece shows a page, card or figure the person could not see before. Hiding is a convenience; server checks and RLS are unchanged. Each card checks its module and permission before querying (no query that RLS would only empty).
- Any query that can pass 1,000 rows uses `fetchAll()` with a stable order ending in a unique column; counts use `head: true`; reports use the existing jsonb RPCs.
- A failed read never reads as "nothing": each card shows `Alert tone="warning"` with its own message when its loader fails (pattern of `getActionItems` returning `null`).
- Status is never shown by colour alone (labels, words such as "Overdue", text values inside rings and bars).
- Charts: SVG with `role="img"` and an `aria-label` summary, plus a `<details>` "Show as a table" with a real `<table>` (as `src/modules/reporting/components/daily-chart.tsx` does). Bars and points have visible day labels; "Today" is marked in text.
- Browser storage is a convenience: `localStorage` key `fbhub-nav-groups` is written only when someone opens or closes a group, wrapped in `try/catch`, and the page works without it. The new cookie `fbhub-scope-<organisationId>` (value `all`) is written only when someone chooses "All properties" and deleted when they choose one property.
- Phones: the bottom tabs (`buildStaffTabs`, `buildManagerTabs`) and frontline staff home are unchanged.
- Commits on `claude/fb-hub-product-spec-21oa66` only; before each commit `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` pass; before UI pushes `rm -rf .next && pnpm build` passes. Check port 3000 is free before trusting a browser result.

## Review Focus

1. **Nothing newly visible.** Every nav item keeps exactly its current module/permission condition (Task 1 tests enumerate them); every dashboard card checks module + permission before querying; labour stays behind `pay.manage` + `aal2`; leave items show only what RLS returns (leave type names such as sickness are already shown to rota managers in `WorkingToday`; no new audience).
2. **Property scope.** "All properties" is offered only with two or more properties and only on the overview; every other page keeps using the single remembered property (`getCurrentProperty` unchanged). `setCurrentProperty` accepts only a property the person can use or the literal `all`.
3. **Hydration and storage.** Group open state uses `useSyncExternalStore` with a server snapshot (only the current page's group open) so server and first client render match; no storage access during render on the server.
4. **Combobox accessibility.** The jump box follows the ARIA 1.2 combobox pattern (input `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`; listbox options), works without JavaScript as a plain search form, and Ctrl/Cmd K does not steal the shortcut while typing in another field.
5. **Honest figures.** Labels say "forecast", "today", "last 7 days" / "next 7 days" exactly where the source is that; replaced and dropped figures match the Data sources table.
6. **360 px.** Top bar, key figures, the three charts, the Needs you now list (stacked rows below 768 px, table from 768 px) and the calendar fit with no sideways scroll.

---

### Task 1: Grouped navigation model and labels

**Files:**
- Create: `src/components/app-shell/nav-model.ts` (pure, no `server-only`), `src/components/app-shell/nav-model.test.ts`
- Modify: `src/components/app-shell/nav-items.ts`, `src/components/app-shell/nav-link.tsx` (icon map only), `src/app/app/[orgSlug]/more/page.tsx`, `src/app/app/[orgSlug]/me/page.tsx` (only if they need the new flatten), `src/messages/en-GB.json` (`app.nav`)

**Interfaces:**
- `export type NavGroupKey = "shift" | "safety" | "people" | "property" | "knowHow" | "reports"`.
- `export type NavPlacement = "pinned" | NavGroupKey | "footer"`.
- `export type PlacedItem = NavItem & { placement: NavPlacement; external?: boolean }`.
- `export type NavEntry = { kind: "link"; item: NavItem } | { kind: "group"; key: NavGroupKey; label: string; icon: string; items: NavItem[] }`.
- `export type NavModel = { pinned: NavItem[]; entries: NavEntry[]; footer: NavItem[] }`.
- `export function navItemsFor(input: { base: string; modules: ReadonlySet<string>; can: (p: PermissionKey) => boolean; frontline: boolean; approver: boolean; approvalsBadge?: number; seeSettings: boolean; t: (key: string) => string }): PlacedItem[]` — every current condition from `buildNavSections`, unchanged, plus a placement:
  - pinned: Overview (`exact`), Today (`!frontline`), Approvals (`approver`, badge).
  - shift: Checklists & tasks (the current workflows item: `/tasks` if `tasks`, else `/checklists` if `daily_operations`, else `/actions`; same `match`), Briefings (`briefings`), Handovers & issues (`incidents` or `handovers`, same href/match rules).
  - safety: Food safety (`food_safety`), Allergens (`allergens`), Audits (`audits` and (`audits.conduct` or `audits.manage`)).
  - people: Rota & leave (`rota`, same `exclude`), Clock in (`time_attendance` and `time.clock`), Timesheets (`time_attendance` and `time.manage`, same `match`), Team (`staff`).
  - property: Repairs (`maintenance`), Stock (`stock` and (`stock.count` or `stock.manage`)), Events (`events`).
  - knowHow: SOPs & knowledge (`sop_library`), Assistant (`assistant` and one of `assistant.ask|copilot|manage`).
  - reports: Reports (`reporting` and `reports.view`).
  - footer: Properties & departments (`locations.manage`), Settings & permissions (`seeSettings`, same `exclude`), Help (`/help`, `external: true`, always).
- `export function shapeNav(items: PlacedItem[], groupLabels: Record<NavGroupKey, string>): NavModel` — groups in the fixed order shift, safety, people, property, knowHow, reports; a group with no items is omitted; a group with exactly one item becomes `{ kind: "link" }`; item order inside a group is the order above.
- `export function activeGroup(model: NavModel, pathname: string): NavGroupKey | null` (uses `isNavItemActive`).
- `export function flattenNav(model: NavModel, opts?: { includeExternal?: boolean }): NavItem[]` — pinned, then entries, then footer (Help left out by default).
- `nav-items.ts`: `buildNav(ws: Workspace): Promise<NavModel>` replaces `buildNavSections`; `buildNavItems(ws)` returns `flattenNav(await buildNav(ws))` (More and Me pages keep working). `buildStaffTabs` and `buildManagerTabs` are untouched.
- Messages (`app.nav`): rename values to the approved labels — `workflows` "Checklists & tasks", `briefings` "Briefings", `incidents` "Handovers & issues", `rota` "Rota & leave", `clock` "Clock in", `workforce` "Team", `maintenance` "Repairs", `knowledge` "SOPs & knowledge", `reports` "Reports", `properties` "Properties & departments", `settings` "Settings & permissions"; add `help` "Help", `opensInNewTab` "(opens in a new tab)", `groups.shift` "Shift", `groups.safety` "Safety", `groups.people` "People", `groups.property` "Property", `groups.knowHow` "Know-how", `groups.reports` "Reports"; remove `groups.operations|knowledge|administration`. Before renaming a key, grep `src/` for other users of `app.nav.<key>`; if another screen uses it with the old meaning, add a new key instead.
- Group icons (in `nav-link.tsx` `ICONS`): shift `ClipboardList`, safety `ShieldCheck`, people `Users`, property `Hotel` (the footer's Properties & departments keeps `Building2`), knowHow `BookOpen`, reports `BarChart3`, help `CircleHelp`. Check each name exists in the installed `lucide-react` before use.

- [ ] **Step 1: Write the failing tests** in `nav-model.test.ts` (fake `t` returns the key):
  - All modules and permissions: `shapeNav(navItemsFor(all))` gives pinned `[overview, today, approvals]`, groups in order `shift, safety, people, property, knowHow` with 3/3/4/3/2 items, `reports` as a single `link`, footer `[properties, settings, help]`.
  - Only `daily_operations`, no permissions: pinned has Overview and Today only; Shift is a single link to `/checklists`; no Safety, People, Property, Know-how or Reports entries; footer is Help only.
  - Frontline: no Today. Not an approver: no Approvals. `approvalsBadge: 0` gives no badge.
  - `audits` on without `audits.conduct`/`audits.manage`: no Audits; `stock` without `stock.count`/`stock.manage`: no Stock; `reporting` without `reports.view`: no Reports; `time_attendance` with `time.clock` only: Clock in but no Timesheets.
  - Rota keeps `exclude: [timesheets, clocking]`; Settings keeps `exclude: [settings/locations]`; Help has `external: true`.
  - `activeGroup(model, "/app/x/rota/timesheets")` is `people` (Timesheets), `"/app/x/rota"` is `people`, `"/app/x"` is `null`.
  - `flattenNav` omits Help unless `includeExternal`.
- [ ] **Step 2:** `pnpm vitest run src/components/app-shell/nav-model.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** `nav-model.ts`, rewrite `buildNavSections` as `buildNav` on top of it, update messages and icons; keep `NavSection` export only if still imported (Task 2 removes `Breadcrumbs`).
- [ ] **Step 4:** Tests PASS; `pnpm typecheck` (app-shell still compiles against the old shape until Task 2 — keep a temporary adapter in `app-shell.tsx` that renders `flattenNav` in one list so this commit builds).
- [ ] **Step 5:** Checks, commit `feat(nav): one grouped navigation model with the approved labels`.

### Task 2: List-style sidebar

**Files:**
- Create: `src/components/app-shell/sidebar-nav.tsx` (client), `src/components/app-shell/nav-groups-store.ts` (client storage helpers), `src/components/app-shell/sidebar-nav.test.tsx`
- Modify: `src/components/app-shell/app-shell.tsx` (desktop sidebar), `src/components/app-shell/nav-link.tsx` (`SidebarLink` look, new `SidebarChildLink`), `src/components/app-shell/shell-controls.tsx` (remove `Breadcrumbs`), `src/messages/en-GB.json`

**Interfaces:**
- `SidebarNav({ model, labels }: { model: NavModel; labels: { main: string; showGroup: (g: string) => string; hideGroup: (g: string) => string; newTab: string } })` — renders `<nav aria-label="Main">` with: pinned links; a divider; each entry (group or plain link); a spacer; a divider; footer links. Collapsed sidebar (`collapsed:` variant, existing `SidebarToggle`): all group panels show, group headings become `sr-only`, child links show their group's icon.
- Group: `<button type="button" aria-expanded aria-controls={panelId}>` with icon, label and a chevron (`ChevronDown` open / `ChevronRight` closed, `aria-hidden`); panel `<ul id={panelId} hidden={!open}>` of `SidebarChildLink` (no icon, 13 px, indented 20 px with a left guide line `border-l border-border`).
- Open state: `open = groupKey === activeGroup || stored[groupKey] === true`. The group holding the current page opens on every navigation (stored value ignored for it at load); people can still close it until the next navigation. `nav-groups-store.ts`: `readOpenGroups(): Record<string, boolean>`, `writeOpenGroup(key, open)`, subscribe/notify set, all in `try/catch`; key `fbhub-nav-groups`; written only on toggle. `useSyncExternalStore` server snapshot = `{}`.
- `SidebarLink` (pinned, plain-link groups, footer): 40 px row, 10 px radius, icon 18 px, 14 px text; current page `aria-current="page"`, `bg-tint text-tint-foreground font-semibold`, plus a 3 px `bg-accent` edge bar on the sidebar's right edge (`after:` pseudo-element, rounded); hover `bg-surface-muted`. Badge: navy pill `bg-primary text-primary-foreground rounded-full px-2 text-[11px] font-bold` (current accent badge replaced); the count is also in the link's accessible name (`(13)` sr-only, as `BottomTabLink`).
- Footer Help: `target="_blank" rel="noopener"` with sr-only "(opens in a new tab)".
- Sidebar container: `w-64` (256 px), `bg-surface`, hairline right border; logo row and `SidebarToggle` stay at the top; the organisation switcher, theme switch, name/role, Security, Legal and Sign out move to the account menu (Task 3) — the sidebar foot is the nav footer only, as on the image.
- Messages: `app.nav.showGroup` "Show {group} pages", `app.nav.hideGroup` "Hide {group} pages" (used as `aria-label` only if the visible label is not enough; prefer the visible label with `aria-expanded`); remove `app.breadcrumbs` if unused.

- [ ] **Step 1: Write failing tests** (`renderToStaticMarkup` with a mocked `usePathname` returning `/app/x/rota`):
  - The People group button has `aria-expanded="true"` and its panel has no `hidden`; Safety's button has `aria-expanded="false"` and its panel is `hidden`; `aria-controls` matches the panel id.
  - A single-item group (Reports) renders an `<a>` with no button.
  - The current page link has `aria-current="page"` and `bg-tint`; the Approvals badge text `13` is present with `bg-primary`.
  - Help has `target="_blank"` and the sr-only new-tab text.
  - Server render touches no `localStorage` (test runs in node: would throw).
- [ ] **Step 2:** FAIL. **Step 3:** Implement; replace the sidebar block in `app-shell.tsx`; delete `Breadcrumbs` and its use. **Step 4:** PASS, full `pnpm test`.
- [ ] **Step 5: Browser check** (build, start, port 3000 free): Oakmere demo overview at 1440 in light and dark — groups open/close by mouse and keyboard (Tab to the button, Enter/Space), state survives reload, the current page's group is open after navigating, collapsed sidebar still works, 0 axe violations on `nav`. Stop the server.
- [ ] **Step 6:** Checks, commit `feat(nav): List-style grouped sidebar`.

### Task 3: Top bar — jump box, property switch with All properties, bell and account menu

**Files:**
- Create: `src/components/app-shell/jump-box.tsx` (client), `src/components/app-shell/jump-filter.ts` + `jump-filter.test.ts` (pure), `src/components/app-shell/account-menu.tsx` (client), `src/core/property-scope.test.ts`
- Modify: `src/components/app-shell/app-shell.tsx` (header), `src/components/app-shell/shell-controls.tsx` (`PropertySelect`), `src/core/properties.ts`, `src/core/property-actions.ts`, `src/app/app/[orgSlug]/layout.tsx` (pass scope), `src/messages/en-GB.json`

**Interfaces:**
- `src/core/properties.ts`: `export const propertyScopeCookie = (organisationId: string) => \`fbhub-scope-${organisationId}\``; `export type PropertyScope = { mode: "one" | "all"; current: Property | null; properties: Property[]; locationIds: string[] }`; `export const getPropertyScope = cache(async (ws: Workspace): Promise<PropertyScope>)` — `mode: "all"` only when the cookie is `all` **and** `properties.length > 1`; `locationIds` = all property ids for `all`, else `[current.id]` (or `[]`); `getCurrentProperty` is unchanged (other pages keep one property). Pure helper `export function resolveScope(saved: string | undefined, current: Property | null, properties: Property[]): Omit<PropertyScope, "current" | "properties"> & {...}` for tests (move to a non-server file if `server-only` blocks testing).
- `setCurrentProperty(formData)`: `propertyId` parsed with `z.union([z.literal("all"), uuidSchema])`; `all` → set `fbhub-scope-<org>` = `all` (httpOnly, SameSite Lax, Secure in production, 365 days) and keep the property cookie; a valid property id → set the property cookie and **delete** the scope cookie; anything else → no change. `revalidatePath(..., "layout")` as today.
- `PropertySelect({ orgSlug, current, properties, label, allLabel, scopeAll, overviewHref })`: native `<select>` (kept for accessibility and no-JS submit) inside a 40 px bordered control with a 28 px navy initials chip (`aria-hidden`) and chevron; the "All properties" option renders only when `properties.length > 1` **and** `usePathname() === overviewHref`; selected value is `all` there when `scopeAll`, otherwise the property id.
- `JumpBox({ items, searchAction, labels })` where `items: { label: string; href: string; group?: string }[]` (from `flattenNav(model, { includeExternal: false })` plus group labels), `searchAction = ${base}/search`. Renders `<form action={searchAction} role="search">` with a visually hidden `<label>` "Jump to a page or search", `input name="q" role="combobox" aria-autocomplete="list" aria-expanded aria-controls aria-activedescendant`, a `<kbd>` hint ("Ctrl K"; "⌘ K" after mount on Apple platforms, `aria-hidden`), and a `role="listbox"` of up to 8 matching pages plus a last option "Search everything for “{q}”" when `q.length >= 2`. Keys: ArrowDown/ArrowUp move, Enter opens the active option (or submits the form), Escape closes then clears. Global Ctrl/Cmd K focuses the input and is ignored when focus is in another `input`, `textarea`, `select` or `contenteditable`. Width 360 px from `md`; hidden below `md` where the existing search icon link stays.
- `jump-filter.ts`: `filterPages(items, query, limit = 8)` — case-insensitive, matches label first then group, ranks label-prefix matches first, then label contains, then group contains; stable otherwise.
- `AccountMenu({ initials, name, roleName, organisations, currentOrgId, links, labels })`: 44 px navy initials button (`aria-haspopup="true"`, `aria-expanded`, `aria-controls`) opening a panel (not `role="menu"`; a disclosure with links and buttons): name and role, `ThemeSwitch`, Two-step sign-in (`/account/security`, hidden for anonymous users as now), Legal (new tab), the business switcher (list + "New business"), Sign out (`SignOutForm`). Closes on Escape (focus back to the button) and on outside click. Shown from `lg`; below `lg` the header keeps today's sign-out button.
- Bell: same link and `aria-label` as now; the dot becomes a count badge (`bg-danger text-danger-foreground`, "9+" above 9, `aria-hidden`; the count is already in the label).
- Header layout (from `lg`): jump box left; property switch, bell, account menu right; no breadcrumbs. Below `lg`: logo mark, property switch (truncating), search icon, bell, sign-out (unchanged set).
- Messages: `app.jump.label` "Jump to a page or search", `app.jump.placeholder` "Jump to a page or search", `app.jump.shortcut` "Ctrl K", `app.jump.searchFor` "Search everything for “{q}”", `app.jump.noPages` "No pages match. Press Enter to search.", `app.allProperties` "All properties", `app.account.label` "Your account", `app.account.switchBusiness` "Switch business".

- [ ] **Step 1: Write failing tests:**
  - `filterPages`: "rot" → "Rota & leave" first; "safety" matches Food safety (label) before items in the Safety group; limit honoured; empty query → `[]`.
  - `resolveScope`: cookie `all` with 2 properties → `mode: "all"`, `locationIds` both ids; with 1 property → `mode: "one"`; cookie absent → `one` with `[current.id]`; no properties → `locationIds: []`.
  - Action parsing: `"all"` accepted, a uuid accepted, `"ALL"`, `"<script>"` and an id not in the person's list rejected (unit-test the schema and the list check as a pure function).
  - `JumpBox` static render: one `role="combobox"` input named `q` inside a `form[action$="/search"]`, a `<label>` tied to it, listbox `hidden` initially.
- [ ] **Step 2:** FAIL. **Step 3:** Implement; pass `getPropertyScope` results from the layout to `AppShell` (one extra cookie read; `listMyProperties` is cached). **Step 4:** PASS, full `pnpm test`.
- [ ] **Step 5: Browser check** at 360, 768 and 1440 in light and dark: Ctrl K focuses the box; typing "time" lists Timesheets and Enter opens it; "fryer" + Enter lands on `/search?q=fryer`; with JavaScript off the box submits to search; "All properties" appears only on the overview with two properties and survives reload; choosing a property elsewhere clears it; account menu opens, Escape returns focus; no sideways scroll at 360; 0 axe violations. Stop the server.
- [ ] **Step 6:** Checks, commit `feat(shell): jump box, property switch with all properties, account menu`. (Tasks 1–3 can be pushed and shown at this point.)

### Task 4: Dashboard data layer (page layer, pure shaping first)

**Files:**
- Create: `src/app/app/[orgSlug]/_dashboard/shape.ts`, `shape.test.ts`, `src/app/app/[orgSlug]/_dashboard/data.ts` (`server-only`), `src/modules/rota/shift-status.ts`, `shift-status.test.ts`, `src/components/charts/scale.ts`, `scale.test.ts`
- Modify: `src/modules/rota/components/working-today.tsx` (use `shiftStatus`, behaviour unchanged), `src/components/action-centre/action-list.tsx` (export `actionIcon(kind)` and `actionDetail(item, t)`; no behaviour change)

**Interfaces:**
- `src/modules/rota/shift-status.ts`: `export type ShiftStatus = "working" | "notIn" | "break" | "later" | "leave" | "done"`; `export function shiftStatus(shift: { id: string; membership_id: string | null; starts_at: string; ends_at: string }, ctx: { now: string; timeOn: boolean; onLeave: boolean; entry?: { clock_in_at: string; clock_out_at: string | null; id: string }; breakOpen: boolean }): ShiftStatus` — exactly the branches in `WorkingToday` today.
- `shape.ts` (pure, dates as `YYYY-MM-DD` London):
  - `weekWindow(today: string, direction: "back" | "ahead"): string[]` (7 dates).
  - `pmsByDay(rows: PmsDailyFigures[], days: string[]): { day: string; occupied: number; arrivals: number; departures: number }[]` summing properties; `pmsToday(rows, today, scopeMode): { arrivals; departures; pill: { kind: "occupancy"; pct: number } | { kind: "inHouse"; rooms: number } | null } | null` (occupancy only for one property and when not null).
  - `coversByDay(rows: { day: string; covers: number | null }[], days): { day: string; covers: number | null }[]` (null when no forecast; sum ignores nulls but stays null when all null).
  - `eventsToday(rows: { event_type: string; guests: number; final_guests: number | null }[]): { count: number; guests: number; largest: { type: string; guests: number } | null }`.
  - `shiftCounts(shifts, entries, now, timeOn): { onShiftNow: number; late: number | null; onRotaToday: number }` (uses `shiftStatus`; `late` null when `!timeOn`).
  - `checksPercent(rows: { run_status: string | null }[]): number | null` (null when none due).
  - `checksDaily(daily: { date: string; due: number; completed: number; on_time?: number }[]): { day: string; pct: number | null; onTime: boolean }[]`.
  - `actionSummary(items: ActionItem[], locationIds: string[] | null, now: number): { open: ActionItem[]; snoozed: ActionItem[]; urgent: number; byArea: Record<ActionArea, number> }` (reuses `filterActionItems`/`countByArea`; `null` ids = all).
  - `calendarMonth(month: string /* YYYY-MM */, events: CalEvent[], leave: CalLeave[]): { weeks: { day: string; inMonth: boolean; count: number }[][]; byDay: Record<string, CalItem[]> }` — Monday-first weeks; an item spanning days appears on each day it covers within the month.
  - `foodSafetyScore(props: FsRow[] /* report_food_safety rows */, checks?: { due: number; onTime: number }): { pct: number | null; temperatures: Ratio; cleaning: Ratio; deliveries: { total: number; problems: number } }` where `Ratio = { done: number; due: number; pct: number | null }`.
  - `categoryToday(rows: { category: string; run_status: string | null }[], category: "opening" | "closing"): Ratio`.
- `src/components/charts/scale.ts`: `niceMax(max: number): number` (1, 2, 2.5, 5 × 10ⁿ), `ticks(max: number, count = 4): number[]`, `percentTicks = [0, 25, 50, 75, 100]`.
- `data.ts` loaders, each `cache()`-wrapped, each returning `{ data, error }`-style results (never throwing into the page) and each checking its own gates before querying:
  - `loadPmsWindow(ws, scope, days)` — gate `pms` and (`pms.view` or `pms.manage`); `getFigures(org, scope.locationIds, days[0], days[6])`.
  - `loadForecasts(ws, scope, days)` — gate `rota` and `rota.manage`; `rota_forecasts` select `location_id, day, covers` `.in(location_id)` `.gte/.lte(day)` via `fetchAll` ordered `location_id, day`.
  - `loadEventsToday(ws, scope, today)` — gate `events`; `ev_events` select `id, event_type, guests, final_guests, status`, `starts_at` in today's London bounds, `neq status cancelled`, `.in(location_id)`, `.limit(50)`.
  - `loadShiftsToday(ws, scope, today)` — gate `rota` and `rota.view`; shifts as `WorkingToday` (published, `.in(location_id)`, overlapping today, `fetchAll` ordered `starts_at, id`); time entries and open breaks only when `time_attendance` and `time.manage`; approved leave today for `onLeave`.
  - `loadRepairsOpen(ws, scope)` — gate `maintenance`; head count as in the Data table.
  - `loadLabour(ws, scope, monday)` — only `scope.mode === "one"`, `rota` + `hr_pay`, `pay.manage`, `ws.user.aal === "aal2"`; `labour_cost` (Mon–Sun) and `rota_budgets` (`cost_budget_pence`, `maybeSingle`).
  - `loadChecksWeek(ws, scope, days)` — gate `reporting` and `reports.view` for `report_operations` (`p_location_id` = current id or null); when Task 7's `dashboard_checks_week` exists, call it first (gate `daily_operations`) and fall back to `report_operations` on error code `PGRST202` (function not found).
  - `loadFoodSafetyWeek(ws, scope, days)` — gate `food_safety`, `reporting`, `reports.view`; `report_food_safety(p_org, days[0], days[6], p_location)`.
  - `loadAllergenCounts(ws)` — gate `allergens`; two head counts.
  - `loadCalendar(ws, scope, month)` — events (gate `events`, `fetchAll` ordered `starts_at, id`, `ev_spaces(name)` embedded) and leave (gate `rota`, `fetchAll` ordered `starts_on, id`, plus `leave_types` and `listTeam` for names and property filter: a person with no assigned properties counts for every property).

- [ ] **Step 1: Write failing tests** (`shape.test.ts`, `shift-status.test.ts`, `scale.test.ts`):
  - `weekWindow("2026-12-06", "back")` ends with `2026-12-06` and starts with `2026-11-30`; `"ahead"` starts with `2026-12-06`; across the 25/10 and 29/03 clock changes the dates stay consecutive.
  - `pmsByDay` sums two properties per day and fills missing days with zeros; `pmsToday` for `all` never returns an occupancy pill.
  - `coversByDay` keeps `null` for a day with no forecast (not 0).
  - `eventsToday` uses `final_guests` when set; largest by guests; empty → `count 0`, `largest null`.
  - `shiftStatus`: started shift, no entry, `timeOn` → `notIn`; same with `timeOn: false` → `working`; open break → `break`; leave wins over everything; `shiftCounts` counts distinct people for `onRotaToday` and returns `late: null` without time & attendance.
  - `checksPercent([])` → `null`; 6 of 7 completed → 86.
  - `actionSummary`: a snoozed item is in `snoozed`, not `open`, and not in `urgent`; items with no property show in every scope; `byArea` counts only open items.
  - `calendarMonth("2026-12", …)`: first week starts Monday 30/11 with `inMonth: false`; leave from 21/12 to 23/12 appears on three days; counts match items.
  - `foodSafetyScore`: (6 + 8) ÷ (7 + 9) → 88 (rounded); no due anywhere → `pct: null`; with `checks` it adds them to both sides.
  - `niceMax(203)` → 250; `ticks(240)` → `[0, 60, 120, 180, 240]`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement `shape.ts`, `shift-status.ts` (and switch `WorkingToday` to it), `scale.ts`, `data.ts`; export `actionIcon`/`actionDetail`. **Step 4:** PASS; full `pnpm test`; `pnpm typecheck`.
- [ ] **Step 5:** Checks, commit `feat(dashboard): data loaders and shaping for the new overview`.

### Task 5: Overview page in the Dashboard-Final layout

**Files:**
- Create in `src/app/app/[orgSlug]/_dashboard/`: `registry.tsx`, `header.tsx`, `key-figures.tsx`, `today-glance.tsx`, `week-charts.tsx`, `needs-you-now.tsx`, `needs-you-now-list.tsx` (client), `calendar-card.tsx`, `calendar-view.tsx` (client), `food-safety-card.tsx`, `more-for-today.tsx`, `cards.test.tsx`
- Create shared presentational charts: `src/components/charts/bar-chart.tsx`, `line-chart.tsx`, `grouped-bar-chart.tsx`, `gauge.tsx`, `chart-table.tsx` (+ `charts.test.tsx`)
- Modify: `src/app/app/[orgSlug]/page.tsx` (manager branch only; `StaffHome` branch unchanged), `src/app/app/[orgSlug]/settings/page.tsx` + `settings/actions.ts` (widget list mapping), `src/messages/en-GB.json` (`app.dashboard.*`, `widgets.*` hints, `settings.dashboard.description`)
- Delete if unused afterwards: `src/components/overview/overview-stats.tsx`, the page's `ModuleWidget`/`TodaysChecksWidget` code

**Interfaces:**
- `registry.tsx`: `export type DashCtx = { ws: Workspace; scope: PropertyScope; today: string }`; `export type DashCard = { key: "header" | "key_figures" | "today_glance" | "checks_week" | "covers_week" | "rooms_week" | "needs_you_now" | "calendar" | "food_safety" | "more"; slot: "head" | "row1-main" | "row1-side" | "charts" | "wide" | "row4-main" | "row4-side" | "more"; visible: (ctx: DashCtx) => boolean; Card: (p: { ctx: DashCtx }) => Promise<React.ReactNode> }`; `export const DASHBOARD_CARDS: DashCard[]` in this fixed order. `visible` holds the module/permission gate (same as the loader's). The page maps slots to the grid; plan 4 swaps this fixed order for saved layouts.
- Grid (desktop ≥ 1280 px): row 1 `minmax(0,2.15fr) minmax(0,1fr)` (key figures | today at a glance); row 2 three equal charts; row 3 Needs you now full width; row 4 `minmax(0,2.15fr) minmax(0,1fr)` (calendar | food safety); row 5 "More for today" three columns. 768–1279 px: rows 1 and 4 stack, charts two columns then one. Below 768 px everything is one column in this order: header, Needs you now, key figures, today at a glance, food safety, calendar, checks, covers, rooms, more (urgent work first on phones). Gaps 24 px; empty slots collapse (a hidden card leaves no gap; a row with one card spans full width).
- `header.tsx`: `<h1>` "Good {period}, {firstName}." (26–28 px bold, `PageHeader` sizes); sentence in its own `Suspense` with a fixed-height fallback: `{urgent}` > 0 → `<strong class="text-danger">{urgent, plural, one {# thing needs you.} other {# things need you.}}</strong>` + " " + `{open} open in the Action Centre.`; 0 → "Nothing needs you right now."; load failure → existing `actionCentre.loadFailed`. Right side: London date "Sunday 06/12/2026" and 24-hour time "14:20" (`<time dateTime>`), and for `org.manage` an outline `Button asChild` link "Dashboard settings" to `/settings#dashboard`.
- `key-figures.tsx`: one `Card` with `StatTileRow` of up to three `StatTile`s (each only when its gate passes; card omitted when none): Arrivals (`LogIn`, tone `accent`, qualifier "(today)", pill occupancy/in-house `success`, footnote "Departures: N"); Covers (`ConciergeBell`, tone `warning`, qualifier "(forecast today)", value or "—" with "No forecast", pill "{Type} {guests}" `warning`, footnote "Events today: {count}, {guests} guests"); On shift (`UserCheck`, tone `info`, qualifier "(now)", pill "{late} late" `danger` when > 0, footnote "On the rota today: N"). Each tile links to its page (`/today`, `/rota/planning`, `/rota?view=day`) through a stretched link with a visible focus ring.
- `today-glance.tsx`: `Card` titled "Today at a glance" with `<ul aria-label="Today at a glance">` (keeps `e2e/stage-d.spec.ts`), up to four `<li>` links: Checks done (teal ring `gauge.tsx` size 56 with the % inside as text), Approvals waiting (navy disc with number), Repairs open (navy disc), Labour ("£610" text, label "Labour of £720" / "No budget set" / "Choose a property"); each label is text under the figure; items appear only when gated in.
- Charts (`src/components/charts/*`, presentational, data in, no fetching): `BarChart({ data: { label: string; value: number | null; highlight?: boolean }[]; max: number; ticks: number[]; format: (n: number) => string; summary: string; table: { caption: string; columns: [string, string] } })`, `LineChart({...same, area?: true, callout?: { index: number; text: string } })`, `GroupedBarChart({ series: { key: string; label: string; tone: "primary" | "accent" | "sea" }[]; data: { label: string; values: Record<string, number>; highlight?: boolean }[]; ... })`, `Gauge({ value: number | null; label: string; size: number })`. SVG `role="img"` + `aria-label={summary}`; `ChartTable` renders `<details><summary>Show as a table</summary><Table>…` using the shared table parts. Colours: `--primary` (navy) bars, `--accent` for today/highlight and the line, `--sea-glass` for the third rooms series; legend items are text with a shape swatch, not colour alone. No animation.
- `week-charts.tsx`: three `Card`s with `CardHeader action` = muted period label: "Checks done" / "Checks on time" (Task 7) — `BarChart` % per day, last 7 days, today highlighted; "Covers" — `LineChart` forecast per day, next 7 days, callout "{n} today"; "Rooms" — `GroupedBarChart` occupied/arrivals/departures, next 7 days, subtitle = scope name. Day labels "Mon"…"Sun" and "Today" in en-GB. A card with no data at all shows a one-line muted empty message instead of an empty chart.
- `needs-you-now.tsx` (server) loads and shapes, then renders `NeedsYouNowList` (client) with plain serialisable rows: `{ id, href, icon: string, tone, title, subtitle, property, area: ActionArea, areaLabel, due: string | null, dueLabel, overdue: boolean, owner, severity: 1|2|3, severityLabel }[]` (open and snoozed, at most 200 each; counts from the full list). Header: title "Needs you now" + muted "({open} open, {urgent} urgent)", a sort `Select` ("Most urgent first" default — the RPC order; "Due soonest"). Segmented `Tabs` Open / Snoozed with counts; underline `TabsList` areas All / Food safety / Rota and time / Tasks and issues / Team with counts (areas with 0 still listed for stability); `SearchField` "Search by item, person or property" (filters title, subtitle, property, owner); outline "New task" link when `tasks` is on. ≥ 768 px: `Table` with columns Item (`ItemCell` with `actionIcon`), Property, Area, Due ("Overdue" word + time in `text-danger` when overdue), Owner, Priority (`Badge` danger/warning/neutral with the text label), and a last cell with a chevron link (`aria-label` "Open {title}"). < 768 px: stacked rows (ItemCell + one muted line "Property · Due · Owner" + priority badge), whole row a link. Shows 8 rows; footer link "See all in the Action Centre" (`/actions`, plus `?scope=all` in All properties). Empty → `EmptyState` with the existing `actionCentre.empty` text; load failure → `Alert`.
- `calendar-card.tsx` + `calendar-view.tsx`: month from `?month=YYYY-MM` (validated; default this month; previous/next are links that keep other params); 7-column grid of buttons (`aria-pressed` on the chosen day, `aria-label` "{date}, {n} items"), Monday first, today outlined, count chips (navy) under the date; legend "Events" / "Leave" with shape swatches; right panel lists the chosen day's items (initials circle "EV" or the person's initials, bold title, muted second line: events "{space}, {guests} guests, {HH:mm}", leave "{type}, {date range}"); the client component only switches the chosen day (items for the month are passed in). Card shown when `events` or `rota` is on; legend shows only the kinds available. Below 768 px the panel stacks under the grid; the grid cells are 44 px minimum.
- `food-safety-card.tsx`: `Gauge` (semi-circle, 200 px wide, `role="img"` "Done on time {pct}%" plus the number as visible text) with "Last 7 days" label; then a `<dl>` of rows with bars (`<meter>`-like div with the % as text): Temperatures (days with a reading), Cleaning (done on time), Opening checks (today / last 7 days with Task 7), Closing checks (same); then text lines "N deliveries, M rejected or with an issue" and "Dishes approved: X of Y" (each only with its module); bars below 80% use the warning token and say the % in text; footer outline button "Open the inspection pack" for `food_safety.manage`.
- `more-for-today.tsx`: heading "More for today" and the existing cards, unchanged inside: `GettingStartedWidget`, `HandoversWidget`, `AllergenChangesWidget` (each only when its key is in `organisations.dashboard_widgets`, as today), `DepartmentsToday`, `WorkingToday` (rota + `rota.view`), `WeeklyCost`, `ClockFeed`, `BirthdaysCard`. Move `GettingStartedWidget`, `HandoversWidget` and `DepartmentsWidget` out of `page.tsx` into this file unchanged.
- **How `organisations.dashboard_widgets` maps (decision):** the new design cards are always shown when their module and permission allow (they are not in the catalogue until plan 4 adds their keys, and most businesses' saved lists would otherwise hide them). `action_centre` = Needs you now (always). `getting_started`, `handovers`, `allergen_changes` keep their switches and show in "More for today". `todays_checks` (now the Checks tile and chart), `cleaning` (now the food safety card), `maintenance` (now the Repairs tile), `events` (now the calendar), and `audits`, `location_comparison`, `departments` (placeholders or always shown already) no longer render a separate card. Settings → Dashboard lists only Action Centre (fixed), Getting started, Shift handovers and Allergen changes, with the description "Choose the extra cards shown under the overview. Key figures, charts, Needs you now, the calendar and food safety show automatically when their module is on." `updateDashboardWidgets` keeps every saved key that is not listed (pure helper `mergeWidgetSelection(saved: string[], selected: string[], listed: WidgetKey[]): WidgetKey[]`, Vitest), so plan 4 can still read them.

- [ ] **Step 1: Write failing tests** (`cards.test.tsx`, `charts.test.tsx`, `settings` helper test):
  - `DASHBOARD_CARDS` order and slots are as listed; `visible` is false for `rooms_week` without `pms`, for `covers_week` without `rota.manage`, for `checks_week` without `reports.view` (and without Task 7), for `food_safety` without `reporting`, and `needs_you_now` is always true.
  - `BarChart` renders `role="img"` with the summary, one bar per day, the "Today" label, and a `<details>` table with 7 body rows; `null` values render "No data" in the table, not 0.
  - `Gauge` with `value: null` renders "—" and an `aria-label` that says no data.
  - `NeedsYouNowList` static render: tablist with Open/Snoozed, counts shown, 8 rows max, priority badge text "Critical", overdue row contains the word "Overdue", the search input has a label.
  - Key figures: with only `pms` gates, one tile; occupancy pill text "72% occupied"; with `all` scope, no occupancy pill.
  - `mergeWidgetSelection(["action_centre","todays_checks","handovers"], ["getting_started"], LISTED)` → keeps `todays_checks`, drops `handovers`, adds `getting_started`, `action_centre` first, catalogue order.
- [ ] **Step 2:** FAIL. **Step 3:** Implement the charts, cards, registry and the page (manager branch: `const scope = await getPropertyScope(ws)` then render slots; each card in `Suspense` with a skeleton of its final height to avoid layout shift). **Step 4:** PASS, full `pnpm test`, `pnpm typecheck`.
- [ ] **Step 5: Browser check** on the Oakmere demo (build, start, port 3000 free) at 360, 768, 1280 and 1440 in light and dark, one property and All properties: layout matches the image's order; no sideways scroll; tabs work by keyboard (ArrowRight Open → Snoozed); "Show as a table" opens; calendar day buttons change the list; 0 axe violations on the overview. Note any card that is empty because the demo lacks data (for the report; do not rebuild the demo).
- [ ] **Step 6:** Code review (`code-review` on the diff), handle findings, checks, commit `feat(dashboard): overview in the approved layout`.

### Task 6: E2E, help guides, verification and docs

**Files:**
- Modify: `e2e/phase3.spec.ts` (line ~212: the Breadcrumb assertion becomes `page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Checklists & tasks" })` with `aria-current="page"`), `e2e/stage-e.spec.ts` (lines 69 and 93: "Reports & Performance" → "Reports" with `exact: true`, scoped to `navigation "Main"`), `e2e/phase5b-food-safety.spec.ts` (line 52: open the "Safety" group button first, then expect "Food safety"), `e2e/phase5a-allergens.spec.ts` (line 115: same with "Allergens"), `e2e/phase2.spec.ts` (line 144: "Settings" → "Settings & permissions"), `e2e/phase6a-action-centre.spec.ts` (line 130: confirm "Today" still resolves to the pinned link; scope to `navigation "Main"`), `e2e/stage-d.spec.ts` (lines 129–130 keep passing: "Today at a glance" list and "Departments today" heading), `e2e/stage-c.spec.ts` (phone tabs unchanged; re-run only); grep `e2e/` and `scripts/` once more for every old label in Task 1.
- Create: `e2e/dashboard.spec.ts` (signed-in owner; skips without `E2E_OWNER_EMAIL`, like the others)
- Modify: `scripts/help-screenshots.mjs` (`nav-overview` markers: logo, jump box, property switch, `navigation "Main"`, bell; `nav-action-centre` markers: the "Approvals waiting" glance item and the "Needs you now" heading; `nav-account` markers: the account menu button, then theme choice, Two-step sign-in and Sign out inside the opened panel; `rota-open`: link "Rota & leave"), `src/messages/en-GB.json` help guide text that names renamed items or the old account area (`find-your-way-around` steps and alts, `build-and-publish-the-rota` "Rota & Leave", `report-an-issue` "Incidents & Handovers", `read-your-reports` "Reports & Performance", `your-shifts-and-leave` "Rota & Leave", `use-today-and-the-action-centre` if it describes the old overview), `src/help/shots.json` (regenerated by the script)
- Modify docs: `CHANGELOG.md`, `docs/ARCHITECTURE.md` (decisions table), the spec status line, `docs/DESIGN_SYSTEM.md` (navigation and chart notes), `docs/legal/drafts/cookie-notice.md` (live cookie notice), `docs/COMPLIANCE_CHECKLIST.md`

- [ ] **Step 1:** `e2e/dashboard.spec.ts`: overview shows headings "Needs you now", "Covers" or the cards the account can see, the "Today at a glance" list; Ctrl+K focuses the jump box, typing "time" then Enter opens Timesheets; the Safety group opens by click and stays open after reload; ArrowRight on the Open tab selects Snoozed; at 360 px `scrollWidth <= innerWidth`; axe 0 violations (`wcag2a, wcag2aa, wcag21aa, wcag22aa`) at 360 and 1440 in light and dark.
- [ ] **Step 2:** Update the existing specs above; run `pnpm e2e -- --trace off` for the changed specs if `E2E_OWNER_*`/`E2E_STAFF_*` accounts are configured; otherwise say plainly which specs were not run.
- [ ] **Step 3:** Help: update the guide texts (British English, menu paths like "**People**, then **Rota & leave**"); run `HELP_DEMO_PASSWORD=… node scripts/help-screenshots.mjs` against a local build with the password read from the scratchpad file (never printed). If the password is not available, leave the old images, list every affected guide id in the report and say the screenshots are stale.
- [ ] **Step 4:** `node scripts/ui-check.mjs <scratchpad>/plan3/after` (all ten pages plus the overview at 360 and 1440, light and dark): expect no sideways scroll and 0 axe violations, or no worse than the plan 2 baseline with each item explained.
- [ ] **Step 5: Docs.**
  - CHANGELOG (06/12/2026): "Sidebar and dashboard redesign (plan 3)": grouped List menu, renamed menu labels, jump box, All properties on the overview, account menu, overview in the approved layout, every replaced or dropped figure from the Data sources table in one line each, no database change.
  - ARCHITECTURE decisions rows: (1) one grouped nav model in `nav-model.ts`, open groups remembered in `localStorage` (`fbhub-nav-groups`); (2) "All properties" is a separate cookie `fbhub-scope-<org>` read only by the overview, so single-property pages are unaffected; (3) dashboard card registry and loaders live in `src/app/app/[orgSlug]/_dashboard/` (page layer may import modules; Core does not); fixed default layout until plan 4; how `dashboard_widgets` maps; (4) charts are server-rendered SVG with table alternatives, no chart library; (5) forward-looking covers and rooms windows.
  - Spec status line: "Part 2 List style and the Part 3 layout (fixed) built 06/12/2026 (plan 3); Rail and Search styles, menu style choice, shortcuts and customise mode follow in plan 4 with `member_preferences`." Update "Delivery order" to match (plan 3 = sidebar List + fixed dashboard, plan 4 = preferences, other styles, customise).
  - Cookie notice: add `fbhub-scope-` + workspace ID (httpOnly, SameSite Lax, Secure in production, 365 days, set only when "All properties" is chosen, removed when one property is chosen; functionality in line with the person's preference) and the `localStorage` key `fbhub-nav-groups` (which menu groups are open; written only when someone opens or closes a group; appearance and functionality); update the technical list at the end. COMPLIANCE_CHECKLIST: add or update the cookie-notice item with [V] evidence (the code paths) and keep it unticked until the owner reviews the notice.
- [ ] **Step 6:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` and `rm -rf .next && pnpm build`; quote results. Commit `test(dashboard): e2e and help updates; docs`. (Push, Vercel check and presentation are the controller's. Per the owner's standing rule, adding demo data for any empty card waits for phase approval, and rebuilding the demo waits for the owner to ask.)

### Task 7 (optional): "Checks on time" SQL function — needs owner go-ahead to apply to remote

The page already works without this (Tasks 4–5 fall back to `report_operations` "checks done" and today's opening/closing figures). This task only upgrades three figures: the checks chart to on time per day, and the opening and closing checks bars to 7-day on time.

**Files:**
- Create: `supabase/migrations/<timestamp>_dashboard_checks_week.sql`, `supabase/tests/dashboard_checks_test.sql`
- Modify: `src/lib/supabase/database.types.ts` (regenerate after apply), `src/app/app/[orgSlug]/_dashboard/data.ts` (already calls it first; drop nothing), `CLAUDE.md` (add the suite to the database tests list), `docs/DATABASE_SCHEMA.md` (migration log), `CHANGELOG.md`

**Interfaces:**
- `public.dashboard_checks_week(p_org uuid, p_location uuid, p_from date, p_to date) returns table (day date, category text, due int, completed int, on_time int)`; `language plpgsql stable security invoker set search_path = ''`; raises `42501` unless `private.module_member(p_org, 'daily_operations')`; raises `P0001` when `p_to < p_from` or the period exceeds 31 days; due and on-time rules copied from `report_operations` (`20261204104358_p6c_report_operations_today.sql`: scheduled templates by weekday, template and property lifetime, today counted only once due or done, on time = completed by `due_time` London); grouped by day and `checklist_templates.category`; RLS of the caller applies to templates, runs and locations (department scoping included). `revoke all … from public, anon; grant execute … to authenticated`. No table, no grant change.

- [ ] **Step 1: Write the failing SQL suite** `dashboard_checks_test.sql` (self-rolling-back `do` block, fixtures insert module grants before switching modules on): (1) member of business A gets nothing for business B (raises or returns 0 rows); (2) `anon` cannot execute; (3) module off raises 42501; (4) a run completed before its due time counts in `on_time`, one completed after does not, both count in `completed`; (5) today's checklist not yet due is not counted as due; (6) a department-limited manager does not count another department's checklists; (7) a 32-day period raises. Expect `… TESTS PASSED (7/7)`.
- [ ] **Step 2:** Write the migration. **Stop: ask the owner before applying it to the remote Supabase project** (CLAUDE.md: applying migrations is an external change). Until then, commit only after the owner agrees, or leave the task unstarted.
- [ ] **Step 3 (after go-ahead):** Apply; run the new suite, `catalogue_test.sql`, `table_grants_test.sql`, `rls_phase3_test.sql` and `reports_p6c_test.sql`; read `get_advisors` (security) and confirm only the known accepted warnings; regenerate types.
- [ ] **Step 4:** Browser check that the chart title reads "Checks on time" and the food safety bars say "last 7 days"; checks, commit `feat(db): dashboard checks on time by day and category`.
