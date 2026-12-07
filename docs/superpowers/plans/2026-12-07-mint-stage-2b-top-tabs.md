# Mint redesign Stage 2b: top tabs and the floating panel (replaces the sidebar)

> Executed natively (the controller implements every task, then one fresh whole-stage code review before pushing). Tasks share the app shell, so they run in order. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Make the app frame match the approved mock-up canvas (claude.ai artifact XmhgigwmeLMVVUC8UFVwpW, approved by the owner 07/12/2026): the desktop sidebar is replaced by pill tabs across the top bar, the whole app sits in one floating rounded panel on a soft mint-to-pale-yellow background, cards lose their borders, and titles get lighter. Stage 2's phone header and floating tab bar stay (they already match the phone boards).

**Why:** the owner reviewed Stage 2 against a reference ("Corelytics" dashboard) and said it still did not look like it; they chose top tabs over the sidebar and approved the four mock-up boards (desktop light and dark, phone light and dark).

**Architecture:** Only presentation changes. `nav-items.ts` and `nav-model.ts` (`shapeNav`, `activeGroup`, `flattenNav`) stay the source of every entry, label, badge, permission and link; the new top tabs read the same `NavModel` the sidebar reads today. No SQL, server action, query, route, permission or integration change.

**Tech stack:** Next.js 16, Tailwind 4, next-intl, Vitest with `renderToStaticMarkup`, Playwright for the browser pass.

**Builds on:** Stage 2 (`claude/mint-redesign` at 273c8d7, not merged). Stage 2 and 2b are presented and merged together.

## Global constraints

- No change to SQL, server actions, queries, routes, permissions, nav models or integrations. Stop and ask if one seems needed.
- Every nav entry, badge, label, `aria-*` attribute and link target stays reachable on desktop; sign-out stays in the account menu, More and Me (and the phone header).
- WCAG 2.2 AA in light and dark; touch targets ≥ 44px on phones, ≥ 24px (WCAG 2.5.8) and normally 38–44px on desktop; focus visible; no sideways scroll at 360, 768, 1024, 1280, 1440.
- Text on turquoise is always the dark ink (`text-hero-foreground`), never white.
- British English; every new string in `messages/en-GB.json`.

## Decisions taken in this plan (owner can overrule)

