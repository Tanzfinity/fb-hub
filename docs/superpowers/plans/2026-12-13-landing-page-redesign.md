# Landing page redesign implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (the owner wants no subagents). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** rebuild the public landing page `/` to match the approved board LP9-C (canvas 8hzKd9empeVmLyvWn9vv8T, v48).

**Architecture:**
- New section components go in `src/components/marketing/lp/`. Each section is a server component, except three small client components: the slideshow, the scroll reveal and the embedded request-access form.
- One new CSS module holds the page tokens. Every string lives in the `landing` messages of `src/messages/en-GB.json`.
- The old navy landing components are removed once the new page is assembled.

**Tech stack:** Next.js 16 App Router, React, TypeScript (strict), Tailwind 4, CSS modules, next-intl, Vitest with Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-13-landing-page-redesign-design.md`

## Global constraints

- Change appearance only. Every link keeps its current destination:
  - `/request-access`, `/demo?start=1`, `/sign-in`, `/integrations`, `/help`
  - the 11 `/legal/*` links already in `src/app/page.tsx`
- The only new behaviour is the embedded request-access form (owner, option (a)). It uses the existing `requestAccess` and `newAccessChallenge` server actions, with no server, database or schema change.
- **Logo:** the Taventra logo component stays unchanged.
- **Wording rules:**
  - No customer quotes, ratings, customer counts or logos, and no slideshow note.
  - These phrases must not appear: "Your records are stored in London", "No card details needed", "carry across", "Plan the week".
  - Keep the "does not guarantee compliance" line.
  - "Early access" goes on the Manager Assistant; "On our roadmap" on Marketing, Finance, and Spa and leisure.
- **Colours:**
  - light blue `#DDEFF9` (lighter fill `#EAF5FC`), navy text `#14263D`, ink `#22364F`, muted text `#52657C`
  - blue `#1F6BB8`, teal `#0E9F8E`, CTA `#0A7266`
  - no glow or coloured shadow behind any photo
- The page stays light under a saved dark theme, as it does today.
- **Motion:**
  - the slideshow moves every 4.5 s, loops, and has a pause/play button
  - floating cards stop after 5 s
  - all motion is off under `prefers-reduced-motion`
- **Quality:** WCAG 2.2 AA with 0 axe violations at 360 px and 1440 px, no sideways scroll, tap targets of at least 44 px.
- **Database:** `/` stays static. No database call happens on page load; a form's challenge is fetched only when that form scrolls into view.
- **Checks:** before each commit run `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`. Before pushing, run `rm -rf .next && pnpm build`. Push fast-forward to both branches and run the leak check.

## Review focus

1. **Two forms on one page:** element ids must not clash, and each form must submit only its own values. Test that ids are unique when two forms render.
2. **Slideshow under keyboard:**
   - Tab into it and autoplay stops.
   - Pause stays paused after hover out.
   - Dots and arrows announce the right slide.
3. **Reduced motion:** with `prefers-reduced-motion: reduce`, nothing moves by itself and every section is visible without scrolling into view. A content-hidden-until-scroll bug would blank the page for those users.
4. **No JavaScript:** sections must be visible (the reveal only hides elements after it mounts). The slideshow must be a plain scrollable row.
5. **360 px:**
   - the header folds into the menu button
   - photos with floating cards fit with no sideways scroll
   - the two forms stack in one column

---

### Task 1: Photos, tokens and copy

**Files**
- Create `public/marketing/people/{barista,chefhat,chefx,cook,laptop,man,mgr,mgr2,stripes,woman,woman2}.webp`, copied from the approved cut-outs. `mgr2` and `woman2` are the edge-faded versions.
- Create `src/components/marketing/lp/lp.module.css`, holding the tokens on a `.page` scope and the shared classes: section, wrap, card, chip, buttons, shadows.
- Modify `src/messages/en-GB.json`: replace the `landing` copy with the LP9-C copy, keeping `footerLinks` and the header keys.
- Test `src/components/marketing/lp/copy.test.ts` (new) and `src/components/marketing/landing-palette.test.ts` (rewritten for the new tokens).

**Interfaces produced**
- CSS module classes used by every later task.
- `landing.*` message keys, one sub-object per section: `header`, `hero`, `slides`, `departments`, `platform`, `more`, `ai`, `access`, `marketing`, `venue`, `checks`, `talk`, `closing`, `footer`.

**Steps**
- [ ] Write `copy.test.ts`. It reads the `landing` messages and asserts:
  - none of the four banned phrases appears, case-insensitive;
  - no testimonial or rating words ("rated", "stars", "trusted by");
  - `platform` marks Manager Assistant "Early access", and Marketing, Finance and Spa "On our roadmap";
  - `checks` contains the does-not-guarantee-compliance line;
  - `more.items` holds exactly the 11 module names from the spec;
  - there is no `slides.note` key.
- [ ] Rewrite `landing-palette.test.ts` to read `lp.module.css` and assert:
  - the token values above;
  - contrast of at least 4.5:1 for navy, ink and muted text on `#FFFFFF`, `#EAF5FC` and `#DDEFF9`, and for white on CTA `#0A7266`;
  - no `radial-gradient` anywhere in the file (no glows behind photos).
- [ ] Run `pnpm vitest run src/components/marketing/lp/copy.test.ts src/components/marketing/landing-palette.test.ts`. Expected: FAIL (keys and file missing).
- [ ] Add the photos, the CSS module and the copy.
- [ ] Run the same command. Expected: PASS.
- [ ] Commit: `Landing redesign 1: photos, tokens and copy`.

### Task 2: Header, hero, closing CTA and footer

**Files:** create `lp/header.tsx` (with a small client `lp/menu-button.tsx` for the phone menu and the two dropdowns), `lp/hero.tsx` and `lp/footer.tsx`. Test: `lp/header.test.tsx`.

**Interfaces**
- Each component is a server component taking `t` (from `getTranslations("landing")`).
- `Footer` takes the existing `footerLinks` list.

**Steps**
- [ ] Write a test that renders the header and the hero. Assert:
  - "Request access" → `/request-access`
  - "Try the live demo" → `/demo?start=1`
  - "Sign in" → `/sign-in`
  - "Integrations" → `/integrations`
  - "Help Centre" → `/help`
  - the "Features" menu links to `#features`, `#platform` and `#ai`
  - "Who it's for" links to the five department ids
  - the menu buttons have `aria-expanded`
  - the footer renders every `footerLinks` href
- [ ] Run it. Expected: FAIL.
- [ ] Build the components.
- [ ] Run it. Expected: PASS.
- [ ] Commit: `Landing redesign 2: header, hero, closing call to action, footer`.

### Task 3: Feature slideshow

**Files:** create `lp/slideshow.tsx` (client) and `lp/feature-card.tsx`. Test: `lp/slideshow.test.tsx`.

**Interfaces:** `Slideshow({ slides, labels })`.
- `slides`: an array of 6 cards. Each holds a title, a photo `src` and two floating app cards, as data.
- `labels`: the previous, next, pause, play and "Show slide n" text.

**Behaviour**
- Moves every 4500 ms and loops.
- Hover or focus inside pauses it; mouse out or blur resumes, unless the pause button is on.
- The pause/play button toggles `aria-pressed`.
- Under `matchMedia('(prefers-reduced-motion: reduce)')` it never starts by itself.
- It uses a CSS scroll-snap row, so without JavaScript it is a plain swipeable row.

**Steps**
- [ ] Write tests with fake timers, covering:
  - it advances after 4500 ms;
  - it does not advance while paused, while focused, or under reduced motion (mock `matchMedia`);
  - next and previous wrap around;
  - a dot moves to its slide and carries `aria-current`;
  - the pause button's `aria-pressed` toggles.
- [ ] Run. Expected: FAIL.
- [ ] Implement.
- [ ] Run. Expected: PASS.
- [ ] Commit: `Landing redesign 3: feature slideshow with pause`.

### Task 4: Content sections

**Files:** create `lp/department-row.tsx`, `lp/platform.tsx`, `lp/ai.tsx`, `lp/marketing.tsx`, `lp/venue-band.tsx`, `lp/checks-band.tsx` and `lp/talk-band.tsx`. Test: `lp/sections.test.tsx`.

**Interfaces:** each takes `t`. `DepartmentRow({ id, photo, cards, reverse, t })`.

**Steps**
- [ ] Write tests asserting:
  - five department rows render with the ids used by the header menu;
  - `platform` renders 15 lines with their status words and the "More modules" card with 11 pills;
  - `ai` renders "Early access", the three steps, the people-stay-in-charge line and six cards;
  - every photo `<img>` has `alt=""`;
  - no element has an inline style or class that adds a shadow or glow behind a photo. The rule: photo wrappers use only `.photo` and `.disc`, and the test checks the CSS for those two classes has no `box-shadow` or `filter`.
- [ ] Run. Expected: FAIL.
- [ ] Implement.
- [ ] Run. Expected: PASS.
- [ ] Commit: `Landing redesign 4: department rows, platform, AI and bands`.

### Task 5: Embedded request-access form

**Files**
- Modify `src/app/(auth)/request-access/request-access-form.tsx`: add the prop `idPrefix = "ra"` and use it for every `id`/`htmlFor`. No other change.
- Create `lp/access-form.tsx` (client).
- Tests: `src/app/(auth)/request-access/request-access-form.test.tsx` and `lp/access-form.test.tsx`.

**Interfaces**
- `LandingAccessForm({ idPrefix })` watches its own element with `IntersectionObserver`.
- When the element first comes into view it calls `newAccessChallenge()` once, then renders `<RequestAccessForm challenge={c} idPrefix={idPrefix} />`.
- Until then it renders a same-size placeholder card.
- If the challenge comes back `null`, it renders the form as `/request-access` does today.

**Steps**
- [ ] Write tests:
  - with no prop the ids are still `ra-business` and so on, so `/request-access` is unchanged;
  - two forms with prefixes `lp1` and `lp2` give no duplicate ids;
  - `LandingAccessForm` does not call `newAccessChallenge` until the observer fires, then calls it exactly once (mocked action and observer).
- [ ] Run. Expected: FAIL.
- [ ] Implement.
- [ ] Run. Expected: PASS. Also run `pnpm vitest run src/app/\(auth\)` and check it stays green.
- [ ] Commit: `Landing redesign 5: request access form on the landing page`.

### Task 6: Motion

**Files:** create `lp/reveal.tsx` (client) and add the motion rules to `lp.module.css`. Test: `lp/reveal.test.tsx`.

**Behaviour**
- After it mounts, `Reveal` adds a hidden state only to elements below the viewport. It reveals each one once with a 0.8 s rise and then stops observing it.
- Floating cards drift for 5 s, then stop (CSS `animation-iteration-count` limited to that time).
- Buttons lift on hover.
- `@media (prefers-reduced-motion: reduce)` turns all of it off.

**Steps**
- [ ] Write tests:
  - elements in the viewport at mount are never hidden;
  - elements below are revealed when the observer reports them;
  - under reduced motion nothing is hidden.
  - Add a CSS assertion: every `animation` in `lp.module.css` sits inside a `prefers-reduced-motion: no-preference` block, and the drift lasts no more than 5 s in total.
- [ ] Run. Expected: FAIL.
- [ ] Implement.
- [ ] Run. Expected: PASS.
- [ ] Commit: `Landing redesign 6: motion`.

### Task 7: Assemble, remove old parts, verify, docs

**Files**
- Rewrite `src/app/page.tsx` in the LP9-C section order.
- Delete what nothing else uses any more: `hero-preview*`, `feature-screens*`, `device-frame*`, `module-tabs*`, `module-groups*`, `tab-keys*`, `sections*` and `landing.module.css`. Check with `grep` first.
- Update `e2e/landing.spec.ts`.
- Docs:
  - `CHANGELOG.md`
  - the decisions table in `docs/ARCHITECTURE.md`
  - `docs/COMPLIANCE_CHECKLIST.md`: the Unsplash licence item, with evidence tags
  - `docs/ROADMAP.md` and the shared checklist, if a landing item exists

**Steps**
- [ ] Update `e2e/landing.spec.ts`:
  - the buttons go to today's destinations;
  - the slideshow's pause button works;
  - both forms render after scrolling to them;
  - there is no sideways scroll at 360 px.
- [ ] Rewrite the page and delete the unused files.
- [ ] Run `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass.
- [ ] Run `rm -rf .next && pnpm build`. Expected: build passes and `/` is listed as static (○).
- [ ] Start the local server (cloud env flags). Check `/` one page at a time:
  - at 360 px and 1440 px, with a saved light theme and a saved dark theme;
  - axe reports 0 violations;
  - no sideways scroll;
  - screenshots taken.
  - Then run `pnpm exec playwright test e2e/landing.spec.ts --trace off`. Expected: "Running N tests" for that file only, all passing. Submit no form during e2e.
- [ ] Compare the 1440 px screenshot with board LP9-C. List any difference.
- [ ] Write the docs.
- [ ] Commit: `Landing redesign 7: assemble page, remove old landing parts, docs`.
- [ ] Self-review the whole diff against this plan. Leak check, then push fast-forward to both branches.
- [ ] Report to the owner with the 360 px and 1440 px screenshots, and ask for approval.
