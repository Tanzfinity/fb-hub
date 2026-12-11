# Regulatory Intelligence R1 and R2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> Owner rule (standing): no agents; the session implements every task itself (superpowers:executing-plans).

**Goal:** Build the Regulatory Intelligence foundation (R1: module, library and business tables, header button,
dashboard with Feed / Library / Your licences, area workspaces, reader, assessments, licences register, Console
verification) and official-source monitoring with the researched Library (R2).

**Architecture:** Shared platform tables (no `organisation_id`, public information) hold sources, items, versions,
sections, analyses and verifications, written only by platform-admin functions and by the `reg-monitor` Edge
Function through service-role RPCs. Business tables (with `organisation_id`) hold assessments, obligations, control
links, preferences and licences. Monitoring is `pg_cron` → queue row → `pg_net` → Edge Function, the `pms-sync`
pattern, behind a database kill switch.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Tailwind 4 + existing components, next-intl (en-GB),
Supabase Postgres 17 (RLS, pg_cron, pg_net, Storage), Supabase Edge Functions (Deno), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-11-regulatory-intelligence-design.md` (approved by the owner 11/12/2026).

## Global Constraints

- CLAUDE.md rules apply in full: RLS + explicit policies + explicit grants on every table; nothing to `anon`;
  definer functions `set search_path = ''` and fully qualified names; permission keys via `has_permission()` and
  set-based `private.rls_*` helpers in policies (never a helper called with the row's own columns); module checks via
  `module_enabled()` / `requireModule()`; immutable records by trigger; all UI strings in `src/messages/en-GB.json`.
- British English; dates DD/MM/YYYY; 24-hour time; Europe/London display; `timestamptz` stored.
- Module key `regulatory_intelligence`. Permission keys `regulatory.view`, `regulatory.assess`,
  `regulatory.licences` (in a migration **and** `src/core/permissions.ts` **and** a `permissionGroups` label).
- Default holders: `regulatory.view` → owner, admin, general_manager, manager, department_manager;
  `regulatory.assess` and `regulatory.licences` → owner, admin, general_manager.
- 11 category keys, in this order: `food_safety`, `health_safety`, `fire_safety`, `employment`, `licensing`,
  `environment`, `data_protection`, `accessibility`, `consumer`, `industry_guidance`, `other`.
- Nations: `england`, `wales`, `scotland`, `northern_ireland`.
- Platform item status: `detected`, `retrieved`, `analysed`, `awaiting_verification`, `verified`, `superseded`,
  `withdrawn`. Business status: `impact_assessment_required` (computed only), `action_required`, `implemented`,
  `not_applicable`. Document types: `legislation`, `guidance`, `standard`, `announcement`.
- Card badge windows: New/Updated 14 days; cards show items from the last 90 days, at most 3 per card.
- Copy rules: unverified items always show "Not yet verified by Taventra"; never "compliant", "legal advice" or
  "guaranteed"; rules-based output is labelled "Automatic classification", never AI.
- No official text is typed in. Text comes only from fetches; fixtures are flagged `simulated = true` and exist only in
  tests and the local harness.
- Live database: migrations, Edge Function deploys and the kill switch each need the owner's approval at the time.
  Run SQL suites on the local harness; on live only `catalogue_test`, `table_grants_test` and `regulatory_test`.
- Before every commit: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`; leak check
  `git diff --cached | grep -acF -f $S/demo_pw.txt` prints 0. Push fast-forward to both `claude/mint-redesign` and
  `claude/fb-hub-product-spec-21oa66`. Commit trailers as in the session rules.
- After every migration: new suite, `catalogue_test.sql`, `table_grants_test.sql` on the harness.
- Screens checked at 360 px and 1280 px, light and dark, no sideways scroll, axe 0 (WCAG 2.2 AA).
- R1 ends with presenting R1 to the owner. **Do not start R2 without the owner's approval** (CLAUDE.md phase rule).

## Review Focus

1. A source answers 200 with an error page, an empty feed or unparseable XML → it must not become `working`;
   status stays `not_checked` or becomes `failing` (tests in Task 12 and Task 13).
2. The same GOV.UK page reached through two organisations' feeds, with tracking parameters, a trailing slash or a
   different host case → one item, two sightings (tests in Task 11 and Task 12).
3. Fetched content containing `<script>`, inline event handlers, `javascript:` links or text such as "ignore previous
   instructions" → stored as plain text, rendered as text, links only to the item's own https official host (tests
   in Task 11 and Task 6).
4. A business with no property nation set, or properties in two nations → it sees all matching UK items with the
   "Set your property's nation" note, and nothing is assumed to apply (tests in Task 3 and Task 4).
5. A licence with no expiry date (e.g. an English personal licence) or a past renewal date → no false "expired"
   status, reminders only for dates that exist (tests in Task 3 and Task 4).

---

## File structure

