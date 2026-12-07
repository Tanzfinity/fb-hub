# Mint redesign — staged implementation plan (draft for owner approval)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Each stage below gets its own detailed task plan (writing-plans format) written at the start of that stage, from this document. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Give all 111 business-account pages the approved mint, turquoise and white design, in light and dark mode, without changing any behaviour, data, permissions, routes or integrations.

**Visual reference (approved by the owner, 07/12/2026):** design canvas https://claude.ai/artifact/45CrvdC6vzw7Jkc2aZnd7R. Boards: Desktop Overview (light, dark), Mobile Overview (light, dark), Food safety desktop and mobile (light, dark), Design rules.

**Architecture:** Visual layer only. Colours, type, radii and shadows change once in the token layer (`src/app/globals.css`, read by every component through Tailwind classes). Shared components are then reworked to the new shapes, and pages move onto them group by group. No SQL migrations, no server action changes, no new data queries except where a stage says so explicitly.

**Tech stack:** Next.js 16 (App Router), React, TypeScript strict, Tailwind 4, next-intl (en-GB), radix-ui, lucide icons, our own SVG charts (`src/components/charts`). Font via `next/font/google` (already used for Inter), so no new npm dependency.

**Supersedes:** `docs/superpowers/specs/2026-12-07-page-restyle-design.md` and `docs/superpowers/plans/2026-12-07-page-restyle.md`. Their owner decisions still stand and are folded in here: no eyebrow above page titles (D1), `LinkTabs` for section navigation (D2), action rows match the dashboard rows (D3), one icon per list (D4).

---

## 1. Design decisions carried into code

| Area | Rule (from the approved canvas and Design rules board) |
|---|---|
| Colour, light | Ground: mint wash gradient; surface #FFFFFF; soft surface #F3F8F6; line #E0EAE7; ink #15212F; muted #5A6778; teal (links, primary buttons) #0A7266; tint #DCF5EF / #06564C; turquoise #2FD9BD with hero ink #05302A; danger #B3323E on #FBE8EA, solid #C93D49; amber text #8A5A12 on #FBF0DC; field border #7D928D. |
| Colour, dark | Ground #081214 gradient; card #15262B with edge #2F4A51, top highlight and deep shadow; soft surface #1B2E33; ink #E7F1EF; muted #A9BABC; teal #5FE0CB; tint #12403A / #9AF3E3; turquoise #2FD9BD with #04231E; danger #FF8B95 on #3B1A20, solid #C2414D; field border #6B8388. |
| Turquoise use | Highlights, the one hero card per page, the active navigation pill, the assistant. Never text on white, never white text on it (1.8:1). |
| Type | Plus Jakarta Sans 400–800. Page title 32/800; card title 18/800; body and table rows 15; secondary 14; labels 13; nothing below 12 (chart axes, badges only). Tabular figures for numbers. Sentence case. |
| Shape | Cards 24px radius (20px on phones); fields 12px; lists and tables 16px; buttons, chips and nav items are pills. 4px spacing grid; 20px between cards; touch targets at least 44px. |
| Buttons | Primary: teal pill, white text (dark: turquoise, dark text), one per view. Secondary: outline pill. Ghost: teal text. Destructive: red pill naming the action. |
| Status | Every badge has a word as well as a colour: Done/On time (tint), Due soon (amber), Overdue (red tint), Critical (solid red), Draft (grey). |
| Navigation | Desktop: white sidebar, collapsible to icons, turquoise active pill, grouped menu (unchanged groups). Top bar: search, property switcher, notifications, account. Phone: the five tabs Overview, Briefing, Approvals, Tasks, More, unchanged. |
| Assistant | Gradient-bordered panel with the spark mark, "Practice mode" label, a question box and "What your records show" lines, each linking to its source. Only place with a gradient border. |
| Charts | Striped turquoise bars for counts; one line plus a dashed limit line for readings; today labelled; every chart has a text summary and a period label (Now / Today / Last 7 days / Next 7 days). |
| Accessibility | WCAG 2.2 AA; all colour pairs above measured; focus ring visible in both themes; 360 px with no sideways scroll; 0 axe violations. |

## 2. Manager assistant (stays in Practice mode)

- The assistant keeps its practice provider (`src/modules/assistant/practice.ts`). The live adapter (`live.ts`) stays switched off. No paid AI service, API key or spend is introduced.
- The redesign changes how the assistant looks, not what it does. The four assistant pages keep their behaviour.
- **"What your records show" lines** on the Overview and Food safety are written by a new pure function per page from data those pages already load (needs-you-now summary, labour, rooms, food safety figures). They are worded statements of recorded facts, never predictions or scores, and each links to its source page. They carry the "Practice mode" label while the live model is off.
- Typing in a question box opens the existing assistant page with the question filled in (`/assistant?q=…`), so the answer comes from the same practice provider. A future paid provider plugs into `live.ts` with no UI change.
- Name stays "Manager assistant" (owner to confirm; see decision D3).

