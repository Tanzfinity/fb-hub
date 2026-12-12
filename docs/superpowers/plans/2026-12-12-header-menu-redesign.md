# Header-menu redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (the owner said no
> agents: one implementer, self-review at the end). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the sidebar with the approved header:
- pinned pages;
- the Regulatory button;
- 8 colour-coded area dropdowns and All pages.

Restyle the main dashboard, the 8 area dashboards and the rota (with Met Office weather and guests per
meal), in light, dark and phone versions.

**Architecture:**
- The header is built from the existing pure nav model (`src/components/app-shell/nav-model.ts`). A
  new `headerAreas()` maps today's menu domains into the 8 approved areas, so permissions and module
  checks stay exactly as they are.
- Dropdown "Needs you" content loads only when a dropdown opens, through one server action, so no
  page gets an extra sequential database call.
- Weather is fetched by a scheduled Edge Function into a cache table. Pages only read that table.

**Tech Stack:** Next.js 16 App Router, React, TypeScript strict, Tailwind 4 tokens, next-intl (en-GB),
Supabase (Postgres 17, RLS, Edge Functions, pg_cron, Vault), Vitest, Playwright, axe.

**Spec:** `docs/superpowers/specs/2026-12-12-header-menu-redesign-design.md` (boards: canvas
8hzKd9empeVmLyvWn9vv8T v26, `FINAL-*`).

## Global Constraints

- **Branches and checks**
  - Work on `claude/mint-redesign`.
  - Push every stage to both `claude/mint-redesign` and `claude/fb-hub-product-spec-21oa66`,
    fast-forward only, never force.
  - Before each commit: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`.
  - UI stages also need `rm -rf .next && pnpm build`.
  - Run the leak check (prints 0) before every commit and push.
- **Language and formats:** British English. Dates DD/MM/YYYY, 24-hour time. All strings in
  `src/messages/en-GB.json`.
- **Logo:** "DO NOT CHANGE THE EXISTING TAVENTRA LOGO."
- **Product names:** "Manager Assistant" and "Maintenance" stay as they are.
- **Routes and permissions**
  - Every route keeps its address.
  - Every link stays permission- and module-gated through the nav model. Hiding a link is never a
    security control.
- **Honest data:** missing data shows "No data", "Not connected" or "Not calculated yet", never a
  zero or a made-up figure.
- **Owner approval at the time** for:
  - every live migration;
  - the Edge Function deploy;
  - the cron job;
  - the Met Office secret, which the owner saves themselves.

  Never ask for, or print, the API key.
- **Live database:** go easy on the Nano instance. Run SQL suites on the local harness. On live, run
  only `catalogue_test.sql`, `table_grants_test.sql` and the touched suite. Do one heavy operation
  at a time and check one browser page at a time.
- **Accessibility:** WCAG 2.2 AA, with 0 axe violations and no sideways scroll at 360 px and
  1440 px, in light and dark. Tap targets are at least 44 px on phones. White text only on dark shades.
- **Colours**
  - Primary blue `#1F6BB8`.
  - Area colours exactly as the spec table.
  - The Regulatory pill uses `linear-gradient(180deg,#2C4C7A,#14263D)`.
  - Red for alerts is `#B42318`.
  - Grey secondary text is `#4A5F75`.
- **Met Office conditions**
  - Show "Data supplied by the Met Office" next to every weather display.
  - No export or download of forecast data.
  - No Met Office logo or endorsement wording.
  - The key exists only as a Supabase secret.

## Review Focus

1. **Area mapping.** Someone with only one module, or a frontline person, sees no empty area buttons,
   and still sees every page the old sidebar showed them. No page may disappear for anyone.
2. **Keyboard and screen reader.** The dropdowns:
   - open with Enter or Space;
   - close with Esc and return focus to the button;
   - close on an outside click;
   - stay within the window at 1280 px.
3. **Speed.** Opening a dropdown must not block page load. A failed "Needs you" load shows a quiet
   retry message, not an error page.
4. **Weather edge cases.** These must each show "No data" and never break the rota:
   - a site with no postcode or map position;
   - the Met Office being down;
   - the key missing;
   - the daily limit reached;
   - a week beyond the forecast range (Global Spot daily covers about 7 days).
5. **Dark mode.** Contrast for area colours and department tints, and the Regulatory pill.

---

## Stage 1 — Header shell (desktop)

### Task 1: The 8-area header grouping in the nav model

**Files:**
- Create: `src/components/app-shell/header-areas.ts`
- Create: `src/components/app-shell/header-areas.test.ts`
- Modify: `src/components/app-shell/test-nav-model.ts` (fixtures only)

