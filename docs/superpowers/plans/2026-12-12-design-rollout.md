# Design rollout: Stage 3 and every app page — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (owner: no agents; one
> implementer, self-review at the end). Steps use checkbox (`- [ ]`) syntax.

**Goal:** Finish Stage 3 (the desktop Overview to the FINAL-dashboard board). Then carry the same look
to every signed-in page of Taventra Hub, so that colours, shadows, corners, buttons, tabs, tables,
badges and forms all match. No function changes.

**Owner, 12/12/2026:**
- "Next start with Step 3 and apply the whole design, colours, shadows, etc.. to all the pages in
  Taventra Hub. Everything should match. Do not change any function".
- Coloured buttons become **tinted glass**.

**Architecture:**
- Pages use no one-off colours (0 arbitrary hex values, 0 raw palette classes).
- About 150 pages are built from the shared UI components (`src/components/ui/*`).
- So the rollout is mostly:
  1. tokens and shared components;
  2. the few page-specific layouts (Overview, area dashboards, rota);
  3. a page-by-page visual sweep with browser checks.

**Spec:** `docs/superpowers/specs/2026-12-12-header-menu-redesign-design.md`. Boards: canvas
8hzKd9empeVmLyvWn9vv8T v26, `FINAL-*`.

**Scope change:** the spec said "pages are untouched except the dashboards and the rota". The owner
has now asked for every page. That change is recorded here and in the spec.

## Global Constraints

- **No function changes.** Do not change:
  - routes, links, permissions, module checks or queries;
  - server actions, the data shown, or what a button does;
  - layout persistence.

  Only classes, tokens, CSS and purely presentational markup change.
- Everything in the header-menu plan's Global Constraints still applies:
  - branches, checks and the leak check;
  - British English;
  - the logo;
  - honest data;
  - WCAG 2.2 AA;
  - the colours;
  - going easy on the live database.
