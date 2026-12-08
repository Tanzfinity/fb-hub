# Navy and Turquoise Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apply the approved navy and turquoise design (four boards, 08/12/2026) to every signed-in page of Taventra Hub, with the new menu grouping, without changing any feature, data or workflow.

**Architecture:** The colours change through the existing CSS variables in `src/app/globals.css`, so pages pick them up without edits. Shared components and the app shell are reshaped once. Then each area of the app is checked and adjusted page by page, behind a stage gate. Menu grouping stays data-driven in `nav-model.ts`.

**Tech Stack:** Next.js 16 App Router, React, TypeScript (strict), Tailwind 4, next-intl (en-GB), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-navy-redesign-design.md`. Also, for the health ring's interim state only: `docs/superpowers/specs/2026-12-08-operational-health-score.md`.

**Supersedes:** the visual parts of `docs/superpowers/plans/2026-12-07-mint-redesign.md`. That plan's Stages 0–5 are done. Their component work (ListRow, LinkTabs, AssistantPanel and so on) is reused here and recoloured. Its Stages 6–9 are replaced by Stages N6–N9 below.

## Global Constraints

**Branch and approval**
- Branch `claude/mint-redesign`. Each stage gets a Vercel preview and the owner's approval before the next stage starts.
- Merge to `claude/fb-hub-product-spec-21oa66` only on the owner's word, as a fast-forward. Never push to `main`. Never force-push.

**What may change**
- No new tables, migrations, server actions, API routes, services or paid products.
- No change to permissions, module gates, RLS or business logic. The Assistant stays in Practice mode.

**Data and brand**
- Never show an invented figure. When the data is missing, say "Not connected", "Unavailable" or "No data", never "0".
- Product name "Taventra Hub", with "Hub" always shown. Only the owner's original logo file may replace the current logo.

**Look and feel**
- Palette: turquoise #20D6BE, navy #102C40, mint #E8F7F3, white #FFFFFF. Status colours (red, amber, green) only for status, always with a word.
- Text on turquoise is navy #102C40, never white. Links are #0B7A6C in light and #3FE3CC in dark.
- Plus Jakarta Sans. Cards 20 px radius. Pills for buttons, chips and the active menu item. Sidebar 262 px wide.

**Accessibility and layout**
- WCAG 2.2 AA, with 0 axe violations per page.
- Tap targets of 44 px or more.
- No sideways scrolling at 360 px.
- Every page checked in light and dark.

**Copy**
- British English. Every UI string goes through `src/messages/en-GB.json`.

**Scope**
- The public site keeps its approved navy look and is out of scope: `/`, `/demo`, `/help`, `/help/[slug]`, `/integrations`, `/integrations/[key]`, `/legal`, `/legal/[slug]`.

**Checks**
- Before every commit: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` all pass.
- Before every push: `rm -rf .next && pnpm build` passes.
- Before every commit: `git diff --cached | grep -acF -f <scratchpad>/demo_pw.txt` prints 0.

## Review Focus

1. **A missing source shown as 0.** When the PMS is not connected, or a figure fails to load, the person expects to see "Not connected" or "Unavailable", never "0 arrivals" or an empty chart without a reason.
2. **Pages lost from the menu.** Someone with an unusual mix of modules and permissions (for example Events on but no events permission, or Time & Attendance without Rota) must still reach every page they reach today.
3. **Long names and big numbers.** Long property names, long people's names, 4-digit covers and 2-digit badges must wrap or truncate with a full-text title, never overflow at 360 px.
4. **Dark mode leftovers.** Hard-coded light colours must not show as white blocks in dark mode. Charts, print pages and the kiosk need particular care.
5. **The health ring showing a number before approval.** Any code path that renders a percentage in the ring before the health spec is approved is a defect.

Each item is pinned by a test in the task that owns it (N1.3, N2.2, N2.4, N3.2, N9.1).

---

## Route inventory (138 pages)

**Layout families:**
- **O**: Overview.
- **L**: list or index, with page header, filters, table or rows.
- **D**: detail, with header, summary card and sections.
- **F**: form or editor, with a sticky save bar on phones.
- **B**: board or grid (rota, calendar).
- **P**: print or poster (stays light and printable in both themes).
- **S**: settings.
- **A**: standalone (auth, account, admin, kiosk, onboarding).
- **X**: public site (out of scope).

All routes below are under `/app/[orgSlug]` unless marked.