**Interfaces:**
- Consumes `NavModel`, `NavEntry` and `NavItem` from `nav-model.ts`.
- Produces:
  - `type HeaderAreaKey = "briefing"|"operations"|"fnb"|"people"|"safety"|"rooms"|"finance"|"reports"`
  - `type HeaderArea = { key: HeaderAreaKey; label: string; icon: string; pages: NavItem[]; home: NavItem }`
  - `headerAreas(model: NavModel, labels: Record<HeaderAreaKey,string>): HeaderArea[]`
  - `HEADER_AREA_COLOURS: Record<HeaderAreaKey,{ disc: string; dark: string; tint: string }>`
- Mapping, from the approved boards:

  | Header area | Comes from |
  |---|---|
  | briefing | the briefing domain |
  | operations | the operations domain, plus the singles Tasks and Approvals |
  | fnb | fnb |
  | people | people |
  | safety | safety, plus maintenance (its label stays "Maintenance") and Regulatory updates |
  | rooms | rooms |
  | finance | finance |
  | reports | the single Reports, plus intelligence |

- Soon domains (guests, spa, marketing) are not header areas.
- An area with no pages is left out.

- [ ] **Step 1: Write failing tests** in `header-areas.test.ts`:
  - `"every page in flattenNav(model) appears in exactly one header area or in pinned/footer"`
    (owner fixture and frontline fixture);
  - `"an area with no visible pages is omitted"`;
  - `"Maintenance sits in safety and keeps its label"`;
  - `"reports holds Reports and Intelligence"`;
  - `"area order is briefing, operations, fnb, people, safety, rooms, finance, reports"`.
- [ ] **Step 2: Run the test file to check it fails.**
  - Run: `pnpm vitest run src/components/app-shell/header-areas.test.ts`
  - Expected: FAIL, because the module was not found.
- [ ] **Step 3: Implement `headerAreas`.** Use a pure function, with no new permission checks: it
  reads only what the model already filtered.
- [ ] **Step 4: Run the test file to check it passes.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(shell): group the menu into the 8 header areas`

### Task 2: Header bar, area buttons and dropdowns

**Files:**
- Create: `src/components/app-shell/top-header.tsx` (server): logo, pins, search, Regulatory,
  Manager Assistant, notifications and account menu.
- Create: `src/components/app-shell/area-bar.tsx` (client): the 8 buttons and All pages.
- Create: `src/components/app-shell/area-dropdown.tsx` (client): the two-pane menu.
- Create: `src/components/app-shell/regulatory-button.tsx`. It replaces the `regulatory-link.tsx`
  styling and keeps its count logic.
- Create tests: `area-bar.test.tsx`, `area-dropdown.test.tsx`, `regulatory-button.test.tsx`.
- Modify: `src/components/app-shell/app-shell.tsx`. Remove `<Sidebar>` and `<NavRail>`; render
  `<TopHeader>` and `<AreaBar>` above `<MainColumn>`.
- Modify: `src/app/globals.css`. Add tokens for primary `#1F6BB8`, the area disc/dark/tint per area,
  and the Regulatory gradient, all with dark-mode values.
- Modify: `src/messages/en-GB.json`. Add the area short labels, "All pages", "Needs you",
  "Open {area} dashboard", "Regulatory" and the dropdown empty states.

**Interfaces:**
- `AreaBar` props: `{ areas: HeaderArea[]; activeKey: HeaderAreaKey|null; counts: Partial<Record<HeaderAreaKey, number>>; labels }`
- `AreaDropdown` props: `{ area: HeaderArea; needsYou: NeedsYouItem[] | "loading" | "error"; onClose(): void }`
- `type NeedsYouItem = { title: string; detail: string; href: string; urgent: boolean }`

- [ ] **Step 1: Write failing tests.**
  - "renders one button per area with its count".
  - "the active area has `aria-current` and its tint".
  - "Enter opens the dropdown, Esc closes it and focus returns to the button".
  - "an outside click closes it".
  - "only one dropdown is open at a time".
  - "the dropdown lists the area's pages with icon, name and line".
  - "urgent Needs you items use the alert colour class".
  - "the Regulatory button shows the count and a label for screen readers".
  - "no Regulatory button when `showsRegulatory` is false".
- [ ] **Step 2: Run the tests to check they fail.**
- [ ] **Step 3: Implement the components.**
  - Use a disclosure pattern: a button with `aria-expanded` and `aria-controls`, and a panel with
    `role="dialog"` and an `aria-label`. Do not use `role="menu"`, because of the axe
    `aria-required-children` finding on the boards.
- [ ] **Step 4: Run the tests to check they pass.** Then run the existing shell tests and fix the
  ones that asserted the sidebar.
