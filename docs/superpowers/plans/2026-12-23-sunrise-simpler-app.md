# Sunrise, a simpler Taventra Hub: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** approved by the owner 24/12/2026, with T1–T6 of spec §10 agreed and T7–T9 left as they are. Built natively, one review at the end. Publishing needs a separate go-ahead.

**Goal:** a manager sees on one screen what needs them and what is on today, and reaches any page from plain word menus, in the Sunrise colours.

**Architecture:** the colours are a token layer that applies only on screen, and only when the workspace shell or an account page is showing. The menus are data (`menu-map.ts`) laid over the existing navigation model, so existing access rules are reused. Home, My work and the red number share one pure grouping module (`src/core/my-work.ts`) and one list of open items.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript strict, Tailwind 4 tokens, next-intl (en-GB), Supabase (read through the existing functions), Vitest, Playwright. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-23-sunrise-simpler-app-design.md`. **Page lists:** `docs/redesign/sunrise/coverage.md` (all 177 pages) and `docs/redesign/sunrise/clutter.md`. Drawings: canvas "Taventra Hub: simpler layout", page "Sunrise, chosen".

## Global Constraints

- Work only on `claude/sunrise-simpler-app` (from live `0a289be`). Never push to `claude/fb-hub-product-spec-21oa66` without the owner's go-ahead.
- No migration, database write, setting, secret, paid service or new package. If a step seems to need one, stop and ask.
- Logo unchanged. Rota grid, department, weather and meal colours unchanged. Staff phone layout unchanged. Public, booking, sign-in and print pages unchanged.
- Existing server actions, forms, permission checks and page addresses stay as they are. Hiding a link is never the control.
- British English through `src/messages/en-GB.json`; £, DD/MM/YYYY, 24-hour, Europe/London. Say "Manager Assistant" only.
- Text at least 4.5:1, field borders at least 3:1, targets at least 44 px, visible focus, reduced motion respected, no sideways scroll at 360 px.
- Sunrise values are exactly those in spec §8. No raw colours in components (`no-hex-in-pages.test.ts` stays green).
- A failed read shows an error and "Try again"; never 0 and never "All clear".
- Before each commit: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, and the leak check at 0.
- Tests and timings run on the local copy only (`scripts/local-app`, `scripts/db-local`), never on live.

## Review Focus

1. **Department managers:** their menus show the new pages that suit their department, never another department's and never an empty menu. (Task 3)
2. **A business with few modules:** no empty menus, boxes, figures or phone tabs, and the page still looks finished. (Tasks 3, 5, 8)
3. **Counts:** Home, My work and the red number agree for the same person at the same moment, including after snoozing or approving. (Tasks 6 to 8)
4. **A slow or failed list of jobs:** the header and the rest of Home still show, with a plain message and "Try again". (Tasks 6 to 8)
5. **Old links, pins and layouts:** a pinned Today page, an Action Centre notification and a saved Overview all still work. (Tasks 4, 7, 8)

## Files

| File | Job |
|---|---|
| `src/app/globals.css` | Sunrise token layer, `.rota-classic` scope |
| `src/components/app-shell/menu-map.ts` (new) | The eight menus, their columns, pages and access rules |
| `src/components/app-shell/app-header.tsx` (new) | The two-row computer header |
| `src/components/app-shell/menu-panel.tsx` (new) | One open menu, as columns of words |
| `src/components/app-shell/phone-tabs.ts`, `phone-bar.tsx`, `phone-more-sheet.tsx` | Phone bar and Menu |
| `src/core/my-work.ts` (new) | Groups, order and count of open work |
| `src/app/app/[orgSlug]/inbox/*` | My work page |
| `src/app/app/[orgSlug]/_home/*` (new) | The new Home; `_dashboard/*` loaders and cards are reused |
| `src/app/app/[orgSlug]/reports/page.tsx` | "Figures by area" |

---

## First: two faults found while checking

### Task 0: Fix the licence page and the event sheet title

**Files:** create `src/modules/regulatory/licence-copy-labels.ts`; modify `src/modules/regulatory/components/licence-copy.tsx`, `src/app/app/[orgSlug]/regulatory/licences/[id]/page.tsx`, and `SheetHeaderActions` in the events module, with tests.

`/regulatory/licences/[id]` crashes in a production build: the server page reads `COPY_LABELS` from a browser-only file.

- [ ] **Step 1:** Write a test that no server page imports a plain value from a `"use client"` file. Run it. Expected: FAIL, naming this page and any other.
- [ ] **Step 2:** Move the list to the new shared file. Run again. Expected: PASS. Open a licence in a production build on the local copy. Expected: it opens.
- [ ] **Step 3:** Give the event sheet title its full width at 1440, 768 and 390 px.
- [ ] **Step 4:** Commit "Fix: licence page crash and event sheet title".

"Manager Copilot" still shows on two settings pages because it is stored in the database. Changing it needs a migration, so it is **not** in this plan; ask the owner separately.

---

## Step 1: colours, menus and phone bar

### Task 1: The Sunrise colours

**Files:**
- Modify: `src/app/globals.css`, `src/app/app/[orgSlug]/layout.tsx`, `src/app/account/security/page.tsx`, `src/app/account/terms/page.tsx`, `src/components/brand/logo.tsx` (own colour tokens, same values), and every rota view (week grid, day view, day agenda, phone list, staffing chart, `/rota/range`, today's rota panel)
- Create: `src/app/app/[orgSlug]/error.tsx`, `src/app/app/[orgSlug]/not-found.tsx`, so an error keeps the menus and colours
- Test: `src/lib/contrast.test.ts`, `src/lib/sunrise-scope.test.ts` (new), `print-theme.test.ts`

**Interfaces:**
- Produces: `data-look="sunrise"` on the workspace shell; tokens `--home-band`, `--box-peach`, `--box-mauve`, `--box-cream`, `--count`, `--count-foreground`, `--header`, `--header-foreground`; class `.rota-classic`.

Selectors: light `:root:has([data-look="sunrise"])`; dark `:root[data-theme="dark"]:has([data-look="sunrise"])`; device preference `:root:not([data-theme="light"]):has([data-look="sunrise"])` inside the dark media query. All three sit inside `@media screen`, so paper keeps today's colours. The layer sits on `:root`, so nothing drawn outside the shell is missed. Every token listed in section 3 of the coverage file gets a Sunrise value in both themes, including `--cta*` (the real main button) and `--glass-*`. `.area-*`, `.gloss-*`, `.band-*` and `HEADER_AREA_COLOURS` go when nothing uses them.

- [ ] **Step 1: Write the failing tests**

```ts
// contrast.test.ts: describe.each(["sunrise light", "sunrise dark"])
it.each(["background","surface","surface-muted","box-peach","box-mauve","box-cream","header"])("text is readable on --%s", (bg) => {
  for (const fg of ["foreground","muted-foreground","accent-text","danger-text"])
    expect(contrastRatio(colour(theme, fg), colour(theme, bg))).toBeGreaterThanOrEqual(4.5);
});
it("the main text is readable on every stop of --home-band", …4.5);
it("field borders are 3:1 on --surface, --surface-muted and --background", …3);
it("button and red-number labels are 4.5:1, hover included", …4.5);
// existing checks for status tones, charts, tint and focus ring run for both Sunrise themes too

// sunrise-scope.test.ts
it("the two dark Sunrise blocks are identical");
it("every token in the light Sunrise block has a dark value");
it("no Sunrise value is set outside a [data-look='sunrise'] selector");
it("does not redefine --dept-*, --rota-head, weather, meal or --logo-* tokens");
it("Sunrise is inside @media screen, so printed pages do not change");
it("the logo's words and leaves have their own tokens with today's values");
it(".rota-classic repeats today's :root value, light and dark, for each token it sets");
```

- [ ] **Step 2:** Run `pnpm vitest run src/lib`. Expected: the new tests fail with "No block for …".
- [ ] **Step 3:** Add the token layer, the marker attribute and `.rota-classic` (it sets back `--surface`, `--surface-muted`, `--border`, `--foreground`, `--muted-foreground`, `--table-head` `--accent-text`, `--ring`, the corner sizes and any other token a rota view reads).
- [ ] **Step 4:** Run `pnpm vitest run src/lib`. Expected: PASS.
- [ ] **Step 5:** On the local copy take pictures before and after, light and dark, of every rota view, the logo, the landing page, sign-in, guest booking, the spa embed, `/onboarding`, `/admin`, the tablet kiosk, `/verify`, and the printed rota, allergen chart, HACCP plan and event sheet. Expected: no pixel differs in any of them.
- [ ] **Step 6:** Commit "Sunrise: colours for the signed-in app".

### Task 2: Shared pieces

**Files:**
- Modify: `src/components/ui/button.tsx`, `card.tsx`, `link-tabs.tsx`, `src/components/app-shell/section-tab-list.tsx`, `area-tabs.tsx`, `page-header.tsx`, and in `src/components/ui`: `glass-panel`, `glass-row`, `hero-card`, `feature-card`, `stat-tile`, `list-row`, `feedback`, `form-controls`, `tabs`; also `settings-nav.tsx` and the Assistant panel
- Create: `src/components/ui/box.tsx`
- Test: beside each file

**Interfaces:**
- Produces: `Box({ title, count?, strip?, footer?, children }: { title: string; count?: number | string; strip?: "peach" | "mauve" | "cream"; footer?: ReactNode; children: ReactNode })`, a labelled section with a title strip.

- [ ] **Step 1: Write the failing tests**

```ts
it("Box is a region named by its title and shows its count");
it("Box without a strip has a plain title row");
it("tabs are words with aria-current on the open one, and no icon");
it("PageHeader shows one title, one line and its actions, with no hero panel");
```

- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement: boxes 14 px corners, buttons 10 px and 44 px high, tabs underlined 3 px. Shapes come from tokens whose defaults are today's values, and only the Sunrise layer changes them, because sign-in, booking, the kiosk and `/verify` share these pieces without `.brand-navy`. Repeat the pictures of Task 1 Step 5. Fix the undefined `bg-card` on the HACCP dialog and quick waste form.
- [ ] **Step 4:** Run `pnpm test`. Expected: PASS.
- [ ] **Step 5:** Commit "Sunrise: boxes, buttons, tabs and page titles".

### Task 3: The menus as data

**Files:**
- Create: `src/components/app-shell/menu-map.ts`, `menu-map.test.ts`
- Modify: `src/core/department-menu.ts` and its test, `src/components/app-shell/nav-items.ts`, `src/messages/en-GB.json` (`app.menus`)

**Interfaces:**

```ts
export type MenuKey = "operations" | "fnb" | "events" | "rooms" | "spa" | "people" | "safety" | "reports";
export type MenuColumn = { key: string; label: string | null; pages: NavItem[] };
export type Menu = { key: MenuKey; label: string; columns: MenuColumn[] };
export type MenuGate = { modules: ReadonlySet<string>; can: (p: PermissionKey) => boolean; regulatory: boolean; workforceReports: boolean };
export function buildMenus(input: { base: string; model: NavModel; gate: MenuGate; scope: ReadonlySet<string> | null; t: (key: string) => string }): Menu[];
export function menuFor(menus: Menu[], pathname: string): MenuKey | null; // longest matching address
export function settingsLinks(input: { base: string; model: NavModel; gate: MenuGate }): NavItem[];
```

A page already in `NavModel` shows when the model has it, so its rule is not written twice. Pages new to the menus use exactly the rule their page checks:

| Address | Shown when |
|---|---|
| `/maintenance/equipment` | module `maintenance` |
| `/eighty-six` | module `daily_operations` |
| `/kitchen/prep` | `daily_operations`, and `fnb.prep` or `fnb.prep_manage` |
| `/stock/costing` | `stock` and `allergens`, and `stock.manage` |
| `/stock/deliveries`, `/stock/stocktakes`, `/stock/waste` | `stock`, and `stock.count` or `stock.manage` |
| `/allergens/check` | `allergens` |
| `/allergens/menus` | `allergens`, and `allergens.manage` or `allergens.approve` |
| `/events/tasks` | `events` |
| `/events/rooms` | `events`, and `events.manage` |
| `/housekeeping/assign` | `housekeeping`, and `housekeeping.inspect` |
| `/spa/bookings`, `/spa/waitlist` | the Spa menu's present rule |
| `/spa/packages` | `spa`, and `spa.manage` |
| `/spa/vouchers` | `spa`, and `spa.manage` or `spa.book` |
| `/rota/week-plan`, `/rota/absence` | `rota`, and `rota.manage` |
| `/rota/takings` | `rota`, and `takings.manage` |
| `/staff/new-starters` | `staff`, and `staff.new_starters` |
| `/staff/skills` | `staff` |
| `/staff/competency` | `staff`, and `staff.view` |
| `/staff/pay/sickness` | `staff`, `hr_pay` and `rota`, and `pay.manage` |
| `/staff/hr-log` | `staff` and `hr_pay`, and `audit.view` |
| `/staff/reports` | `staff`, and `workforceReportAccess(ws).any` |
| `/food-safety/cleaning`, `/food-safety/deliveries` | `food_safety` |
| `/food-safety/records` | `food_safety`, and `food_safety.manage` |
| `/audits/actions` | `audits` |
| `/regulatory/licences` | `regulatory_intelligence`, and `regulatory.view` |
| `/regulatory/martyns-law` | `regulatory_intelligence`, and `regulatory.protect` |
| `/reports/performance` | `reporting`, and `reports.view` |
| `/settings/integrations` | `pms` with `pms.manage`, or `integrations.manage` |

Each row was compared with its page on 24/12/2026. The stock and spa rows are deliberately narrower than their pages, so people without those tasks are not offered them. `/reports/summary` is linked from Reports, not the menu. The page's own check always decides.

Additions to `department-menu.ts`:

| Department kind | New addresses |
|---|---|
| Every kind | `/rota/week-plan`, `/rota/planning`, `/rota/absence`, `/staff/skills`, `/staff/competency`, `/staff/new-starters` |
| Kitchen | `/kitchen/prep`, `/eighty-six`, `/stock/costing`, `/stock/deliveries`, `/stock/stocktakes`, `/stock/waste`, `/allergens/check`, `/allergens/menus`, `/food-safety/cleaning`, `/food-safety/deliveries`, `/food-safety/records`, `/audits/actions`, `/events/tasks` |
| Front of house | `/eighty-six`, `/allergens/check`, `/allergens/menus`, `/events/tasks` |
| Bar | `/eighty-six`, `/stock/deliveries`, `/stock/stocktakes`, `/stock/waste`, `/allergens/check`, `/allergens/menus`, `/events/tasks` |
| Housekeeping | `/housekeeping/assign`, `/maintenance/equipment` |
| Spa | `/spa/bookings`, `/spa/waitlist`, `/spa/packages`, `/spa/vouchers` |
| Maintenance | `/maintenance/equipment` |
| Events, Reception | `/events/tasks`, `/events/rooms` |

- [ ] **Step 1: Write the failing tests**

```ts
it("lists the eight menus, columns and pages of spec §4 in order, for an owner with every module");
it("Rooms and Spa are separate menus");
it.each(GATES)("%s shows only when its module and permission are both there"); // one row per table line, each condition removed in turn
it("a menu with no pages is left out, and so is a column with none");
it("a business with only Rota shows HR & Payroll and no empty menu");
it("nothing is lost: every NavModel page is in a menu, settingsLinks or the list [home, today, inbox, actions, approvals, assistant]");
it("a kitchen manager gets Prep list and Waste, and no Spa or Rooms menu");
it("a spa manager gets Bookings and Waitlist, and no Food & Beverage menu");
it("menuFor picks the longest match: /stock/waste/new is Food & Beverage; /rota/takings is Reports");
it("every address in the map has a page file");
```

- [ ] **Step 2:** Run `pnpm vitest run src/components/app-shell/menu-map.test.ts src/core/department-menu.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `menu-map.ts`, the scope lists and the labels.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit "Menus: eight word menus with the pages people use".

### Task 4: The computer header

**Files:**
- Create: `src/components/app-shell/app-header.tsx`, `menu-panel.tsx`, and their tests
- Modify: `app-shell.tsx`, `all-pages-panel.tsx`, `header-labels.ts`, `jump-box.tsx`, `breadcrumb-trail.ts`, `area-tabs.tsx`, `section-tabs.tsx`, `account-links.ts`, `e2e/dashboard.spec.ts`
- Remove once unused: `area-bar.tsx`, `area-dropdown.tsx`, `header-pins.tsx`, `my-work-link.tsx`, `regulatory-link.tsx`, `notifications-link.tsx` with their tests

**Interfaces:**
- Consumes: `Menu[]`, `menuFor`, `settingsLinks` (Task 3); `pinsFor` (unchanged).
- Produces: `AppHeader({ menus, settings, pins, work, … })`, with `work: ReactNode` the red number of Task 6. Until then it keeps today's number.

- [ ] **Step 1: Write the failing tests**

```ts
it("shows Home, the person's menus and All pages in order, as words without icons");
it("opens one menu at a time; Escape closes it and returns focus to its button; Tab moves through its links");
it("the open page's menu has aria-current and the underline");
it("All pages lists 'Pinned by you' first, then every menu, then Settings");
it("a saved pin to /today still shows under 'Pinned by you' and opens");
it("search finds pages that are only in the new menus");
it("page tabs come from the new menus, one row only; breadcrumbs follow the same menus");
it("the account menu has My details (/me)");
it("the Manager Assistant link shows only with its module and permission");
it("below 1024 px the second row is one Menu button");
```

- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement with the existing `header-menu-state.ts` reducer. Pins keep their saved setting (`shortcuts`) and their editor.
- [ ] **Step 4:** Run `pnpm test`. Expected: PASS.
- [ ] **Step 5:** On the local copy check 1440, 1100 and 768 px, light and dark, keyboard only. Expected: header at most 120 px tall, no sideways scroll, 0 axe violations.
- [ ] **Step 6:** Commit "Header: two rows, word menus, pins in All pages".

### Task 5: The phone bar and Menu

**Files:** modify `phone-tabs.ts`, `phone-bar.tsx`, `phone-header.tsx`, `phone-more-sheet.tsx`, `more-sections.ts`, `src/app/app/[orgSlug]/more/page.tsx`, and their tests; remove `phone-areas.tsx` if unused.

**Interfaces:**
- Consumes: `Menu[]`, `settingsLinks` (Task 3). `phoneTabs(model, base, labels, opts)` keeps its signature.

- [ ] **Step 1: Write the failing tests**

```ts
it("a manager gets Home, My work, Rota, Menu");
it("without the Rota module: Home, My work, Menu");
it("staff keep Today, Rota, Checklists, Me exactly"); // snapshot of today's result
it("Approvals, Action Centre and Today light the My work, My work and Home tabs");
it("Menu lists the person's areas; an area opens its grouped pages with 'Back to menu'");
it("Manager Assistant is in Menu, by the same rule as on a computer");
it("All pages, Settings and Help are at the foot of Menu, by the same rules as today");
```

- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement: words only, bar 56 px plus the safe area. The staff bar keeps its icons.
- [ ] **Step 4:** Run `pnpm test`, then check 360 and 390 px, light and dark. Expected: PASS, nothing hidden behind the bar.
- [ ] **Step 5:** Commit "Phone: Home, My work, Rota, Menu". Send the owner pictures of Step 1.

---

## Step 2: Home

### Task 6: One list of work and one count

**Files:**
- Create: `src/core/my-work.ts`, `my-work.test.ts`, `src/components/app-shell/work-count.tsx` and its test
- Modify: `src/components/app-shell/needs-store.ts`, `needs-server.ts`, `shell-counts.ts`, `area-tabs.tsx`, `tab-counts-server.ts`
- Test: `supabase/tests/action_centre_test.sql` (one check added; no migration)

**Interfaces:**

```ts
export const WORK_GROUPS = ["checks", "approve", "team"] as const;
export type WorkGroup = (typeof WORK_GROUPS)[number];
export type WorkItem = Pick<ActionItem, "kind" | "ref_id" | "title" | "detail" | "link" | "severity" | "due_at" | "snoozed_until">;
export function workGroupOf(kind: string): WorkGroup;
export function groupWork<T extends WorkItem>(items: readonly T[], now: number): Record<WorkGroup, T[]>;
export function workCount(items: readonly WorkItem[], now: number): number;
```

- `approve`: `leave_pending`, `claim_pending`, `swap_pending`, `availability_pending`, `timesheets_to_approve`, `sop_review`, `allergen_review`, `checklist_countersign`, `handover_unacknowledged`, `audit_approval`, `stocktake_approval`, `refusal_review`, `spa_online_request`
- `team`: `certificate_expiring`, `qualification_missing`, `qualification_expired`, `new_starter_checkin`, `clock_in_missing`, `open_shift_soon`
- `checks`: every other kind, including ones added later
- Order: `severity` ascending; then late (`DEADLINE_KINDS` with `due_at` before now); then `due_at` ascending with none last; then `ref_id`

- [ ] **Step 1: Write the failing tests**

```ts
it("puts every known kind in one group"); // walks the kinds in action-centre.ts
it("an unknown kind goes to checks");
it("leaves out items snoozed until later and keeps ones whose snooze has passed");
it("orders by severity, late, oldest, then id");
it("workCount equals the three groups added together");
it("the red number shows nothing while loading or after a failure, never 0");
it("the red number says '12 things need you' to a screen reader, and shows 99+ above 99");
```

SQL check in the suite: for one approver, the seven approval kinds from `action_centre` (issues with nobody assigned) number the same as `approvals_count`.

- [ ] **Step 2:** Run them. Expected: the TypeScript tests fail; the SQL check passes. If the SQL check fails, stop and find out why before going on.
- [ ] **Step 3:** Implement. The red number and the page tabs read the one `needsStore` list, so a page view reads the Action Centre at most once. It loads after the page has drawn, is kept for 60 seconds, and never repeats on a timer. A person whose list cannot be read gets no number.
- [ ] **Step 4:** Count reads on the local copy with `scripts/local-app/calls.mjs` over ten pages, before and after. Expected: no page reads the Action Centre more than once, and the total is no higher than today. If it is higher, stop and tell the owner before going on: the live database is small.
- [ ] **Step 5:** Run `pnpm test` and `scripts/db-local/test.sh action_centre`. Expected: PASS.
- [ ] **Step 6:** Commit "My work: one list, one count".

### Task 7: The new Home

**Files:**
- Create in `src/app/app/[orgSlug]/_home/`: `home.tsx`, `band.tsx`, `needs-you.tsx`, `today.tsx`, `cards.ts`, `jobs-by-area.ts`, and tests
- Modify: `src/app/app/[orgSlug]/page.tsx` (overview branch only), `home-page.test.tsx`, `en-GB.json` (`app.home`, `workspaceCustomise.dashboardCards`)

**Interfaces:**
- Consumes: `groupWork` (Task 6); `loadOpenItems` inside `WaitForItems`, `loadShiftsToday`, `loadChecksToday`, `loadForecasts`, `loadHealth`, `todaysPlan`, `gates` and `DASHBOARD_CARDS` from `_dashboard`.
- Produces: `HOME_SURFACE = "page:home"`; `jobsByArea(items: WorkItem[], menus: MenuKey[], now: number): { menu: MenuKey; count: number }[]`.

`jobsByArea` maps each kind with `navAreaOf`: `briefing` and `operations` → operations, `finance` → people, `maintenance` → operations, `intelligence` → reports. It lists only menus the person has. The band and Needs you are fixed. Plan, On shift and Jobs by area can be moved or hidden, and the other `DASHBOARD_CARDS` start hidden. The band uses `values.band`: `"sunrise"` (standard) or `"picture"` (the person's saved picture, with today's white text and shade).

- [ ] **Step 1: Write the failing tests**

```ts
it("shows the band, Needs you and Today in that order");
it("each Needs you box shows three items at most, its total, and 'See all N' to its My work tab");
it("an empty group says 'Nothing waiting'");
it("when the list fails, Needs you and Jobs by area say so with Try again, and the band still shows");
it("a figure whose module is off or permission is missing is left out; one that failed says 'Not available'");
it("jobs by area adds up to the Needs you total for a person with every menu");
it("jobs in a menu the person does not have still count, under 'Other'");
it("ignores a saved 'dashboard' layout and never writes to it");
it("a card added in Customise is saved under page:home and shows under Today");
it("Getting started shows until set-up is finished");
it("a department manager and a staff member get their own homes, not this one");
```

- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. Each box loads on its own behind a placeholder of the same height, so nothing jumps.
- [ ] **Step 4:** Run `pnpm test`, then check on the local copy with demo data at 1440, 768 and 390 px, light and dark, against the drawings. Expected: PASS; at 1440 × 1140 the whole standard Home fits on one screen; 0 axe violations.
- [ ] **Step 5:** Commit "Home: what needs you and what is on today". Send the owner pictures of Step 2.

---

## Step 3: My work

### Task 8: The My work page

**Files:**
- Create: `src/app/app/[orgSlug]/inbox/_lib/rows.ts`, `_parts/work-list.tsx`, `_parts/leave-row.tsx`, and tests
- Modify: `inbox/page.tsx`, `inbox/_lib/load.ts`, `src/components/approvals/*` (move the leave form and the bulk leave list there so both pages use them), `approvals/page.tsx`, `en-GB.json` (`inbox`)

**Interfaces:**
- Consumes: `groupWork`, `workCount`; existing `getActionItems`, `getApprovals`, `decideRequest`, `BulkLeaveList`, `loadWaiting`, `loadUpdates`.
- Produces: `workRows(items: WorkItem[], approvals: Approvals): WorkRow[]`, matching a leave item to its request by `ref_id`. A leave item with no matching request gets Open instead of the two buttons.

Tabs: `?tab=checks|approve|team|waiting|updates`; none is All. The old `?tab=needs` opens All.

- [ ] **Step 1: Write the failing tests**

```ts
it("All shows the three groups with three rows each and 'See N more'; a group's tab shows all its rows");
it("the tab numbers, the title line and workCount agree");
it("Decline and Approve send the same fields to decideRequest as the Approvals page");
it("'Add a note or ask a question' opens the full form, and a question needs its text");
it("someone without rota.manage sees no Decline or Approve");
it("Select several is offered only with two or more leave requests, and uses BulkLeaveList");
it("a row decided by someone else a moment ago shows the server's message and leaves the list");
it("Updates shows the unread number and opens notifications as today");
it("a failed read shows the error on its own tab and no number");
it("links to the Action Centre and Approvals are at the foot");
it("no HR, pay or spa consultation detail appears in a row");
```

- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. After a decision, refresh the list and the red number together.
- [ ] **Step 4:** Run `pnpm test`, then on the local copy approve one request, decline one with a note and approve two together. Expected: PASS; the number falls by four everywhere; the database shows the same results as the Approvals page gives.
- [ ] **Step 5:** Commit "My work: approve, open and follow up in one place". Send the owner pictures of Step 3.

---

## Step 4: every other page

### Task 9: Area figures in Reports

**Files:** modify `src/app/app/[orgSlug]/reports/page.tsx`, `areas/_areas/figures-card.tsx` (reuse, no new numbers), `en-GB.json`, and tests.

- [ ] **Step 1: Write the failing tests**

```ts
it("Reports shows 'Figures by area' with one box per area the person has figures for");
it("the figures equal the area dashboard's for the same property and day");
it("no figures at all: the section is left out");
it("no menu, tab or breadcrumb links to /areas/*, and /areas/people still opens");
```

- [ ] **Step 2:** Run them (FAIL), implement, run again (PASS).
- [ ] **Step 3:** Commit "Reports: figures by area".

### Task 10: The rest of the pages, cleaned up

**Files:** pages and components under `src/app/app/[orgSlug]` and `src/modules`, following two lists: `docs/redesign/sunrise/coverage.md` (56 pages with their own look, 23 with cards to merge) and `docs/redesign/sunrise/clutter.md` (what to remove, merge or move on each page, naming the component). It includes `/today`, `/areas/[area]`, `/me`, `/assistant*`, the account pages, `loading.tsx`, and the department home and staff home. The staff phone layout does not change.

Labels in the clutter list: **A** look only; **B** something moves to a named place; **C** only when the owner agreed it in spec §10. Any C item without a yes is left as it is.

- [ ] **Step 1:** Before changing anything, save every page's links, buttons and fields with `scripts/redesign/controls-snapshot.mjs`, as owner, kitchen manager, spa manager and staff. Extend the script to open tabs, rows and menus, so a moved control is found in its new place.
- [ ] **Step 2: Write the failing tests for the shared rules**

```ts
it("PageHeader draws one h1, at most one line, and at most one primary button");
it("a list over 25 rows shows 25 and 'Show more (N)'; print and download still hold every row");
it("changing tab keeps unsaved work in the HACCP plan editor");
it("a tab, open row and filter are in the address, so Back and a shared link return to them");
```

- [ ] **Step 3:** Work one menu at a time: Operations, Food & Beverage, Events, Rooms, Spa, HR & Payroll, Safety & Compliance, Reports, Settings, then pages in no menu. Within a menu do label A first, then B, then agreed C. For each B page write its own test first: the moved control is there, opens by keyboard, and sends the same fields to the same action.
- [ ] **Step 4:** After each menu compare the controls. Expected: none lost and none added, apart from the listed moves and agreed C items. Commit per menu, and send the owner before-and-after pictures of its worst page.
- [ ] **Step 5:** Pages holding safety, allergen, legal or permission wording: compare that wording before and after. Expected: every sentence is still there.
- [ ] **Step 6:** Remove styles nothing uses. Count boxes again with the same survey. Expected: about 270 in all, and no page over the limits in spec §7. List any exception for the owner.

---

## Step 5: checks and documents

### Task 11: Final checks

- [ ] **Step 1:** Update `docs/DESIGN_SYSTEM.md`, `docs/ARCHITECTURE.md` (decision row), `CHANGELOG.md`, `docs/ROADMAP.md` with its checklist page, and the help guides and their pictures that show the old header.
- [ ] **Step 2:** Update the Playwright specs that use the old header. List them with `grep -lE "Action Centre|areas/|Approvals|All pages" e2e/*.ts`.
- [ ] **Step 3:** Run `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, then `rm -rf .next && pnpm build`. Expected: all pass.
- [ ] **Step 4:** On the local copy, visit every page as owner, kitchen manager, spa manager, staff, and an owner with only Rota, at 390 and 1440 px, light and dark. Expected: no error, no sideways scroll, 0 axe violations, and nobody opens a page they could not open before.
- [ ] **Step 5:** Turn the Action Centre read slow and then broken (`scripts/local-app/slow-overview.mjs`). Expected: header, menus and band work; messages, no zeros.
- [ ] **Step 6:** One fresh review of the whole branch, using the Review Focus list. Fix what matters, test first.
- [ ] **Step 7:** Report to the owner, separating what was tested from what was only read. Ask before publishing.