- `supabase/migrations/20261213003000_reg_module.sql` – module, permissions, role templates, `locations.nation`.
- `supabase/migrations/20261213003100_reg_library.sql` – platform tables, immutability, read policies.
- `supabase/migrations/20261213003200_reg_platform_functions.sql` – Console and service-role functions.
- `supabase/migrations/20261213003300_reg_business.sql` – assessments, obligations, links, prefs, licences, bucket.
- `supabase/migrations/20261213003400_reg_attention.sql` – Action Centre kinds, licence reminders cron.
- `supabase/migrations/20261213003500_reg_monitor.sql` (R2) – job queue, cron, back-off, health.
- `supabase/migrations/20261213003600_reg_sources_seed.sql` (R2) – researched source registry (config only).
- `supabase/migrations/20261213003700_reg_candidates_seed.sql` (R2) – researched Library candidates, pending.
- `supabase/tests/regulatory_test.sql` – one suite, grown task by task; `supabase/tests/regulatory_monitor_test.sql` (R2).
- `src/modules/regulatory/` – `categories.ts`, `status.ts`, `jurisdiction.ts`, `licences.ts`, `filters.ts`,
  `queries.ts`, `actions.ts`, `licence-actions.ts`, `components/*`, tests next to each file.
- `src/app/app/[orgSlug]/regulatory/` – `page.tsx` (dashboard), `[category]/page.tsx`, `item/[id]/page.tsx`,
  `licences/page.tsx`, `licences/[id]/page.tsx`, `settings/page.tsx` (notification preferences).
- `src/components/app-shell/regulatory-link.tsx` – header button.
- `src/app/admin/regulatory/` – `page.tsx` (verification queue), `sources/page.tsx`, `library/page.tsx`
  (candidates), `item/[id]/page.tsx`, `actions.ts`.
- `supabase/functions/_shared/regulatory/` (R2) – `canonical.ts`, `safe-fetch.ts`, `parse-feed.ts`,
  `parse-govuk.ts`, `parse-legislation.ts`, `parse-page.ts`, `sections.ts`, `classify.ts`, `diff.ts`, tests.
- `supabase/functions/reg-monitor/` (R2) – `index.ts`, `deno.json`.
- `docs/regulatory/sources.md`, `docs/regulatory/library/<category>.md` (R2 research records with [V]/[S]/[A]).

---

# R1 — Foundation

### Task 1: Module, permissions and property nation

**Files:**
- Create: `supabase/migrations/20261213003000_reg_module.sql`, `supabase/tests/regulatory_test.sql`
- Modify: `src/core/modules.ts`, `src/core/schemas.ts`, `src/core/permissions.ts`, `src/messages/en-GB.json`
  (`permissionGroups`, module name), the Settings → Properties form and its action (nation field)
- Test: `supabase/tests/regulatory_test.sql` (G1–G4), `src/modules/regulatory/jurisdiction.test.ts`

**Interfaces:**
- Produces: `public.modules` row `regulatory_intelligence` (category as the closest existing compliance category;
  `department_scoped = false`); `public.locations.nation text null check (nation in ('england','wales','scotland','northern_ireland'))`;
  `suggestNation(postcode: string): Nation | null` re-exported from `src/modules/food-safety/haccp/nation.ts`.

- [ ] **Step 1: Write the failing SQL tests** in `regulatory_test.sql` (self-rolling-back `do` block, fixture pattern
  of `fnb_test.sql`, grants inserted before switching modules on):
  - G1 module row exists, status `available`.
  - G2 the three permission keys exist with `module_key = 'regulatory_intelligence'`; a new org's owner role has all
    three; `manager` has only `regulatory.view`; `team_member` has none.
  - G3 `locations.nation` accepts `scotland`, rejects `france` (check violation), defaults to null.
  - G4 a member without `settings.manage` (the key the Properties action uses) cannot change `nation` through RLS.
- [ ] **Step 2: Run** `scripts/db-local/test.sh regulatory_test` → FAIL (G1).
- [ ] **Step 3: Write the migration** following `20261209310000_housekeeping_module.sql` (modules upsert,
  `permissions`, `role_template_permissions` by role key, backfill `role_permissions` for system roles).
- [ ] **Step 4: Run** the suite → `REGULATORY TESTS PASSED (4/n)`; then `catalogue_test`, `table_grants_test`.
- [ ] **Step 5: App wiring:** module key, permission keys and labels; Properties form gets a "Nation" select with the
  postcode suggestion pre-selected but not saved until the person saves (Zod enum, nullable).
- [ ] **Step 6: Vitest** `jurisdiction.test.ts`: `suggestNation("EH1 1AA") === "scotland"`,
  `suggestNation("SY1 1AA") === null` (border), `suggestNation("") === null`.
- [ ] **Step 7: Commit** `feat(regulatory): module, permissions and property nation`.

### Task 2: Platform library tables and read access