- [ ] **Step 5: Commit.** `feat(shell): header with area buttons, dropdowns and Regulatory button`

### Task 3: "Needs you" loader (one server action, on open)

**Files:**
- Create: `src/components/app-shell/needs-you-actions.ts` (`"use server"`).
- Create: `src/components/app-shell/needs-you.ts` (pure mapping).
- Create: `src/components/app-shell/needs-you.test.ts`.

**Interfaces:**
- `loadNeedsYou(orgSlug: string, area: HeaderAreaKey): Promise<{ ok: true; items: NeedsYouItem[] } | { ok: false }>`
- The action runs `getWorkspace(orgSlug)`, reads the existing `action_centre()` items (RLS as the
  user), maps them to areas, and returns at most 4 items, urgent first.
- `itemsForArea(rows, area): NeedsYouItem[]` is the pure mapping. It uses each item's source module
  (maintenance → safety, leave → people, and so on).

- [ ] **Step 1: Write failing tests** for `itemsForArea`:
  - "maps each source to its area";
  - "urgent/overdue first, at most 4";
  - "an area with nothing returns []".
- [ ] **Step 2: Run them to check they fail.**
- [ ] **Step 3: Implement both.** Call the action from `AreaDropdown` on first open, cache it per
  area for the page view, and show a retry line on `{ok:false}`.
- [ ] **Step 4: Run the tests to check they pass.**
- [ ] **Step 5: Commit.** `feat(shell): load Needs you items when an area opens`

### Task 4: All pages panel and account menu links

**Files:**
- Create: `src/components/app-shell/all-pages-panel.tsx`.
- Create: `src/components/app-shell/all-pages-panel.test.tsx`.
- Modify: `src/components/app-shell/account-menu.tsx` and `account-menu.test.tsx`.

- [ ] **Step 1: Write failing tests.**
  - "All pages lists every area's pages in the dropdown design".
  - "Soon areas are shown, not as links, to managers only (as today)".
  - "the footer has Properties & departments, Settings & permissions and Help when permitted".
  - "the account menu has the same three links".
  - "frontline staff without settings permission see only Help".
- [ ] **Step 2: Run them to check they fail.**
- [ ] **Step 3: Implement.** Use the same gating as the old sidebar footer, read from `model.footer`.
- [ ] **Step 4: Run them to check they pass.**
- [ ] **Step 5: Commit.** `feat(shell): All pages panel and account-menu links`

### Task 5: Stage 1 checks

- [ ] Run `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` and `rm -rf .next && pnpm build`.
- [ ] Browser check on the local build, one page at a time: Overview, Rota, one area page and Settings.
  - Widths 1440 and 1280 px.
  - Light and dark.
  - Run axe with `gen/axe_boards.cjs`-style checks against the live pages; expect 0 violations and
    `scrollWidth` equal to the viewport.
- [ ] Update `e2e/` specs that clicked the sidebar to use the header. Do not run them on live yet.
- [ ] Remove `sidebar.tsx`, `nav-rail.tsx` and their tests once nothing imports them.
- [ ] Commit, push to both branches, and stop for the owner's look at the Vercel preview.

## Stage 2 — Phone

### Task 6: Phone header and More sheet

**Files:**
- Modify: `src/components/app-shell/phone-header.tsx`. Add the navy scales button (with count),
  linking to `/regulatory`.
- Modify: `src/components/app-shell/more-menu.tsx` and `more-sections.ts`. List the 8 areas in the
  area colours, plus Properties & departments, Settings & permissions and Help.
- Tests: `phone-bar.test.tsx`, `more-menu.test.tsx` and `more-sections.test.ts`, updated first.

- [ ] Write the failing tests:
  - "phone top bar has a Regulatory button of at least 44 px with a count label";
  - "More lists the header areas in order with their pages";
  - "More footer has the three links when permitted".

  Run them to check they fail. Then implement, run them to check they pass, and commit.
- [ ] Browser check at 360 px, light and dark, with axe. Push to both branches.

## Stage 3 — Main dashboard (calm one-blue)

### Task 7: Restyle the Overview to the FINAL-dashboard board

**Files:**
- Modify in `src/app/app/[orgSlug]/_dashboard/`:
  - `header.tsx`;
  - `assistant-card.tsx` (Manager Assistant briefing panel);
  - `area-tiles.ts` and `area-tiles-nav.tsx` ("Your areas" cards with the area disc and two real
    figures);
  - `grid.tsx` (spacing).
- Tests: `area-tiles.test.ts` and `cards.test.tsx`, extended first.

