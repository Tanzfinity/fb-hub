# Page restyle Implementation Plan

> **Superseded on 07/12/2026** by `docs/superpowers/plans/2026-12-07-mint-redesign.md` (mint redesign). Owner decisions D1–D4 here are carried over.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every business-account page the dashboard's look by replacing 13 old visual patterns everywhere they appear. Page structure, content and behaviour stay the same.

**Architecture:**
- Task 1 changes the shared layer that every page goes through: `PageHeader`, `SectionTabList`, `SettingsNav`, plus two new shared pieces, `LinkTabs` and `ListRow`.
- Task 2 restyles the Action Centre item row.
- Tasks 3–10 sweep the pages area by area, applying the pattern table from the spec using the shared pieces.
- Task 11 updates the docs, e2e specs and help screenshots.

There is no database change.

**Tech Stack:**
- Next.js 16 App Router, React, TypeScript strict
- Tailwind 4 tokens (`globals.css`), next-intl en-GB, radix-ui, lucide-react
- Vitest + Testing Library, Playwright (`scripts/ui-check.mjs`, `e2e/`)

**Spec:** `docs/superpowers/specs/2026-12-07-page-restyle-design.md`. The pattern catalogue, with file lists per pattern, is in `.superpowers/sdd/page-restyle-audit.md`. Read the section for each pattern ID (P1–P13) that a task names.

## Global Constraints

- **Visual only:** keep the same sections in the same order, with the same content, data, actions, URLs and form field names. A list stays a list (never converted into a table). Do not change `FormData` shapes, server actions or queries.
- **Owner decisions (07/12/2026):**
  - D1: remove the business-name eyebrow above page titles.
  - D2: add the shared `LinkTabs`.
  - D3: Action Centre and Today items look like the dashboard's "Needs you now" rows (tinted icon circle by priority, bold title, muted second line, priority label, round chevron; no grey panel, no left bar).
  - D4: list rows get one icon per list, which is that page's own menu icon.
- **Treat lightly (colours and controls only, no layout or sizing changes):**
  - the rota board grid (`rota-board.tsx`, `cell-menu.tsx`, `person-menu.tsx`, `day-view.tsx`, `templates-panel.tsx`, `add-shift-panel.tsx`)
  - the rota dialogs (`build-dialog`, `leave-dialog`, `review-dialog`)
  - print views: rota print, clocking poster, event sheet, allergen chart, and the `print:` layouts of records, stock order, audit run and rota range
  - kiosk and clocking screens
  - offline forms (`checklist-runner`, `audit-runner`, `temperature-form`, `cleaning-signoff`, `photo-field`, `offline-sync`): wrappers only, native inputs unchanged
  - charts: only their fallback tables
- **Out of scope:** public pages (landing, `/help`, auth, `/kiosk`, `/admin`), phone bottom tabs, and staff home layout (only P8/P9 styling applies there).
- **Tokens:** use design tokens from `globals.css` / DESIGN_SYSTEM.md, never ad-hoc colours. Links use `text-accent-text font-semibold hover:underline`. List hover uses `hover:bg-tint/45`. `bg-muted` is not a token; use `bg-surface-muted`.
- **Status is never shown by colour alone.** WCAG 2.2 AA: 0 axe violations and no sideways scroll at 360 px and 1440 px, in light and dark.
- **Strings:** all go through en-GB messages. Remove unused message keys you orphan (e.g. eyebrow labels such as "FOOD SAFETY") only if nothing else uses them.
- **Before every commit:**
  - `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` all pass.
  - `git diff --cached | grep -acF -f /tmp/claude-0/-home-user-fb-hub/78ae80e8-e209-59a5-a479-302816054071/scratchpad/demo_pw.txt` prints `0`.
  - Commit messages end with the two attribution lines in CLAUDE.md's session rules. No model IDs.
