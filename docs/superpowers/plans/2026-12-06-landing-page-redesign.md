# Landing Page Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the body of the public landing page (`/`) with the approved premium design: navy hero with a live-HTML dashboard preview inside realistic CSS devices, facts cards, managers and team sections with device screens, modules as tabs by job, a "Start small" panel, integrations, getting started, closing call to action and footer.

**Architecture:** `src/app/page.tsx` stays an async server component and composes section components from a new `src/components/marketing/` folder. Device frames and the screens inside them are plain server components styled by one CSS Module (`landing.module.css`) that holds the device drawings, keyframes and scroll reveals; Tailwind and the existing tokens do the page layout. The only client component is `ModuleTabs`. No database change, no new dependency.

**Tech Stack:** Next.js 16 App Router (server components), React, TypeScript strict, Tailwind 4, CSS Modules, next-intl (en-GB), lucide-react, Vitest (node environment, `react-dom/server` for markup tests), Playwright with `axe-core` (already a dependency).

**Spec:** `docs/superpowers/specs/2026-12-06-ui-redesign-landing-sidebar-dashboard-design.md`, Part 1 (plus Constraints, Anti-goals, Motion rules, Testing). Visual reference: `docs/design/mockups/landing-premium.html` (open it in a browser; it is the approved page). The spec wins where the two differ.

## Global Constraints

- British English; every visible string and every `aria-label`/description goes through next-intl `marketing.*` in `src/messages/en-GB.json`. No hard-coded copy in components.
- Colours: existing tokens plus exactly two new ones in `src/app/globals.css`: `--sea-glass: #8fd3cb` (used only on navy surfaces) and `--navy-deep: #0e1b2c` (navy gradient). No gold. Device hardware colours (graphite, black glass, aluminium) live as named custom properties at the top of `landing.module.css`, nowhere else.
- Font: Inter (the app font). Do not load Manrope.
- No Apple logo; the words "iPhone", "MacBook", "Apple" and "Dynamic Island" must not appear in copy, alt text or class names.
- No customer quote or testimonial section.
- No figures or claims beyond the existing messages and the Oakmere demo sample numbers shown in the mockup (arrivals 23, covers 140, on shift 37, checks 86%).
- Page must render and be fully readable with JavaScript off; the module groups show stacked without JS.
- Motion: only `opacity`, `transform` and the counter custom property; hero entrance total under 3 s; everything off under `prefers-reduced-motion: reduce`, counters show final values; scroll reveals only inside `@supports (animation-timeline: view())`.
- Layout: content max width 1,600 px, side gutters `max(5vw, 16px)`; no horizontal scroll at 360, 390, 820, 1280, 1440, 1920 px.
- Light marketing palette with navy bands in both themes: the page sets its own explicit background (`#f4f6f8`) and text colours so a saved dark theme does not darken it.
- Keep: route `/`, page metadata, the `footerLinks` list and `CompanyDetails`, `marketing.disclaimer`, `marketing.footer`. Keep `public/marketing/*.png` (the sign-in layout still uses `app-mobile.png`); the landing page stops importing them.
- Links: demo `/demo?start=1`, request `/request-access`, sign in `/sign-in`, integrations `/integrations`; in-page anchors `#product`, `#modules`, `#getting-started`.
- Commands before every commit: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`; before pushing: `rm -rf .next && pnpm build`.

## Review Focus

1. **Saved dark theme** (`localStorage fbhub-theme=dark`): the landing page must still look exactly like the light design (no dark cards on a light band, no unreadable text). Pinned by the e2e dark-theme step in Task 6.
2. **JavaScript off:** all five module groups listed, every section readable, no blank device screens. Pinned by the e2e `javaScriptEnabled: false` step in Task 6 and the server-markup test in Task 4.
3. **Reduced motion:** counters read 23 / 140 / 37 / 86 immediately and nothing is left at opacity 0. Pinned by the e2e reduced-motion step in Task 6.
4. **Narrow phones (360 px) and very wide screens (1920 px):** no sideways scroll, laptop never narrower than 340 px on phones or than 572 px from 980 px up, hero phone not covering the facts cards. Pinned by the e2e width loop in Task 6 (scrollWidth and bounding-box checks).
5. **Keyboard on module tabs:** Arrow Left/Right wrap, Home/End jump, only the active tab is in the tab order, panel is labelled by its tab. Pinned by the Vitest key-handling test in Task 4 and the e2e keyboard step in Task 6.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/app/globals.css` (modify) | two new tokens and their Tailwind theme mappings (`--color-sea-glass`, `--color-navy-deep`) |
| `src/components/marketing/landing.module.css` (create) | device drawings, screen layouts, keyframes, reveals, reduced motion |
| `src/components/marketing/device-frame.tsx` (create) | `DeviceFrame` (phone / laptop / tablet) with status bar, notch, menu bar, glare |
| `src/components/marketing/hero-preview.tsx` (create) | laptop dashboard preview + floating briefing phone, one `role="img"` |
| `src/components/marketing/feature-screens.tsx` (create) | tablet "All properties" screen, team phones (temperatures, report an issue) |
| `src/components/marketing/module-groups.ts` (create) | the five job groups and their module keys (pure data) |
| `src/components/marketing/module-tabs.tsx` (create, client) | accessible tabs over the groups |
| `src/components/marketing/tab-keys.ts` (create) | `nextTabIndex()` pure helper |
| `src/components/marketing/sections.tsx` (create) | header, facts cards, start-small panel, steps, CTA, footer pieces |
| `src/app/page.tsx` (modify) | composes the sections; keeps metadata, footer links, `CompanyDetails` |
| `src/messages/en-GB.json` (modify) | new `marketing.*` keys |
| `e2e/landing.spec.ts` (create) | widths, no-JS, reduced motion, dark theme, keyboard, axe |
| `docs/DESIGN_SYSTEM.md`, `CHANGELOG.md` (modify) | record tokens and the landing redesign |