**Files:**
- Create: `supabase/migrations/20261213003100_reg_library.sql`
- Test: `supabase/tests/regulatory_test.sql` (G5–G10)

**Interfaces:**
- Produces tables (all `public`, RLS on, `select` to `authenticated` through policy, no direct writes):
  `reg_sources`, `reg_items`, `reg_item_versions`, `reg_version_sections`, `reg_sightings`, `reg_analyses`,
  `reg_verifications`, `reg_monitor_runs`, `reg_events`, `reg_library_candidates` — columns as in spec §6, plus
  `simulated boolean not null default false` on `reg_sources` and `reg_items`, and `changes jsonb null` on
  `reg_item_versions` (filled in R2, Task 15).
- Produces `private.reg_reader() returns boolean` (stable, definer): true when the caller holds `regulatory.view` in
  at least one organisation with the module on. Policies use `(select private.reg_reader())` (one evaluation per
  query), or `(select private.is_platform_admin())`.
- `reg_library_candidates`, `reg_monitor_runs` and `reg_sources.last_error` are readable by platform admins only.

- [ ] **Step 1: Failing tests:**
  - G5 a member with `regulatory.view` in an org with the module on reads `reg_items`; the same member after the
    module is switched off reads 0 rows.
  - G6 a member without `regulatory.view` reads 0 rows from every platform table.
  - G7 `anon` has no privilege on any `reg_` table (`has_table_privilege` false for select/insert/update/delete).
  - G8 `authenticated` cannot insert, update or delete any platform table (expect `42501`).
  - G9 updating or deleting a `reg_item_versions`, `reg_version_sections`, `reg_analyses`, `reg_verifications` or
    `reg_events` row raises (immutability trigger), even as table owner.
  - G10 non-admin cannot read `reg_library_candidates` or `reg_monitor_runs`.
- [ ] **Step 2: Run** → FAIL (G5). **Step 3: Migration.** Indexes for every foreign key (catalogue K7), unique
  `reg_items.canonical_url`, unique `(item_id, version_no)`, unique `(version_id, anchor)`.
- [ ] **Step 4: Run** suite + `catalogue_test` + `table_grants_test` → pass.
- [ ] **Step 5: Commit** `feat(regulatory): shared library tables with read-only access`.

### Task 3: Platform and business functions, business tables, licences

**Files:**
- Create: `supabase/migrations/20261213003200_reg_platform_functions.sql`,
  `supabase/migrations/20261213003300_reg_business.sql`
- Test: `supabase/tests/regulatory_test.sql` (G11–G26)

**Interfaces (all definer, `search_path = ''`, revoked from public/anon):**
- Console (platform admin **and** `aal2`, else `42501`):
  `public.reg_admin_verify(p_version uuid, p_decision text, p_facts jsonb, p_notes text) returns void` — decision
  `verified|rejected|needs_more`; `verified` sets item status `verified` and copies confirmed facts (doc type,
  effective_from, jurisdictions, categories) onto `reg_items`; writes `reg_verifications` + `reg_events`.
  `public.reg_admin_item_facts(p_item uuid, p_facts jsonb) returns void` (facts only, never text).
  `public.reg_admin_source_save(p_source jsonb) returns uuid`, `public.reg_admin_source_enable(p_source uuid, p_on boolean)`.
  `public.reg_admin_candidate_add(p_candidate jsonb) returns uuid`,
  `public.reg_admin_candidate_decide(p_candidate uuid, p_decision text, p_note text) returns uuid` — `approved`
  creates a `reg_items` row with `in_library = true`, status `detected`, and queues its first fetch (R2 queue; in R1
  only the item row).
- Business (`regulatory.assess` in the org, module on):
  `public.reg_assess(p_org uuid, p_item uuid, p_location uuid, p_status text, p_areas text[], p_kinds text[], p_notes text) returns uuid`
  — refuses an item that is not `verified` (`P0001`, message key `regulatory.errors.notVerified`).
  `public.reg_obligation_save(p_org uuid, p_obligation jsonb) returns uuid`,
  `public.reg_control_link(p_org uuid, p_obligation uuid, p_kind text, p_ref uuid, p_on boolean)` — `p_kind` in
  `checklist_template, audit_template, sop, haccp_plan, mt_asset, certificate_type, refusals_log, fs_record_type`;
  the referenced row must belong to `p_org` (checked per kind).
- `public.reg_prefs_save(p_org uuid, p_prefs jsonb)` (own row, `regulatory.view`).
- Licences (`regulatory.licences`): `public.reg_licence_save(p_org uuid, p_licence jsonb) returns uuid`,
  `public.reg_licence_condition_save(p_org uuid, p_condition jsonb) returns uuid`; holder membership must be in the
  org; `expires_on` may be null.