- **Branch:** commit to `claude/fb-hub-product-spec-21oa66`. Do not push; the controller pushes.
- **Page check after each task:**
  - Run `scripts/ui-check.mjs` with `UI_CHECK_WIDTHS=360,1440` and `UI_CHECK_PAGES` set to every page the task touched, with `HELP_DEMO_PASSWORD="$(cat …/scratchpad/demo_pw.txt)"`. Never print the password.
  - Look at the screenshots: ui-check reports error pages as clean. Run `rm -rf .next && pnpm build` first and use `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt pnpm start`; check that port 3000 is free first.
  - A "could not be loaded" alert caused by a database timeout (57014) is a known separate issue: reload once. Do not restyle around it.

## Review Focus

1. **Dark mode selected state:** the active `LinkTabs` item and the active `SectionTabList` tab must be clearly distinguishable in dark mode (contrast of at least 3:1 against neighbours), since the old ink chips failed here. Task 1 adds a test that the active item gets the tint classes and `aria-current`.
2. **Print output:** removing the eyebrow or restyling a summary must not drop text from the records, stock order or audit run print views. Tasks 6, 7 and 9 each check the print preview (`page.emulateMedia({ media: "print" })` screenshot).
3. **Offline forms:** the checklist runner and audit runner must still queue and submit offline with the same field names. Task 4 runs the existing offline e2e (`e2e/phase3*.spec.ts`) after the restyle.
4. **Long titles and subtitles in `ListRow` at 360 px** must wrap, not overflow sideways, and the trailing badge must stay visible. Task 1 adds a render test with a 120-character title asserting `min-w-0` on the text block; every task's ui-check covers 360 px.
5. **Keyboard focus:** the new round chevron is decorative. The whole row stays one link with a visible focus ring and no extra tab stop. Task 1's `ListRow` test asserts a single focusable element per row.

---

### Task 1: Shared layer: header, tabs, link tabs, list row

**Files:**
- Modify: `src/components/app-shell/page-header.tsx` (remove the `eyebrow` prop and its rendering)
- Modify: every caller that passes `eyebrow=` to `PageHeader` (98 files; find them with `grep -rl "eyebrow=" src --include=*.tsx`)
- Modify: `src/components/ui/tabs.tsx` (export the style maps)
- Modify: `src/components/app-shell/section-tab-list.tsx` (underline look)
- Modify: `src/components/app-shell/settings-nav.tsx` (render through `LinkTabs`, segmented)
- Create: `src/components/ui/link-tabs.tsx` and `src/components/ui/link-tabs.test.tsx`
- Create: `src/components/ui/list-row.tsx` and `src/components/ui/list-row.test.tsx`
- Modify: `docs/DESIGN_SYSTEM.md` §5 (page header without eyebrow; `LinkTabs`; `ListRow`)

**Interfaces:**
- **Produces (in `tabs.tsx`):** `export const tabListStyles: Record<"segmented" | "underline", string>` and `export const tabTriggerStyles: Record<"segmented" | "underline", string>`. These are the existing maps, renamed and exported. Active styling for links keys off `aria-[current]:` instead of `data-[state=active]:`, so add an equivalent `activeLinkStyles` map that `LinkTabs` uses.
- **Produces:** `LinkTabs`, which is server-safe (no hooks):
  ```ts
  export type LinkTabItem = { href: string; label: string; active: boolean; count?: number };
  export function LinkTabs(props: {
    items: LinkTabItem[];
    label: string;                         // aria-label of the <nav>
    variant?: "segmented" | "underline";   // default "segmented"
    current?: "page" | "true";             // aria-current value for the active item; default "page"
    className?: string;
  }): JSX.Element
  ```
  It renders `<nav aria-label><ul>` with `<li><Link aria-current>` items. Count pills match the `TabsTrigger` `count` markup, including the sr-only brackets.