Tests live next to files: `*.test.ts(x)` in `src/components/marketing/`.

---

### Task 1: Tokens and `DeviceFrame`

**Files:**
- Modify: `src/app/globals.css` (add tokens in `:root` only; landing never uses the dark block)
- Create: `src/components/marketing/landing.module.css`, `src/components/marketing/device-frame.tsx`
- Test: `src/components/marketing/device-frame.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  type DeviceKind = "phone" | "laptop" | "tablet";
  export function DeviceFrame(props: {
    kind: DeviceKind;
    /** CSS length for the device width, set as --w; e.g. "194px". Laptop ignores it (fills its column). */
    width?: string;
    /** Phone/tablet status-bar time, e.g. "09:30". */
    time?: string;
    /** Laptop menu bar: app name and clock text, e.g. "Sun 6 Dec 14:20". */
    menuClock?: string;
    /** Laptop browser bar text, e.g. "Taventra Hub". */
    browserTitle?: string;
    className?: string;
    children: React.ReactNode; // the screen
  }): JSX.Element
  ```
  and the CSS Module class names `styles.screenFixed` (laptop screen scaled with `container-type: inline-size`, inner `font-size: calc(100cqw / 80)`, `aspect-ratio: 552 / 337`).
- All hardware chrome (frame, buttons, camera cut-out, glare, status icons, menu bar, base) is `aria-hidden`; only `children` are exposed.

- [ ] **Step 1: Write the failing test** (`renderToStaticMarkup` from `react-dom/server`)

```tsx
it("renders a phone with hidden chrome and the screen content", () => {
  const html = renderToStaticMarkup(<DeviceFrame kind="phone" width="194px" time="09:30"><p>Screen</p></DeviceFrame>);
  expect(html).toContain("--w:194px");
  expect(html).toContain("<p>Screen</p>");
  expect(html).toMatch(/aria-hidden="true"[^>]*>[\s\S]*09:30/);
});
it("renders the laptop menu bar clock and browser title", () => {
  const html = renderToStaticMarkup(<DeviceFrame kind="laptop" menuClock="Sun 6 Dec 14:20" browserTitle="Taventra Hub"><div /></DeviceFrame>);
  expect(html).toContain("Sun 6 Dec 14:20");
  expect(html).toContain("Taventra Hub");
});
it.each(["phone", "laptop", "tablet"] as const)("%s markup never names Apple products", (kind) => {
  const html = renderToStaticMarkup(<DeviceFrame kind={kind}><div /></DeviceFrame>);
  expect(html).not.toMatch(/iphone|macbook|apple|dynamic.?island/i);
});
```