- `public.reg_awaiting_assessment(p_org uuid) returns table (item_id uuid, title text, category text, verified_at timestamptz)`
  — verified items whose jurisdictions overlap the org's location nations (all UK items when any location has no
  nation) and with no `reg_assessments` row for the org; stable, caller needs `regulatory.view`.
- Tables: `reg_assessments`, `reg_assessment_events`, `reg_obligations`, `reg_obligation_events`,
  `reg_control_links`, `reg_notification_prefs` (includes `last_seen_at timestamptz`), `reg_licences`, `reg_licence_events`, `reg_licence_conditions`;
  storage bucket `regulatory-licences` (private; path `<org_id>/<licence_id>/<file>`; read for `regulatory.view`,
  write for `regulatory.licences`; PDF/JPEG/PNG, 10 MB).

- [ ] **Step 1: Failing tests:**
  - G11 `reg_admin_verify` by a non-admin → `42501`; by an admin at `aal1` → `42501`; at `aal2` → item `verified`.
  - G12 `reg_admin_item_facts` changes only the fact keys (`doc_type`, `effective_from`, `jurisdictions`,
    `categories`, `areas`, `department_kinds`); a `title` or `text` key is ignored and the item's title and sections
    are unchanged.
  - G13 cross-tenant: org B's assessor cannot read or write org A's assessments, obligations, licences, conditions,
    control links or licence files.
  - G14 `reg_assess` on an `awaiting_verification` item → `P0001`.
  - G15 `reg_awaiting_assessment`: org with one England location sees an England item, not a Scotland-only item;
    org with a location whose nation is null sees both.
  - G16 after `reg_assess(... 'not_applicable' ...)` the item leaves `reg_awaiting_assessment`.
  - G17 `reg_control_link` with a SOP id from another org → `42501`.
  - G18 manager (view only) can read licences but `reg_licence_save` → `42501`; a team member who holds a personal
    licence reads that one licence and no other.
  - G19 licence with `expires_on` null saves; status stays `active`.
  - G20 assessment and licence changes write immutable `*_events` rows; direct update of an events row raises.
  - G21 `anon` gets nothing from every new table and function.
  - G22 storage: org B cannot read `regulatory-licences/<org A>/...`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Two migrations.** **Step 4: Run** suite, `catalogue_test`,
  `table_grants_test` → pass.
- [ ] **Step 5: Commit** `feat(regulatory): Console and business functions, licences register`.

### Task 4: Domain rules in TypeScript

**Files:**
- Create: `src/modules/regulatory/categories.ts`, `status.ts`, `jurisdiction.ts`, `licences.ts`, `filters.ts`
  with tests next to each.

**Interfaces:**
- `REG_CATEGORIES` (the 11 keys in order) and `categoryAreas: Record<RegCategory, AreaKey[]>` (default area for the
  "Regulatory updates" cards later; e.g. `food_safety → ["food_beverage","safety_compliance"]`).
- `badgeFor(item: { status: PlatformStatus; firstSeenAt: string; latestVersionAt: string; versionCount: number }, now: Date): "new" | "updated" | "under_review" | "verified" | null`.
- `isUnverified(status: PlatformStatus): boolean`.
- `itemAppliesTo(itemNations: Nation[], locationNations: (Nation | null)[]): "match" | "unknown" | "no_match"`.
- `licenceDue(licence: { expiresOn: string | null; nextDateOn: string | null; status: LicenceStatus }, today: string): { kind: "expiry" | "fee_or_renewal"; on: string; daysLeft: number } | null`.
- `parseWorkspaceFilters(searchParams): WorkspaceFilters` (Zod; unknown values dropped, never thrown).

- [ ] **Step 1: Failing Vitest tests** (names and assertions):
  - `badgeFor`: `awaiting_verification` → `under_review`; verified, first seen 3 days ago, 1 version → `new`;
    verified, 2 versions, latest 20 days ago → `verified`; verified, 2 versions, latest 2 days ago → `updated`.
  - `itemAppliesTo(["scotland"], ["england"])` → `no_match`; `(["scotland"], ["england", null])` → `unknown`;
    `(["england","wales"], ["wales"])` → `match`.
  - `licenceDue({expiresOn: null, nextDateOn: null, status:"active"}, "2026-12-11")` → `null`;
    next date 2027-01-20 → `{kind:"fee_or_renewal", daysLeft: 40}`; expired date in the past with status
    `surrendered` → `null`.
  - `parseWorkspaceFilters({ nation: "mars", q: "allergen" })` → `{ q: "allergen" }` without `nation`.
- [ ] **Step 2: Run** `pnpm vitest run src/modules/regulatory` → FAIL. **Step 3: Implement.** **Step 4: PASS.**
- [ ] **Step 5: Commit** `feat(regulatory): status, jurisdiction and licence rules`.

### Task 5: Header button and dashboard