1. **Tabs, left to right:** pinned pages (Overview, Today, Approvals with its count), then each nav group in today's order (Shift, Safety, People, Property, Know-how) as a tab that opens a small panel of its pages, then single-page groups as plain tabs (Reports). Footer items (Properties & departments, Settings & permissions, Help) move into the account menu, above "Switch business".
2. **Group panels are disclosures, not ARIA menus** (button with `aria-expanded` + `aria-controls`, a list of links), the same pattern as today's account menu: Escape closes and returns focus, a click outside closes, Tab moves through the links. The tab of the group holding the current page is shown as current (turquoise) with `aria-current="page"` on the link inside.
3. **Narrower desktops:** at `lg` (1024–1279px) the tabs that do not fit move into a final "More" tab (a disclosure with the same pages); from `xl` (1280px) all tabs show. Which tabs fold is fixed in classes (the last groups fold first), not measured in script.
4. **Search:** the 360px jump box becomes a round 44px search button in the top bar that opens the same combobox in a popover; Ctrl K / ⌘ K still opens and focuses it. Jump-box filtering and results logic is unchanged.
5. **Business picker and date:** moved out of the crowded top bar into a slim context row under it (date left, business pill right), on every desktop page. Phones keep the business pill in the header.
6. **Removed:** the sidebar, its collapse button and the collapsed-to-icons setting (`data-sidebar`, the `collapsed:` variant, the collapse store), and the remembered open groups (`fbhub-nav-groups`); stale `localStorage` keys are ignored. `SidebarLink variant="list"` stays for More and Me.
7. **Frame:** page ground `--page-ground` (light: mint to pale yellow, 135°; dark: green-black to deep olive); the panel `--panel` with 32px corners, 20–28px inner padding and a deep soft shadow; panel width up to 1320px. On phones there is no panel: the ground runs edge to edge as in the phone boards.
8. **Shared look (all pages):** cards drop the 1px border for a soft two-layer shadow (dark mode keeps a faint edge so cards don't vanish); `PageHeader` titles 30px weight 600 with −0.025em tracking (were 32px extra-bold). Charts, hero card, pill gauge and the yellow covers line are Stage 3 (Overview), as before.

## Review focus

1. Keyboard: every page in every group is reachable with Tab/Enter/Escape alone; focus returns to the tab on Escape. Test: group-tab test asserts `aria-expanded`, `aria-controls`, and that the panel holds every group item's link.
2. Current page announced: exactly one `aria-current="page"` link; its group tab is styled current. Test in `top-tabs.test.tsx`.
3. Nothing lost at 1024px: the union of visible tabs and the More panel equals the full nav. Test: rendered markup at both class states contains every `flattenNav` href once in tabs and once in More (hidden by class).
4. Footer items still reachable on desktop through the account menu. Test: account-menu test checks the three links.
5. Contrast of the new ground and panel: card surface vs ground ≥ 1.1 is decoration only; text pairs on `--panel` and `--surface` measured in `src/lib/contrast.test.ts` (≥ 4.5:1).

---

### Task 1: Tokens for the ground, panel and cards

**Files:** `src/app/globals.css`, `src/lib/contrast.test.ts`, `src/components/ui/card.tsx` (+ test), `src/components/app-shell/page-header.tsx` (+ test).

- [ ] Test first: contrast test covers `foreground` and `muted-foreground` on `--panel` (light and dark); card test expects `shadow-card` and no `border` class; page-header test expects `text-[30px] font-semibold`.
- [ ] Add `--page-ground` (gradient), `--panel`, `--shadow-card` tokens; Card uses them; dark keeps `border-border/60`.
- [ ] Run tests; commit `redesign(stage 2b): page ground, panel and borderless cards`.

### Task 2: Top tabs component

**Files:** new `src/components/app-shell/top-tabs.tsx` + `top-tabs.test.tsx`; `nav-link.tsx` (a `TopTabLink`); `messages/en-GB.json` (`nav.moreTab`, `nav.openGroup`).

- [ ] Test first: current tab turquoise with dark ink and `aria-current`; group tab is a button with `aria-expanded="false"` and `aria-controls` naming a panel that lists every group page; Approvals badge as an ink pill with the sr-only count; the More tab exists with `xl:hidden` and holds the folding groups.
- [ ] Implement `TopTabs({ model, labels })` (client component; disclosure behaviour copied from `AccountMenu`).
- [ ] Run tests; commit `redesign(stage 2b): top tabs with group panels`.

### Task 3: Shell frame, search popover, context row; remove the sidebar

**Files:** `app-shell.tsx`, `jump-box.tsx` (popover wrapper only), `account-menu.tsx` (footer links), `shell-controls.tsx` (remove `SidebarToggle`), `sidebar-nav.tsx` and `nav-groups-store.ts` (delete with their tests), `globals.css` (drop the `collapsed` variant), `src/app/layout.tsx` (drop the `data-sidebar` boot script).

- [ ] Test first: account menu lists the footer links; jump box opens on its button and on Ctrl K (existing jump-box tests stay green); app shell no longer renders an `aside`.
- [ ] Desktop: ground → panel (max-w 1320, rounded 32, shadow) holding header (logo, `TopTabs`, search, notifications, account) → context row (date, business pill) → `main`. Phone: unchanged from Stage 2.
- [ ] Run tests; commit `redesign(stage 2b): floating panel and top tabs replace the sidebar`.

### Task 4: Docs, checks, browser pass, review, push

- [ ] DESIGN_SYSTEM.md navigation section rewritten (top tabs, panel, ground, removed sidebar); ARCHITECTURE.md decisions table row; CHANGELOG entry.
- [ ] `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`; `rm -rf .next && pnpm build`; e2e specs that click the sidebar updated (`grep -rn "sidebar\|Shift\b" e2e/`) and run.
- [ ] Browser pass, one tab at a time: shell pages plus Overview, Rota, Settings and one page in each group, at 1440, 1280, 1024, 768, 390, 360, light and dark: no sideways scroll, 0 axe violations, every nav page reachable by keyboard at 1024 and 1440, screenshots side by side with the mock-up boards.
- [ ] Fresh code review of the stage diff; fix findings; push `claude/mint-redesign`; check the Vercel preview; report and wait for approval.

## Then Stage 3 (Overview and Today), as planned, plus the mock-up details

Hero "Needs you now" card (solid turquoise, notched corner with round arrow link), striped bars over pale tracks with a value bubble, yellow covers line, pill gauge for food safety, borderless list cards with Critical pills, lighter title row with the "Ask Manager Assistant" pill. Planned in its own file after Stage 2b is approved.
