# Page restyle to match the dashboard (design)

> **Superseded on 07/12/2026** by `docs/superpowers/plans/2026-12-07-mint-redesign.md` (mint redesign). Owner decisions D1–D4 here are carried over.

Status: decisions D1–D4 answered by the owner 07/12/2026 (all as recommended); plan next. Follows "Part 4: Shared pieces" of `2026-12-06-ui-redesign-landing-sidebar-dashboard-design.md`, which deferred page-by-page work.

## Intent and why

The new dashboard (`src/app/app/[orgSlug]/_dashboard/`) and the restyled shared pieces set the look of Taventra Hub. The other 111 business-account pages still carry older visual patterns (ink-filled chips, plain list rows, hand-built figure boxes, grey action panels with red bars), so moving from the dashboard to any page feels like a different product. The owner wants every page to look like the dashboard (owner, 07/12/2026: "a visual redesign rather than structure design").

## Goals

- Every business-account page uses the dashboard's visual language: the shared `src/components/ui` pieces, design tokens, card padding, link colour, tabs, figure tiles and list rows.
- Done as a **pattern sweep across all pages** (owner's choice, 07/12/2026): each old pattern is replaced everywhere it appears, so pages stay consistent with each other.

## Non-goals

- No change to page structure: same sections in the same order, same content, same data, same actions, same URLs. A list stays a list (not turned into a table); a form keeps its fields.
- No database change, no new permissions, nothing a person can see that they could not before.
- No change to public pages (landing, help, auth, kiosk, `/admin`), phone bottom tabs or staff home layout.
- Customise mode, menu styles and `member_preferences` stay in plan 4.

## Anti-goals

- Breaking an offline-capable form (checklist runner, audit runner, temperature form, cleaning sign-off, photo field): their native inputs and `FormData` shape must not change.
- Breaking print output (rota print, clocking poster, event function sheet, allergen chart, records/stock order/audit run/rota range print layouts).
- Showing status by colour alone.
- Sideways scrolling at 360 px, any axe violation, or contrast below WCAG 2.2 AA in light or dark.

## Approaches considered

1. **Pattern sweep across every page (chosen by the owner).** One catalogue of old patterns, each replaced everywhere; shipped in batches with before/after screenshots.
2. Area by area, each finished before the next. Easier review per batch but slower and patterns drift between areas.
3. Mock-ups first, then sweep. Extra approval round; the dashboard already defines the look.

## The patterns and their replacements

From the audit (`.superpowers/sdd/page-restyle-audit.md`, 07/12/2026; counts are files):

| # | Old pattern | Replacement | Reach |
|---|---|---|---|
| P1 | Teal capital "eyebrow" (business name) above every page title | See decision D1 | `PageHeader`, 98 pages; 5 hand-made group labels |
| P2 | Hand-built list rows: plain text, grey hover, small grey chevron | Keep the list; row uses `ItemCell` (one `IconCircle` icon per list, the page's menu icon), `hover:bg-tint/45`, `px-5 py-3`, the dashboard's round teal chevron | 26 list pages, ~36 smaller lists |
| P3 | Ink-filled filter chips and settings tabs (selected chip hard to see in dark) | New shared `LinkTabs` piece (segmented and underline looks of `Tabs`, for links that change the URL); see D2 | 13 chip groups on 9 pages, settings (10 pages), tasks, rota view switch |
| P4 | Module sub-tabs (`SectionTabList`) in the old underline style | Restyle to the `Tabs` underline look | 1 file, 44 pages |
| P5 | Hand-built figure boxes and big numbers | `StatTile` / `StatTileRow` inside a card, at most 4 per row | Today, reports, stock, records summary, rota/me, stock item, PMS today card, clock panel |
| P6 | Uneven card padding (`pt-6` on header-less cards, row insets) | Card's own `p-5`; full-width lists `p-0` with `px-5` rows | 94 files |
| P7 | Links in ink (`text-primary underline`) | `text-accent-text font-semibold hover:underline` | 35 files |
| P8 | Action items as grey panels with a red/amber left bar | See decision D3 | Action Centre, Today "Do now", staff home |
| P9 | Hand-made icon circles; bare icons in card titles | `IconCircle`; card titles plain as on the dashboard | 9 + 12 files |
| P10 | Hand-built `<table>` | ui `Table` pieces (+ `TableScroll`) | stock order, stocktake, audit run, reports, chart fallback tables, HR panel, rota dialogs |
| P11 | Hand-built search boxes | `SearchField` | 6 files |
| P12 | Grey boxes and shadows inside cards | Bordered box, no shadow; grey only for read-only info; menus and dialogs keep shadows | ~31 files |
| P13 | Hand-written empty lines and headings | Page-level empties → `EmptyState`; card headings → `CardTitle`; sub-labels 13 px semibold muted | ~40 files |

Also: the 3 uses of `bg-muted` (not a token) become `bg-surface-muted`; the rota spotlight native `<select>` becomes the ui `Select`.

## Treated lightly (colours and controls only, no layout change)

Rota board grid and its menus and panels; rota build/leave/review dialogs; print views; kiosk and clocking screens; offline-capable forms (wrappers only); charts (only their "Show as a table" fallbacks). Pay and HR tables are checked with a two-step signed-in session before and after.

## Decisions (owner, 07/12/2026: all as recommended)

- **D1 — business name above page titles.** Recommended: remove it (the dashboard has none; the sidebar and top bar already show the business and property). Alternative: keep it as a small muted line.
- **D2 — one new shared piece, `LinkTabs`.** Needed because these filters are links, not in-page tabs. Recommended: yes.
- **D3 — Action Centre and Today items.** Recommended: same look as the dashboard's "Needs you now": icon in a tinted circle by priority, bold title and muted line, priority label, round chevron; no grey panel or left bar. Priority stays in the text label. Updates DESIGN_SYSTEM.md §6.
- **D4 — list-row icons.** P2 adds one icon per list (the page's own menu icon). This is new decoration, not new data. Recommended: yes.

## Delivery

One plan, executed task by task with review after each:
1. Shared changes: `PageHeader` (D1), `SectionTabList`, new `LinkTabs`, a shared list-row helper, action item look (D3), DESIGN_SYSTEM.md §5–6.
2. Batches by area applying P2–P13: Today and Action Centre; daily operations (checklists, tasks, briefings, handovers, issues, SOPs, assistant); food safety and allergens; audits, maintenance; stock; events; staff, rota pages (not the board), time; reports; settings; me, more, notifications, search, approvals.
3. Final whole-branch review.

Each batch: Vitest render tests for changed shared pieces; `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`; `pnpm build`; `scripts/ui-check.mjs` on every page in the batch at 360 and 1440 px, light and dark (0 axe violations, no sideways scroll), with screenshots looked at; print preview of any print view touched; e2e specs that cover changed flows run and updated; help screenshots retaken where a page's look changed visibly.

## Left to the builder

Exact icon per list and per figure (from the existing nav icons), class strings within the tokens, how to split batches into commits.