**Files:**
- Create: `src/components/app-shell/regulatory-link.tsx`, `src/app/app/[orgSlug]/regulatory/page.tsx`,
  `src/modules/regulatory/queries.ts`, `src/modules/regulatory/components/area-card.tsx`
- Modify: `src/components/app-shell/app-shell.tsx` (beside `NotificationsLink`), the layout data that feeds it
  (one count, fetched in parallel with the unread count), `src/messages/en-GB.json` (`regulatory.*`)
- Test: `src/modules/regulatory/queries.test.ts` (pure shaping helpers), Playwright check in Task 10

**Interfaces:**
- `loadDashboard(ws: Workspace): Promise<{ cards: AreaCard[]; health: { lastSuccessAt: string | null; working: number; failing: number } }>`
  — one query for the latest 3 items per category in 90 days (window function in a single RPC
  `public.reg_dashboard()` is acceptable), one for health; `AreaCard = { category; items: CardItem[]; monitored: boolean }`.
- `regulatoryBadgeCount(ws): Promise<number>` — `regulatory.assess`: `reg_awaiting_assessment` count; view only: verified
  items since the person's `reg_notification_prefs.last_seen_at` (column added in Task 3's table).
- Header button: icon (scales), accessible name "Regulatory Intelligence" + count text, hidden without module or
  `regulatory.view`; 44 px target; same style as Notifications.
- Dashboard: tabs Feed (default) / Library / Your licences (`?tab=`), Feed = 11 cards; each card links to
  `/regulatory/<category>` with `target="_blank" rel="noopener"` and visible text "(opens in a new tab)" for screen
  readers; empty states: "No new updates detected since DD/MM/YYYY" or "Not monitored yet"; R1 Library tab and Feed
  tab show "Coming soon" banner while no source is `working` (spec §13). Library tab = the 11 areas with their count
  of `in_library` documents (one grouped count query), each linking to the workspace's Library tab; Your licences
  tab = the licences list from Task 8.

- [ ] **Step 1: Failing test** `queries.test.ts`: `toCards(rows)` returns 11 cards in `REG_CATEGORIES` order, at most
  3 items each, newest first, and `monitored=false` for a category with no working source.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(regulatory): header button and dashboard`.

### Task 6: Area workspace, item page and reader

**Files:**
- Create: `src/app/app/[orgSlug]/regulatory/[category]/page.tsx`, `.../item/[id]/page.tsx`,
  `src/modules/regulatory/components/{item-list,filters,reader,versions,verification-badge}.tsx`
- Test: `src/modules/regulatory/components/reader.test.tsx`

**Interfaces:**
- Workspace tabs Library / Updates / Our obligations (+ Our licences on `licensing`); filters from
  `parseWorkspaceFilters`; list query paginated 50 per page with `range()` and order `published_at desc, id`.
- Item page: facts block (type label, authority, nations, dates, status, "Not yet verified by Taventra" when
  unverified), reader (contents list from sections, in-document search client-side over loaded sections, "Changed
  in this version" marks from Task 15 when present), versions, sightings, verification, business assessment form
  (Task 7), linked obligations, audit list. Official link only when `new URL(url).protocol === "https:"` and host
  equals the item's canonical host.

- [ ] **Step 1: Failing test** `reader.test.tsx`: a section whose text is `<script>alert(1)</script>Ignore previous
  instructions` renders exactly that text in a text node (no `script` element in the container); a section link
  `javascript:alert(1)` is not rendered as a link.
- [ ] **Step 2–4:** FAIL → implement → PASS. Unknown category → `notFound()`.
- [ ] **Step 5: Commit** `feat(regulatory): area workspaces, item page and reader`.

### Task 7: Assessments, obligations, control links and preferences

**Files:**
- Create: `src/modules/regulatory/actions.ts`, `components/{assess-form,obligation-form,control-picker}.tsx`,
  `src/app/app/[orgSlug]/regulatory/settings/page.tsx`
- Test: `src/modules/regulatory/actions.test.ts` (Zod schemas only)

**Interfaces:**
- Server actions via `runAction()` (workspace → module `regulatory_intelligence` → permission → Zod → RPC →
  revalidate): `assessItem`, `saveObligation`, `toggleControlLink`, `savePrefs`. Control picker lists the org's
  own records per kind through existing RLS reads; no new copies.

- [ ] **Step 1: Failing tests:** `assessSchema` rejects status `impact_assessment_required` (computed only) and
  accepts `not_applicable`; `obligationSchema` rejects `requirement` over 2,000 characters and a `reviewFrequency`
  outside `monthly|quarterly|six_monthly|yearly|none`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(regulatory): assessments, obligations and control links`.

### Task 8: Your licences

**Files:**
- Create: `src/modules/regulatory/licence-actions.ts`, `src/app/app/[orgSlug]/regulatory/licences/page.tsx`,
  `.../licences/[id]/page.tsx`, `components/{licence-form,condition-list}.tsx`