| Stage | Pages | Routes (layout family) |
|---|---|---|
| N2 Shell | 4 | `/more` L, `/search` L, `/notifications` L, `/me` D |
| N3 Overview | 2 | Overview `/` O, `/today` O |
| N4 Briefing | 10 | `/briefings` L, `/briefings/[briefingId]` D, `/briefings/new` F, `/assistant` D, `/assistant/copilot` D, `/assistant/log` L, `/assistant/settings` S, `/handovers` L, `/handovers/[handoverId]` D, `/handovers/new` F |
| N5 Tasks | 7 | `/approvals` L, `/actions` L, `/tasks` L, `/tasks/[taskId]` D, `/issues` L, `/issues/[issueId]` D, `/issues/new` F |
| N6 Safety & operations | 29 | `/food-safety` O-style L, `/food-safety/cleaning` L, `/food-safety/deliveries` L, `/food-safety/equipment` L, `/food-safety/records` L; `/allergens` L, `/allergens/chart` P, `/allergens/dishes` L, `/allergens/dishes/[recipeId]` D, `/allergens/ingredients` L, `/allergens/ingredients/[ingredientId]` D, `/allergens/suppliers` L; `/checklists` L, `/checklists/history` L, `/checklists/runs/[runId]` F, `/checklists/templates` L, `/checklists/templates/[templateId]` F, `/checklists/templates/new` F; `/audits` L, `/audits/actions` L, `/audits/actions/[actionId]` D, `/audits/runs/[runId]` F, `/audits/templates` L, `/audits/templates/[templateId]` F, `/audits/templates/new` F; `/sops` L, `/sops/[docId]` D, `/sops/[docId]/edit` F, `/sops/new` F |
| N7a People | 21 | `/rota` B, `/rota/clocking` L, `/rota/clocking/poster` P, `/rota/history` L, `/rota/leave` L, `/rota/me` L, `/rota/people` L, `/rota/planning` B, `/rota/print` P, `/rota/range` B, `/rota/shifts/[shiftId]` D, `/rota/timesheets` L, `/rota/week-plan` B; `/clock` D; `/staff` L, `/staff/[membershipId]` D, `/staff/hr-log` L, `/staff/onboarding` L, `/staff/pay` L, `/staff/reports` L, `/staff/skills` B |
| N7b Rooms, F&B | 27 | `/maintenance` L, `/maintenance/[jobId]` D, `/maintenance/equipment` L, `/maintenance/equipment/[assetId]` D, `/maintenance/equipment/new` F, `/maintenance/new` F; `/stock` L, `/stock/deliveries` L, `/stock/items/[itemId]` D, `/stock/items/new` F, `/stock/order` F, `/stock/stocktakes` L, `/stock/stocktakes/[stocktakeId]` F, `/stock/suppliers` L, `/stock/suppliers/[supplierId]` D, `/stock/suppliers/new` F, `/stock/waste` F; `/events` B, `/events/[eventId]` D, `/events/[eventId]/edit` F, `/events/[eventId]/sheet` P, `/events/[eventId]/sheet/edit` F, `/events/new` F, `/events/rooms` L, `/events/settings` S, `/events/settings/templates/[templateId]` F, `/events/tasks` L |
| N8 Reports and settings | 11 | `/reports` L; `/settings` S, `/settings/integrations` S, `/settings/locations` S, `/settings/modules` S, `/settings/modules/departments` S, `/settings/people` S, `/settings/people/[membershipId]` S, `/settings/people/deleted` S, `/settings/roles` S, `/settings/roles/[roleId]` S |
| N8 Standalone | 19 | `/app` (business picker) A; `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`, `/request-access` A; `/account/security`, `/account/terms` A; `/admin`, `/admin/access`, `/admin/businesses`, `/admin/businesses/[id]`, `/admin/plans` A; `/onboarding`, `/invite/[token]`, `/verify` A; `/kiosk/[token]` A, `/clock/[code]` A, `/suspended/[slug]` A |
| Out of scope | 8 | `/`, `/demo`, `/help`, `/help/[slug]`, `/integrations`, `/integrations/[key]`, `/legal`, `/legal/[slug]` (X) |

Total: 4 + 2 + 10 + 7 + 29 + 21 + 27 + 11 + 19 + 8 = 138.

## Responsive requirements

| Width | Shell | Overview grid |
|---|---|---|
| ≥ 1280 (checked at 1440, 1280) | Navy sidebar 262 px with group labels; top bar | Greeting card spanning; Assistant card; KPI row hero (1.62fr) + 4 tiles; priorities + Today's plan side by side; health by area + covers side by side |
| 768–1279 (checked at 1024, 768) | Icon rail 72 px, group fly-outs on focus or click, tooltips; top bar | Hero full width, tiles 2 × 2, other cards one column at 768 |
| < 768 (checked at 430, 390, 360) | Navy phone header (logo, property, alerts), bottom bar: Overview, Briefing, Tasks, Approvals, More | Greeting, health ring, 4 tiles 2 × 2, priorities, plan, assistant |