- **Produces:** `ListRow`:
  ```ts
  export function ListRow(props: {
    href?: string;               // Link when set, otherwise a div
    icon: LucideIcon;
    tone?: IconCircleTone;       // default "accent"
    title: React.ReactNode;
    subtitle?: React.ReactNode;
    trailing?: React.ReactNode;  // badges etc., before the chevron
    className?: string;
  }): JSX.Element
  export function RowChevron(): JSX.Element   // decorative round outline chevron, aria-hidden
  ```
  - Row classes: `flex items-center gap-3 px-5 py-3 hover:bg-tint/45`.
  - The text block has `min-w-0`, and the title wraps.
  - The chevron is shown only when `href` is set.
  - Export `type IconCircleTone` from `icon-circle.tsx` if it isn't already exported.
- **Produces:** `PageHeader` props become `{ title, description?, actions?, back? }`.

- [ ] **Step 1: Write the failing tests.**
  - `link-tabs.test.tsx`:
    - "marks only the active item with aria-current" (items a/b, b active → exactly one `[aria-current="page"]`, and it is b);
    - "uses aria-current=true when current is 'true'";
    - "renders the count with screen-reader brackets" (text `(3)` in the accessible name);
    - "applies the tint classes to the active segmented item" (class list contains `bg-tint`).
  - `list-row.test.tsx`:
    - "renders one link with the title and subtitle" (`getAllByRole('link')` length 1, name contains the title);
    - "has no chevron without href";
    - "keeps a 120-character title in a min-w-0 block".
  - Extend the existing `page-header` test, or create one: "renders no eyebrow" (no element with class `eyebrow`).
- [ ] **Step 2: Run the tests.** Run `pnpm vitest run src/components/ui/link-tabs.test.tsx src/components/ui/list-row.test.tsx`. They should fail because the modules are missing.
- [ ] **Step 3: Implement.**
  - Write `LinkTabs` and `ListRow`.
  - Export the style maps.
  - Restyle `SectionTabList` to `tabListStyles.underline` / `tabTriggerStyles.underline` with `aria-[current=page]:` active classes. Keep its `usePathname` active logic and `<nav><ul>`.
  - Make `SettingsNav` compute `active` and render `<LinkTabs variant="segmented">`.
  - Remove `eyebrow` from `PageHeader` and from every caller. Run `pnpm typecheck` to catch missed callers.
  - Convert the 5 hand-made `<h2 className="eyebrow">` / `<legend className="eyebrow">` group labels (sops, allergens look-up, settings/modules, settings/modules/departments, me, settings/roles/[roleId]) to `text-[13px] font-semibold text-muted-foreground` in sentence case. If a message holds an all-caps string, change the message text to sentence case.
  - Leave the global `.eyebrow` class alone: landing and auth pages use it.
- [ ] **Step 4: Run the tests.** Same command; all should pass. Then run `pnpm test`, which should pass in full.
- [ ] **Step 5: Page check.** Run ui-check on: `today`, `food-safety`, `stock`, `settings`, `settings/people`, `tasks`, `events`, `allergens`. Expect 0 axe violations and no sideways scroll. The screenshots should show no eyebrow, underline tabs, and segmented settings tabs readable in dark mode.
- [ ] **Step 6: Commit** with `feat(ui): link tabs, list row, tabs restyle and no page eyebrow`.

### Task 2: Action Centre item rows (D3)

**Files:**
- Modify: `src/components/action-centre/action-list.tsx:18-110` (`SEVERITY` map, row markup)
- Modify: `src/app/app/[orgSlug]/actions/page.tsx`, `src/app/app/[orgSlug]/today/page.tsx` (the "Do now" items: any local grey panel or left-bar markup)
- Modify: `docs/DESIGN_SYSTEM.md` §6 ("Action item": replace the left colour bar with the icon circle tone)
- Test: `src/components/action-centre/action-list.test.ts` (extend) or a new `action-row.test.tsx`

