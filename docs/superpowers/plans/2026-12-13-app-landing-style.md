# App in the landing-page style: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (the owner asked for
> no subagents) to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for
> tracking.

**Goal:** Restyle every signed-in page in the approved landing-page style without changing any
behaviour.

**Architecture:**

1. Change the tokens in `src/app/globals.css` and the shared building blocks first, so most of the
   147 pages change at once:
   - Card;
   - Button;
   - PageHeader;
   - the header and phone bar.
2. Add three small presentational components:
   - `FeatureCard`;
   - `GlassPanel`;
   - `SeeMoreLink`.
3. Go through the pages area by area, adding the hero visual, feature cards and short lists where a
   page shows a summary.

Page logic, data loading, actions and routes are not touched.

**Tech stack:**

- Next.js 16 (App Router), React, TypeScript (strict);
- Tailwind 4 with CSS variables;
- next-intl (en-GB);
- Vitest and Testing Library;
- Playwright (pre-installed Chromium) for screenshots;
- axe-core.

**Spec:** `docs/superpowers/specs/2026-12-13-app-landing-style-design.md`, which includes the owner's
answers. The boards are on design canvas claude.ai artifact 8hzKd9empeVmLyvWn9vv8T, version 76:

- `APP0`–`APP5`;
- `G1-glass-timeline`;
- `D1-dark-overview` and `D2-dark-phone`.

## Global constraints

- **No functionality changes:**
  - every link, button, form, filter, count, permission and route stays;
  - no SQL, server actions, API calls or data loaders change.
- The Taventra logo is unchanged.
- The rota grid keeps its department colours.
- Light-theme colours:

  | Use                   | Value                                         |
  | --------------------- | --------------------------------------------- |
  | Sky                   | `#DDEFF9`                                     |
  | Mist                  | `#EAF5FC`                                     |
  | Navy                  | `#14263D`                                     |
  | Ink                   | `#22364F`                                     |
  | Muted text            | `#52657C`                                     |
  | Lines                 | `#CFE5F5`                                     |
  | Blue                  | `#1F6BB8`                                     |
  | Teal                  | `#0E9F8E`                                     |
  | Main action (CTA)     | `#0A7266`                                     |
  | Band                  | `linear-gradient(100deg, #1F6BB8, #1689A6, #0E9F8E)` |

- The band's last stop is darkened until every white label on it meets 4.5:1. Measure it in the
  browser, don't guess.
- **Wording:**
  - "Manager Assistant" only;
  - Practice mode is shown;
  - the "does not guarantee compliance" and "do not certify" lines are kept where they are now.
- All new strings go in `messages/en-GB.json`. No one-off colours in pages: tokens only
  (DESIGN_SYSTEM.md).
- **WCAG 2.2 AA:**
  - 0 axe violations;
  - 44 px touch targets on phones;
  - no sideways scroll at 360 px or on desktop.
- **Branches:**
  - Commit on `claude/mint-redesign`.
  - Push to both `claude/mint-redesign` and `claude/fb-hub-product-spec-21oa66`, fast-forward only.
  - Run the leak check before every commit and push.
