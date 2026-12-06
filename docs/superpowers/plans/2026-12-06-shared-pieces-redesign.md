# Shared Pieces Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the shared UI building blocks in `src/components/ui` (and `PageHeader`) to the approved `Shared-Pieces` design, and add the new shared pieces (`IconCircle`, `StatTile`, `SearchField`, `Tabs`, `DataTable` parts), so every page in the business account picks up the new look without page-by-page layout changes.

**Architecture:** Presentation only — no database, permission or data changes. Restyle components in place (same names, same props, plus a few optional props), add new components next to them, change shape and depth tokens in `src/app/globals.css`, and switch the 26 tables that already sit in `TableScroll` to the new table parts. The landing page keeps its pinned light palette, so new or changed light tokens are mirrored in `.page` in `landing.module.css` (the palette guard test enforces this).

**Tech Stack:** Next.js 16 App Router, React server components, Tailwind 4 (`@theme inline` tokens), `class-variance-authority`, `radix-ui` (Tabs), `lucide-react`, next-intl (en-GB), Vitest (node environment, `renderToStaticMarkup`), Playwright + axe-core.

**Spec:** `docs/superpowers/specs/2026-12-06-ui-redesign-landing-sidebar-dashboard-design.md`, Part 4 "Shared pieces" (approved 06/12/2026). Visual reference: `docs/design/mockups/shared-pieces.dc.html` (light and dark columns; its CSS variables are the source for the values below).

## Global Constraints

- CLAUDE.md rules apply: design tokens only (no ad-hoc colours or one-off styles), all strings through next-intl en-GB, British English, WCAG 2.2 AA, 360 px with no sideways scroll, light and dark themes.
- Presentation only: no piece changes what data or actions a person sees. No database change, no new permission, no new dependency.
- Status is never shown by colour alone: every label and icon keeps its text.
- Radius tokens: `sm` 10 px (inputs, buttons, tabs), `md` 12 px (alerts, table header ends), `lg` 16 px (cards), `xl` 20 px (dialogs); `full` for labels and round icons.
- Card depth: light `--shadow-md: 0 1px 2px rgb(11 26 46 / 0.05)` plus the hairline border; dark keeps `--shadow-md: none` and uses the border.
- New tokens: `--table-head` (light `#f4f7fa`, dark `#22344b` = dark `--surface-muted`), `--tint` / `--tint-foreground` (light `#e7f5f3` / `#0f5f58`, dark `#173a3e` / `#8fe0d6`). Existing colour tokens keep their values.
- Contrast: every badge tone on its tint, `--tint-foreground` on `--tint`, `--accent-text` on `--surface`, and outline-button text pass 4.5:1 in both themes.
- The landing page must stay light under a saved dark theme: any light token added or changed in `globals.css` is mirrored with the identical value in `.page` in `src/components/marketing/landing.module.css`; `src/components/marketing/landing-palette.test.ts` must stay green.
- Existing variant and tone names keep working (`Button` variants `primary|accent|ink|inverse|secondary|ghost|destructive|link`, sizes `sm|md|lg|icon`; `Badge` tones `neutral|success|warning|danger|info|leave|accent`; `Alert` tones `info|success|warning|danger`).
- Commits on `claude/fb-hub-product-spec-21oa66` only; before each commit `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` pass; before UI pushes `rm -rf .next && pnpm build` passes.

## Review Focus

1. A `PageHeader` with a long title and three or four actions between 640 and 1,280 px wide: actions wrap under the title rather than pushing the page sideways (test in Task 2, screenshot check in Task 6).
2. Table header rounded ends: `border-radius` on `th` is ignored with `border-collapse: collapse`; the table must use separate borders with zero spacing so the rounded header and row dividers both render (assert the class in Task 3, screenshot in Task 6).
3. `Button asChild` wrapping a `Link` (used across the app for navigation buttons) must get the new classes, including the `outline` variant, and disabled buttons keep `opacity-50` (test in Task 2).
4. Dark theme contrast of tinted badges and the new tint tokens (test in Task 1).
5. Numeric columns that were right-aligned with `text-right` keep their alignment after switching to `TableHead`/`TableCell` (className passes through; checked in the Task 4 and 5 reviews and screenshots).

---

### Task 1: Tokens, contrast guard and "before" screenshots

**Files:**
- Modify: `src/app/globals.css` (light `:root`, both dark blocks, `@theme inline` radius and colour mappings)
- Modify: `src/components/marketing/landing.module.css` (`.page` pinned values)
- Create: `src/lib/contrast.ts`, `src/lib/contrast.test.ts`
- Create: `scripts/ui-check.mjs`