**Interfaces:**
- **Consumes:** `IconCircle` with tones `danger | warning | info` for severity 1 | 2 | 3 (the same mapping as `_dashboard/needs-you-now.tsx` `TONE`), and `RowChevron` from Task 1.
- `SEVERITY` drops its `bar` key.

- [ ] **Step 1: Write the failing tests.**
  - "severity 1 renders a danger icon circle and the severity label text": the label from `severity.1` is visible, and the class contains `bg-danger/12`.
  - "renders no left colour bar": no class matching `/border-l-(4|danger|warning|info)/`.
  - "keeps the Owner and snooze disclosure": a `<details>` element is still present.
- [ ] **Step 2: Run the tests.** Run `pnpm vitest run src/components/action-centre`. They should FAIL.
- [ ] **Step 3: Implement.**
  - The row has a hairline divider between items, as in `ListRow` (no grey fill, no `border-l-4`).
  - The `ActionIcon` goes inside an `IconCircle size="sm"` with the severity tone.
  - Title bold, detail muted, the priority `Badge` unchanged, `RowChevron` at the end of the link.
  - Keep the `<details>` "Owner and snooze" under each item, and keep the sr-only severity text.
- [ ] **Step 4: Run the tests.** Run `pnpm vitest run src/components/action-centre`, then `pnpm test`. Both should PASS.
- [ ] **Step 5: Page check.** Run ui-check on `actions`, `today` and `/app/oakmere-demo` (the dashboard, for comparison). Do the same as a staff user if the e2e staff account is available; otherwise note it as not run.
- [ ] **Step 6: Commit** with `feat(ui): action items match the dashboard rows`.

### Tasks 3–10: Area sweeps

Each area task uses the same steps. The only differences are the file list and the patterns that apply, taken from the audit's per-area table and pattern file lists.

**How each pattern is applied:**
- **P2 (list rows):** `ListRow`, with the icon taken from that page's nav entry in `src/core/navigation*` or the module's nav file. Reuse the exact lucide icon.
- **P3 (filter chips):** `LinkTabs`, keeping each chip's `href` and the logic that marks it active. Use `current="true"` for filters that are not separate pages. Use `variant="segmented"` for the first-level filter and `"underline"` for a second-level one on the same page.
- **P5 (figures):** `StatTile` / `StatTileRow` inside a `Card`, with at most 4 per row.
- **P6 (card padding):**
  - Header-less cards use no `pt-6` override (CardContent defaults).
  - Full-width lists use `CardContent className="p-0"` with `ListRow` (`px-5`).
  - Drop `sm:px-6` on rows.
- **P7 (links):** `text-accent-text font-semibold hover:underline`.
- **P9 (icon circles):** use `IconCircle`. Remove bare icons from `CardTitle` so titles are plain, as on the dashboard.
- **P10 (tables):** use the ui `Table` pieces, inside `TableScroll` when wide.
- **P11 (search boxes):** use `SearchField`, keeping the `name` attribute and the form method.
- **P12 (boxes inside cards):** nested boxes use `border-border rounded-md border` with no shadow.
- **P13 (empties and headings):** a page-level empty uses `EmptyState`. Card headings use `CardTitle`. Sub-labels use `text-[13px] font-semibold text-muted-foreground`.

**Steps for each area task:**
- [ ] **Step 1:** For any local helper that is replaced (for example `Stat` in `src/modules/reporting/components/stat.tsx` or the stock `Chip`), write a render test first that pins the visible text and accessible name the page relies on. Run it and confirm it passes on the old code. It is a guard, not a TDD failing test, because the behaviour must not change.
- [ ] **Step 2:** Apply the patterns to the listed files.
- [ ] **Step 3:** Run `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`. Everything must pass.
- [ ] **Step 4:** Run `rm -rf .next && pnpm build`, then ui-check on every page in the area at 360 and 1440 px in light and dark. Look at each screenshot, and look at the print preview for any print view in the area. Write before/after notes to the task report.
- [ ] **Step 5:** Run the e2e specs covering the area (listed per task) with `pnpm e2e -- --trace off <spec>` if the E2E accounts are configured. Otherwise report them as not run.
- [ ] **Step 6:** Commit with `style(<area>): match the dashboard look`.