- **Before every commit:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`.
- **Before every push:** `rm -rf .next && pnpm build`.
- Browser checks run one page at a time against the local server, signed in to the demo account (the
  password is read from its file and never printed).

## Review focus

The cases most likely to break that no task's own test covers:

1. **A control lost in a restyle.** Each restyled page must keep the same set of links and buttons.
   - Covered by the snapshot of interactive elements per page (Task L1.5), compared before and after
     each stage.
2. **Contrast on the band and on glass.**
   - White labels over the teal end of the band.
   - Blue text on the mist ground.
   - Axe runs on every screenshot page; the band is measured in L2.1.
3. **The dark theme.** Pages with hard-coded light colours would turn unreadable.
   - Stage L9 checks every page in dark.
   - The grep in L1.6 fails on new hex colours in `src/app/app/**`.
4. **Long words in narrow cards at 360 px** (German-length names, big counts).
   - Covered by the phone pass in each stage.
5. **"See more" counts that don't match the full page.**
   - The count passed to `SeeMoreLink` is always `total − shown`, from the same data the page
     already loads (unit test in L1.3).

---

## Stage L1: tokens and shared components

### Task L1.1: Landing tokens

**Files:**

- Modify: `src/app/globals.css` (light `:root` block, the dark blocks, `@theme` mapping)
- Test: `src/app/globals-tokens.test.ts` (new)

**Produces:** these CSS variables:

| Variable         | Value or use                                                   |
| ---------------- | -------------------------------------------------------------- |
| `--ground`       | sky→mist gradient                                              |
| `--surface`      | `#fff`                                                         |
| `--foreground`   | `#14263D`                                                      |
| `--ink`          | `#22364F`                                                      |
| `--muted-foreground` | `#52657C`                                                  |
| `--border`       | `#CFE5F5`                                                      |
| `--primary`      | `#1F6BB8`                                                      |
| `--highlight`    | `#0E9F8E`                                                      |
| `--cta`          | `#0A7266`                                                      |
| `--band`         | the band gradient                                              |
| `--strip-1`…`--strip-4` | the feature-card strips                                 |
| `--shadow-card`  | the landing card shadow                                        |
| `--glass-fill`, `--glass-edge`, `--glass-sheen` | glass                           |

The dark values are taken from boards D1/D2:

- ground `#0B1A2B → #0F2135`;
- surface `#132A42`;
- card `#14304B → #11283F`;
- text `#EAF3FB` and `#C9D8E6`;
- muted `#A3B8CC`;
- line `#25425F`;
- blue text `#7CBCF5`;
- teal text `#4FDCC8`;
- glass fill `rgba(255,255,255,.07)` with edge `rgba(255,255,255,.2)`.

- [ ] **Step 1: Write the failing test.** It reads `globals.css` and asserts each variable above
      exists in both the light and the dark block, with the light values exactly as listed.
- [ ] **Step 2:** `pnpm vitest run src/app/globals-tokens.test.ts`. Expected: FAIL (missing `--cta`,
      `--band`, `--glass-fill`).
- [ ] **Step 3:** Edit the tokens. Keep every existing variable name, changing values only, so
      nothing that reads them breaks. Add the new ones and map them in `@theme`.
- [ ] **Step 4:** Run the test, then `pnpm test`. Expected: PASS. Fix any existing test that pins an
      old colour value by updating its expected value only.
- [ ] **Step 5:** Commit: "Landing style L1.1: tokens".

### Task L1.2: Card, Button and PageHeader in the landing look

**Files:**

- Modify:
  - `src/components/ui/card.tsx`;
  - `src/components/ui/button.tsx`;
  - `src/components/app-shell/page-header.tsx`.
- Test: the existing `card.test.tsx`, `button.test.tsx` and `page-header.test.tsx`

**Interfaces:**

- `PageHeader` keeps its props.
- It gains `kicker?: string`, which shows above the title (date · property) in small blue capitals.
- It gains `visual?: React.ReactNode`, a right-hand slot used by the glass panel.
- The last word of `title` gets the gradient by wrapping it in `<span data-gradient-word>`. The text
  itself is unchanged, so screen readers read the same title.

**Steps:**

- [ ] **Step 1: Failing tests.**
  - `page-header.test.tsx`: renders the kicker; renders `visual`; the title's text content is
    unchanged; the last word is in `[data-gradient-word]`.
  - `button.test.tsx`: the `default` variant uses the `bg-cta` class.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Card: white, `border-(--border)`, landing shadow, 18 px radius.
  - Button: `default` becomes CTA green with white text; `secondary` is white with a line edge.
  - PageHeader: the hero panel (white→mist gradient, 24 px radius, padding 30/34 desktop and 20 on
    phones), the kicker, the 46 px title (30 px on phones), and the description at 17 px.
- [ ] **Step 4:** `pnpm test`. Expected: PASS.
- [ ] **Step 5:** Commit: "Landing style L1.2: card, button, page header".

### Task L1.3: FeatureCard, GlassPanel and SeeMoreLink

**Files:**

- Create:
  - `src/components/ui/feature-card.tsx`;
  - `src/components/ui/glass-panel.tsx`;
  - `src/components/ui/see-more-link.tsx`.
- Create the tests next to them.
- Modify: `messages/en-GB.json` (`common.seeMore`: "See more", `common.seeMoreCount`: "See more
  ({count})").

**Produces:**

- `FeatureCard({ strip?: 1|2|3|4, icon?: ReactNode, title: ReactNode, children, className })` renders
  a `<section>` with a 5 px gradient strip and a gradient icon disc.
- `GlassPanel({ kicker?: string, title: string, count?: number, children, footer?: ReactNode })`
  renders a `<section aria-label={title}>` with the clear-glass styles from board G1:
  - backdrop blur 16 px;
  - fill `--glass-fill`;
  - edge `--glass-edge`;
  - sheen in the top-left corner;
  - the soft blue shadow;
  - no coloured glows.
- `SeeMoreLink({ href: string, total: number, shown: number })` renders "See more (n)", with
  n = total − shown. It renders nothing when n ≤ 0.

**Steps:**

- [ ] **Step 1: Failing tests.**
  - `SeeMoreLink`: total 105 and shown 3 shows "See more (102)"; total 3 and shown 3 renders
    nothing; the href is kept.
  - `GlassPanel`: it is a region named by `title` and it shows `count`.
  - `FeatureCard`: it renders `title` and children, and `data-strip` matches `strip`.
- [ ] **Step 2:** Run them. Expected: FAIL (the modules don't exist).
- [ ] **Step 3:** Implement with tokens only.
- [ ] **Step 4:** `pnpm test`. Expected: PASS.
- [ ] **Step 5:** Commit: "Landing style L1.3: feature card, glass panel, see more".

### Task L1.4: Tags, tracks, tables and empty states

**Files:**

- Modify:
  - `src/components/ui/feedback.tsx`;
  - `src/components/ui/data-table.tsx`;
  - `src/components/app-shell/count-pill.tsx`;
  - the section-tab components.
- Test: their existing tests

- [ ] Restyle using the tokens:
  - soft pills (High red tint, Medium amber tint, Waiting blue tint);
  - navy count chips;
  - gradient progress tracks;
  - table header in mist with line borders;
  - empty states in the muted text style.
- [ ] Props stay the same. `pnpm test` stays green.
- [ ] Commit: "Landing style L1.4: tags, tracks, tables, empty states".

### Task L1.5: Interactive-element guard and screenshot script

**Files:**

- Create: `scripts/redesign/controls-snapshot.mjs`.
  - It signs in to the demo account, reading the password from its file.
  - It visits a list of routes one at a time.
  - It writes `docs/redesign/landing-style/controls-<stage>.json`: for each route, the sorted
    accessible names of every link and button.
- Create: `scripts/redesign/shots.mjs`.
  - It takes desktop 1440 and phone 360 screenshots, light and dark.
  - It runs axe and prints the violations count.
- Run both on the current code first to save `controls-before.json` and the before screenshots.

- [ ] Run before any page change. The expected output is a file with every route in
      `docs/redesign/landing-style/routes.txt`, which lists all 147 page routes resolved for the demo
      organisation.
- [ ] Commit: "Landing style L1.5: controls snapshot and screenshots (before)".

### Task L1.6: No new hard-coded colours in pages

- [ ] Add a check to `pnpm lint`, as a small Vitest test `src/app/no-hex-in-pages.test.ts`. It fails
      if any `src/app/app/**/*.tsx` file contains a hex colour that isn't in the current allow-list.
      The allow-list starts as today's matches, so it only blocks new ones.
- [ ] Run it and expect PASS. Commit: "Landing style L1.6: guard against new page colours".

**Stage L1 check:**

- run the four repository checks and a clean build;
- run the controls snapshot (it must equal `controls-before.json`);
- screenshots of Overview, Rota, Food safety and Approvals;
- axe reports 0 violations.

Push both branches.

---

## Stage L2: header and phone bar (boards APP0, APP5)

### Task L2.1: The band top row

**Files:**

- Modify:
  - `src/components/app-shell/app-shell.tsx`;
  - `header-pins.tsx`;
  - `jump-box.tsx`;
  - `regulatory-button.tsx`;
  - `notifications-link.tsx`;
  - `account-menu.tsx`;
  - the Manager Assistant header button.
- Test: their existing tests, plus `header-band.test.tsx`

- [ ] **Failing test.** The header top row has `data-band`. The current pinned page has
      `aria-current="page"` and the white pill class. Regulatory still shows its count.
- [ ] **Implement:**
  - band background;
  - pins on a see-through strip, with the current one as a white pill and a navy count chip;
  - see-through search;
  - Regulatory outlined in white, with a white count chip in red text;
  - Manager Assistant as a white pill with CTA text;
  - a round outlined bell;
  - white initials.
- [ ] **Measure contrast** of each white label at its position on the band (Playwright with computed
      colours). Darken `--band`'s last stop until every label is ≥ 4.5:1, and record the value in the
      spec.
- [ ] Commit: "Landing style L2.1: header band".

### Task L2.2: White area row, dropdowns and All pages

**Files:**

- Modify: `area-bar.tsx`, `area-dropdown.tsx`, `all-pages-panel.tsx`, `area-tabs.tsx`
- Test: their existing tests

- [ ] **Implement:**
  - a white row with a line under the band;
  - the open area gets a gradient icon disc and a 3 px gradient line underneath;
  - hover gives a mist background;
  - dropdowns are white cards with the landing shadow, and their content is unchanged.
- [ ] Existing tests stay green. Commit: "Landing style L2.2: area row and menus".

### Task L2.3: Phone header and bottom bar

**Files:**

- Modify: `phone-header.tsx`, `phone-bar.tsx`, `phone-more-sheet.tsx`, `bottom-sheet.tsx`
- Test: their existing tests

- [ ] **Implement:**
  - the band header with round outlined buttons;
  - the active bottom tab filled with the gradient;
  - 44 px targets.
- [ ] Commit: "Landing style L2.3: phone header and bar".

**Stage L2 check:** the same as L1. Push both branches.

---

## Stage L3: Overview, Today, Approvals, phone Overview (boards APP1, APP4, APP5)

### Task L3.1: Overview

**Files:**

- Modify: `src/app/app/[orgSlug]/page.tsx` and `src/app/app/[orgSlug]/_dashboard/*` (presentation only)

**Uses:** `PageHeader` with `kicker` and `visual`, `GlassPanel`, `FeatureCard`, `SeeMoreLink`.

- [ ] The welcome hero holds the greeting, Open Briefing, Ask Manager Assistant and the Practice mode
      line.
- [ ] The visual is `GlassPanel` "Coming up today / Your next steps". It is filled from the "Today's
      plan" items the dashboard already loads (first 3), with checks done and `SeeMoreLink` to Today.
- [ ] The "Your areas" cards become `FeatureCard` (strips 1–4 in turn) with the existing figures and
      "Open dashboard" links.
- [ ] Key priorities and Today's plan show 3 rows plus `SeeMoreLink`.
- [ ] Customise (drag, hide, width) keeps working.
- [ ] The e2e `dashboard.spec.ts` still passes.
- [ ] Commit.

### Task L3.2: Approvals and Today

- [ ] Approvals uses a hero with a `GlassPanel` "Oldest requests" (3, from the existing list), then
      the category cards and short lists with `SeeMoreLink` to each full list.
- [ ] Today uses the hero and feature cards.
- [ ] Controls snapshot equal. Commit.

### Task L3.3: Phone Overview

- [ ] Restyle to board APP5: greeting, area tiles, the Manager Assistant card, and "Needs you"
      (2 rows + See more).
- [ ] Customise (max 5) keeps working.
- [ ] Commit.

**Stage L3 check:**

- the same checks as L1;
- e2e `dashboard.spec.ts` and `stage-d.spec.ts`, run one at a time with `--trace off`.

Push both branches. **Stop and show the owner (screenshots compared with the boards) before L4.**

---

## Stages L4–L8: page groups

Each page group follows the same recipe, one commit per group:

1. Swap the page's top block for `PageHeader` with a `kicker` and, where the page has a natural "next
   up" list, a `GlassPanel` filled from data the page already loads (spec answer 2).
2. Summary cards become `FeatureCard`. Summaries show at most 3 rows (2 on phones) and a
   `SeeMoreLink` to the existing full page.
3. Full list pages keep their full lists and paging in the restyled table (spec answer 1).
4. Run the controls snapshot (it must equal the previous stage's), take screenshots at 1440 and
   360, and confirm axe reports 0 violations.

| Stage | Groups and pages                                                                                                                                                                                                       | Glass panel                                                                                                                                  |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| L4    | the 8 area dashboards (`areas/[area]`)                                                                                                                                                                                 | "Needs you" in each area                                                                                                                     |
| L5    | checklists, tasks, handovers, issues, maintenance, SOPs, actions                                                                                                                                                      | checklists "Due next"; issues "Newest"; maintenance "Open jobs"                                                                              |
| L6    | food safety (all sub-pages, board APP3), allergens, HACCP, suppliers, restaurant, kitchen, bar, eighty-six, events, stock, audits, regulatory                                                                          | food safety "Latest readings" (replaces the circle); events "Next events"; regulatory "Due soon"                                              |
| L7    | rota (board APP2; the grid and its department colours unchanged), staff, requests, leave, clock, departments, HR and pay screens                                                                                     | rota "This week" (people and hours); requests "Oldest"                                                                                       |
| L8    | housekeeping, finance pages, reports (hub and each report), briefings, assistant, notifications, search, me, more                                                                                                     | briefings "To read"; reports none                                                                                                            |

**Checks:**

- After L6, run e2e `phase5b-food-safety.spec.ts` and `phase5c-food-safety.spec.ts`, one at a time.
- After L7, run `rota-quick.spec.ts`, `stage-h-views.spec.ts` and `requests.spec.ts`.

Push both branches after each stage.

---

## Stage L9: settings, account, dark theme, phone pass

- [ ] Settings and account pages: hero without a visual, cards and tables restyled. The settings nav
      keeps its links.
- [ ] Dark theme (boards D1/D2) — only after the owner approves those boards. Check every route from
      `routes.txt` in dark at 1440 and 360. Fix anything unreadable with tokens, never hex in pages.
- [ ] Phone pass: every route at 360 px with no sideways scroll and 44 px targets.
- [ ] Run e2e `print-dark.spec.ts` and `shared-pieces.spec.ts`.
- [ ] Docs:
  - CHANGELOG entry;
  - DESIGN_SYSTEM.md (new tokens and the three components);
  - decisions table in ARCHITECTURE.md;
  - a report at `docs/redesign/landing-style/report.md` with before and after screenshots and the
    controls comparison.
- [ ] Final self-review of the whole branch (no subagents), then push both branches and report to the
      owner.