**Interfaces:**
- Produces: Tailwind utilities `bg-table-head`, `bg-tint`, `text-tint-foreground`, `border-tint`; radius utilities `rounded-sm` (10), `rounded-md` (12), `rounded-lg` (16), `rounded-xl` (20).
- Produces: `contrastRatio(a: string, b: string): number` and `mixOver(fg: string, bg: string, amount: number): string` (hex in, hex out; `amount` 0–1 is the share of `fg`) in `src/lib/contrast.ts`.
- Produces: `scripts/ui-check.mjs` — `HELP_DEMO_PASSWORD=… node scripts/ui-check.mjs <outDir>` signs in as the Oakmere demo owner (same sign-in as `scripts/help-screenshots.mjs`), and for each of ten pages × widths 360 and 1440 × themes light and dark: saves a full-page screenshot, checks `document.documentElement.scrollWidth <= innerWidth`, runs axe (`wcag2a, wcag2aa, wcag21aa, wcag22aa`) and prints a summary table; exits non-zero on any sideways scroll or axe violation. Pages (under `/app/oakmere-demo`): `today`, `actions`, `rota`, `food-safety`, `food-safety/equipment`, `rota/timesheets`, `staff`, `reports`, `settings`, plus `/help`.

- [ ] **Step 1: Before screenshots.** Write `scripts/ui-check.mjs`, build and start the server at the base commit (check port 3000 is free first), run it into `<scratchpad>/shared-pieces/before/`. Record in the task report any page that already fails (these are baseline, not regressions).
- [ ] **Step 2: Write the failing test** `src/lib/contrast.test.ts`:
  - `contrastRatio("#ffffff", "#000000")` ≈ 21; `contrastRatio("#137a71", "#ffffff")` ≥ 5.1.
  - Parse light `:root` and the `:root[data-theme="dark"]` block of `globals.css`; for each tone `success|warning|danger|info|leave`, the tone colour on `mixOver(tone, surface, 0.10)` is ≥ 4.5 in both themes; `--tint-foreground` on `--tint` ≥ 4.5 in both; `--accent-text` on `--surface` ≥ 4.5 in both; `--muted-foreground` on `--table-head` ≥ 4.5 in both.
- [ ] **Step 3:** Run `pnpm vitest run src/lib/contrast.test.ts` → FAIL (module missing / tokens missing).
- [ ] **Step 4: Implement** `src/lib/contrast.ts` (WCAG relative luminance) and the tokens: radius values above in `@theme inline` (replacing 8/8/10/12), light `--shadow-md`, `--table-head`, `--tint`, `--tint-foreground` in light `:root` and both dark blocks, and `@theme inline` colour mappings for the three new tokens. Mirror the light values of `--shadow-md`, `--table-head`, `--tint`, `--tint-foreground` in `.page` in `landing.module.css`.
- [ ] **Step 5:** `pnpm vitest run src/lib/contrast.test.ts src/components/marketing/landing-palette.test.ts` → PASS. If a tone fails 4.5:1 on its tint in either theme, raise the tint amount used by `Badge` (Task 2) and the test together, not the tone colour.
- [ ] **Step 6:** Checks, commit `feat(ui): shape and depth tokens, tint and table-head tokens, contrast guard`.

### Task 2: Restyle the existing pieces and add `IconCircle`

**Files:**
- Modify: `src/components/ui/card.tsx`, `src/components/ui/button.tsx`, `src/components/ui/feedback.tsx`, `src/components/ui/form-controls.tsx`, `src/components/app-shell/page-header.tsx`
- Create: `src/components/ui/icon-circle.tsx`
- Test: `src/components/ui/card.test.tsx`, `button.test.tsx`, `feedback.test.tsx`, `form-controls.test.tsx`, `icon-circle.test.tsx`, `src/components/app-shell/page-header.test.tsx`

**Interfaces:**
- Consumes: Task 1 utilities.
- Produces: `IconCircle({ icon: LucideIcon, tone?: "accent"|"success"|"warning"|"danger"|"info"|"leave"|"neutral", size?: "sm"|"md"|"lg", className? })` — sizes 34/44/52 px, round, tinted fill (`accent` uses `bg-tint text-accent-text`; status tones use `bg-<tone>/12 text-<tone>`), icon `aria-hidden`.
- Produces: `CardHeader` gains optional `action?: React.ReactNode` (right-hand slot, e.g. period picker or link). Existing callers without `action` render unchanged in structure.
- Produces: `Button` variant `outline` (teal border `border-accent`, `text-accent-text`, `bg-surface`, hover `bg-tint`).