| Task | Area | Pages / files (from the audit) | Patterns | e2e specs |
|---|---|---|---|---|
| 3 | Today, approvals, me, more, notifications, search, staff home styling | `today`, `approvals`, `me`, `more`, `notifications`, `search`, `src/components/staff-home*` | P5 (Today's 6 tiles → 2 rows of 3), P2, P7, P9, P11 (search), P13 (me h1 → 26/28 px bold) | phase3, stage-d |
| 4 | Daily operations | `checklists/**`, `tasks/**`, `briefings/**`, `handovers/**`, `issues/**`, `sops/**`, `assistant/**`; runners treated lightly | P2, P3 (issues), P6, P12 (runner wrappers only), P13 | phase3, stage-c |
| 5 | Food safety and allergens | `food-safety/**`, `allergens/**` (chart excluded) | P5 (records summary), P2, P11 (look-up keeps its submit button), P6; print preview of records | phase5a, phase5b |
| 6 | Audits and maintenance | `audits/**`, `maintenance/**` | P2, P3, P10 (audit run), P12; print preview of audit run | stage-e (if it covers these) |
| 7 | Stock | `stock/**` | P5 (`Stat`, quick links → `StatTile` / `ListRow`), P3 (`Chip`), P2, P10 (order list, stocktake), P11 (count sheet), P12; print preview of order list | phase6a (if it covers stock) |
| 8 | Events | `events/**` (issued sheet print excluded) | P3, P2, P13 (editors' headings) | the events spec in `e2e/` |
| 9 | Staff, rota pages, time | `staff/**`, `rota/**` except the board grid and dialog internals (treated lightly), `clock`, `src/modules/time/components/clock-panel.tsx`, `src/modules/hr/components/hr-panel.tsx`, `src/modules/pms/components/pms-today-card.tsx` | P2, P5 (rota/me, clock panel, PMS card), P6, P10 (hr-panel), rota view switch → `LinkTabs`, spotlight `<select>` → ui `Select`; rota range print preview; pay/HR checked with an aal2 session or reported as not checked | phase2, stage-c, the rota specs |
| 10 | Reports and settings | `reports`, `src/modules/reporting/**`, `settings/**` | P5 (`Stat` → `StatTile`), P3 (3 report chip groups; "Choose dates" `<summary>` styled to match, element kept), P10, P2 (people, roles), P9, P13 | phase2, phase6a |

### Task 11: Docs, help screenshots and e2e

**Files:**
- Modify: `docs/DESIGN_SYSTEM.md` (check that §5–6 match what was built), `CHANGELOG.md`, the `docs/ARCHITECTURE.md` decisions table (one row: page restyle D1–D4, 07/12/2026), and the spec status line.
- Modify: `e2e/*.spec.ts` where a selector relied on the eyebrow, the chips' classes or the action-item markup. Find these with `grep -rn "eyebrow\|border-l-" e2e`.
- Modify: help screenshots for pages whose look changed visibly, using `scripts/help-screenshots.mjs` with the existing markers.

- [ ] **Step 1:** Run `grep -rn "eyebrow\|border-l-4\|bg-ink text-ink-foreground" src e2e --include=*.tsx --include=*.ts`. Expect only the landing/auth `.eyebrow` uses and the deliberate print or rota-board exceptions.
- [ ] **Step 2:** Update the docs and the e2e specs.
- [ ] **Step 3:** Regenerate the help screenshots and look at them.
- [ ] **Step 4:** Run the full checks: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, then `rm -rf .next && pnpm build`, then ui-check on the default ten pages at 360 and 1440 px in light and dark. Expect all to pass with 0 failing.
- [ ] **Step 5:** Commit with `docs: page restyle, help screenshots and e2e updates`.