## 3. The 111 pages and their stages

Counts are `page.tsx` files under `src/app/app/[orgSlug]`. Paths are relative to that folder.

| Stage | Group | Pages | Count |
|---|---|---|---|
| 2 | Shell pages | `/more`, `/search`, `/notifications`, `/me` | 4 |
| 3 | Overview | `/` (Overview), `/today` | 2 |
| 4 | Assistant and briefings | `/assistant`, `/assistant/copilot`, `/assistant/log`, `/assistant/settings`, `/briefings`, `/briefings/new`, `/briefings/[briefingId]`, `/handovers`, `/handovers/new`, `/handovers/[handoverId]` | 10 |
| 5 | Approvals, tasks and incidents | `/approvals`, `/actions` (Action Centre), `/tasks`, `/tasks/[taskId]`, `/issues`, `/issues/new`, `/issues/[issueId]` | 7 |
| 6 | Food safety and daily operations | `/food-safety`, `/food-safety/cleaning`, `/food-safety/deliveries`, `/food-safety/equipment`, `/food-safety/records`; `/allergens`, `/allergens/chart`, `/allergens/dishes`, `/allergens/dishes/[recipeId]`, `/allergens/ingredients`, `/allergens/ingredients/[ingredientId]`, `/allergens/suppliers`; `/checklists`, `/checklists/history`, `/checklists/runs/[runId]`, `/checklists/templates`, `/checklists/templates/new`, `/checklists/templates/[templateId]`; `/audits`, `/audits/actions`, `/audits/actions/[actionId]`, `/audits/runs/[runId]`, `/audits/templates`, `/audits/templates/new`, `/audits/templates/[templateId]`; `/sops`, `/sops/new`, `/sops/[docId]`, `/sops/[docId]/edit` | 29 |
| 7a | People and time | `/rota`, `/rota/clocking`, `/rota/clocking/poster`, `/rota/history`, `/rota/leave`, `/rota/me`, `/rota/people`, `/rota/planning`, `/rota/print`, `/rota/range`, `/rota/shifts/[shiftId]`, `/rota/timesheets`, `/rota/week-plan`, `/clock`; `/staff`, `/staff/[membershipId]`, `/staff/hr-log`, `/staff/onboarding`, `/staff/pay`, `/staff/reports`, `/staff/skills` | 21 |
| 7b | Property, stock and events (calendar) | `/maintenance`, `/maintenance/new`, `/maintenance/[jobId]`, `/maintenance/equipment`, `/maintenance/equipment/new`, `/maintenance/equipment/[assetId]`; `/stock`, `/stock/deliveries`, `/stock/items/new`, `/stock/items/[itemId]`, `/stock/order`, `/stock/stocktakes`, `/stock/stocktakes/[stocktakeId]`, `/stock/suppliers`, `/stock/suppliers/new`, `/stock/suppliers/[supplierId]`, `/stock/waste`; `/events`, `/events/new`, `/events/[eventId]`, `/events/[eventId]/edit`, `/events/[eventId]/sheet`, `/events/[eventId]/sheet/edit`, `/events/rooms`, `/events/tasks`, `/events/settings`, `/events/settings/templates/[templateId]` | 27 |
| 8 | Reports and settings | `/reports`; `/settings`, `/settings/integrations`, `/settings/locations`, `/settings/modules`, `/settings/modules/departments`, `/settings/people`, `/settings/people/[membershipId]`, `/settings/people/deleted`, `/settings/roles`, `/settings/roles/[roleId]` | 11 |
| | | **Total** | **111** |

**The other 27 pages** (138 `page.tsx` files in all; not in the 111) pick up the new tokens automatically in Stage 1, because they read the same CSS variables:
- Sign-in, account and admin pages (18): sign-in, sign-up, forgot password, reset password, request access (5); `/account/security`, `/account/terms` (2); `/onboarding`, `/invite/[token]`, `/verify`, `/suspended/[slug]`, `/clock/[code]`, `/kiosk/[token]` (6); `/admin`, `/admin/access`, `/admin/businesses`, `/admin/businesses/[id]`, `/admin/plans` (5). Proposed: tidy them in Stage 8 (light touch, shared components only).
- `/app` (1): a redirect, nothing to style.
- Public site (8): landing page, `/demo`, `/help`, `/help/[slug]`, `/integrations`, `/integrations/[key]`, `/legal`, `/legal/[slug]`. These have the premium navy look approved on 06/12. See decision D2.