Rules for every page:
- Tables become stacked rows below 768 px (the existing DataTable behaviour).
- Phone inputs are 16 px.
- Sticky save bars clear the bottom bar.
- Content is padded so the bottom bar never covers the last item.

## Screenshot comparison (every stage)

- **Script.** `scripts/visual/capture.mjs`, committed and secret-free. It reads the demo owner's password from the file named in `DEMO_PW_FILE`, and takes `--out <folder>` and the routes file `scripts/visual/routes.json` (committed).
  - It signs in to the stage's Vercel preview with the Oakmere demo owner, then captures each page in the stage at 1440 and 390, light and dark, at deviceScaleFactor 1.
  - Output goes to the scratchpad folder `visual/<stage>/`.
- **Reference.** The four board PNGs are exported from the canvas once, in N0.1, into `docs/design/reference/` (committed, so the comparison is repeatable).
- **Comparison.**
  - For the Overview, `scripts/visual/side-by-side.mjs` renders reference and implementation next to each other.
  - `e2e/design-reference.spec.ts` asserts measurable values with computed styles:
    - sidebar width 262 px and background #102C40;
    - active item background #20D6BE with navy text;
    - page ground #E8F7F3 (light) and #0A1C2A (dark);
    - card radius 20 px;
    - font family Plus Jakarta Sans;
    - title size 30 px (26 px on phones).
  - Every other page: side-by-side with its "before" capture from N0.1, plus an axe run.
- **Report to the owner each stage.** The side-by-side images, a list of every known difference from the boards with its reason (for example a real figure longer than the sample), and the check results.

## Stage gates

Each stage ends with:
1. The four checks green, the build green, and the stage's e2e specs green on the Ireland test project.
2. Screenshots and axe results as above.
3. A commit series pushed to `claude/mint-redesign`.
4. A report to the owner with the preview link.

The next stage starts only after the owner's approval.

**Stage order:**
```
N0 → N1 → N2 → N3 → N4, N5, N6, N7a, N7b, N8 (any order) → N9
```

---

### Task N0.1: Baseline and reference images (no product code)

**Files:**
- Create: `docs/design/reference/{desktop-light,desktop-dark,phone-light,phone-dark}.png`
- Create: `scripts/visual/capture.mjs`
- Create: `scripts/visual/side-by-side.mjs`

**Interfaces:**
- Produces:
  - `DEMO_PW_FILE=<file> capture.mjs --out <folder> [--base <url>] [--stage <name>] [--routes scripts/visual/routes.json] [--only <ids>]`, which writes `<folder>/<id>-<width>-<theme>.png` and `check.json`.
  - `side-by-side.mjs <reference.png> <actual.png> <out.png>`.

- [ ] **Step 1:** Tag the start point `pre-navy-redesign` at the current HEAD of `claude/mint-redesign`.
- [ ] **Step 2:** Export the four boards from the canvas at 1× into `docs/design/reference/`.
- [ ] **Step 3:** Write the two scripts.
  - Use Playwright with the pre-installed Chromium.
  - Set the theme through the existing `data-theme` switch.
  - Never print credentials.
- [ ] **Step 4:** Capture the "before" set for all 130 in-scope pages on the current preview.
  - Expected: 520 images, 0 navigation errors. Missing pages are listed in the stage report.
- [ ] **Step 5:** Run the four checks once and record the results, so later failures are not blamed on the redesign.
- [ ] **Step 6:** Commit the reference images and scripts, then push.

### Task N0.2: Logo intake (blocked until the owner supplies the file)

**Files:**
- Create: `public/brand/taventra-hub-mark.svg`
- Create: `public/brand/taventra-hub-logo-light.svg`
- Create: `public/brand/taventra-hub-logo-dark.svg`
- Modify: `src/components/brand/logo.tsx`
- Test: `src/components/brand/logo.test.tsx`

**Interfaces:**
- Produces: `Logo({ tone: "onDark" | "onLight", className? })` and `LogoMark({ className? })`. The names are unchanged, so `app-shell.tsx` keeps working.

- [ ] **Step 1:** Write the test `logo always names Taventra Hub`.
  - Render `Logo` in both tones.
  - Expect the accessible name `"Taventra Hub"`.
  - Expect the text "Hub" to be present.
- [ ] **Step 2:** Run `pnpm vitest run src/components/brand/logo.test.tsx`. Expected: FAIL, because `tone` does not exist yet.
- [ ] **Step 3:** Put the owner's files in `public/brand/` exactly as supplied. Only lossless optimisation (SVGO) is allowed; colours and shapes are not changed.
- [ ] **Step 4:** Point `Logo` and `LogoMark` at those files with `next/image`. Set `alt="Taventra Hub"` on `Logo`; the mark is `aria-hidden`.
- [ ] **Step 5:** Run the test. Expected: PASS.
- [ ] **Step 6:** Commit.
- Until the file arrives, the current logo stays and nothing else in this plan waits on this task.

