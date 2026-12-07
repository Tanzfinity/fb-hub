# Mint redesign Stage 5: Approvals, Action Centre, tasks and issues

> Executed natively: the controller implements every task, then one fresh whole-stage code review before pushing. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Bring the seven work-queue pages into the approved mint style, using the Overview's urgent-row treatment:

- Critical is a solid red pill.
- Overdue rows have a red tint and say how late they are.
- Each list uses one icon, and status is always given as a word.

Behaviour stays as it is.

**Spec:** `docs/superpowers/plans/2026-12-07-mint-redesign.md` §1 (design rules) and §4 Stage 5. Also the Stage 3 and Stage 4 rules in `docs/DESIGN_SYSTEM.md`: hero cards, `ListRow`/`ListRows`, `fullTitle`, `allLoaded`.

**Builds on:** Stages 1–4, which were approved and merged on 07/12/2026 (`claude/fb-hub-product-spec-21oa66` at `f618af2`). Work goes on `claude/mint-redesign`, with a Vercel Preview and owner approval before merging.

## Global constraints

- No SQL, server-action, query, route, permission or integration change. Lists keep their current order and limits.
- At most one hero per page, only where the page has a key number. Text on turquoise is dark ink. A hero is hidden when its data failed to load (`allLoaded`).
- WCAG 2.2 AA in light and dark. Status is a word as well as a colour. Targets are 44px or more on phones. No sideways scroll at 360–1440px.
- British English. New strings go in `src/messages/en-GB.json`.
- Approve, decline, resolve, snooze and owner controls keep their fields, labels and confirmation steps. Only their look changes, to pills.

## Pages and what changes

| Page | Change | Hero (figure from data already loaded) |
|---|---|---|
| `/approvals` | Already has its Stage 3 hero. Each kind's list (SOPs, handovers, issues, leave, claims, swaps, availability) moves into the `ListRows` frame with two-line rows: icon tone, full title, meta, then decision pills. Section headings become `h2` + count instead of cards. | unchanged ("Waiting for you") |
| `/actions` (Action Centre) | Filter chips become the turquoise pill style used for section tabs (current one turquoise, `aria-current` kept). Items use the urgent-row treatment: critical items get a solid red "Critical" pill; overdue items get a red tint, "Overdue" and how late ("3 h late", "2 days late"); "Escalated" stays a word. Each item's manage panel (owner, snooze) sits under its row as pills. Corrective actions and Recently resolved go on `ListRows`; the escalation settings card inherits the tokens. | **Open items**: the open list as filtered by property (not by area or owner), red "N urgent" pill (severity 1). Arrow to the first item. Zero: "Nothing needs you". |
| `/tasks` | Rows become `ListRow`s with `fullTitle`. Priority is a word pill (urgent is the critical pill); overdue rows get a red tint plus "Overdue · 2 days late"; done rows show "Done", not only a strike-through. The "New task" panel becomes a soft card with the same fields. | **My open tasks** (Mine view only): open tasks assigned to me (the list is capped at 50, so "50+" at the cap), red "N overdue" pill. Arrow to the first overdue task, otherwise to the list. |
| `/tasks/[taskId]` | Description in the 16px reading view; details as a soft definition list; comments on `ListRows`; Complete/Reopen as pills. | none |
| `/issues` | View switch keeps the ink segmented style (it is a switch, not section tabs). Rows become `ListRow`s with `fullTitle`: severity word leads the meta line (critical = solid red pill, high red, medium amber, low neutral), then status, kind, property and owner. | **Active issues** (manager Active view only): unresolved issues at this property, red "N critical" pill. Arrow to the first critical issue, otherwise to the list. |
| `/issues/new` | Form inherits; field and button sizes checked. | none |
| `/issues/[issueId]` | Report text in the reading view; severity/status/kind as word pills; timeline on `ListRows`; actions as pills. | none |

## Review focus

1. **Hero figures equal the lists they summarise.**
   - Action Centre: open items in the property scope, urgent = severity 1.
   - Tasks: open and mine, "50+" at the cap, overdue = due before now.
   - Issues: unresolved at this property, critical count.
   - Test: `hero-figures.test.ts`.
2. **How late is right.**
   - Minutes under an hour are shown as "under 1 h".
   - Hours under 48 are shown as hours.
   - Days are shown after that.
   - Nothing is shown when the item is not overdue or has no due time.
   - London time is not involved (it is a duration).
   - Test: `late-by.test.ts`.
3. **Urgent rows say so in words:** Critical, Overdue, Escalated, Done. Colour is never the only signal. Test: a render test of the row helper.
4. **Filter chips keep their links and `aria-current`;** no filter is lost at 360px. The chips wrap, and the page never scrolls sideways.
5. **Decision controls on Approvals keep every field.** The leave decline reason, the availability multi-select and the SOP reject note are still present and labelled. Test: the browser pass plus the existing e2e `approvals` spec if test accounts are available; otherwise this is reported as not run.

---

### Task 1: Shared row helpers
**Files:** `src/core/late-by.ts` + test, `src/components/ui/list-row.tsx` (an optional `urgency` prop: `critical | overdue | none`, rendering the solid pill or the red tint and the word) + test, `src/core/hero-figures.ts` (`openActionFigures`, `myOpenTasks`, `activeIssueFigures`) + tests.
- [ ] Tests first.
- [ ] Implement.
- [ ] Commit `redesign(stage 5): urgent row helpers`.

### Task 2: Action Centre
- [ ] Tests first: the area chip renders as a pill with `aria-current`, and an item row shows Critical / Overdue / Escalated words.
- [ ] Implement the hero, chips, rows, manage panel pills, corrective actions and resolved list.
- [ ] Commit `redesign(stage 5): Action Centre`.

### Task 3: Tasks and task detail
- [ ] Tests first: `myOpenTasks` (mine only, open only, overdue count, 50 cap).
- [ ] Implement.
- [ ] Commit `redesign(stage 5): tasks`.

### Task 4: Issues (list, new, detail)
- [ ] Tests first: `activeIssueFigures` (critical count, first critical).
- [ ] Implement.
- [ ] Commit `redesign(stage 5): issues`.

### Task 5: Approvals
- [ ] Each kind's list moves to the `ListRows` frame with decision pills.
- [ ] Commit `redesign(stage 5): approvals lists`.

### Task 6: Docs, checks, browser pass, review, push
- [ ] Docs: DESIGN_SYSTEM (urgent rows, how late, the three heroes) and CHANGELOG.
- [ ] Run `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, then `rm -rf .next && pnpm build`, then the affected e2e specs if accounts exist.
- [ ] Browser pass, one tab at a time: the 7 pages at 1440, 1280, 1024, 768, 390 and 360px, light and dark.
- [ ] Fresh whole-stage review. Fix Critical and Important findings test-first.
- [ ] Push, check the Preview, report, and wait for approval.
