# Mint redesign Stage 4: Assistant, briefings and handovers

> Executed natively: the controller implements every task, then one fresh whole-stage code review before pushing. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Bring the ten Assistant, Briefings and Handovers pages into the approved mint style. That means the Assistant's gradient-bordered panel, turquoise hero cards where a page has a key number, `ListRow` lists, and a comfortable reading view. Behaviour stays as it is.

**Spec:** `docs/superpowers/plans/2026-12-07-mint-redesign.md` §1 (design rules), §2 (assistant stays in Practice mode), §4 Stage 4; the Stage 3 hero-card rules in `docs/DESIGN_SYSTEM.md`.

**Builds on:** Stages 1–3, which the owner approved and merged on 07/12/2026 (`claude/fb-hub-product-spec-21oa66` at `df410f9`). Work goes on `claude/mint-redesign`, with a Vercel Preview and owner approval before merging.

## Global constraints

- No SQL, server-action, query, route, permission or integration change.
  - The practice provider stays on. `live.ts` is untouched, and nothing is paid for.
  - The one behaviour addition was already approved in spec §2: `?q=` fills in the question box on the Ask and Copilot pages. It never submits by itself.
- At most one hero card per page, only where the page has a key number. Text on turquoise is dark ink.
- The gradient border is used only on the assistant surface.
- WCAG 2.2 AA in light and dark. Status is always given as a word as well as a colour. Targets are 44px or more on phones. No sideways scroll at 360–1440px.
- British English. New strings go in `src/messages/en-GB.json`.
- The AI notice link and the "go to settings" link in the mode banner must stay (legal and transparency).

## Pages and what changes

| Page | Change | Hero (figure from data already loaded) |
|---|---|---|
| `/assistant` (Ask) | Question card becomes the assistant surface: gradient border, spark, "Practice mode" pill. The mode banner becomes one quiet line inside it, keeping both links. Example questions become tint pills. Answer cards: soft sections, source links as pills, safety answers keep the amber edge plus the word. | none (no key number) |
| `/assistant/copilot` | Same as Ask; the suggested-task rows become `ListRow`s with the "Task created" word. | none |
| `/assistant/log` | Rows become `ListRow`s: icon by kind, outcome as a word badge, meta line unchanged. | none |
| `/assistant/settings` | Cards inherit the new tokens; the mode choice and fields are checked for 44px and 16px phone text. | none |
| `/briefings` | Grouped lists (Upcoming / Today / Earlier) on `ListRows`; unread rows use the amber tone plus the "Unread" word. | **To read**: briefings that need confirming and that you haven't read. Arrow to the first unread one; zero: "You've read every briefing". |
| `/briefings/new` | Form inherits; check field sizes. | none |
| `/briefings/[id]` | Reading view: body at 16px, line length ≤ 70ch, comfortable leading. The confirm card's primary button is a pill. "Read by" lists are on `ListRows`. An "Ask the assistant about this briefing" link opens Copilot with the title in `?q=`, shown only when the person has Copilot. | none |
| `/handovers` | Open issues and recent handovers on `ListRows`. Severity tone plus word: urgent is red, important is amber, normal is neutral. "Awaiting" or "Acknowledged" is a word badge. | **Open issues**: the open items (the list is capped at 50, so "50+" at the cap via `cappedTotal`). Red pill "N urgent". Arrow to `#open-issues`. |
| `/handovers/new` | Form inherits; check field sizes. | none |
| `/handovers/[id]` | Notes in the 16px reading style; items on `ListRows` with severity tone plus word; item actions as pills. | none |

## Review focus

1. **Mode banner content survives the restyle:** practice or live title, the AI notice link, and the settings link for managers in practice mode. Test: `mode-banner.test.tsx`.
2. **`?q=` only fills the box.** It never submits, it is trimmed to `MAX_QUESTION`, and an empty or missing `q` leaves the box empty. Test: `ask-panel.test.tsx`.
3. **Hero figures equal the lists they summarise:**
   - unread = `requires_ack && !read` across the groups shown;
   - open issues = the open-items list, with "50+" at its cap.
   - Test: `hero-figures.test.ts`.
4. **The Copilot link on a briefing respects the gate:** module on plus `assistant.copilot`, the same rule as the nav. Test: a unit test of the gate helper.
5. **Answer cards with a safety flag still say so in words**, not only with the amber edge. Test: `ask-panel.test.tsx`.

---

### Task 1: Assistant surface on Ask and Copilot
**Files:** `src/modules/assistant/components/ask-panel.tsx`, `mode-banner.tsx`, new `ask-panel.test.tsx` and `mode-banner.test.tsx`, `assistant/page.tsx`, `assistant/copilot/page.tsx`, messages.
- [ ] Tests first:
  - the question card has the gradient-border surface, the spark and the Practice pill;
  - `initialQuestion` fills the textarea, is cut to `MAX_QUESTION`, and is never submitted;
  - example pills are buttons that fill the box;
  - a safety answer shows its warning word;
  - the banner keeps its notice link and, for managers in practice mode, the settings link.
- [ ] Implement. The pages read `searchParams.q` (a string, trimmed) and pass `initialQuestion`. Commit `redesign(stage 4): assistant surface on Ask and Copilot`.

### Task 2: Assistant log and settings
- [ ] Tests first: a log row renders as a `ListRow` with its outcome word; the settings fields keep their labels.
- [ ] Implement. Commit `redesign(stage 4): assistant log and settings`.

### Task 3: Briefings
**Files:** `briefings/page.tsx`, `briefings/[briefingId]/page.tsx`, `src/core/hero-figures.ts` (add `unreadBriefings`), `_dashboard/gates.ts` (reuse the `assistant` gate or add `copilot`), messages.
- [ ] Tests first:
  - `unreadBriefings(list, readIds)` counts and orders correctly (0, some, all read, and briefings that don't need confirming are ignored);
  - the Copilot gate is true only with the module on and `assistant.copilot`.
- [ ] Implement the list hero, the `ListRows`, the reading view and the Copilot link. Commit `redesign(stage 4): briefings`.

### Task 4: Handovers
- [ ] Tests first: `urgentCount(items)` for the severity pill; `cappedTotal` already covers "50+".
- [ ] Implement the hero, the `ListRows` and the detail reading style. Commit `redesign(stage 4): handovers`.

### Task 5: Docs, checks, browser pass, review, push
- [ ] Docs: DESIGN_SYSTEM (assistant surface in use, reading view, hero list), CHANGELOG, and an ARCHITECTURE decisions row for `?q=`.
- [ ] Run `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, then `rm -rf .next && pnpm build`, then the affected e2e specs.
- [ ] Browser pass, one tab at a time: the 10 pages at 1440, 1280, 1024, 768, 390 and 360px, light and dark. Check for no sideways scroll, 0 axe violations, and that the hero and arrow are intact.
- [ ] Fresh whole-stage code review; fix Critical and Important findings test-first. Push, check the Preview, report, and wait for approval.
