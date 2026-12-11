# Area dashboards Implementation Plan

> **For agentic workers:** executed inline by the owner's instruction ("Do not put agents to work… You do everything"), using superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Every business area in the sidebar opens its own dashboard; pages inside an area show the area's sections as tabs.

**Architecture:** The menu model (`nav-model.ts`) gains an area "home" per entry and stops expanding in the sidebar. One shared `AreaDashboard` server component renders `/app/[orgSlug]/areas/[area]` from a pure, tested per-area plan; the area tab row is drawn once in the shell from the model and the path. No database change: Customise saves on `page:area/<key>`, which the existing `member_preferences.surface` check already allows.

**Tech stack:** Next.js 16 App Router, TypeScript strict, Tailwind 4, next-intl (en-GB), Vitest, Playwright + axe-core for browser checks.

**Spec:** `docs/superpowers/specs/2026-12-11-area-dashboards-design.md` (approved 11/12/2026).

## Global constraints

- British English; all strings in `src/messages/en-GB.json`; design tokens only; WCAG 2.2 AA (44 px targets, `aria-current`, labelled `nav`).
- Real data only: "No data" / "Not connected", never false zeros. Nothing a person cannot access is shown or counted.
- Existing routes keep working unchanged. Taventra logo unchanged. Sidebar footer unchanged (Properties & departments, Settings & permissions, Help, person).
- Push only to `claude/mint-redesign`, fast-forward only, after `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` and `rm -rf .next && pnpm build`, and the leak check.

## Review focus

1. A person with access to one section of an area: the area still has a home (straight to the page) and no empty dashboard.
2. Pages that already have their own tab row (Workflows, Workforce, Incidents & Handovers): no two rows that repeat each other.
3. Deep pages (e.g. `/rota/timesheets`, `/food-safety/haccp`) light up the right area tab.
4. Phone: tab row scrolls sideways inside itself; the page never scrolls sideways at 360 px.
5. Sidebar at 1366 × 768 fits without scrolling.

---

## Phase 1 — navigation and the shared dashboard

### Task 1: Area homes in the menu model
**Files:** `src/components/app-shell/nav-model.ts`, `nav-model.test.ts`, `test-nav-model.ts`
- [ ] Failing tests first: `areaHome(entry, base)` returns `${base}/areas/<slug>` for an area with 2+ sections; the page itself for an area with one section; `${base}/today` for Daily Briefing; `${base}/areas/intelligence` for Intelligence even with one section; nothing for Soon areas. `activeGroup` recognises `/areas/<slug>` and deep pages.
- [ ] Add `home: NavItem` to `group` and `link` entries; slugs: `operations`, `food-beverage`, `people`, `finance`, `safety`, `intelligence`.
- [ ] Run `pnpm vitest run src/components/app-shell` — green.

### Task 2: Sidebar and rail show areas only
**Files:** `sidebar.tsx`, `nav-rail.tsx`, their tests
- [ ] Failing tests: each area is one link to its home with `aria-current` when the path is inside the area; no expand buttons; the area's count pill (e.g. approvals in Operations) still shows; Soon rows unchanged.
- [ ] Implement; remove the expand state.

### Task 3: Area tab row in the shell
**Files:** new `src/components/app-shell/area-tabs.tsx` (+ test), `main-column.tsx` or `app-shell.tsx`
- [ ] Failing tests: tabs = "Overview" (area home, when the area has a dashboard) + sections the person can open, in menu order; active tab from the path; none on the main Overview, Settings, Help, or single-section areas.
- [ ] Render with the existing `SectionTabList` (labelled `nav`, horizontal scroll on phones).
- [ ] Audit existing in-page tab rows; remove only those whose every tab now appears in the area row (expected: `WorkflowTabs`); keep sub-page rows (e.g. Workforce: Skills, Onboarding). Ledger each decision.

### Task 4: The area dashboard page
**Files:** new `src/app/app/[orgSlug]/areas/[area]/page.tsx`, `_areas/plan.ts` (+ test), `_areas/area-dashboard.tsx`, `_areas/load.ts`
- [ ] Failing tests for `areaPlan(area, gates)`: which sections, figures and cards per area for given permissions and modules (table in the spec §4); unknown or inaccessible area → `notFound()`.
- [ ] Needs attention: the person's Action Centre items whose kind maps to the area (new pure map `kind → nav area`, tested; unmapped kinds go to Operations).
- [ ] Section tiles: one per section with its description and link (counts arrive in Phase 2).
- [ ] Customise: `CustomiseBoard` with `surface="page:area/<key>"` and sizes.

### Task 5: Phone entry points
**Files:** `_dashboard/area-tiles.ts`, `more-sections.ts`, `phone-tabs.ts` and tests
- [ ] Failing tests: phone Overview area tiles and the More menu open the area homes; the More menu still lists sections under each area for quick jumps.

### Task 6: Verify and report Phase 1
- [ ] Full checks and build. Browser: each area home and one deep page per area at 1366 × 768, 1440 and 360, light and dark; no sideways scrolling; 0 axe violations; sidebar fits at 1366 × 768.
- [ ] Self-review of the branch diff (no agents, owner rule); fix findings test-first.
- [ ] CHANGELOG, ARCHITECTURE decision row, ROADMAP and shared checklist; commit, push to `claude/mint-redesign`; report with screenshots. **Stop for approval.**

## Phase 2 — figures and cards per area (after Phase 1 approval)

### Task 7: Key figures and live section counts
- [ ] Per area, failing tests for the figure selection, then loaders reusing existing queries (hub loaders, Overview card loaders), run in parallel, RLS as the person, current property, today. Failed reads show "Unavailable", not zero.

### Task 8: Area cards and the Intelligence dashboard
- [ ] Existing Overview cards placed per area (Safety: Food safety, Audits; People: Who's working; …).
- [ ] Intelligence: Operational health, Reports hub summary (problem counts), Assistant entry; room left for later additions.

### Task 9: Verify and report Phase 2
- [ ] As Task 6. **Stop for approval.**