- [ ] Write the failing tests:
  - "Your areas shows one card per header area the person can see";
  - "a figure that is missing shows No data";
  - "area colour appears only on the disc".

  Run them to check they fail, then implement.
  - Reuse `_areas/figures.ts` for the figures. Do not add new queries.
  - Keep the customisable layout (drag, hide, wide) unchanged.

  Run the tests to check they pass, then commit.

## Stage 4 — Area dashboards

### Task 8: One template, 8 colours

**Files:**
- Modify: `src/app/app/[orgSlug]/areas/_areas/area-dashboard.tsx` and `figures-card.tsx`.
- Modify: `nav-model.ts` `AREA_SLUGS`. Add `briefing` → `/areas/briefing`, and route `reports` to the
  existing intelligence dashboard at `/areas/intelligence`. The address stays; only the title
  becomes "Reports & Insights".
- Tests: `plan.test.ts` and `figures.test.ts`, extended first.

- [ ] Write the failing tests:
  - "each area renders with its own colour class";
  - "Safety's dashboard includes Maintenance figures";
  - "Briefing area dashboard lists today's briefings and Today".

  Run them to check they fail, implement, run them to check they pass, and commit.
- [ ] Browser check of all 8 at 1440 px light, and 2 of them dark and at 360 px, with axe.

## Stage 5 — Rota: department colours, guests and events

### Task 9: Soft department colours and pill tabs

**Files:** rota grid components under `src/modules/rota/` (cell and row classes) and `globals.css`
(the `dept-*` soft tint variables, light and dark).

- [ ] Write the failing test: "a shift cell uses the department's soft tint class and the darker
  shade for its name".
- [ ] Implement using the department's own chosen colour. Department colours stay the business's
  choice, and no defaults change.
- [ ] Check contrast in axe, light and dark. Commit.

### Task 10: Guests per meal (needs a migration; owner decision D2)

**Files:**
- Create: `supabase/migrations/<ts>_rota_forecast_meals.sql`. Add nullable `breakfast_covers`,
  `lunch_covers` and `dinner_covers` (0–100000) to `public.rota_forecasts`. Existing RLS and grants
  apply unchanged.
- Create: `supabase/tests/rota_forecast_meals_test.sql`:
  - cross-tenant isolation;
  - anon has nothing;
  - a staff role cannot write;
  - a department manager writes only their own sites.
- Modify: `src/modules/rota/calendar.ts` and `calendar-actions.ts` (Zod: integers 0–100000 or empty).
- Modify: the week-plan form (three inputs instead of one, with the old total kept as a fallback for
  existing rows).
- Modify: the rota day header.

Breakfast rule:
- Breakfast shows in-house guests from the hotel system (`pms_daily_figures.inhouse_guests` for the
  night before) when PMS is on.
- Otherwise it shows the manager's entry.
- Otherwise it shows "No data".

- [ ] Write the SQL suite first and run it on the local harness to check it fails.
- [ ] Write the migration and run the suite to check it passes. Then run `catalogue_test.sql` and
  `table_grants_test.sql` locally.
- [ ] Write Vitest tests:
  - `mealGuests(day, pmsRow, forecast)`: PMS breakfast wins, then the manual entry, then
    `null` → "No data";
  - "lunch and dinner are never taken from PMS".
- [ ] Implement, then commit.
- [ ] Ask the owner before applying the migration to live.

### Task 11: Events on the day header

- [ ] Write a failing test: "the day header lists that day's confirmed events (name, time, guests)".
- [ ] Implement using the existing events query. Load it in the rota page's parallel `Promise.all`,
  so it adds no sequential call. Commit.

## Stage 6 — Met Office weather

### Task 12: Site map position (owner decision D1)

**Files:**
- Create: migration `<ts>_location_coordinates.sql`. Add nullable `latitude` (-90 to 90) and
  `longitude` (-180 to 180) to `public.locations`.
- Modify: the settings site form ("Find from postcode" plus manual fields).
- Modify: the `locations` suite (or a new `location_coordinates_test.sql`).

Postcode lookup:
- Server-side only, through **postcodes.io** (free, no key, Open Government Licence data) [S],
  pending owner approval of the new vendor.
- It runs only when a manager clicks "Find from postcode".
- Only the postcode is sent.

- [ ] Write the SQL suite first (range checks, existing location RLS), run it to check it fails,
  write the migration, and run it to check it passes.
- [ ] Write Vitest tests for `parsePostcodesIo(json)` and for the action's Zod schema (UK postcode,
  coordinate ranges).
- [ ] Implement, then commit. Ask the owner before the live migration.

### Task 13: Forecast cache and the `weather-sync` Edge Function