## 4. Stages

Each stage ends with: all checks green (section 6), browser review of every page in the stage, a ledger entry, a commit series, and a short report to the owner with screenshots. The next stage starts only after that.

### Stage 0 — Checkpoint and baseline (no product code)
- Record `git status` (clean at the time of writing, HEAD `7de14cd`) and tag the start point `pre-mint-redesign`.
- Baseline screenshots of all 111 pages at 1440 and 390, light and dark, with the Oakmere demo account (Playwright script in the scratchpad, not committed). They are the "before" for regression comparison.
- Run the full check set once and record results, so pre-existing failures are not blamed on the redesign.
- Complexity: low.

### Stage 1 — Tokens and shared components
- **Tokens:** rewrite the `:root` and dark blocks in `globals.css` with section 1's values, keeping every existing variable name, so all 105 files that use `primary`, `tint`, `border` and so on change colour with no edits. Remap `--ink` (navy bands, used in 15 files) to the new sidebar and chip roles. Add `--ai-border`, `--ai-surface`, `--hero`, `--hero-foreground`, `--amber`, `--amber-tint`, `--card-edge`. Move the landing-only variables into a marketing scope (see D2).
- **Font:** swap Inter for Plus Jakarta Sans in `src/app/layout.tsx` through `next/font/google`. Same variable wiring.
- **Components** (`src/components/ui`, `charts`, `app-shell`): Button (pill variants), Card (24px, dark edge and shadow), StatTile (KPI card, plus a `hero` turquoise variant), Badge/status pill (word and colour), form controls (12px fields, 3:1 borders, 16px text on phones), DataTable (header band, 15px rows, right-aligned numbers, red-tint rows with a word, stack to list rows below 768px), Tabs and the new `LinkTabs`, the new `ListRow` and `RowChevron`, Dialog (sheet on phones), feedback and empty states, charts (striped bars, limit line, period label, text summary), PageHeader without eyebrow.
- **New:** `AssistantPanel` (gradient border, spark, practice label, question box, insight lines) and `InsightLine`, both presentational only.
- Update `docs/DESIGN_SYSTEM.md` with the new tokens and components; record the decision in `docs/ARCHITECTURE.md` and `CHANGELOG.md`.
- Tests: Vitest for every changed component (variants, roles, labels); a token contrast test that measures each declared pair in both themes and fails under AA.
- Complexity: **high**. Every page changes colour here, so this stage's browser pass covers a sample of 20 pages across all modules.

### Stage 2 — Application layouts (4 shell pages)
- Desktop sidebar (white, pill items, turquoise active, collapse to icons kept), top bar (search, property switcher, notifications, account), page width and grid.
- Phone header, the five-tab bar (same tabs and badges), More, Search, Notifications, Me.
- Theme switch and the pre-paint theme script stay as they are.
- Depends on Stage 1. Complexity: **high** (every page sits inside it; nav tests and e2e touch it).

### Stage 3 — Overview and Today (2 pages)
- Rebuild the Overview to the canvas: greeting; assistant band; KPI row (Needs you now hero, Rooms, On shift, Waiting on you); urgent table with type labels, how late and an oldest-first sort; checks chart with "In progress" and "None due"; briefing card. The existing cards not on the canvas (covers week, calendar, food safety card, more for today) stay, restyled, below. All module and permission gates in `registry.tsx` stay as they are.
- Filter chips use the real Action Centre areas: Food safety, Rota, Work, People. The canvas's "Tasks" and "Other" labels were placeholders.
- `overviewInsights()` pure function (Vitest-tested with fixtures, including empty data and each module switched off) that only reads data the page already loads.
- Today page restyled with the same parts.
- Depends on Stages 1–2. Complexity: **medium-high**.

### Stage 4 — Assistant and briefings (10 pages)
- The assistant pages in the new panel style. Practice mode unchanged, `live.ts` untouched.
- Briefings and handovers: briefing card style, the "Ask the assistant about today" link, reading view with comfortable 16px text.
- Depends on Stage 1 (and Stage 3 for `AssistantPanel` in use). Complexity: **medium**.

### Stage 5 — Approvals, tasks and incidents (7 pages)
- Approvals inbox, Action Centre, tasks and issues on `ListRow` and the urgent-row treatment from the Overview: critical solid red, overdue red tint, how late, oldest first, one icon per list.
- Depends on Stage 3 (the row pattern). Complexity: **medium**.