Values (from the spec and mockup):
- `Card`: `rounded-lg` (16), hairline `border-border`, `shadow-md`. `CardHeader`: 20 px padding (`p-5`), flex row when `action` is given (title block left, action right, `gap-3`, wraps on small screens). `CardTitle`: 16 px bold (`text-base font-bold`). `CardContent`: `px-5 pb-5`.
- `Button`: `rounded-sm` (10); `md` = 44 px on phones and 40 px from 640 px (`h-11 sm:h-10`), `sm` = 36 px, `lg` = 48 px; `icon` = 44 px on phones, 40 px from 640 px; text `text-sm font-semibold`.
- `Badge`: `rounded-full`, 1 px border, `font-bold`, `text-[11px] sm:text-xs`, `px-2.5 py-0.5`; fills `bg-<tone>/10` with `border-<tone>/28` and `text-<tone>`; `neutral` = `bg-surface-muted text-muted-foreground border-border`; `accent` = `bg-tint text-tint-foreground border-accent/30`.
- `Alert`: `rounded-md` (12), tinted fill `bg-<tone>/9`, `border-<tone>/30`, text in `text-foreground`, icon in the tone colour; behaviour (live region roles) unchanged.
- `EmptyState`: `IconCircle` size `lg` tone `accent`; title `font-bold text-[15px]`; body muted, `max-w-[36ch]`; `action` slot unchanged (docs say: pass one `Button variant="outline"`).
- `Input`/`Select`/`Textarea`: `rounded-sm` (10); `Input`/`Select` height 44 px (`h-11`); border, focus and `aria-invalid` behaviour unchanged.
- `PageHeader`: title `text-[26px] sm:text-[28px] font-bold tracking-tight` (was `text-4xl font-extrabold`); description muted; back link `text-accent-text`; layout stacked below 1,024 px and one row from 1,024 px (`lg:flex-row lg:items-end lg:justify-between`), actions `flex flex-wrap gap-2 lg:flex-nowrap lg:shrink-0`.

- [ ] **Step 1: Write failing tests** (render with `renderToStaticMarkup`, assert classes and structure):
  - `Card` has `rounded-lg`, `border` and `shadow-md`; `CardHeader` with `action` renders the action after the title block in the same row container; `CardTitle` has `font-bold`.
  - `Button` default has `rounded-sm`, `h-11` and `sm:h-10`; `variant="outline"` has `border-accent` and `text-accent-text`; `asChild` with an `<a>` child renders an `<a>` carrying the outline classes; `disabled` keeps `disabled:opacity-50`.
  - `Badge tone="danger"` has `rounded-full`, `border` and `text-danger`; every tone renders its children text.
  - `Alert tone="danger"` keeps `role="alert"`; `live={false}` has no role; root has `rounded-md`.
  - `EmptyState` with an icon renders an `IconCircle` (round, `bg-tint`) and the icon is `aria-hidden`.
  - `Input` and `Select` have `rounded-sm` and `h-11`.
  - `PageHeader` renders one `<h1>` without `text-4xl`; with `actions` the wrapper has `lg:flex-row` and the actions container has `flex-wrap`; with `back` the link has `text-accent-text`.
  - `IconCircle` sizes map to `size-[34px]`/`size-11`/`size-[52px]` and the svg is `aria-hidden`.
- [ ] **Step 2:** `pnpm vitest run src/components/ui src/components/app-shell/page-header.test.tsx` → FAIL.
- [ ] **Step 3:** Implement the values above.
- [ ] **Step 4:** Tests PASS; full `pnpm test` PASS (fix any existing snapshot or class assertion elsewhere that pinned the old classes, and note each in the report).
- [ ] **Step 5:** Quick browser check (build, start, port 3000 free first): Today and one settings page at 360 and 1440 in light and dark — no sideways scroll, buttons and badges readable. Stop the server.
- [ ] **Step 6:** Checks, commit `feat(ui): restyle cards, buttons, labels, alerts, inputs, empty state and page header`.

### Task 3: New pieces — `StatTile`, `SearchField`, `Tabs`, table parts

**Files:**
- Create: `src/components/ui/stat-tile.tsx`, `search-field.tsx`, `tabs.tsx`, `data-table.tsx` and a test file next to each
- Modify: `src/messages/en-GB.json` (`common.search` if not present)