**Files:**
- Create: migration `<ts>_weather_forecasts.sql`:
  - table `public.weather_forecasts (organisation_id, location_id, day, symbol_code, max_c, min_c, fetched_at)`,
    primary key `(location_id, day)`;
  - RLS: read for members of the organisation (site-scoped as rota is); no direct writes;
  - writes go only through a `weather_store(...)` function that only the service role can run,
    called by the function the same way `pms-sync` calls `pms_write_figures`;
  - a cron job every 3 hours, staggered.
- Create: `supabase/tests/weather_forecasts_test.sql`:
  - isolation;
  - anon nothing;
  - no direct insert, update or delete;
  - the store function rejects unknown locations.
- Create: `supabase/functions/weather-sync/index.ts`:
  - reads the locations that have coordinates;
  - calls the Global Spot daily endpoint with the header `apikey: Deno.env.get("MET_OFFICE_API_KEY")`
    (endpoint and response fields to be confirmed from the DataHub docs at build time) [S];
  - stores 7 days per location;
  - stops for the day on a 429 response;
  - never logs the key.
- Create: `src/core/weather.ts`, `src/core/weather.test.ts` and `src/components/weather/day-weather.tsx`.

Rules:
- `weatherSymbol(code)` maps the Met Office significant-weather codes 0–30 to our icons.
- `dayWeather(rows, day)` returns `{ symbol, max, min } | null`.
- The component shows the symbol, max and min in the form "9° 4°", plus the credit
  "Data supplied by the Met Office".

- [ ] Write the SQL suite first. Run it to check it fails, write the migration, and run it to check
  it passes on the local harness.
- [ ] Write Vitest tests:
  - every code 0–30 maps to an icon, and an unknown code → `null`;
  - a missing day → `null` → "No data";
  - rounding to whole degrees;
  - the credit line is rendered whenever weather is shown.
- [ ] Write a Deno unit test for the response parser using a saved sample payload.
- [ ] Implement, then commit.
- [ ] **Owner steps, each approved at the time:**
  1. Apply the migrations to live.
  2. The owner saves `MET_OFFICE_API_KEY` as a Supabase secret themselves (I give the steps).
  3. Deploy `weather-sync`.
  4. Switch on the cron job.
  5. Do one manual run for the demo site and check the rota.

### Task 14: Weather on the rota (desktop and phone)

- [ ] Write a failing test: "rota day header shows weather plus temps plus credit, or No data".
- [ ] Implement. Read `weather_forecasts` in the rota page's parallel load. Use the phone day strip
  as on the board. Commit.

## Stage 7 — Dark mode, docs and review

### Task 15: Dark versions, final checks and docs

- [ ] Add dark tokens for:
  - the header;
  - the area tints;
  - the Regulatory pill;
  - the department soft tints.
- [ ] Browser-check every FINAL board's page in dark (TN11 version) at 1440 px and 360 px with axe:
  0 violations and no sideways scroll.
- [ ] Docs:
  - `docs/ARCHITECTURE.md` decisions table: header navigation, the Met Office vendor and the
    postcode lookup;
  - `docs/DESIGN_SYSTEM.md`: area colours, primary blue and the Regulatory pill;
  - `docs/DATABASE_SCHEMA.md` migration log;
  - `docs/COMPLIANCE_CHECKLIST.md`: the Met Office terms items (credit, no redistribution, no
    logo/endorsement, secret key, usage limits) with [V] evidence, and the postcodes.io item;
  - `docs/BUDGET.md`: £0;
  - `CHANGELOG.md`;
  - help guides whose screenshots show the old sidebar;
  - `docs/ROADMAP.md` and the shared checklist artifact.
- [ ] Self-review the whole branch (`superpowers:requesting-code-review` checklist, done by me) and
  fix Critical/Important findings test-first.
- [ ] Final full checks, push to both branches, and report with screenshots against the boards.

## Owner decisions needed before the stages that use them

- **D1 (Stage 6): postcode to map position.**
  - I recommend **postcodes.io**: free, no key, UK Open Government Licence data. It is called only
    when a manager clicks "Find from postcode".
  - The alternative is managers typing latitude and longitude by hand.
- **D2 (Stage 5): guests per meal.**
  - I recommend three numbers per day (breakfast, lunch, dinner) on the week plan, replacing the
    single covers figure. Old figures are kept.
  - Breakfast comes from the hotel system when it is connected.
  - The alternative is to show only the existing daily covers figure and drop the per-meal split.

## Order and stops

Stages 1 → 7. I stop after Stage 1 for the owner to see the header on the Vercel preview, and then
after each stage that needs a live migration or deploy (Stages 5 and 6).
