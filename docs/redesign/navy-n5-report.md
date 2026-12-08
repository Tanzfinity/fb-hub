# Navy redesign: Stage N5 report (tasks, approvals, actions, issues)

**Date:** 08/12/2026
**Branch:** `agent/design` (cut from `claude/mint-redesign` after N3), commit `feat(redesign): N5 tasks, approvals, actions and issues to the navy boards`
**Status:** built and checked without a database. Browser checks are pending (no database available).

Plan: `docs/superpowers/plans/2026-12-08-navy-redesign.md`, Task N5. Previous stage: `docs/redesign/navy-n3-report.md`. N4 (Briefing and Assistant) is skipped here: the AI Core agent is changing those pages.

## 1. What changed

The seven pages were already on the shared parts from the mint Stage 5, so N5 is a consistency pass to the navy boards. No data, server action, permission, route or query changed.

| Page | Change |
|---|---|
| `/tasks` | Section heading on `SectionHeading` (18 px semibold, was 18 px extra-bold). The Mine / Team / Done switch is `LinkTabs` (turquoise chip on the soft track). The priority or status word is the row's `status` pill. The "New task" panel is a white 20 px card instead of a soft fill on the mint ground. |
| `/tasks/[taskId]` | Details panel 20 px corners; Comments heading on `SectionHeading` with its icon. |
| `/issues` | Active / Resolved / Mine switch is `LinkTabs` (was a hand-made ink chip row); the severity word is the row's `status` pill. |
| `/issues/[issueId]` | Details heading on `SectionHeading`; photo and details panel 20 px corners. |
| `/issues/new` | The chosen tile (kind, food category, severity, department) is filled with the `tint` token (the board's selected state) instead of a 5 % primary wash. |
| `/actions` | The four section headings on `SectionHeading`. Filter chips, rows and forms unchanged (already the board pill and row style). |
| `/approvals` | The seven section headings (icon, title, count pill, hint) are one `SectionHeading` each; the rows and every decision form are unchanged. |

**Shared parts added or changed**
- `SectionHeading` (`src/components/ui/section-heading.tsx`, new, tested): the `h2` of a page section at the card-title size, with optional tinted icon, count pill, description and an action that wraps below on phones. Later stages use it too.
- `ListRow` `status` prop (`src/components/ui/list-row.tsx`, tested): the row's status word as a pill before the chevron (`data-slot="row-status"`, never cut off, never screen-reader only).
- Overview Key Priorities (`_dashboard/key-priorities.tsx`): each row now shows Critical, Important or To do as a pill. Before, the severity was carried by the red or amber icon alone, which breaks "never colour alone" (WCAG 1.4.1). This is the one change outside the seven pages; it is a shared-component correction, reported here.

**Defect found and fixed on the way:** the Tasks view switch used `SettingsNav`, which compares the path with each link's `href`. The links carry `?view=…`, so no view was ever marked current. `LinkTabs` takes the current view from the page.

## 2. Plan step 1: the urgent-row test

`src/components/ui/list-row.test.tsx` › "shows a status word as a visible pill, so tone is not the only signal" (renamed in the review fixes; it was "urgent rows show the word Overdue/Critical, not colour alone"): written first and seen failing (no `status` slot), then passing. It checks the status word is a visible pill with `whitespace-nowrap`, not `sr-only`, before the chevron, and that the meta line keeps its danger colour. ListRow does not put "Overdue" first: the pages build the meta line with `overdueLabel` (`src/core/late-by.ts`, tested in `late-by.test.ts`), and no test checks the order on a page.

## 3. The phase6a "Snoozed (1)" failure

Investigated, not caused by the redesign. The N0 baseline (`docs/redesign/navy-n0-baseline.md`, phase6a row) traced it to `action_centre` statement timeouts (Postgres 57014) on the restored test database: the page correctly shows "couldn't be loaded" instead of the list, so the item is never found. The heading the spec looks for is still an `h2` named exactly "Snoozed (1)" (`SectionHeading` without a count pill). Re-running the spec needs a database.

## 4. Checks

| Check | Result |
|---|---|
| `pnpm format:check`, `lint`, `typecheck` | Pass |
| `pnpm test` (Vitest) | Pass: 145 files, 1,250 tests |
| `rm -rf .next && pnpm build` | Pass, 82/82 pages. The worktree has no `.env.local`, so the build ran with placeholder public values (`NEXT_PUBLIC_SUPABASE_URL=https://placeholder.invalid` and a dummy publishable key); no secret was read or used |
| Leak check on the commit | 0 |
| Static responsive review | No fixed widths added; view switches now 44 px tall on phones (`min-h-11 sm:min-h-9`); status pills `shrink-0` with no wrap, titles and meta wrap (`fullTitle`) on Tasks and Issues; tokens only, no raw colours |
| **Browser screenshots (1440 / 390, light and dark), axe, sideways scroll at 360 px** | **Pending: no database** |
| **e2e `phase3`, `phase6a-action-centre`, `stage-d`** | **Pending: no database** |

## 5. For the lead

- e2e selectors: the Issues and Tasks switches keep `aria-current="page"` and their link names; the Approvals headings keep their names (the count pill is still inside the `h2`, as before).
- Data changes needed: none.