- [ ] **Step 2:** `pnpm vitest run src/components/marketing/device-frame.test.tsx` → FAIL (module not found).
- [ ] **Step 3: Implement.** Port the mockup's `.ip` (phone), `.mb/.lid/.mbar/.notch/.base/.dash` (laptop) and tablet CSS into `landing.module.css` with neutral class names (`phone`, `island` → `camera`, `laptop`, `lid`, `menuBar`, `notch`, `base`, `tablet`, `glare`). Exact sizes from the spec: laptop lid 10 px bezel (8 px bottom), base 12 px high at `margin: 0 -4%`, notch 13% wide; phone width from `--w`, fonts in the phone scale with `calc(var(--w) * …)` as in the mockup. Add tokens to `globals.css` `:root` and the `@theme` mapping.
- [ ] **Step 4:** run the test → PASS.
- [ ] **Step 5:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, then commit `feat(landing): add device frames and landing tokens`.

### Task 2: Hero preview (laptop dashboard + briefing phone)

**Files:**
- Create: `src/components/marketing/hero-preview.tsx`; add styles to `landing.module.css`
- Modify: `src/messages/en-GB.json` (`marketing.preview.*`)
- Test: `src/components/marketing/hero-preview.test.tsx`

**Interfaces:**
- Consumes: `DeviceFrame` (Task 1).
- Produces: `export function HeroPreview(props: { t: PreviewText }): JSX.Element` where `PreviewText` is a plain object of already-translated strings (built in `page.tsx` with `getTranslations("marketing")`), so the component is synchronous and testable. Export the type.