**Interfaces:**
- Consumes: `IconCircle` (Task 2), Task 1 tokens.
- Produces:
  - `StatTile({ icon, tone?, label, qualifier?, value, pill?: { text: string; tone: BadgeTone }, footnote?: React.ReactNode })` — `IconCircle` size `md`, label 13 px muted (qualifier smaller), value 26 px bold `tracking-tight`, optional `Badge` beside the value, optional 12 px muted second line. `StatTileRow({ children })` lays tiles in a grid (one column below 640 px, `auto-fit` from 640 px) with vertical dividers between tiles (`divide-x` from 640 px, `divide-y` below), for use inside one `Card`.
  - `SearchField({ id, label, hideLabel?: boolean, ...inputProps })` — `<label>` (visually hidden when `hideLabel`) + `Input` with a leading `Search` icon (`aria-hidden`), `type="search"`, left padding for the icon.
  - `Tabs` (re-export Radix `Tabs.Root` as `Tabs`, `Tabs.Content` as `TabsContent`) plus `TabsList({ variant: "segmented" | "underline", ... })` and `TabsTrigger({ count?: number, ... })`. Segmented: inline flex, `gap-1`, triggers `rounded-sm px-4 py-2 text-[13px] font-semibold text-muted-foreground`, active `data-[state=active]:bg-tint data-[state=active]:text-tint-foreground`. Underline: `flex gap-6 border-b border-border`, triggers `pb-2.5 px-0.5`, active `text-accent-text` with a 2 px `--accent` underline (`data-[state=active]:shadow-[inset_0_-2px_var(--accent)]`); `count` renders a small `bg-surface-muted` count chip. Focus ring visible on triggers (`focus-visible:outline-2 outline-ring`). Client component (`"use client"`).
  - `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell`, `ItemCell` in `data-table.tsx`: `Table` = `w-full border-separate border-spacing-0 text-sm`; `TableHead` = `bg-table-head text-left text-xs font-semibold text-muted-foreground px-3 py-[11px]`, first and last child get `rounded-l-md` / `rounded-r-md`, renders `<th scope="col">` by default; `TableCell` = `px-3 py-3 border-b border-border` (last row no border); `TableRow` in a body has hover `hover:bg-tint/45`. `ItemCell({ icon, tone?, title, subtitle? })` = `IconCircle` size `sm` + bold first line + muted 12 px second line. All accept `className` and pass other props through.
- [ ] **Step 1: Write failing tests:**
  - `StatTile` renders label, value, the pill text and the footnote; icon `aria-hidden`; value has `text-[26px]`.
  - `SearchField` renders a `<label for=id>` with the label text (with `sr-only` when `hideLabel`), an `input type="search"` with that id, and an `aria-hidden` svg.
  - `Tabs` server render: `role="tablist"`, two `role="tab"` triggers, the default value's trigger has `aria-selected="true"` and `data-state="active"`, its panel has `role="tabpanel"` and `aria-labelledby` the trigger id; `count` renders its number; underline variant list has `border-b`.
  - Table parts: `Table` has `border-separate` and `border-spacing-0`; `TableHead` renders `<th scope="col">` with `bg-table-head`; `className="text-right"` is kept on `TableHead` and `TableCell`; `ItemCell` renders title and subtitle.
  - Keyboard behaviour of `Tabs` comes from Radix and is proven in the browser in Task 6 (ArrowRight moves selection, Home/End).
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS (`pnpm test`).
- [ ] **Step 5:** Checks, commit `feat(ui): add stat tile, search field, tabs and table parts`.

### Task 4: Switch tables in `TableScroll` — reports, admin and staff

**Files (modify only the table markup):** `src/modules/reporting/components/insight-cards.tsx` (2 tables), `src/modules/events/components/events-report-card.tsx` (1), `src/modules/audits/components/audit-report-card.tsx` (2), `src/modules/stock/components/stock-report-card.tsx` (1), `src/app/admin/businesses/page.tsx` (1), `src/app/app/[orgSlug]/staff/hr-log/page.tsx` (1), `src/app/app/[orgSlug]/staff/skills/page.tsx` (1), `src/app/app/[orgSlug]/staff/pay/page.tsx` (2), `src/app/app/[orgSlug]/staff/reports/page.tsx` (4).

**Interfaces:** Consumes Task 3 table parts (`@/components/ui/data-table`). Modules may import `src/components/ui`; nothing in Core imports a module.

