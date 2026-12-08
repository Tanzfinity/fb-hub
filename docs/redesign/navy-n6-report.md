# Navy redesign: Stage N6 report (safety and daily operations)

**Date:** 08/12/2026
**Branch:** `agent/design`, commit `250c6d5`
**Status:** built and checked without a database. Signed-in browser checks are pending (no database available).

Plan: `docs/superpowers/plans/2026-12-08-navy-redesign.md`, Task N6 (29 pages: food safety, allergens, checklists, audits, SOPs).

## 1. What changed

| Area | Change |
|---|---|
| Print, every print page | The dark token blocks in `globals.css` now apply on screens only (`@media screen …`). Printing in the dark theme uses the light tokens: dark navy text on white paper. Before, a dark-theme printout used the dark theme's near-white text, which is almost invisible on paper. This covers the allergen chart, the rota print, the clock-in poster and the event sheet. |
| Checklist runner, audit runner, audit template editor | Question and section boxes use the card look (20 px corners, card shadow in light, 1 px edge in dark) instead of bordered boxes; the sticky progress bar matches. Out-of-range answers keep their red border. |
| `/audits`, `/audits/actions` | View switches are `LinkTabs` (turquoise chip on the soft track). They were 36 px ink chips; now 44 px on phones. |
| Checklist template days | Day chips are pills with the turquoise selected state (`aria-pressed` kept) instead of ink. |
| Choice tiles (food safety outcome, deliveries, ingredient allergens, audit template, and the shared `CheckboxTile`) | The chosen tile is filled with the `tint` token (the board's selected state) instead of a 5 % primary wash. |
| Lists in cards (allergens, dishes, ingredients, SOPs, checklist history and templates) | Row hover is the soft surface (as `ListRow`), not the page ground. |

Kept as they were, as the plan requires: approval flows, immutable records, offline queues, photos, countersigning and the food-safety disclaimer. No data, action, permission or route changed.

The tile and hover token swaps are app-wide (a handful of files outside N6 use the same classes: maintenance job form, rota clocking, onboarding, staff and settings lists, the Overview's "More for today").

## 2. Plan step 1

`src/lib/print-theme.test.ts` (first version, then titled "allergen chart print view keeps light colours in dark mode"; rewritten in the review fixes, see the N8 report): written first and seen failing (6 dark blocks not screen-only), then passing. It parses `globals.css` and checks every dark block sits inside a screen-only media query and the light `:root` stays unconditional. The plan asked for a Playwright print-media check on the chart; that page needs a signed-in database session, so the same mechanism is checked in a real browser on the sign-in page instead (`e2e/auth-reflow.spec.ts` › "print uses the light tokens in the dark theme", passing on a local build, see the N8 report).

## 3. Checks

| Check | Result |
|---|---|
| `pnpm format:check`, `lint`, `typecheck` | Pass |
| `pnpm test` | Pass: 146 files, 1,258 tests |
| `rm -rf .next && pnpm build` (placeholder public env values, no secrets) | Pass, 82/82 |
| Leak check | 0 |
| Static responsive review | No fixed widths added; switches 44 px on phones; tokens only |
| **Screenshots, axe, sideways scroll; e2e `phase4`, `phase5a-allergens`, `phase5b-food-safety`, `phase5c-food-safety`** | **Pending: no database** |

## 4. For the lead

- e2e selectors unchanged (switch links keep `aria-current="page"` and names; day chips keep `aria-pressed`).
- Data changes needed: none.