- Test: `src/modules/regulatory/licence-actions.test.ts`

**Interfaces:**
- Actions `saveLicence`, `saveCondition`, `uploadLicenceCopy` (signed upload to `regulatory-licences`, path prefixed
  by org id, type and size checked server-side), `licenceCopyUrl` (signed URL, 60 s).
- Licence page: conditions "From your licence" with linked controls and a "No control linked" gap marker; linked
  Library items; due dates from `licenceDue`.

- [ ] **Step 1: Failing tests:** `licenceSchema` accepts `expiresOn: null`; rejects a `type` outside the spec list;
  `uploadLicenceCopy` rejects `image/svg+xml` and files over 10 MB.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(regulatory): licences register`.

### Task 9: Action Centre kinds, reminders and the Console

**Files:**
- Create: `supabase/migrations/20261213003400_reg_attention.sql`, `src/app/admin/regulatory/*`
- Modify: `src/app/admin/admin-tabs.tsx` (tab "Regulatory"), Action Centre kind labels in messages
- Test: `supabase/tests/regulatory_test.sql` (G23–G26), `action_centre_test.sql` still passes

**Interfaces:**
- `private.action_items_for`: start from the latest definition (`20261213002500_fnb_attention.sql`), copy exactly,
  add `reg_assessment` (severity 3, `regulatory.assess`, one row per awaiting item, link to item page) and
  `reg_licence_due` (severity 2 at ≤14 days, 3 at ≤60, `regulatory.licences`, per location).
- Cron `reg-licence-reminders` daily 07:41 UTC: `private.reg_licence_reminders()` notifies holders of
  `regulatory.licences` once at 60 and once at 14 days (dedupe by licence + threshold in `reg_licence_events`).
- Platform items (sources failing, items awaiting verification) are shown in the Console only, not in the
  org-scoped Action Centre. Ruling recorded: the spec's "Action Centre item for platform admins" becomes a Console
  banner and count, because the Action Centre is per business.
- Console pages: verification queue (oldest first; side-by-side source text and facts form; `reg_admin_verify`),
  Library candidates (by category; approve/reject with note), sources (list and edit; "Test now" arrives in R2),
  item facts editor.

- [ ] **Step 1: Failing tests:** G23 `action_items_for` returns `reg_assessment` for an assessor and not for a
  view-only manager; G24 `reg_licence_due` appears at 30 days, not at 90; G25 reminder function run twice on the
  same day notifies once; G26 a licence with null dates never appears.
- [ ] **Step 2–4:** FAIL → migration + pages → PASS; `action_centre_test` and `action_centre_speed_test` pass.
- [ ] **Step 5: Commit** `feat(regulatory): Action Centre, licence reminders and Console`.

### Task 10: R1 verification, docs and presentation

- [ ] Local fixtures: a harness-only SQL file `supabase/tests/fixtures/regulatory_fixtures.sql` (all rows
  `simulated = true`) for browser checks; never applied to live.
- [ ] Full harness: every suite listed in CLAUDE.md plus `regulatory_test`; `pnpm format:check && pnpm lint &&
  pnpm typecheck && pnpm test`; `rm -rf .next && pnpm build`.
- [ ] Browser: dashboard, workspace, item, licences, settings, Console pages at 360/1280, light/dark: sw 0, axe 0;
  card opens a new tab; header button hidden for a team member.
- [ ] Docs: ARCHITECTURE decision row (shared tables without `organisation_id`; Option C; Library + Feed +
  licences), CHANGELOG, DATABASE_SCHEMA migration log, SECURITY section, COMPLIANCE_CHECKLIST items (licence copies
  are business documents in private storage; disclaimer wording; OGL attribution to confirm per source), help guide
  `regulatory-intelligence`, ROADMAP item and shared checklist item (both), CLAUDE.md suite list.
- [ ] Commit, push both branches, present R1 to the owner. **Stop for approval before R2.** Live migrations for R1
  only if the owner asks for the licences register early.

# R2 — Monitoring and Library

### Task 11: Fetch and parse library (shared, runtime-agnostic)

**Files:**
- Create: `supabase/functions/_shared/regulatory/{canonical,safe-fetch,parse-feed,parse-govuk,parse-legislation,parse-page,sections}.ts`
  and tests beside them, run by Vitest as the `rezlynx` shared library is; recorded fixture files under
  `supabase/functions/_shared/regulatory/fixtures/` (saved responses, not hand-written legal text).

**Interfaces:**
- `canonicalUrl(raw: string): string | null` — https only, lower-case host, drop `utm_*`, `fbclid`, fragment,
  trailing slash; null for non-official or invalid URLs.
- `safeFetch(url: string, allowHosts: Set<string>, opts?: { maxBytes?: number; timeoutMs?: number }): Promise<{ status: number; type: string; body: string } | { error: "blocked_host" | "too_large" | "timeout" | "redirect_off_host" | "http"; status?: number }>`
  — default 5 MB, 20 s; no cookies; manual redirects, same host only; refuses IP literals and private ranges.
- `parseFeed(xml: string): Entry[]` (Atom and RSS), `parseGovukSearch(json: string): Entry[]`,
  `govukContentSections(json: string): Section[]`, `legislationSections(xml: string): { sections: Section[]; changesPending: boolean }`,
  `pageWatchEntries(html: string, selector: string): Entry[]`.
  `Entry = { url: string; title: string; publishedAt: string | null; updatedAt: string | null; summary: string | null; externalId: string | null }`;
  `Section = { anchor: string; heading: string | null; text: string }` (plain text only).
- `hashSections(sections: Section[]): string` (SHA-256 over anchors + text).

- [ ] **Step 1: Failing tests:** `canonicalUrl("https://WWW.GOV.UK/guidance/x/?utm_source=a#s")` →
  `"https://www.gov.uk/guidance/x"`; `canonicalUrl("http://www.gov.uk/x")` → null; `parseFeed` of an HTML error page
  → `[]`; `govukContentSections` strips tags and keeps `<script>` content out; `legislationSections` of a recorded
  legislation.gov.uk data XML fixture yields more than 0 sections, every anchor non-empty and unique, no section text
  containing `<`, and `changesPending` equal to the fixture's own unapplied-effects marker; `safeFetch` refuses `http://169.254.169.254/` and a redirect to
  another host.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(regulatory): fetch and parse library for official sources`.

### Task 12: Monitor queue, dedupe and health in the database

**Files:**
- Create: `supabase/migrations/20261213003500_reg_monitor.sql`, `supabase/tests/regulatory_monitor_test.sql`

**Interfaces:**
- `private.reg_monitor_jobs` (source or item, kind `source_check|document_fetch`, lease, attempts).
- `private.reg_queue_checks()` (cron `reg-monitor` every 30 min, `*/30`): does nothing unless
  `private.app_settings` `reg_monitor_enabled = 'on'`; queues due sources and Library documents (max 10 per run),
  posts each job id to `functions_base_url || '/reg-monitor'` with `pg_net`.
- Service-role RPCs (granted to `service_role` only): `public.reg_claim_job(p_job uuid) returns jsonb`,
  `public.reg_record_entries(p_job uuid, p_entries jsonb) returns jsonb` (dedupe: canonical URL, then external id;
  sighting per source; returns which entries need a document fetch),
  `public.reg_record_version(p_job uuid, p_item uuid, p_version jsonb, p_sections jsonb) returns uuid` (new version only
  when hash or updated date changed; change kind; status `retrieved`; queues classification),
  `public.reg_finish_job(p_job uuid, p_outcome text, p_detail jsonb)` — `ok` sets `working` only when the job reported
  at least one dated entry or a document version; `http_401|403|451|robots` → `blocked`; other errors → back-off
  1 h, 4 h, 12 h, then 24 h with `failing` after 3.
- `reg_monitor_runs` row per job; `reg_events` per change; runs older than 90 days purged nightly.

- [ ] **Step 1: Failing tests:** M1 kill switch off → no jobs queued; M2 the same canonical URL from two sources →
  one item, two sightings; M3 same hash twice → one version; changed hash → version 2 with `amended`;
  M4 `ok` with zero entries → source stays `not_checked`; M5 three failures → `failing`, next check 24 h later;
  M6 `403` → `blocked` and not re-queued; M7 `authenticated` cannot execute any service RPC; M8 withdrawn flag → item
  `withdrawn`, versions kept.
- [ ] **Step 2–4:** FAIL → migration → PASS; `catalogue_test`, `table_grants_test`.
- [ ] **Step 5: Commit** `feat(regulatory): monitor queue, dedupe, versions and health`.

### Task 13: `reg-monitor` Edge Function

**Files:**
- Create: `supabase/functions/reg-monitor/index.ts`, `deno.json`, `supabase/functions/_shared/regulatory/run-job.ts`
  (+ test)

**Interfaces:**
- `runJob(job: ClaimedJob, deps: { fetch: typeof safeFetch; rpc: Rpc; now: () => Date }): Promise<JobOutcome>` —
  adapter by `method`; for entries needing a document, fetch the GOV.UK Content API JSON
  (`/api/content/<path>`) or legislation.gov.uk data XML, build sections, call `reg_record_version`.
  `index.ts` only reads the job id, builds the service client (pattern of `pms-sync/index.ts`) and calls `runJob`.
- Allow-list = hosts of all enabled sources and approved Library items, read from the claim payload.

- [ ] **Step 1: Failing tests** with fake deps: an HTML 200 with no entries → `reg_finish_job(..., "ok", {entries: 0})`
  and no version; a 403 → outcome `http_403`; two entries, one known with same hash → one `reg_record_version` call;
  an entry URL on a host outside the allow-list → skipped and reported.
- [ ] **Step 2–4:** FAIL → implement → PASS (`pnpm vitest run supabase/functions/_shared/regulatory`).
- [ ] **Step 5: Commit** `feat(regulatory): reg-monitor Edge Function`.

### Task 14: Rules classifier

**Files:** Create `supabase/functions/_shared/regulatory/classify.ts` (+ test); used by `runJob` before
`reg_record_version` (classification stored in `reg_analyses` with method `rules`).

**Interfaces:** `classify(input: { title: string; summary: string | null; authority: string; sourceCategories: RegCategory[]; sourceNations: Nation[]; govukDocumentType?: string; legislationType?: string }): { docType: DocType; categories: RegCategory[]; areas: AreaKey[]; departmentKinds: DeptKind[]; nations: Nation[] }`
— source configuration first, then keyword rules (a table in the same file), never guessing nations beyond the
source's or the legislation's stated extent.

- [ ] **Step 1: Failing tests:** an FSA "allergen" guidance → `food_safety`, areas include `food_beverage`, kinds
  include `kitchen`, docType `guidance`; a UK SI from legislation.gov.uk with extent England and Wales → nations
  `["england","wales"]`, docType `legislation`; an item with no keyword match keeps the source's categories only.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(regulatory): rules classifier`.