- [ ] **Step 1:** For each table: replace `<table>/<thead>/<tbody>/<tr>/<th>/<td>` with the parts, keeping `caption`, `scope`, `min-w-*`, alignment (`text-right`, `tabular-nums`), colspans, links and conditional columns exactly; drop the old ad-hoc header classes (`text-muted-foreground text-xs py-2 font-medium`) now carried by `TableHead`. Use `ItemCell` only where a row already shows an icon plus a two-line name.
- [ ] **Step 2:** `pnpm test` (existing tests for these components must still pass; update only class-level assertions and list each).
- [ ] **Step 3:** Build, start, open each changed page at 360 and 1440 in light and dark via `scripts/ui-check.mjs` or a quick Playwright script: no sideways scroll outside the `TableScroll` region, header rounded, numbers still right-aligned. Stop the server.
- [ ] **Step 4:** Checks, commit `refactor(ui): use shared table parts in reports, admin and staff tables`.

### Task 5: Switch tables in `TableScroll` — rota, food safety and allergens; list the rest

**Files:** `src/app/app/[orgSlug]/rota/history/page.tsx`, `rota/week-plan/page.tsx`, `rota/timesheets/page.tsx`, `rota/range/page.tsx`, `food-safety/records/page.tsx` (3), `food-safety/page.tsx`, `allergens/dishes/[recipeId]/page.tsx`, `allergens/chart/page.tsx`; `docs/DESIGN_SYSTEM.md` (list only).

- [ ] **Step 1:** Same conversion rules as Task 4, Step 1. The allergen chart keeps its legend, symbols and text labels exactly (never colour alone).
- [ ] **Step 2:** Add to `docs/DESIGN_SYSTEM.md` a short "Tables not yet on the shared parts" list naming the 12 files whose tables are outside `TableScroll` (`reporting/daily-chart.tsx`, `hr/hr-panel.tsx`, `rota/staffing-chart.tsx`, `rota/leave-dialog.tsx`, `rota/rota-board.tsx`, `rota/build-dialog.tsx`, `legal/legal-markdown.tsx`, `audits/runs/[runId]/page.tsx`, `rota/print/page.tsx`, `reports/page.tsx`, `stock/stocktakes/[stocktakeId]/page.tsx`, `stock/order/page.tsx`), left for the page-by-page phase.
- [ ] **Step 3:** `pnpm test`; browser check as Task 4, Step 3.
- [ ] **Step 4:** Checks, commit `refactor(ui): use shared table parts in rota, food safety and allergen tables`.

### Task 6: Verification, after screenshots and docs

**Files:**
- Create: `e2e/shared-pieces.spec.ts` (signed-in; skips when `E2E_OWNER_EMAIL` is unset, as other specs do)
- Modify: `docs/DESIGN_SYSTEM.md` (rewrite sections 5 and 6 to the new pieces; tokens table rows for radius, `--shadow-md`, `--table-head`, `--tint`, `--tint-foreground`), `CHANGELOG.md` (06/12/2026 entry), spec status line (Part 4 built)

- [ ] **Step 1:** `e2e/shared-pieces.spec.ts`: on the settings page (or any page using a `Card` and `PageHeader`) assert `h1` font-size 26–28 px and a card's computed `border-radius` is `16px`; no sideways scroll at 360. No page uses `Tabs` yet (the dashboard plan adds the first), so its keyboard behaviour rests on Radix plus the Task 3 render test here; the dashboard plan's e2e adds the browser keyboard check.
- [ ] **Step 2:** Build, start, run `scripts/ui-check.mjs` into `<scratchpad>/shared-pieces/after/` with `HELP_DEMO_PASSWORD` read from the scratchpad password file (never printed). Expect 0 axe violations and no sideways scroll on all 40 runs, or no worse than the Task 1 baseline with each remaining item explained. Compare before and after side by side for the ten pages and note visible regressions; fix them in the component, not the page. Run `npx playwright test e2e/landing.spec.ts --trace off` to prove the landing page is unchanged.
- [ ] **Step 3:** Docs: DESIGN_SYSTEM sections 5–6 (each piece, when to use it, the `outline` button for "Customise"-type actions, `EmptyState` with one outline button, never colour alone), tokens table, CHANGELOG entry, spec status line.
- [ ] **Step 4:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` and `rm -rf .next && pnpm build`; quote results.
- [ ] **Step 5:** Commit `test(ui): shared pieces checks; docs`. (Push, Vercel check and presentation are the controller's.)