### Stage 6 — Food safety and daily operations (29 pages)
- Food safety exactly as the canvas: section `LinkTabs`, hero "Logged today", KPI cards, equipment cards with the reading chart and its label, log field and button, readings table, assistant lines (`foodSafetyInsights()`, tested), disclaimer.
- Allergens, checklists, audits and SOPs on the same parts. The allergen approval flow, immutable records, offline queues and countersigning keep their behaviour; only their look changes.
- Depends on Stages 1–3. Complexity: **medium-high** (many forms and offline states).

### Stage 7a — People and time (21 pages)
- Rota board (the densest screen): new colours, pills and type, with department colours kept as border and tint only. Column widths are checked for the wider font. Print and poster pages stay light and printable.
- Staff, HR and pay pages. The `aal2` and HR checks are untouched.
- Depends on Stages 1–2. Complexity: **high** (rota board size, drag and drop, sticky grid, print).

### Stage 7b — Property, stock and events (27 pages)
- Maintenance, stock and events (calendar, function sheets, rooms) on the shared parts. The event sheet print view stays print-friendly.
- Depends on Stages 1–2. Complexity: **medium-high**.

### Stage 8 — Reports, settings and remaining pages (11 + 18)
- Reports with the chart rules; Settings (organisation, locations, modules and departments grid, people, deleted people, roles editor, integrations).
- Light-touch pass on the 18 sign-in, account and admin pages from section 3.
- Depends on Stages 1–2. Complexity: **medium**.

### Stage 9 — Whole-app testing and close
- Every page at 1440, 1280, 1024, 768, 430, 390 and 360, light and dark, with axe on each; full e2e suite; production build; whole-branch code review on the most capable model, with its fix wave.
- Refresh the help guide and landing screenshots that now show the old look. Update the docs (DESIGN_SYSTEM, ARCHITECTURE decisions table, CHANGELOG, LAUNCH_REMINDERS if anything is left).
- Complexity: **medium**.

### Stage dependencies

```
0 → 1 → 2 → 3 → 4
            3 → 5
            3 → 6
        2 → 7a, 7b, 8
4,5,6,7a,7b,8 → 9
```
Stages 4–8 only depend on 1–3, so their order can change if the owner wants an area sooner.

## 5. Components shared or redesigned

| Component | File | Change |
|---|---|---|
| Design tokens | `src/app/globals.css` | Rewritten values, same names, new AI/hero/amber tokens |
| Font | `src/app/layout.tsx` | Plus Jakarta Sans via next/font |
| Button | `ui/button.tsx` | Pill variants; primary teal / turquoise in dark |
| Card | `ui/card.tsx` | 24px radius, dark edge and shadow |
| StatTile | `ui/stat-tile.tsx` | KPI card plus hero variant, period label |
| IconCircle | `ui/icon-circle.tsx` | Tones for status lists |
| Form controls | `ui/form-controls.tsx`, `checkbox-tile.tsx`, `search-field.tsx` | 12px fields, 3:1 borders, error text |
| DataTable, TableScroll | `ui/data-table.tsx`, `ui/table-scroll.tsx` | Header band, row sizes, status rows, phone list mode |
| Tabs, LinkTabs | `ui/tabs.tsx` (+ new `link-tabs.tsx`) | Underline section tabs and pill switch |
| ListRow, RowChevron | new `ui/list-row.tsx` | The one list row for dashboard, Action Centre and modules |
| Feedback | `ui/feedback.tsx` | Alerts, empty and error states in the new style |
| Dialog / sheet | existing radix dialogs | 20px radius; bottom sheet on phones |
| Charts | `components/charts/*` | Striped bars, limit line, today marker, summaries |
| AssistantPanel, InsightLine | new `components/assistant/` | Presentational; used on Overview, Food safety, assistant pages |
| App shell | `components/app-shell/*` | Sidebar, top bar, account menu, page header, section tabs, phone tab bar |
| Dashboard cards | `app/app/[orgSlug]/_dashboard/*` | New layout and cards (Stage 3) |

## 6. Testing in every stage