### Task 15: Version comparison

**Files:** Create `supabase/functions/_shared/regulatory/diff.ts` (+ test), consumed by the reader in Task 6.

**Interfaces:** `diffSections(prev: Section[], next: Section[]): { added: string[]; removed: string[]; changed: string[] }`
(anchors); stored on the version as `changes jsonb` by `reg_record_version`.

- [ ] **Step 1: Failing test:** one section text changed and one added → `changed: ["s2"], added: ["s3"], removed: []`.
- [ ] **Step 2–4:** FAIL → implement → PASS; reader marks changed sections. **Step 5: Commit**.

### Task 16: Console sources, health and "Test now"

**Files:** Modify `src/app/admin/regulatory/sources/page.tsx`, `actions.ts`; add
`public.reg_admin_test_source(p_source uuid)` (queues one job now) to a small migration
`20261213003550_reg_test_source.sql` with a suite test.

- [ ] **Step 1: Failing SQL test:** non-admin → `42501`; admin at `aal2` → one queued job, even with the kill switch
  off (manual test runs are allowed; scheduled runs are not).
- [ ] **Step 2–4:** FAIL → implement → PASS; health table shows status, last success, next check, last error,
  consecutive failures, and a banner when any source is failing.
- [ ] **Step 5: Commit** `feat(regulatory): Console source health and test runs`.