- **Tinted glass (owner's choice).** The coloured buttons become see-through glass with a light tint
  of their colour and dark text:
  - primary/accent (turquoise);
  - ink (navy);
  - destructive (red);
  - the Regulatory button;
  - the Manager Assistant button.

  They keep the existing glass rim and soft shadow. Text contrast must be at least 4.5:1 in light
  and dark.
- **Not in this plan:**
  - Stage 5's guests per meal and Stage 6's weather (they add data and need decisions D1/D2);
  - the public site (landing, help, legal);
  - the staff phone layout.

## Review Focus

1. **Contrast.** Tinted buttons, badges and the area discs on light and dark backgrounds,
   including the disabled state.
2. **Focus rings.** They must stay visible on glass in both themes.
3. **Dense pages.** These must not gain sideways scroll at 360 px after padding or shadow changes:
   - the rota grid;
   - data tables;
   - the inspection pack;
   - the events sheets.
4. **Print.** The print styles (rota, events sheets, inspection pack) must still print with no
   shadows or tints (`print-theme.test.ts`).
5. **Behaviour unchanged.** The existing 2,531 tests stay green unedited, except tests that assert
   class names. Those change only where a class is renamed.

---

### Task 1: Tinted-glass coloured buttons

**Files:** `globals.css` (a `.glass-tint` utility with light and dark values), `button.tsx`
(primary, accent, ink, destructive), `regulatory-button.tsx`, the Manager Assistant button,
`button.test.tsx`, `regulatory-button.test.tsx`.

- [ ] Write the failing tests:
  - "primary, accent, ink and destructive use tinted glass with dark text";
  - "the public site keeps its navy primary";
  - "Regulatory and Manager Assistant use tinted glass".
- [ ] Implement the tints:
  - turquoise: pale turquoise with ink text;
  - ink: pale navy with navy text;
  - destructive: pale red with `#B42318` text;
  - Regulatory: pale navy glass;
  - Manager Assistant: pale turquoise.
- [ ] Check contrast with axe at 1440 px and 360 px, light and dark. Commit.

### Task 2: The Overview on desktop (FINAL-dashboard board)

This is the header-menu plan's Task 7. **Files:** `_dashboard/header.tsx`, `assistant-card.tsx`,
`grid.tsx`, a new `your-areas.tsx` that builds on `headerAreas()` and the existing
`_areas/figures.ts`, and `cards.test.tsx`.

- [ ] Write the failing tests:
  - "one calm blue accent; an area colour appears only as a disc";
  - "Your areas shows one card per header area the person can see";
  - "a missing figure shows No data".
- [ ] Implement:
  - no new queries;
  - keep drag, hide, resize and the phone layout as they are.

  "Your areas" is in the approved board and spec. It only links to existing area dashboards, with
  figures they already load.
- [ ] Browser check at 1440 px and 1024 px, light and dark, with axe. Compare against the board.
  Commit.

### Task 3: Shared components to the dashboard look

These components reach nearly every page:
- `card.tsx` (surface, corner radius, the soft two-layer shadow, header spacing);
- `section-heading`;
- the page header used by 32 pages;
- `link-tabs.tsx` and `tabs.tsx` (pill tabs, as on the rota board);
- `data-table.tsx` (header tint, row hover, rounded frame);
- badges and `feedback.tsx` (soft tinted pills, alerts);
- `form-controls.tsx` (glass-edge inputs and selects, the focus ring);
- `stat-tile`, `list-row`, `icon-circle`, `hero-card`;
- empty states.

- [ ] For each component:
  1. Write a failing test for the new classes.
  2. Implement.
  3. Run that component's tests and the full suite.
- [ ] Commit in two or three groups: cards and headings; tabs and tables; forms, badges and alerts.

### Task 4: Area dashboards (header-menu plan Task 8, visual part only)

- [ ] One template, each area in its own colour from the spec table (a disc, a pale tint and
  dark-shade text). The `/areas/briefing` route and the Reports retitle in plan Task 8 are **left
  out**, because they change links. I'll ask you about them separately.
- [ ] Browser check all 8 at 1440 px, and 2 of them dark and at 360 px. Commit.

### Task 5: Rota look (header-menu plan Task 9)

- [ ] Soft department tints, department names in the darker shade, and pill tabs. Each business
  keeps its own department colours.
- [ ] Test first, then check contrast light and dark. The print view stays unchanged. Commit.

### Task 6: Page-by-page sweep

> Done 12/12/2026 as the owner's Option A colour tidy-up
> (`docs/superpowers/specs/2026-12-12-tidy-colours-design.md`): the shared components changed,
> then every leftover hand-coloured fill outside the menu and rota was swept. Checked at
> 1440 px and 360 px, light and dark, axe 0, no sideways scroll.

Go through the pages in groups:
1. Operations;
2. Food & Beverage;
3. People and HR;
4. Safety and Maintenance;
5. Rooms;
6. Finance and Reports;
7. Settings and Console;
8. Briefing, Assistant, Approvals, Action Centre and Notifications.

- [ ] For each group:
  1. Run a scripted browser pass at 1440 px and 360 px, light and dark, with axe 0 and no
     sideways scroll, plus screenshots.
  2. Fix leftovers that bypass the shared components: hand-made panels, old shadows, flat buttons.
  3. Make only class changes.
  4. Commit the group.

### Task 7: Docs, review and report

> Done 12/12/2026: DESIGN_SYSTEM.md §A0, CHANGELOG, an ARCHITECTURE decision and a self-review.

- [ ] Docs:
  - DESIGN_SYSTEM.md: tinted glass, card shadow, pill tabs and area colours;
  - the spec's scope line;
  - CHANGELOG;
  - the ledger.
- [ ] Self-review the whole branch, then run the final full checks and `pnpm build`.
- [ ] Push to both branches. Send screenshots to the owner (Overview, one area, rota, one form, one
  table; light and dark; desktop and phone).

## Order and stops

Tasks 1 → 7. I push after each task so the Vercel preview stays current. I stop and report after
Task 2 (the Overview) and at the end. Nothing here needs a migration or a live change.
