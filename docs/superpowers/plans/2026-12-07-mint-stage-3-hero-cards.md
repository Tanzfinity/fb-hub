# Mint redesign Stage 3: turquoise hero cards, Overview in the mock-up style, turquoise touches

> Executed natively (the controller implements every task, then one fresh whole-stage code review before pushing). Steps use checkbox (`- [ ]`) syntax.

**Goal:** Bring the approved mock-up's solid turquoise "Needs you now" card to the Overview and give eleven more pages one turquoise hero card with their single most important number. Finish the Overview contents in the mock-up style, and add the mock-up's other turquoise touches across the app.

**Why:** On 07/12/2026 the owner reviewed Stage 2b and pointed at the turquoise "Needs you now" card on the mock-up canvas (claude.ai artifact XmhgigwmeLMVVUC8UFVwpW). They asked for it "in more places like that" and chose:
- the pages: Today, Approvals, Food safety, Rota, Reports and the module pages;
- the extras: "all of them" (the Ask Manager Assistant pill, period pills, the chart "Today" pill and turquoise section tabs).

**Architecture:** Only presentation changes. Every hero number comes from data the page already loads, or from simple arithmetic on it. The table below names the source of each. No SQL, server action, query, route, permission or integration change.

**Tech stack:** Next.js 16, Tailwind 4, next-intl, Vitest with `renderToStaticMarkup`, Playwright for the browser pass.

**Builds on:** Stage 2 and 2b (`claude/mint-redesign` at 2ecd909, not merged). Stages 2, 2b and 3 are reviewed and merged together.

## Global constraints

- No change to SQL, server actions, queries, routes or permissions. A number that would need a new query is left out, and the owner is told.
- One hero card per page, at the top of the content, so it still stands out.
- Text on turquoise is always the dark ink (`text-hero-foreground`), never white, in light and dark mode.
- WCAG 2.2 AA in light and dark. No information by colour alone: the figure, its label and any "overdue" or "urgent" word are text. Targets are at least 44px on phones.
- No sideways scroll at 360, 768, 1024, 1280 or 1440px.
- British English. Every new string goes in `src/messages/en-GB.json`.

## The hero card

`HeroCard` goes in `src/components/ui/hero-card.tsx`. Its props:

```
HeroCard({
  title: string;                 // e.g. "Needs you now"
  value: string | number;        // the big figure
  unit?: string;                 // e.g. "of 12", "%"
  pill?: { label: string; tone: "ink" | "danger" };   // e.g. "25 urgent", "3 overdue"
  note?: ReactNode;              // one line, e.g. "49 open in the Action Centre"
  period?: string;               // "Today", "This week"…, shown as a small pill
  href: string;                  // where the arrow goes
  linkLabel: string;             // accessible name for the arrow, e.g. "Open the Action Centre"
})
```

- **Look:** a solid `bg-hero` card with `text-hero-foreground` and 22px corners. The title is 15px weight 600. The figure is 52px (40px on phones), weight 600, tracking −0.03em. Pills are ink, or `danger-solid` for overdue.
- **Notched corner:** the top-right corner is cut out with a CSS `mask` (radial gradient), so whatever is behind the card shows through on the desktop panel and on the phone gradient alike. A round 46px white arrow link (`ArrowUpRight`, `aria-label={linkLabel}`) sits in the notch.
- **Empty state:** a zero value keeps the card and says so in words, e.g. "0, nothing needs you right now". The card never disappears.

## Where it goes (owner's choice; numbers from data already loaded)

| Page | Title | Figure | Pill / note | Arrow to | Source already on the page |
|---|---|---|---|---|---|
| Overview | Needs you now | urgent count | "urgent" pill; "N open in the Action Centre" | Action Centre | `actionSummary()` in `_dashboard/shape.ts` (as in the header sentence) |
| Today | Checks to do today | checklists left (`total − done`) | "N overdue" (`checkSum.problem`) | Checklists | `checklistSummary` in `today/page.tsx` |
| Approvals | Waiting for you | `total` | largest kind as a note, e.g. "6 leave requests" | first section on the page | `approvals/page.tsx` total |
| Food safety (Temperatures) | Not checked yet today | equipment without a reading today | "N out of range this week" (`logs.in_range`) | the log form on the page | `equipment`, `lastToday` and `logs` in `food-safety/page.tsx` |
| Rota | Changes to publish | `drafts + changed + removed` | "N new · N changed · N removed"; at 0 the title becomes "Week published" | the publish bar on the page | `publish` prop in `rota-board.tsx` |
| Reports | Checks on time | `completed / due` % for the chosen period | the period as a pill | the checklist section | `report_operations` result `r` |
| Repairs | Open jobs | open count (open view) | "N overdue" (same rule as the row badge) | first overdue job, else the list | `sorted` in `maintenance/page.tsx` |
| Stock | Low or out | `lowCount` | "of N items" | `?low` filter | `stock/page.tsx` |
| Events | Upcoming | `events.length` (upcoming view only) | next event's date as the note | the first event | `events/page.tsx` |
| Audits | Due this week | `due.length` | "N overdue" (`next_due_on < today`) | the Due card | `audits/page.tsx` |

On pages that already show the same figure as a plain tile (Stock, Reports, Today), the hero card replaces that tile rather than repeating it.

## Decisions taken in this plan (the owner can overrule)

