# Recipe Costing and Gross Profit per Dish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cost each Allergens dish from current stock prices and show expected gross profit per site against a target, on the dish, on a Recipe costing page, in the Action Centre and as a report.

**Architecture:** Three new tables (`rc_costings`, `rc_lines`, `rc_prices`) owned by `SECURITY DEFINER` functions; one SQL function `rc_costing(org, location)` computes every number, and the page, the Action Centre item and the report all read it. The app adds pure display logic, server actions through `runAction()`, a costing section on the dish page, a `/stock/costing` page and a report builder.

**Tech Stack:** Supabase Postgres (RLS, plpgsql), Next.js 16 App Router, next-intl, Zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-recipe-costing-design.md`

## Global Constraints

- Owner rule: no subagents; self-review only. British English; all strings via `src/messages/en-GB.json`.
- Access: modules `stock` **and** `allergens` on, permission `stock.manage`; prices and results per site also need `private.can_access_location(org, location)`. Nothing to `anon`. No direct table writes (select policy only).
- GP % = (net − cost) ÷ net; net = price incl. VAT ÷ (1 + VAT/100); food cost % = cost ÷ net. VAT ∈ {0, 5, 20}, default 20. Target GP 1–95, default 70. Yield 1–1000, default 1. Price 1–100,000,000 pence. Max 60 lines per dish; line quantity > 0 and ≤ 100000; note ≤ 60.
- Units: g↔kg (×1000), ml↔litre (×1000); any other unit must equal the stock item's unit.
- Other sites: a line's stock item is matched at the site by `lower(btrim(name))`, active (not archived), same organisation. No match → line unmatched → dish incomplete (no GP, no Action Centre item).
- Sub-recipes nest up to 5 levels; a loop, depth > 5, or an incomplete sub-recipe makes the dish incomplete. Sub-recipe cost per portion = total ÷ its `yield_portions`.
- Cost-moved flag: |cost now − cost_at_set| ÷ cost_at_set ≥ 5%.
- Never touch allergen tables (no writes to `allergen_*`, no review triggers). Never say "safe", "free from", "compliant".
- Errcodes: 42501 not allowed, 22023 invalid input. Dates DD/MM/YYYY, money £ with 2 decimals, percentages 1 decimal.
- New migrations: `20261218210000_recipe_costing.sql`, `20261218210100_recipe_costing_attention.sql`. Edit neither after it is applied anywhere but local/CI.
- Go easy on live: local harness for suites; live migration only with owner approval.

## Review Focus

1. A dish costed at Site A viewed at Site B where one ingredient has no stock item of that name → shows "No price at this site", no GP, no Action Centre item (R9).
2. A stock item later archived at the site → its line becomes unmatched, not an error or £0 cost (R9b).
3. A sub-recipe that uses the dish that uses it (loop) → incomplete, no infinite recursion (R10).
4. A price saved with VAT 0% vs 20% → net and GP differ correctly; a 1p price does not divide by zero, and a zero-cost dish shows 100% GP (logic tests in Task 3).
5. A team member with `stock.count` only opens the dish page → no costing section and no prices in the page data; `rc_costing` refuses (R3).

---

### Task 1: Tables, functions and SQL suite

**Files:**
- Create: `supabase/tests/recipe_costing_test.sql`
- Create: `supabase/migrations/20261218210000_recipe_costing.sql`

**Interfaces:**
- Produces (SQL):
  - `public.rc_costings(recipe_id uuid pk, organisation_id, yield_portions int, target_gp_pct numeric(4,1), updated_by, updated_at)`; FK `(recipe_id, organisation_id)` → `allergen_recipes` on delete cascade.
  - `public.rc_lines(id, organisation_id, recipe_id, st_item_id uuid null, sub_recipe_id uuid null, quantity numeric(12,3), unit text, note text, sort_order int)`; check exactly one of item/sub-recipe; unit in the `st_items.unit` list plus nothing else; for sub-recipe lines unit = 'portion'.
  - `public.rc_prices(recipe_id, location_id, organisation_id, price_pence int, vat_rate smallint, cost_at_set numeric(14,4) null, set_by, set_at)`, pk (recipe_id, location_id).
  - `public.rc_save_costing(p_org uuid, p_recipe uuid, p_yield int, p_target numeric, p_lines jsonb) returns void` — replaces all lines; `p_lines` = `[{"item_id"|"sub_recipe_id", "quantity", "unit", "note"}]`.
  - `public.rc_save_price(p_org uuid, p_recipe uuid, p_location uuid, p_price_pence int, p_vat smallint) returns void` — `p_price_pence` null deletes the price; stores `cost_at_set` from `rc_costing`.
  - `public.rc_costing(p_org uuid, p_location uuid) returns table(recipe_id uuid, name text, category text, is_sub_recipe boolean, cost_pence numeric, complete boolean, unmatched int, price_pence int, vat_rate smallint, gp_pct numeric, food_cost_pct numeric, target_gp_pct numeric, below_target boolean, cost_moved_pct numeric)` — active recipes that have a `rc_costings` row; gp/food cost null when incomplete or no price; `below_target` false when incomplete.
  - `public.rc_dish_lines(p_org uuid, p_recipe uuid, p_location uuid) returns table(line_id uuid, sub_recipe_id uuid, label text, quantity numeric, unit text, item_unit text, unit_cost_pence int, line_cost_pence numeric, matched boolean, sort_order int)`.
  - `private.rc_unit_factor(p_line_unit text, p_item_unit text) returns numeric` (immutable; null when not convertible).
  - `private.rc_can(p_org uuid, p_location uuid) returns boolean` (modules + `stock.manage`; location null = any site).
- Grants: execute on the four public functions to `authenticated` only; select on the three tables to `authenticated` with RLS policies `organisation_id in (select private.rls_module_orgs('stock'))` and `… rls_permission_orgs('stock.manage')` (and `rls_module_orgs('allergens')`); indexes on every FK.

- [ ] **Step 1: Write the failing suite** `recipe_costing_test.sql` (self-rolling-back `do` block, success `RECIPE COSTING TESTS PASSED (14/14)`, fixtures in the style of `martyns_law_test.sql`: org A with sites A and A2, owner, manager with stock.manage at A, team member; org B; grants for all modules; `stock` and `allergens` switched on). Tests:
  - R1 functions and tables exist; anon cannot execute/select; authenticated can execute.
  - R2 org B owner sees no org A rows and `rc_save_costing`/`rc_save_price` on org A raise 42501.
  - R3 team member: 0 rows from the tables; `rc_costing` and `rc_save_costing` raise 42501.
  - R4 no direct inserts into the three tables (insufficient_privilege).
  - R5 save costing: dish "Burger" with lines 180 g of item "Beef mince" (kg, 1000p/kg) and 1 each "Bun" (each, 40p) → `rc_costing(A)` cost_pence = 220.
  - R6 unit not convertible (line "ml" on a kg item) → 22023; 61 lines → 22023; quantity 0 → 22023; target 96 → 22023.
  - R7 price £12.00 incl. VAT 20% → net 1000p, gp_pct 78.0, food_cost_pct 22.0, below_target false (target 70); target 80 → below_target true.
  - R8 VAT 0% at the same price → gp_pct = round((1200−220)/1200×100, 1) = 81.7.
  - R9 site A2 has "beef mince " (other case/space) but no "Bun" → complete false, unmatched 1, gp_pct null, below_target false.
  - R9b archive "Bun" at A → A becomes incomplete.
  - R10 sub-recipe "Sauce" (yield 4, line 200 ml of "Cream" at 300p/litre → 60p total, 15p/portion) used as 2 portions in dish "Pasta" → Pasta cost 30; then "Sauce" also uses "Pasta" (loop) → both incomplete, no error; Burger stays 220.
  - R11 `rc_save_price` stores cost_at_set; raise "Beef mince" to 1200p/kg → cost_moved_pct ≈ 16.4 (36 ÷ 220).
  - R12 manager without access to A2 → `rc_save_price(A2)` and `rc_costing(A2)` raise 42501.
  - R13 module `allergens` off → `rc_costing` raises 42501.
  - R14 saving costing lines leaves `allergen_recipes.review_since` and `allergen_recipe_items` count unchanged.
- [ ] **Step 2: Run it on a fresh harness; expect failure** — `scripts/db-local/up.sh --migrate && scripts/db-local/test.sh recipe_costing_test` → FAIL at R1 ("does not exist").
- [ ] **Step 3: Write the migration** with the interfaces above; cost recursion as a recursive CTE (or plpgsql helper) with a depth counter ≤ 5 and a path array to stop loops; `rc_costing` runs `jit off`.
- [ ] **Step 4: Run** `scripts/db-local/test.sh recipe_costing_test catalogue_test table_grants_test allergens_test stock_test` → all pass, recipe_costing 14/14.
- [ ] **Step 5: Commit** both files plus a `CLAUDE.md` suite-list entry `recipe_costing_test.sql` (14/14).

### Task 2: Action Centre item and report download kind

**Files:**
- Create: `supabase/migrations/20261218210100_recipe_costing_attention.sql`
- Modify: `supabase/tests/recipe_costing_test.sql` (R15, R16 → 16/16)
- Modify: `src/core/action-centre.ts`, `src/components/app-shell/needs-you.ts` (+ test), `src/app/app/[orgSlug]/areas/_areas/plan.ts` (+ test), `src/core/export-audit.ts`, `src/messages/en-GB.json` — mirror exactly how `mlaw_drill_due` (commit cdb65c8) and `spa` export were added.

**Interfaces:**
- Consumes: `rc_costing`, `private.rc_can` (Task 1).
- Produces: Action Centre kind `dish_gp_below_target` (priority 3, area Work, title "Dish below target GP: <name>", detail "<gp>% (target <target>%)" plus site name, link `/stock/costing?site=<location_id>`, ref_id `md5('dish_gp_below_target:' || recipe || ':' || location)::uuid`, location_id); `private.rc_attention(p_org uuid)` returning (recipe_id, name, location_id, location_name, gp_pct, target_gp_pct) over sites the caller can access; export kind `dish_costing` (Stock module + `stock.manage`).

- [ ] **Step 1: Add failing tests** R15 (manager sees exactly 1 `dish_gp_below_target` item for Burger at A with target 80, distinct ref_ids per site, team member sees 0) and R16 (`log_export(org_a, 'dish_costing', …)` works for the manager, 42501 for the team member). Run → FAIL.
- [ ] **Step 2: Write the migration:** `private.action_items_for` copied whole from `20261218200100_martyns_law_attention.sql` plus the new block before `order by 2, 5 nulls last` (org passed to `rc_attention` only when the kind is asked for); `public.log_export` copied whole from `20261216100850_spa_report_export.sql` plus kind `dish_costing`. Header comment names both sources.
- [ ] **Step 3: Run** `scripts/db-local/test.sh recipe_costing_test action_centre_test action_centre_speed_test export_audit_test catalogue_test table_grants_test` → all pass.
- [ ] **Step 4: App kind maps + messages**; `pnpm vitest run src/components/app-shell src/app/app/\[orgSlug\]/areas` → pass.
- [ ] **Step 5: Commit.**

### Task 3: Costing display logic (pure)

**Files:**
- Create: `src/modules/stock/costing.ts`, `src/modules/stock/costing.test.ts`

**Interfaces:**
- Produces:
  - `UNIT_GROUPS`, `unitsFor(itemUnit: StockUnit): StockUnit[]` — units offered for a line (kg → ["g","kg"], litre → ["ml","litre"], other → [itemUnit]).
  - `netPence(pricePence: number, vatRate: 0 | 5 | 20): number`
  - `gpPct(costPence: number, pricePence: number, vatRate: 0 | 5 | 20): number | null` (1 dp; null when price ≤ 0).
  - `costStatus(row: { complete: boolean; price_pence: number | null; below_target: boolean }): "incomplete" | "noPrice" | "below" | "ok"`
  - `formatPence(pence: number): string` ("£2.20"), `formatPct(n: number): string` ("78.0%").
- [ ] **Step 1: Failing tests:** `netPence(1200, 20) === 1000`; `gpPct(220, 1200, 20) === 78`; `gpPct(220, 1200, 0) === 81.7`; `gpPct(0, 500, 20) === 100`; `gpPct(10, 1, 20)` is a finite negative number; `gpPct(100, 0, 20) === null`; `unitsFor("kg")` equals `["g","kg"]`, `unitsFor("bottle")` equals `["bottle"]`; `costStatus` returns each of the four states; `formatPence(220) === "£2.20"`. These must agree with R7/R8.
- [ ] **Step 2: Run** `pnpm vitest run src/modules/stock/costing.test.ts` → FAIL. **Step 3:** implement. **Step 4:** PASS. **Step 5:** commit.

### Task 4: Server actions, schemas, types, permission wiring

**Files:**
- Create: `src/modules/stock/costing-schemas.ts` (+ `.test.ts`), `src/modules/stock/costing-actions.ts`
- Modify: `src/lib/supabase/database.types.ts` (3 tables Insert/Update `never`; 4 functions)

**Interfaces:**
- Consumes: Task 1 functions; `runAction(fd, { namespace: "stock", module: "stock", permissions: ["stock.manage"] }, fn)`.
- Produces: `saveCosting(prev, fd)`, `saveDishPrice(prev, fd)` (both "use server"); each also requires `ws.enabledModules.has("allergens")` (else `t("costing.errors.modules")`); maps 22023 → `t("costing.errors.invalid")`; revalidates `/allergens/dishes/[id]` and `/stock/costing`. Lines arrive as a JSON string field `lines` parsed by `costingLinesSchema` (max 60; each `{itemId uuid, quantity 0<q≤100000, unit enum, note? ≤60}` or `{subRecipeId uuid, quantity, unit:"portion"}`).
- [ ] **Step 1: Failing schema tests** (61 lines rejected, quantity 0 rejected, VAT 7 rejected, price "12.50" → 1250 pence, empty price → null meaning delete, target 96 rejected). **Step 2:** FAIL. **Step 3:** implement schemas, actions, types. **Step 4:** `pnpm vitest run src/modules/stock && pnpm typecheck` pass. **Step 5:** commit.

### Task 5: Dish costing section, Recipe costing page, entry points, help, wording

**Files:**
- Create: `src/modules/stock/components/costing-forms.tsx` (`CostingLinesForm`, `DishPriceForm`), `src/app/app/[orgSlug]/stock/costing/page.tsx`
- Modify: `src/app/app/[orgSlug]/allergens/dishes/[recipeId]/page.tsx` (section shown only with both modules and `stock.manage`; data loaded in parallel with existing queries), `src/app/app/[orgSlug]/stock/page.tsx` (QuickLink "Recipe costing" for `stock.manage`), `src/help/guides.ts` (guide `cost-a-dish`, routes `["stock/costing", "allergens/dishes"]`), `src/messages/en-GB.json` (`stock.costing.*`, help guide), `src/modules/stock/costing.test.ts` (wording test)

**Interfaces:**
- Consumes: Tasks 1–4.
- Page `/stock/costing`: `requireModule(ws,"stock")`; `notFound()` without `allergens` module or `stock.manage`; site picker `?site=` (LinkTabs like Martyn's Law) defaulting to current property; `?sort=gp|cost|price|name`; table: dish, cost, price, GP % vs target, status badge (red "Below target", "No price at this site", "Price not set"), cost-moved note; footer "Expected figures from current stock prices, not from sales." Dish names link to the dish page.
- Dish section: line editor (stock item picker from the current site's active items, amount, unit from `unitsFor`, sub-recipe picker for `is_sub_recipe` dishes), yield (sub-recipes only), target; per-site result rows with `DishPriceForm` for sites the person can access.
- [ ] **Step 1: Failing wording test:** every string under `stock.costing` avoids /\b(safe|free from|compliant|guarantee)\b/i and includes the footer text exactly. **Step 2:** FAIL. **Step 3:** build. **Step 4:** `pnpm vitest run src/modules/stock` pass; `pnpm typecheck` pass. **Step 5:** commit.

### Task 6: Dish costing report

**Files:**
- Create: `src/modules/reporting/reports/costing.ts`, `src/modules/reporting/reports/costing-rows.ts` (+ `.test.ts`)
- Modify: `src/modules/reporting/reports/registry.ts` (key `dish-costing`, group `operations`, exportKind `dish_costing`, `usesPeriod: false`, allowed = stock + allergens modules + `stock.manage`), `src/messages/en-GB.json`

**Interfaces:**
- Consumes: `rc_costing` per site in scope; `ReportFile` model like `spa-rows.ts`.
- Produces: `costingRows(rows): ReportRow[]` with columns dish, site, cost, price, GP %, target, status; below-target and incomplete rows marked as problems (red).
- [ ] **Step 1: Failing test** for `costingRows` (below-target row flagged, incomplete row flagged "No price at this site", money/percent formatting). **Step 2:** FAIL. **Step 3:** implement and register. **Step 4:** `pnpm vitest run src/modules/reporting` pass. **Step 5:** commit.

### Task 7: Verify, document, push; ask before live

- [ ] Full local harness for the touched suites (Task 2 list + `recipe_costing_test` 16/16).
- [ ] `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`; `rm -rf .next && pnpm build`.
- [ ] Self-review of the whole branch diff against the spec and the Review Focus (owner rule: no review agents); fix findings test-first.
- [ ] Docs: CHANGELOG entry, DATABASE_SCHEMA migration rows ("Not yet applied to live"), ARCHITECTURE decision row (costing kept apart from allergen records), COMPLIANCE_CHECKLIST note (no new personal data; prices are business data), CLAUDE.md suite count, ROADMAP + checklist artifact tick only after live.
- [ ] Leak check; push both branches; ask the owner to approve applying the two migrations live, then live suites (recipe_costing, catalogue, table_grants), advisors, browser check at 360/1440 light/dark with no writes on live.