### Task N1.1: Tokens and font

**Files:**
- Modify: `src/app/globals.css` (`:root` and `:root[data-theme="dark"]` blocks, plus the prefers-color-scheme block)
- Check: `src/app/layout.tsx` (font already Plus Jakarta Sans)
- Modify: `src/lib/contrast.test.ts`

**Interfaces:**
- Produces: the new variables `--sidebar`, `--sidebar-foreground`, `--sidebar-muted`, `--sidebar-active`, `--sidebar-active-foreground`, `--neutral-tint`, `--neutral-foreground`, `--success-tint`.
- Every existing variable name is kept, with new values from the spec's section 3 table:
  - `--background` → mint #E8F7F3, and `--ground` becomes that flat colour;
  - `--primary` and `--accent-text` → #0B7A6C;
  - `--accent` and `--hero` → #20D6BE, with `--hero-foreground` and `--accent-foreground` → #102C40;
  - `--foreground` and `--ink` → #102C40;
  - `--muted-foreground` → #4F6676;
  - `--border` → #E6EFED;
  - `--surface-muted` and `--table-head` → #EEF5F4.
- Marketing-only variables stay as they are, so the public site does not change.

- [ ] **Step 1:** Add contrast cases to `src/lib/contrast.test.ts`, in both themes:
  - `sidebar-foreground on sidebar ≥ 4.5`
  - `sidebar-active-foreground on sidebar-active ≥ 4.5`
  - `primary on surface ≥ 4.5`
  - `muted-foreground on surface ≥ 4.5`
  - `muted-foreground on background ≥ 4.5`
  - `warning on warning-tint ≥ 4.5`
  - `danger on danger-tint ≥ 4.5`
  - `success on success-tint ≥ 4.5`
  - `input on surface ≥ 3`
- [ ] **Step 2:** Run `pnpm vitest run src/lib/contrast.test.ts`. Expected: FAIL (missing `--sidebar`).
- [ ] **Step 3:** Set the token values from the spec table.
- [ ] **Step 4:** Confirm the app already uses Plus Jakarta Sans (`layout.tsx`); Inter stays for the public site only. Check weights 400–800 are loaded for the board type scale.
- [ ] **Step 5:** Run the test. Expected: PASS.
  - If a pair fails, adjust only that pair's value. Ledger it as a ruling and list it in the stage report as a difference from the boards.
- [ ] **Step 6:** Run the four checks, then commit.

### Task N1.2: Shared components to the boards

**Files:**
- Modify, each with its existing test file:
  - `src/components/ui/card.tsx` (20 px radius, light shadow, 1 px dark edge)
  - `button.tsx` (pill; primary = turquoise with navy text; secondary = white with a navy outline)
  - `stat-tile.tsx` (board KPI tile; `hero` = turquoise tile)
  - `feedback.tsx` (status pills good, warning, danger and neutral, with board colours, always with a word)
  - `hero-card.tsx`
  - `list-row.tsx`
  - `link-tabs.tsx`
  - `tabs.tsx`
  - `form-controls.tsx`
  - `data-table.tsx`
  - `search-field.tsx`
  - `icon-circle.tsx`