1. **No new period selector on the Overview.** The mock-up's "Today ▾" pill would need new data windows, which is a behaviour change. The existing period labels ("Today", "Last 7 days", "Next 7 days") become pale turquoise pills instead. The Reports page keeps its own period pills, restyled turquoise.
2. **The "Ask Manager Assistant" pill** sits under the Overview greeting. It is a solid turquoise pill with a sparkle icon linking to the Assistant. It shows only when the Assistant is in the person's menu: the same gate as the nav item, with no new permission.
3. **Section tabs** (the tabs across Checklists, Team, Food safety, Repairs, Audits, Stock, Events and Assistant) change from an underline to pills. The current section is turquoise with dark ink and keeps `aria-current="page"`. The segmented Open/Snoozed switch stays ink, so the two kinds of tab look different.
4. **Charts:** the "Today" day label becomes a turquoise pill with dark ink. Ordinary bars become striped (as Stage 1's `striped` option) over pale ghost tracks. The covers line becomes the mock-up's yellow area, kept at 3:1 for the line and with the values still in the "Show as a table" fallback. The food-safety figure becomes the segmented pill gauge.
5. **Overview list:** "Needs you now" rows become a borderless list with red "Critical" pills, as on the mock-up. The Action Centre logic, sorting, tabs and snooze are unchanged.
6. **The date shows once** on the Overview: the context row from Stage 2b stays, and the header's duplicate date and time is removed.

## Review focus

1. **Every hero card has a working, named link** (`aria-label`), and the figure, label and pills are readable text. Test: `hero-card.test.tsx` asserts the link's name, the figure text, that `bg-hero` is paired with `text-hero-foreground`, and the zero state.
2. **Each page's figure equals the figure the page showed before:** the same expression, only moved. Test: per page, a unit test of any helper that derives a figure (Today "left", Food safety "not checked", Repairs and Audits "overdue"), with the existing rules.
3. **Contrast in dark mode:** the hero turquoise with dark ink, the pale turquoise period pills and the chart Today pill are measured in `src/lib/contrast.test.ts`.
4. **Notch:** the mask cut-out shows the background on the panel, on the phone gradient and in dark mode. The arrow link is a 44px+ target that isn't clipped. Checked in the browser pass at every width.
5. **Section-tab keyboard order and `aria-current`** are unchanged. Test: the existing section-tab tests stay green, plus one asserting the turquoise current pill.

---

### Task 1: HeroCard component

**Files:** new `src/components/ui/hero-card.tsx` and `hero-card.test.tsx`; `src/lib/contrast.test.ts`; `src/app/globals.css` (a `--hero-tint` pale pill token, if the existing `tint` fails 4.5:1).

- [ ] Write the test first: named arrow link to `href`, figure text, pill text, the `bg-hero` and `text-hero-foreground` pair, the zero-state wording and the mask class. Contrast pairs in light and dark.
- [ ] Implement it. Run the tests. Commit `redesign(stage 3): turquoise hero card`.

### Task 2: Overview in the mock-up style

**Files:** `_dashboard/key-figures.tsx`, `_dashboard/header.tsx`, `_dashboard/needs-you-now*.tsx`, `_dashboard/week-charts.tsx`, `_dashboard/food-safety-*.tsx`, `src/components/charts/*` (Today pill, ghost tracks, yellow area, pill gauge), messages.

- [ ] Write tests first:
  - Key figures lead with a `HeroCard` built from `actionSummary` (urgent, open).
  - The header shows the Ask Manager Assistant pill only when the assistant link is allowed, and no second date.
  - The chart "Today" label is a pill.
  - The covers chart uses the yellow area.
  - The gauge renders segments with a text value.
  - The Needs you now rows have no borders and show Critical pills.
- [ ] Implement it. Run the tests. Commit `redesign(stage 3): overview in the mock-up style`.

### Task 3: Hero cards on Today, Approvals and Food safety

- [ ] Write tests first for the derived figures: Today "left" and overdue, Food safety "not checked today" and "out of range this week". Use pure helpers next to the pages or in `src/core/today.ts`.
- [ ] Add the cards from the table, replacing duplicate tiles. Run the tests. Commit `redesign(stage 3): hero cards on Today, Approvals and Food safety`.

### Task 4: Hero cards on Rota, Reports, Repairs, Stock, Events and Audits

- [ ] Write tests first for the overdue helpers (Repairs, Audits, using the rules already used by the row badges) and the rota "to publish" wording at 0 and above 0.
- [ ] Add the cards. Rota's card sits above the board and links to the publish bar (`#publish`). Run the tests. Commit `redesign(stage 3): hero cards on rota, reports and modules`.

### Task 5: Turquoise section tabs and period pills

**Files:** `src/components/app-shell/section-tab-list.tsx`, the Reports period pills, `src/components/charts/frame.tsx` (`ChartPeriod` as a pill).

- [ ] Write tests first: the current section tab is `bg-hero text-hero-foreground` with `aria-current="page"`; the others are plain pills; period labels render as pills.
- [ ] Implement it. Run the tests. Commit `redesign(stage 3): turquoise section tabs and period pills`.

### Task 6: Docs, checks, browser pass, review, push

- [ ] Update:
  - DESIGN_SYSTEM.md: a hero card section with the "one per page" rule and the page list; section tabs; charts.
  - ARCHITECTURE.md: a decisions row.
  - CHANGELOG.
- [ ] Run `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, then `rm -rf .next && pnpm build`. Update and run the affected e2e specs.
- [ ] Browser pass, one tab at a time: the 11 hero pages plus the shell pages at 1440, 1280, 1024, 768, 390 and 360px, light and dark. Look for no sideways scroll, 0 axe violations, an intact notch and arrow, and compare screenshots side by side with the mock-up boards.
- [ ] Run a fresh code review of the stage diff and fix the findings. Push `claude/mint-redesign`, check the Vercel preview, report and wait for approval.