1. `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`: all four pass before every commit.
2. `rm -rf .next && pnpm build`: passes before each push.
3. Vitest for new and changed components and the two insight functions (test first for the insight functions and the contrast test).
4. E2E: the specs that cover the stage's pages (for example `dashboard.spec.ts` in Stage 3, `phase5b-…` and `phase5c-food-safety.spec.ts` in Stage 6, the `stage-h…` specs in 7a), plus `shared-pieces.spec.ts` every stage. Specs that look for removed text (such as eyebrows) are updated in the same stage.
5. Browser pass with the Oakmere demo: every page in the stage at 1440, 1024, 768 and 390 (Stage 9 adds 1280, 430 and 360), light and dark. Checks: no sideways scroll, focus visible, 0 axe violations, side-by-side comparison with the Stage 0 "before" shot to catch lost content or controls.
6. Behaviour spot checks per stage: one create, one edit and one permission-limited view (staff account) on the stage's main flows, to show nothing but the look changed.
7. No SQL changes are planned, so SQL suites are not needed. If a stage ever needs one, it stops and asks.
8. Code review of each stage's diff before it is committed (task reviews during the stage; the whole branch at Stage 9).

## 7. Git checkpoint and rollback

- **Before code:** `git status` clean, tag `pre-mint-redesign` at the starting commit, and the commit hash in the ledger.
- **During:** each stage is a short series of commits whose message starts with `redesign(stage N):`, so a stage can be reverted as a group (`git revert <first>^..<last>`) without touching other work. Tokens and components land before the pages that use them, so reverting a page stage never breaks the build.
- **Pushes and deployments:** every push to `claude/fb-hub-product-spec-21oa66` makes a new Vercel production deployment, which is the owner's testing site. See decision D1 for how the redesign should reach it.
- **If something breaks after a push:** revert the stage's commits and push, or the owner promotes the previous Vercel deployment from the dashboard. I never change Vercel settings or promote deployments myself.
- The database is not touched, so rollback never involves data.

## 8. Risks

| Risk | Effect | Mitigation |
|---|---|---|
| Token swap re-colours every page at once (Stage 1) | Pages not yet redesigned look half-new until their stage | Keep variable names and roles; sample 20 pages in Stage 1; D1 controls when the owner's site shows it |
| Landing page shares tokens | Public site would turn mint without being designed for it | Marketing scope keeps its navy values until D2 says otherwise |
| Plus Jakarta Sans is wider than Inter | Overflow in the rota grid, tables, chips and the phone tab bar | Width checks at 360/390; rota columns reviewed in 7a |
| `--ink` navy bands in 15 files | Dark bars where the design has white | Remap in Stage 1, check each of the 15 files |
| Dark danger fill | White text was 3.8:1 on the old dark red | New solid red #C2414D (5.1:1); contrast test guards it |
| Supabase timeouts on the smallest database | Flaky browser checks and e2e during testing | Retry once, record it; not caused by the redesign; compute upgrade is the owner's decision |
| E2E specs that match old text or classes | False failures | Update specs in the same stage, never weaken assertions |
| Help guide and landing screenshots go stale | Docs show the old look | Refreshed in Stage 9 |
| Print pages (rota print, poster, event sheet) | Turquoise or dark backgrounds on paper | Print styles stay light; checked in 7a and 7b |
| Scope creep into behaviour | Breaks the "visual only" promise | Reviewers check that diffs touch no actions, queries or SQL; anything else stops and asks |

## 9. Complexity and size

| Stage | Pages | Complexity |
|---|---|---|
| 0 Checkpoint | 0 | Low |
| 1 Tokens and components | all (indirect) | High |
| 2 Layouts | 4 | High |
| 3 Overview | 2 | Medium-high |
| 4 Assistant and briefings | 10 | Medium |
| 5 Approvals, tasks, incidents | 7 | Medium |
| 6 Food safety and operations | 29 | Medium-high |
| 7a People and time | 21 | High |
| 7b Property, stock, events | 27 | Medium-high |
| 8 Reports, settings, account pages | 11 + 18 | Medium |
| 9 Testing and close | all | Medium |

## 10. Decisions for the owner

- **D1 — How the redesign reaches the test site.** Every push to the feature branch deploys to the Vercel site straight away.
  - (a) *Recommended:* work on a new branch `claude/mint-redesign`, pushed to GitHub for safe-keeping. Vercel builds it as a preview deployment, and I merge it into the feature branch only when you approve a stage.
  - (b) Push each finished stage straight to the feature branch, so the test site shows the redesign stage by stage, half-finished between stages.
- **D2 — Public site.**
  - (a) *Recommended:* keep the landing and other public pages on their approved navy look for now, and redesign them separately later.
  - (b) Move them to mint in Stage 8.
- **D3 — Assistant name.** Keep "Manager assistant" (*recommended*), or another name. "Copilot" is Microsoft's product name.
- **D4 — The 18 sign-in, account and admin pages.** Light-touch tidy in Stage 8 (*recommended*), or leave them with token changes only.