- Modify: `src/components/charts/*` (bar colour `--chart-line` → #14BFA6 light / #2BBFA9 dark, with a period label on every chart)

**Interfaces:**
- Consumes: the tokens from N1.1.
- Produces: unchanged component props, except that `StatTile` gains `unavailable?: "notConnected" | "unavailable" | "noData"` (see N1.3).

- [ ] **Step 1:** Update each component's test for the new class contract:
  - Card has `rounded-[20px]`.
  - The primary Button has `bg-accent text-accent-foreground`.
  - The status pills render their word.
- [ ] **Step 2:** Run `pnpm vitest run src/components`. Expected: the updated assertions FAIL.
- [ ] **Step 3:** Restyle the components.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Browser-check a sample of 20 pages across all modules at 1440 and 390, light and dark, with 0 axe violations. Commit.

### Task N1.3: Honest "no data" states

**Files:**
- Modify: `src/components/ui/stat-tile.tsx`
- Test: `src/components/ui/stat-tile.test.tsx`
- Modify: `src/messages/en-GB.json` (keys `common.notConnected`, `common.unavailable`, `common.noData`)

**Interfaces:**
- Produces: `StatTile({ …, value: React.ReactNode | null, unavailable?: "notConnected" | "unavailable" | "noData", unavailableHref?: string })`.
  - When `unavailable` is set, or `value` is `null`, the tile shows the matching word in place of the figure.
  - With `unavailableHref`, it adds a "Set up" link. The caller passes that only when the person can manage integrations.

- [ ] **Step 1:** Write the failing tests:
  - `shows "Not connected" and no digit when unavailable is notConnected`: expect `queryByText(/\d/)` inside the value slot to be null.
  - `null value shows "No data", not 0`.
  - `set-up link only when unavailableHref given`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement the change.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task N2.1: Menu groups (data)

**Files:**
- Modify: `src/components/app-shell/nav-model.ts`
- Test: `src/components/app-shell/nav-model.test.ts` (exists; extend)
- Modify: `src/messages/en-GB.json` (`nav.groups.*`)

**Interfaces:**
- Produces:
  - `NavGroupKey = "briefing" | "operations" | "people" | "fnb" | "rooms" | "safety"`.
  - `NAV_GROUPS` in that order.
  - Placement `"pinned"` holds Overview only.
  - A new placement `"single"` holds Tasks, Approvals and Reports, shown in that order after the groups.
  - `NavModel = { pinned; entries; singles: NavItem[]; footer }`.

Mapping of today's items:

| Group | Pages |
|---|---|
| Briefing | Today (not frontline), Briefings, Assistant |
| Operations | Checklists (`daily_operations`), Handovers, Issues (`incidents`), Action Centre (`/actions`, always present), SOPs |
| People | Rota, Clock in, Timesheets, Team (`staff`) |
| F&B | Allergens, Stock, Events |
| Rooms | Maintenance |
| Safety | Food safety, Audits |
| Singles | Tasks (when `tasks` is on), Approvals (approver, with badge), Reports |

- The old combined "Workflows" item is split, so Tasks, Checklists and the Action Centre each have their own entry.
- The footer stays as it is.

- [ ] **Step 1:** Write the failing tests:
  - `every page reachable today is still in flattenNav` (table-driven over 6 module and permission mixes, including "events on, no events permission" and "time_attendance without rota"). Expected hrefs are listed in the test.
  - `group with one page renders as a link`.
  - `empty groups are hidden`.
  - `Action Centre is present whenever any module is on`.
  - `order is Overview, groups, singles, footer`.
- [ ] **Step 2:** Run `pnpm vitest run src/components/app-shell`. Expected: FAIL.
- [ ] **Step 3:** Implement the change. Update callers of `NavModel` (`app-shell.tsx`, the jump box, the More page) to read `singles`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task N2.2: Navy sidebar, icon rail and top bar

**Files:**
- Modify: `src/components/app-shell/app-shell.tsx`, `nav-link.tsx`, `top-tabs.tsx`, `shell-controls.tsx`, `account-menu.tsx`, `theme-switch.tsx`
- Test: `e2e/shared-pieces.spec.ts` (extend), `e2e/design-reference.spec.ts` (new)

**Interfaces:**
- Consumes: `NavModel` from N2.1.
- Produces: no new exports.

- [ ] **Step 1:** Write `e2e/design-reference.spec.ts` with the computed-style assertions listed under "Screenshot comparison". Add `long property name truncates with a title at 360 px` (sets a 60-character name on the test organisation's location).
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Build the shell from the desktop board:
  - Sidebar 262 px, navy.
  - Group labels in `--sidebar-muted`.
  - Active pill turquoise with navy text.
  - Foot holds Properties, Settings, Help, then the name and role.
  - The menu area scrolls; the foot stays fixed.
  - At 768–1279 px the sidebar becomes a 72 px icon rail with fly-outs, operable by keyboard: Enter opens, Escape closes, focus returns.
- [ ] **Step 4:** Run the spec and `e2e/shared-pieces.spec.ts`. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task N2.3: Phone header and bottom bar

**Files:**
- Modify: the phone header and bar parts in `src/components/app-shell/`
- Test: `e2e/design-reference.spec.ts`

- [ ] **Step 1:** Write the failing test `phone bar has Overview, Briefing, Tasks, Approvals, More with 44 px targets`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Build the phone shell from the phone board.
  - Navy header: logo, property name, alerts.
  - Active tab: #0B7A6C with white text.
  - Badges keep the existing counts.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task N2.4: More, Search, Notifications, Me

- [ ] **Step 1:** Write the failing test `More lists every flattenNav item under its group heading`, using the N2.1 fixtures.
- [ ] **Step 2:** Restyle the four pages to families L and D.
- [ ] **Step 3:** Run the test. Expected: PASS.
- [ ] **Step 4:** Capture the screenshots, then commit.
- [ ] **Gate:** owner review of N1 and N2 together on the preview.

### Task N2.5: Owner refinements after N2 (approved 08/12/2026)

**Files:**
- Modify: `src/components/app-shell/phone-tabs.ts` (+ test), `src/components/app-shell/nav-model.ts` (+ test) only if the Briefing order needs it, `src/components/app-shell/app-shell.tsx`
- Create: `src/components/app-shell/wide-routes.ts` (+ test) and a small client wrapper if the column width must follow the path
- Docs: CHANGELOG, `docs/ARCHITECTURE.md` decisions table, help guides/UAT lines that describe the phone bar

**Owner decisions (binding):**
1. Role-aware phone bar, at most five tabs, built only from what the menu model already shows the user (no new permissions, no role names in code):
   - Approvers (Approvals in their menu): Overview, Briefing, Tasks, Approvals, More (unchanged).
   - Everyone else ("frontline"): Overview, Briefing, Tasks, **Rota**, More. The fourth tab is the Rota menu item (its existing href and match rules) when it is in the user's menu; otherwise there is no fourth tab.
   - Tasks falls back to Action Centre as today. Me stays in the account menu.
2. The Briefing destination is the Briefings page, not Today. The phone tab labelled "Briefing" goes to `/briefings` when the user has that page. If the user's Briefing group has no Briefings page, the tab takes the label of the page it opens (label and destination always match). Today stays a page in the Briefing group. In the sidebar group, Briefings is listed first.
3. Wide screens: data-dense pages may use the full width beside the sidebar; ordinary forms and content pages keep the 1280 px cap. The list of wide routes lives in one tested module (`isWideRoute(pathname)`): at least the rota board and its planning/day views, timesheets, the allergen chart matrix, and report pages with wide tables. Justify each entry in the file. Nothing else about those pages changes.
4. No Me link in the desktop sidebar. No property-type field.

- [ ] **Step 1:** Failing tests: `frontline tab bar has Rota as the fourth tab` and `approver tab bar keeps Approvals` over the six N2.1 fixtures; `never more than five tabs`; `Briefing tab opens /briefings and is labelled Briefing`; `Briefing tab label matches its page when there is no Briefings page`; `isWideRoute` true/false cases (rota board yes, rota settings form no, settings no, overview no).
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. Phone widths keep the 44 px targets and the bar never covers content.
- [ ] **Step 4:** Run `pnpm test`, lint, typecheck. Expected: PASS. Check /rota at 1920 and 2560 (wide) and /settings at 1920 (capped), and the phone bar at 360 for a frontline fixture.
- [ ] **Step 5:** Commit.

### Task N3.1: Overview header, greeting, scene and Manager Assistant card

Scope split: N3.1 builds the desktop greeting band with the scene, the phone navy hero (property, date, title, four quick tiles) and the Manager Assistant card, as described in the owner scope under N3.2. N3.2 builds the KPI row, Key Priorities, Today's Plan, Health by Area and Covers Forecast, and the final grid at every width.

**Files:**
- Create: `src/components/brand/overview-scene.tsx`
- Modify: `src/app/app/[orgSlug]/_dashboard/header.tsx`
- Test: `src/components/brand/overview-scene.test.tsx`

**Interfaces:**
- Produces: `OverviewScene({ theme? })`, an inline SVG with abstract hills, lake and sky. It uses the board's light and dark values (`sky1`, `sky2`, `m1`, `m2`, `lake`), is `aria-hidden`, has no animation, and is used only in `header.tsx`.

- [ ] **Step 1:** Write the failing tests:
  - `scene is decorative`: `aria-hidden="true"` and no `<title>`.
  - `scene is only imported by the dashboard header`: a Vitest check that greps `src/` for `overview-scene` imports and expects exactly 1.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Draw the scene as our own abstract SVG (no stock image). Put the greeting, date and property over it, as on the board.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task N3.2: Overview cards from real data

**Files:**
- Modify: `src/app/app/[orgSlug]/_dashboard/{key-figures,needs-you-now,today-glance,week-charts,registry}.tsx`
- Create: `src/app/app/[orgSlug]/_dashboard/health-panel.tsx`
- Tests: the existing `cards.test.tsx` and `gates.test.ts`, plus a new `health-panel.test.tsx`

**Interfaces:**
- Consumes: the data already loaded by `_dashboard/data.ts`. No new query is added.
- Produces: `HealthPanel({ state: "notCalculated" })`. This is the only state until the health spec is approved.

**Card to data mapping:**

| Card | Data |
|---|---|
| KPI hero | "Needs you now" count |
| Rooms tile | PMS figures when connected; otherwise `unavailable="notConnected"`. The "Set up" link shows only with `pms.manage` |
| On shift | Existing |
| Waiting on you | Existing |
| Key Priorities | Action Centre items |
| Today's Plan | Due checks, briefings and shifts already loaded |
| Covers chart | Daily forecast covers from the rota demand forecast, titled "Forecast covers by day". With no forecast it shows the empty state "No covers forecast set" |
| Manager Assistant card | Practice mode label, and a question box linking to `/assistant` |

All existing module and permission gates in `registry.tsx` stay.

**Owner scope for N3 (08/12/2026), binding — overrides the table above where they differ:**
- Desktop (board 1440 × 1000): greeting and landscape; Manager Assistant card; a row of Operational Health card + Arrivals, Departures, Covers, On Shift tiles; Key Priorities + Today's Plan; Operational Health by Area + Covers Forecast. Phone (board 390 × 900): navy hero continuing the N2 header with property and date, page title, four quick tiles (Rooms, F&B, People, Safety → the first page of each group the user has; a tile is hidden if the group is), Operational Health card, Key Priorities, Manager Assistant card.
- Real data only, from `_dashboard/data.ts` loaders. Missing integration data is honest (`StatTile` "Not connected" / "Unavailable" / "No data"); never a sample number.
- Operational Health: the approved visual (ring card) with an empty ring and "Not calculated yet"; no percentage, no status pill, no trend. Health by Area: the four rows (Food safety, Cleaning, Staffing, Maintenance) with empty tracks and "Not calculated yet"; no bar fill, no figures. No calculation is written.
- Arrivals and Departures: today's PMS figures when `gates.pms` and figures exist; otherwise "Not connected" (Set up link only with `pms.manage`). Covers: today's forecast covers (rota forecasts) labelled as a forecast; none → "No data". On Shift: on now / rostered today from the existing shift loader.
- Key Priorities: the top three existing "Needs you now" / Action Centre items with the count line; each row links to its item. Today's Plan: today's timed items already loaded (due checks, briefings, events with covers, shifts), with "View calendar" linking to the existing calendar. Covers Forecast: daily forecast covers for the week (the data is daily; the board's hourly axis is a recorded deviation), with a Total.
- Manager Assistant card: the N2.0 assistant style, Practice mode label, a summary sentence built from real counts, and "Open Briefing" to `/briefings` (shown only when the user has that page; otherwise the card links to the Assistant). The phone mic button is not built (voice is N4, option B); the card links to the Assistant instead — recorded deviation.
- Every existing gate in `registry.tsx`/`gates.ts` stays. Existing cards that are not on the board stay below, restyled with N1 parts.
- `/today` is NOT changed in N3 (owner: no other modules; it moves to N4). Overview only, plus any shared-component correction, reported.
- Test at 1440, 1280, 1024, 768, 430, 390, 360, light and dark: no sideways scroll, 0 axe violations, every link and action on the Overview opens its page (200) or does its action.

- [ ] **Step 1:** Write the failing tests:
  - `health panel never renders a percentage`: no `%` and no digit in the ring.
  - `health panel shows "Not calculated yet"`.
  - `rooms tile shows Not connected when PMS is off, no digit`.
  - `covers chart is daily, never hourly`: the x labels are weekday names.
  - `gates unchanged`: the existing `gates.test.ts` passes unmodified.
- [ ] **Step 2:** Run `pnpm vitest run src/app/app/[orgSlug]/_dashboard`. Expected: the new tests FAIL.
- [ ] **Step 3:** Build the Overview layout from the boards at each breakpoint in "Responsive requirements". The existing cards that are not on the board (calendar, food safety card, more for today) stay, restyled, below.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Restyle `/today` with the same parts.
- [ ] **Step 6:** Run `e2e/dashboard.spec.ts` and `e2e/pms.spec.ts`. Expected: PASS. Update only selectors whose names changed, and note each one in the ledger.
- [ ] **Step 7:** Run the side-by-side comparison against the four reference PNGs. List every visible difference with its reason.
- [ ] **Step 8:** Commit.
- [ ] **Gate:** owner review.

### Task N4: Briefing and Assistant (10 pages)

**Files:**
- Modify: the pages listed under N4 in the inventory, and `src/modules/assistant/components/*`

- [ ] **Step 1:** Write the failing test `assistant question box is a labelled textarea usable at 360 px with a Send button`.
- [ ] **Step 2:** Restyle the pages:
  - The Assistant gets the board's card (mint wave, Practice mode label).
  - Briefings get reading text at 16 px.
  - `live.ts` is not touched.
- [ ] **Step 3:** Voice, only after the owner rules on decision V1:
  - Under option (a): nothing.
  - Under (b) or (c): add `VoiceInput({ onText })` in `src/modules/assistant/components/voice-input.tsx`.
  - It is feature-detected and hidden when unsupported (and, under (b), hidden unless on-device processing is available).
  - It only fills the textarea, never sends.
  - It has the label "Speak your question" and a visible listening state with a Stop button.
  - Tests: `hidden when SpeechRecognition is missing`, `fills textarea, does not submit`.
  - Add the item to `docs/COMPLIANCE_CHECKLIST.md`.
- [ ] **Step 4:** Run the e2e specs `stage-c.spec.ts` (briefings and handovers). Expected: PASS.
- [ ] **Step 5:** Capture the screenshots, then commit.

### Task N5: Tasks, approvals, actions, issues (7 pages)

- [ ] **Step 1:** Write the failing test `urgent rows show the word Overdue/Critical, not colour alone`, in `list-row.test.tsx`.
- [ ] **Step 2:** Restyle the 7 pages to families L, D and F with the board's priority rows.
- [ ] **Step 3:** Run `phase3.spec.ts`, `phase6a-action-centre.spec.ts` and `stage-d.spec.ts`. Expected: PASS.
  - The phase6a "Snoozed (1)" failure found on 08/12 is investigated with systematic debugging here. It is fixed only if it is caused by the redesign; otherwise it is reported.
- [ ] **Step 4:** Capture the screenshots, then commit.

### Task N6: Safety and daily operations (29 pages)

- [ ] **Step 1:** Write the failing test `allergen chart print view keeps light colours in dark mode`, a Playwright print-media check.
- [ ] **Step 2:** Restyle food safety, allergens, checklists, audits and SOPs.
  - Approval flows, immutable records, offline queues, photos and countersigning keep their behaviour.
  - The food-safety disclaimer stays.
- [ ] **Step 3:** Run `phase4.spec.ts`, `phase5a-allergens.spec.ts`, `phase5b-food-safety.spec.ts` and `phase5c-food-safety.spec.ts`. Expected: PASS.
- [ ] **Step 4:** Capture the screenshots, then commit.

### Task N7a: People and time (21 pages)

- [ ] **Step 1:** Write the failing test `rota grid keeps department colours as border and tint, with names readable in dark` (contrast check on the rendered cell).
- [ ] **Step 2:** Restyle the rota board, planning, range, week plan, timesheets, clock and staff.
  - Print and poster pages stay light.
  - Check column widths for the wider font at 1280 px.
  - HR and pay `aal2` checks are untouched.
- [ ] **Step 3:** Run `rota-quick`, `rota-timesheets`, `stage-h`, `stage-h2`, `stage-h3`, `stage-h3c`, `stage-h4`, `stage-h-planning`, `stage-h-views`, `stage-e` and `stage-i`, in batches of 4 or fewer, clearing test organisations first. Expected: PASS.
- [ ] **Step 4:** Capture the screenshots, then commit.

### Task N7b: Rooms, stock, events (27 pages)

- [ ] **Step 1:** Write the failing test `event sheet print view stays light in dark mode`.
- [ ] **Step 2:** Restyle maintenance, stock and events. The PMS "Rooms to sell" label (pms spec failure found on 08/12) is investigated here.
- [ ] **Step 3:** Run `events-sheets.spec.ts` and `pms.spec.ts`. Expected: PASS.
- [ ] **Step 4:** Capture the screenshots, then commit.

### Task N8: Reports, settings and standalone pages (30 pages)

- [ ] **Step 1:** Write the failing test `sign-in page has no sideways scroll at 360 px in dark`.
- [ ] **Step 2:** Restyle the following, all with the new tokens:
  - Reports, with the chart rules: a period label, and a table or text alternative.
  - Settings (family S).
  - The 19 standalone pages. Auth pages keep the existing brand panel, recoloured to navy #102C40.
  - Kiosk and clock pages keep large touch targets.
- [ ] **Step 3:** Run `access.spec.ts`, `phase2.spec.ts`, `module-plans.spec.ts` and `platform-admin.spec.ts`. Expected: PASS.
- [ ] **Step 4:** Capture the screenshots, then commit.

### Task N9: Whole-app check and close

- [ ] **Step 1:** Write `e2e/no-light-leaks.spec.ts`. In dark mode it visits one page per layout family and fails if any element larger than 200 × 100 px has a computed background of #FFFFFF.
- [ ] **Step 2:** Capture every in-scope page at 1440, 1280, 1024, 768, 430, 390 and 360, light and dark, with axe on each. Expected: 0 violations and no sideways scroll.
- [ ] **Step 3:** Run the full e2e suite on the Ireland test project in batches. Then remove the temporary `platform_admins` row, delete the test organisations, and rebuild the local app normally.
- [ ] **Step 4:** Run the production build. Run a whole-branch code review on the most capable model and handle its findings.
- [ ] **Step 5:** Update the docs:
  - `docs/DESIGN_SYSTEM.md`: new tokens and components; this also fixes the stale "Card 16 px" line.
  - `docs/ARCHITECTURE.md` decisions table.
  - `CHANGELOG.md`.
  - Help guide screenshots that show the old look.
- [ ] **Step 6:** Present the final side-by-side report and ask the owner whether to merge into `claude/fb-hub-product-spec-21oa66`.