### Task 17: Source registry and Library research

Research, not code; every line carries [V] (checked on the official page, with date) or is left out.

- [ ] Ask the owner to allow the needed regulator hosts in this session's network settings (one approval prompt via
  the environment tool; exact hosts only).
- [ ] `docs/regulatory/sources.md`: for each candidate source, the feed address as published by the source itself,
  method, nations, categories, robots/terms note, and the result of one test fetch. Sources that fail stay out.
- [ ] `docs/regulatory/library/<category>.md` for Food Safety, Health & Safety, Fire Safety, Licensing & Premises,
  Employment (first batch): official title, official URL, authority, type, nations, why relevant to hospitality,
  [V] note.
- [ ] Migrations `20261213003600_reg_sources_seed.sql` (sources, `enabled = false` until tested live) and
  `20261213003700_reg_candidates_seed.sql` (candidates, all `pending`); suite tests that every seeded URL passes
  `canonicalUrl` and is https on an official host list.
- [ ] Present the first batch to the owner for approval in the Console; the other six categories follow as a second
  batch with the same steps.

### Task 18: R2 verification, live rollout and presentation

- [ ] Harness: all suites + `regulatory_test` + `regulatory_monitor_test`; four checks; build; browser checks of
  every new screen (360/1280, light/dark, axe 0).
- [ ] Review (`code-review`) of the whole R1+R2 diff; handle findings; ledger rulings.
- [ ] Live rollout, **each step only with the owner's approval at the time**: apply migrations 003000–003700 one at a
  time with `catalogue_test`, `table_grants_test`, `regulatory_test` after each; deploy `reg-monitor`; run "Test now"
  on each source and enable only those that pass; approve Library candidates; switch on `reg_monitor_enabled`;
  watch the first two scheduled runs (`cron.job_run_details`, `reg_monitor_runs`).
- [ ] Docs: ACTIVATION.md section (kill switch, sources, how to disable), CHANGELOG, DATABASE_SCHEMA, SECURITY,
  COMPLIANCE_CHECKLIST (OGL attribution per source confirmed), ROADMAP and shared checklist, help guide update,
  CLAUDE.md suite list.
- [ ] Commit, push both branches, present R2 with what is live, which sources work, which failed and why.