New message keys under `marketing.preview` (copy verbatim from the mockup, dates corrected to Sunday): `menuClock` "Sun 6 Dec 14:20", `browserTitle` "Taventra Hub", rail labels `rail.home|shift|safety|people|property|reports`, `dateLine` "Sunday 06/12/2026, Oakmere House", `greeting` "Good afternoon, Priya.", KPI labels `arrivals` "Arrivals", `covers` "Covers tonight", `onShift` "On shift", `checks` "Checks done", `needsYou` "Needs you now", alerts `alertFridge` "Walk-in fridge 6.8°C" / `alertFridgeMeta` "Action open, duty manager", `alertLeave` "4 leave requests" / `alertLeaveMeta` "waiting", `alertSheet` "Wedding sheet" / `alertSheetMeta` "signed, v3", `chartTitle` "Checks on time, 7 days", chart day labels `days.mon…sat` + `days.today` "Today" (week ends on Sunday 06/12, so Mon–Sat then Today), phone `phoneTime` "09:30", `briefingTitle` "Briefing, Sunday", `briefingHeading` "Today at Oakmere", `briefingBody` (mockup text), `briefingRows.lunch|dinner|bar`, `confirmed` "Read and confirmed", tabs `tabs.home|checks|briefing|me`, and `description`: one sentence describing the whole preview for screen readers (dashboard with 23 arrivals, 140 covers tonight, 37 on shift, 86% of checks done, three items needing attention, a chart of checks on time, and a phone showing today's briefing confirmed).

- [ ] **Step 1: Write the failing test**

```tsx
it("is one image to assistive technology with the full description", () => {
  const html = renderToStaticMarkup(<HeroPreview t={sampleText} />);
  expect(html).toMatch(/role="img"[^>]*aria-label="[^"]*23 arrivals[^"]*"/);
  expect((html.match(/role="img"/g) ?? []).length).toBe(1);
});
it("writes the final counter values into the markup for no-JS and reduced motion", () => {
  const html = renderToStaticMarkup(<HeroPreview t={sampleText} />);
  for (const n of ["23", "140", "37", "86"]) expect(html).toContain(`--to:${n}`);
});
```
(`sampleText` is built in the test from `src/messages/en-GB.json` → `marketing.preview`, so missing keys fail the test.)

- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement.** Counters: `@property --n { syntax: "<integer>"; inherits: false; initial-value: 0 }`, `counter-reset: n var(--n)`, `::after { content: counter(n) }`, animated from 0 to `var(--to)`; the reduced-motion rule sets `--n: var(--to)` with no animation. Everything inside the laptop screen is sized in `em` against `.screenFixed`. Alerts slide in (`transform`), the fridge alert pulses, bars grow (`scaleY`), the phone floats in; all keyframes from the mockup, total under 3 s. Children of the `role="img"` wrapper are `aria-hidden`.
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5:** checks, commit `feat(landing): add hero dashboard preview`.

### Task 3: Feature screens (tablet and team phones)

**Files:**
- Create: `src/components/marketing/feature-screens.tsx`; styles in `landing.module.css`
- Modify: `src/messages/en-GB.json` (`marketing.tablet.*`, `marketing.phones.*`)
- Test: `src/components/marketing/feature-screens.test.tsx`

**Interfaces:**
- Consumes: `DeviceFrame`.
- Produces: `export function PropertiesTablet(props: { t: TabletText }): JSX.Element`, `export function TeamPhones(props: { t: PhonesText }): JSX.Element` (types exported; plain translated strings).

Copy verbatim from the mockup: tablet (time "14:20", "All properties", Oakmere House "Needs attention" 85% occupancy, 37 on shift, checklists "2 of 7"; Brasserie "On track" 140 covers, 8 on shift, labour "£610 of £720"; approvals waiting 13, repairs open 6, events this week 3); temperatures phone (07:04, "Kitchen, Brasserie", the six readings, hot cupboard 63°C rule and 66°C "Within limits", "Record a reading"); report phone (12:16, "Oakmere Brasserie", the five categories, "Add a photo", the sample text, "Send to duty manager"). Each device is `role="img"` with a one-sentence description reusing the existing `marketing.shots.overview`, `shots.temperatures`, `shots.report` where they still match, or new `tablet.description` / `phones.temperaturesDescription` / `phones.reportDescription` where they do not. Labels use the badge tones with text (never colour alone).

- [ ] **Step 1: Write the failing test** — three `role="img"` in total across both components, each with a non-empty `aria-label`; tablet markup contains "£610 of £720"; team phones markup contains "66°C" and "Send to duty manager"; none matches `/iphone|ipad|apple/i`.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement (team phones 230 px, tilted −4° and +4°; 150 px below 640 px). **Step 4:** PASS. **Step 5:** checks, commit `feat(landing): add tablet and team phone screens`.

### Task 4: Module tabs by job

**Files:**
- Create: `src/components/marketing/module-groups.ts`, `src/components/marketing/tab-keys.ts`, `src/components/marketing/module-tabs.tsx` (`"use client"`)
- Modify: `src/messages/en-GB.json` (`marketing.modules.kicker` "Twenty modules, five jobs", `marketing.modules.groups.shift|safety|people|property|knowhow` = "Run the shift" / "Food safety" / "People and pay" / "Property" / "Know-how and reports")
- Test: `src/components/marketing/module-groups.test.ts`, `src/components/marketing/tab-keys.test.ts`, `src/components/marketing/module-tabs.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  export type ModuleKey = "checklists" | "temperatures" | "tasks" | "handovers" | "procedures" | "team" | "issues" | "briefings" | "alerts" | "rota" | "time" | "pay" | "allergens" | "foodSafety" | "maintenance" | "audits" | "stock" | "events" | "assistant" | "reports";
  export const MODULE_GROUPS: readonly { id: "shift" | "safety" | "people" | "property" | "knowhow"; modules: readonly ModuleKey[] }[];
  export function nextTabIndex(current: number, key: string, count: number): number | null; // null = key not handled
  export function ModuleTabs(props: { groups: { id: string; label: string; items: { title: string; body: string }[] }[] }): JSX.Element;
  ```
- Group contents (spec): shift = checklists, tasks, briefings, handovers, issues, alerts; safety = temperatures, foodSafety, allergens, audits; people = rota, time, pay, team; property = maintenance, stock, events; knowhow = procedures, assistant, reports. Rows are numbered 01–20 in that order; titles and bodies come from the existing `marketing.modules.items.*` (the shortened bodies in the mockup are not used).

- [ ] **Step 1: Write the failing tests**

```ts
it("puts every module in exactly one group, 20 in total", () => {
  const all = MODULE_GROUPS.flatMap((g) => g.modules);
  expect(all).toHaveLength(20);
  expect(new Set(all).size).toBe(20);
  expect(new Set(all)).toEqual(new Set(Object.keys(messages.marketing.modules.items)));
});
it.each([
  [0, "ArrowRight", 5, 1], [4, "ArrowRight", 5, 0], [0, "ArrowLeft", 5, 4],
  [3, "Home", 5, 0], [1, "End", 5, 4], [2, "Enter", 5, null],
])("nextTabIndex(%i, %s, %i) = %s", (c, k, n, want) => expect(nextTabIndex(c, k, n)).toBe(want));
it("server markup shows every group (no JS) with correct tab roles", () => {
  const html = renderToStaticMarkup(<ModuleTabs groups={sampleGroups} />);
  expect((html.match(/role="tabpanel"/g) ?? []).length).toBe(5);
  expect(html).not.toMatch(/role="tabpanel"[^>]*hidden/);
  expect((html.match(/role="tab"/g) ?? []).length).toBe(5);
  expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*tabindex="0"/);
});
```

- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement.** Before hydration (and with JS off) the tablist is hidden with a `data-ready` attribute switch and all panels show stacked with their group heading; after mount (`useEffect` sets ready) the tablist shows and inactive panels get `hidden`. Tabs: `role="tablist"` with `aria-label` from `marketing.modules.kicker`, each tab `id`/`aria-controls`, panels `aria-labelledby`; roving `tabIndex`; keys via `nextTabIndex`, moving focus and selection together. Rows fade in one after another on tab change (CSS, `opacity`/`transform`, reduced-motion off).
- [ ] **Step 4:** run → PASS. **Step 5:** checks, commit `feat(landing): add module tabs by job`.

### Task 5: Assemble the page

**Files:**
- Create: `src/components/marketing/sections.tsx`
- Modify: `src/app/page.tsx`, `src/messages/en-GB.json`
- Test: `src/components/marketing/sections.test.tsx`

**Interfaces:**
- Consumes: everything above.
- Produces (synchronous, translated strings passed in): `SiteHeader`, `FactsCards`, `StartSmallPanel`, `GettingStarted`, `ClosingCta`. `page.tsx` keeps `footerLinks`, metadata, `CompanyDetails`, disclaimer and footer text.

New message keys: `marketing.nav.product|modules|integrations|gettingStarted` ("Product", "Modules", "Integrations", "Getting started"); `marketing.hero.demoLive` "Try the live demo"; `marketing.hero.noteDemo` "No sign-up for the demo. Access is by invitation while we onboard each business personally."; `marketing.facts.devicesTitle|offlineTitle|privateTitle` (the three short titles in the mockup) and `facts.devicesBody|offlineBody|privateBody` (the three spec lines); `marketing.startSmall.title` "Start small. Switch on more when you are ready.", `startSmall.body` (mockup text), `startSmall.switches.*` (Checklists, Rota and leave, Food safety, Allergens, Stock); `marketing.integrations.buttonSee` "See integrations". Existing keys stay; remove only keys no longer used anywhere (`grep` before removing; `shots.desktop` and `shots.phone` may still be used by the sign-in layout).

Order and look follow the spec's section list 1–11 and the mockup: hero band (`bg-ink` with a gradient to `--navy-deep` and a sea-glass glow), hero grid as a flex row with 48 px gap, text column `flex: 1 1 400px`, device column `flex: 0 1 max(572px, 46%)`, hero phone 194 px (220 px from 1,600 px, 200 px below 980 px, 122 px below 640 px); facts cards overlap the hero by 58 px; section headings 30–42 px with `text-wrap: balance`; lead 17 px, max 52ch; tick lists; steps with 44 px teal-outlined circles; header links hidden below 640 px; ids `product` (managers section), `modules`, `getting-started`. The hero H1 stays `marketing.hero.title`. Below the hero, headings, lead text, list items, the tablet, the team phones and the steps get the scroll reveal class (fade and rise once, inside `@supports (animation-timeline: view())`); buttons and cards lift 1–3 px on hover.

- [ ] **Step 1: Write the failing test** — `FactsCards` renders three `<li>` with titles and bodies; `SiteHeader` has links to `#product`, `#modules`, `/integrations`, `#getting-started`, `/sign-in`, `/demo?start=1`; `StartSmallPanel` switches are inside an `aria-hidden="true"` element; no component output contains "Customer quote" or a `<blockquote>`.
- [ ] **Step 2:** FAIL. **Step 3:** implement and wire `page.tsx`. **Step 4:** PASS.
- [ ] **Step 5:** `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt pnpm build && pnpm start` (check port 3000 is free first) and compare `/` against `docs/design/mockups/landing-premium.html` at 1440 px and 390 px with Playwright screenshots (viewport shots after a 3.5 s wait). Note any visible difference and fix it.
- [ ] **Step 6:** checks, commit `feat(landing): rebuild the landing page in the premium design`.

### Task 6: End-to-end checks, accessibility and docs

**Files:**
- Create: `e2e/landing.spec.ts`
- Modify: `e2e/access.spec.ts` only if its landing assertions break (keep its intent: demo and request links visible, no self-sign-up link)
- Modify: `docs/DESIGN_SYSTEM.md` (tokens table: sea-glass and navy-deep; a "Marketing devices" line), `CHANGELOG.md`

- [ ] **Step 1: Write the spec** (needs no test accounts):
  - for widths `[360, 390, 820, 1280, 1440, 1920]`: `document.documentElement.scrollWidth <= innerWidth`; laptop lid box width ≥ 572 at ≥ 980 px; hero phone box does not intersect the first facts card.
  - reduced motion (`page.emulateMedia({ reducedMotion: "reduce" })`): counters' computed `--n` equal 23, 140, 37, 86; no element with class from the reveal set has computed opacity < 1.
  - `browser.newContext({ javaScriptEnabled: false })`: five group headings visible, "Try the live demo" link visible.
  - dark theme: `localStorage.setItem("fbhub-theme","dark")` then reload; `body` background is `rgb(244, 246, 248)` and the first facts card background is white.
  - keyboard: focus the first module tab, ArrowRight selects "Food safety" and shows "Allergens"; End selects "Know-how and reports".
  - axe: inject `node_modules/axe-core/axe.min.js`, run with tags `wcag2a, wcag2aa, wcag21aa, wcag22aa`; expect 0 violations at 1440 and 390, light and with the dark theme stored.
- [ ] **Step 2:** `pnpm e2e e2e/landing.spec.ts -- --trace off` against the local server → PASS (fix the page, not the test, on failure). Also run `e2e/access.spec.ts` first step only if accounts are available; otherwise state it was not run.
- [ ] **Step 3:** docs: DESIGN_SYSTEM tokens, CHANGELOG entry (06/12/2026, landing page redesign), mark spec Part 1 as built in its status line.
- [ ] **Step 4:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` and `rm -rf .next && pnpm build`; quote the results. Code review of the branch diff (`code-review` skill) and handle findings.
- [ ] **Step 5:** commit `test(landing): add landing e2e and accessibility checks; docs`, push to `claude/fb-hub-product-spec-21oa66`, check the Vercel build with the Vercel MCP (read-only), and present screenshots at 1440 and 390 to the owner.
