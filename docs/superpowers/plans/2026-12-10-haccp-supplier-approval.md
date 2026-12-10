# HACCP plan builder and supplier approval: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> **Owner's rule for this repository:** no agents. Execute inline with superpowers:executing-plans; the final review is a self-review.

**Goal:** One shared supplier list with Food safety approval, documents and review dates; deliveries picked from that list with a warning for unapproved suppliers; a per-property HACCP plan builder (7 principles, catering template by nation, versions, review, monitoring from existing records); a "HACCP and suppliers" report; all ready for the AI Core.

**Architecture:** Stock's `st_suppliers` becomes core `public.suppliers` (same ids). Food safety adds append-only status history and documents on top, and `fs_deliveries` gains `supplier_id`. HACCP plans are proper tables (plan → version → step → hazard / CCP → record links), written only through SECURITY DEFINER functions. A published version is immutable. Business events come from triggers. Two read-only AI tools are added. A new Action Centre branch and a daily sweep raise review and expiry items.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, next-intl en-GB, Supabase Postgres 17 with RLS, Vitest, Playwright, the report framework in `src/modules/reporting/reports`.

**Spec:** `docs/superpowers/specs/2026-12-10-haccp-supplier-approval-design.md` (approved by the owner 10/12/2026). Legal facts L1–L10 are in its section 2.

## Global Constraints

- **Wording:**
  - Never say "compliant", "approved by", "safe" or "legally approved".
  - Supplier approval is "your record of your checks".
  - The template note reads: "Starting point: adapt every line to your kitchen."
- **Defaults:**
  - Review periods are 12 months for plans and suppliers. Warnings start 30 days before.
  - The unapproved-delivery reason is 3–500 characters.
- **Supplier statuses:** `not_assessed` (default, including every moved Stock supplier), `approved`, `conditional` (condition text 3–500 required), `suspended` (reason 3–500 required).
- **Hazard types:** `microbiological`, `chemical`, `physical`, `allergen`.
- **Nations:** `england`, `wales`, `northern_ireland`, `scotland`.
- **Template limits:**
  - chilled storage: "8 °C or below (aim for 5 °C or below)" in England, Wales and NI; "kept in a refrigerator or cool place (aim for 5 °C or below)" in Scotland;
  - hot holding: 63 °C or above;
  - reheating (Scotland only): core 82 °C, or as hot as possible where 82 °C would spoil the food;
  - cooking: core 75 °C or an equivalent time/temperature (verify first, Task 5).
- **Business events:** `haccp.version_published`, `haccp.review_triggered`, `supplier.status_changed`, `supplier.document_expiring`, `delivery.unapproved_supplier`. Payloads hold ids, codes, dates and counts only.
- **AI tools:** `haccp_plan_status` (operational, `food_safety.record`, modules `food_safety`, min level `department`) and `suppliers_attention` (operational, `food_safety.manage`, modules `food_safety`, min level `department`). Both are Level 1, read-only, and never send supplier contact details.
- **CLAUDE.md, in full:**
  - British English and en-GB messages; RLS with set-based helpers; explicit grants.
  - SECURITY DEFINER functions use `search_path = ''`.
  - Private bucket with paths starting with the org id; signed URLs.
  - `fetchAll` for anything that can pass 1,000 rows.
  - Never edit an applied migration.
  - Run SQL suites on the local harness. On live: only the touched suites plus catalogue and table_grants, one at a time, and only after the owner's permission.
- **Repository workflow:**
  - Push to both branches, fast-forward only.
  - Run the leak check before every commit.
  - Migrations are numbered after `20261213000900`.

## Review Focus

1. **A supplier with the same name in two places** (Stock list and old free-text deliveries, different case or spaces). The backfill links only a single case-insensitive trimmed match and leaves the rest unlinked. → Task 2 test S9.
2. **A delivery recorded offline before a supplier was suspended, synced after.** The server re-checks the status at insert and stores `supplier_status_at_delivery`. A missing reason then gets the normal "reason needed" error, so the queued item stays and asks again rather than being lost. → Task 2 test S7 and Task 7 Vitest.
3. **Editing while someone else publishes.** Publishing a draft that was already published, or saving into a published version, must fail with a clear message, never change published rows. → Task 3 tests H4 and H5.
4. **A property with no plan, or a plan whose CCP links point at archived equipment.** The status, report and AI tool show "no plan" or the link as "(archived)" without erroring. → Task 3 test H9 and Task 9 Vitest.
5. **A member without `food_safety.manage` guessing a supplier document path.** The storage policy refuses both reading and listing. → Task 2 test S8.

---

### Task 1: Core supplier list (move Stock's suppliers)

**Files:**
- Create: `supabase/migrations/20261213001000_core_suppliers.sql`, `supabase/tests/haccp_suppliers_test.sql` (part A, cases S1–S4)
- Modify:
  - `src/modules/stock/data.ts` and the Stock pages that read `st_suppliers`: `stock/suppliers/page.tsx`, `stock/suppliers/[supplierId]/page.tsx`, `stock/order/page.tsx`, `stock/items/new/page.tsx`, `stock/items/[itemId]/page.tsx`
  - `src/lib/supabase/database.types.ts`: hand-edit now; regenerate with `pnpm db:types` after the live apply
- Keep green: `supabase/tests/stock_test.sql` (12/12), `catalogue_test.sql`, `table_grants_test.sql`

**Interfaces:**
- **Produces table `public.suppliers`:**
  - Columns: `id, organisation_id, name, address (≤300), contact_name, phone, email, account_ref, order_days, notes, archived_at, created_by, created_at, updated_at`.
  - Constraints: `unique (id, organisation_id)` and a unique `lower(btrim(name))` per org.
- **Produces `private.can_read_suppliers(org)`:** set-based form `private.rls_supplier_orgs()`, returning the orgs where the caller is a member of `food_safety` or `stock`.
- **Keeps:** `public.st_save_supplier(...)` and `public.st_set_supplier_archived(...)` with the same signatures, rewritten against `public.suppliers` and accepting `stock.manage` **or** `food_safety.manage`.
- **Adds `p_address text default null`** as the last argument of `st_save_supplier` (a new overload is not allowed; drop and recreate with grants).

- [ ] **Step 1: Write suite part A**
  - **S1:** an org-A member can't read org-B suppliers.
  - **S2:** anon has no rights on `suppliers`.
  - **S3:** with only Food safety switched on, a `food_safety.record` member can read suppliers; with neither module on, they can't.
  - **S4:** moved ids are preserved. A supplier inserted in the old shape before the move migration keeps its id, and `st_items.supplier_id` and `st_movements.supplier_id` still resolve. Test this by applying the move inside the suite's fixture order on the local harness.
  - The final line raises `HACCP SUPPLIERS TESTS PASSED (%/n)`.
- [ ] **Step 2: Run it and watch it fail.** Run: `scripts/db-local/test.sh haccp_suppliers_test`. Expected: FAIL (relation `public.suppliers` does not exist).
- [ ] **Step 3: Write the migration.**
  - `alter table public.st_suppliers rename to suppliers`. Renaming keeps the ids, foreign keys, audit trigger and data.
  - Add `address`.
  - Rename the indexes and constraints to `suppliers_*`.
  - Replace the select policy with `organisation_id in (select private.rls_supplier_orgs())`.
  - Recreate `st_save_supplier` and `st_set_supplier_archived` against the new name with the widened permission.
  - Add a header comment explaining the move.
- [ ] **Step 4: Update the Stock code** from `st_suppliers` to `suppliers`, and the types file.
- [ ] **Step 5: Run the checks.**
  - Run: `scripts/db-local/test.sh haccp_suppliers_test stock_test catalogue_test table_grants_test`. Expected: all PASSED.
  - Run: `pnpm exec next typegen && pnpm exec tsc --noEmit && pnpm test src/modules/stock`. Expected: clean, pass.
- [ ] **Step 6: Commit** with the message "feat(suppliers): one supplier list in the core platform".

### Task 2: Supplier approval, documents and the delivery link (database)

**Files:**
- Create: `supabase/migrations/20261213001100_fs_supplier_approval.sql`
- Modify: `supabase/tests/haccp_suppliers_test.sql` (cases S5–S11)
- Keep green: `food_safety_test.sql` (12/12), `food_safety_5c_test.sql` (9/9), `business_events_test.sql` (14/14)

**Interfaces:**
- **Produces table `public.fs_supplier_statuses`** (append-only):
  - `id, organisation_id, supplier_id, status, condition_text, reason, la_registered (bool null), hygiene_rating (text ≤10: '0'–'5', 'pass', 'improvement_required', 'awaiting', 'exempt'), rating_checked_on date, certification text ≤200, certification_expires_on date, has_food_safety_system bool null, products text ≤500, notes ≤1000, review_due_on date, set_by, set_at`.
  - No update or delete grants or policies.
  - The current status is the latest row per supplier. A supplier with no row is `not_assessed`.
- **Produces view `public.fs_supplier_current`** (`security_invoker`): one row per supplier with `status` (coalesced to `not_assessed`), `review_due_on`, `docs_expired` (count), `docs_expiring_30` (count).
- **Produces `public.fs_set_supplier_status(p_organisation_id uuid, p_supplier_id uuid, p_status text, p_details jsonb) returns uuid`:**
  - Needs `food_safety.manage`.
  - Enforces the condition and reason rules.
  - `review_due_on` defaults to `current_date + interval '12 months'` for approved and conditional.
- **Produces table `public.fs_supplier_documents`:** `id, organisation_id, supplier_id, doc_type ('certificate','insurance','specification','other'), title ≤120, path, expires_on date null, expiry_event_sent_on date null, uploaded_by, uploaded_at`.
- **Produces functions:** `public.fs_add_supplier_document(p_org, p_supplier, p_doc_type, p_title, p_path, p_expires_on) returns uuid` and `public.fs_remove_supplier_document(p_org, p_document_id) returns void`, both needing `food_safety.manage`.
- **Produces private bucket `supplier-docs`:** 10 MB; PDF, JPEG, PNG, WebP; paths `<org_id>/<supplier_id>/<uuid>.<ext>`. Read needs `food_safety.manage`; insert needs `food_safety.manage`.
- **Alters `fs_deliveries`:** adds `supplier_id uuid null` with an FK to `suppliers (id, organisation_id)`, `supplier_status_at_delivery text null`, `unapproved_reason text null (≤500)`, plus insert grants on the three.
  - The before-insert trigger extension, `private.fs_delivery_supplier_check()`:
    - when `supplier_id` is set, copy the supplier name into `supplier_name`;
    - set `supplier_status_at_delivery`;
    - if the status is not approved/conditional, or the supplier has an expired document, require `unapproved_reason` of 3+ characters (error code `P0001`, message `unapproved_reason_required`).
- **Business events** (triggers via `private.emit_business_event`):
  - `supplier.status_changed {supplier_id, from, to}`
  - `delivery.unapproved_supplier {delivery_id, supplier_id, status}`
  - Extend the `business_events` kind check if the existing constraint lists kinds (it validates a pattern at line 32 and per-kind payload rules at lines 129–160; add payload rules in the same style).
- **Retention (spec §6):** copy the latest `public.fs_purge_expired(p_org, p_dry_run)` and add `fs_supplier_documents` (and their storage objects) whose `uploaded_at` is older than the food-safety retention period **and** whose `expires_on` is more than 12 months ago (or null). Status history is kept with the supplier. Suite case S11: a document that expired 6 months ago is not purged, even when uploaded beyond the retention period.
- **Backfill:** set `fs_deliveries.supplier_id` where exactly one supplier in the org matches `lower(btrim(supplier_name))`. Where no supplier matches but a name occurs, create the supplier (`not_assessed`) only if no case-insensitive duplicate exists.

- [ ] **Step 1: Add the suite cases.**
  - **S5:** a `food_safety.record` member can't call `fs_set_supplier_status`; a manager can.
  - **S6:** an update or delete on `fs_supplier_statuses` is refused.
  - **S7:**
    - a delivery for a suspended supplier without a reason → error `unapproved_reason_required`;
    - with a reason → inserted, and `supplier_status_at_delivery = 'suspended'`;
    - one `delivery.unapproved_supplier` event.
  - **S8:** a storage select on `supplier-docs` by a non-manager returns nothing.
  - **S9:** backfill: two suppliers 'Fresh Co' and ' fresh co ' can't both exist; a delivery named 'FRESH CO' links to the single match.
  - **S10:** a direct insert into `business_events` by a signed-in user is refused.
  - **S11:** the retention rule above.
- [ ] **Step 2: Run and watch it fail.** Run: `scripts/db-local/test.sh haccp_suppliers_test`. Expected: FAIL at S5.
- [ ] **Step 3: Write the migration** exactly to the Interfaces above. Header comment; set-based policies.
- [ ] **Step 4: Run the checks.** Run: `scripts/db-local/test.sh haccp_suppliers_test food_safety_test food_safety_5c_test business_events_test catalogue_test table_grants_test`. Expected: all PASSED.
- [ ] **Step 5: Commit** with the message "feat(food-safety): supplier approval, documents and delivery link (database)".

### Task 3: HACCP plans (database)

**Files:**
- Create: `supabase/migrations/20261213001200_fs_haccp.sql`
- Modify: `supabase/tests/haccp_suppliers_test.sql` (cases H1–H10)

**Interfaces:**
- **Tables** (all with `organisation_id`, RLS read = `food_safety` member with `food_safety.record` or `.manage` at that property, via the set-based location helper; no direct writes):
  - `fs_haccp_plans`: `id, organisation_id, location_id unique, nation, created_at`
  - `fs_haccp_versions`: `id, plan_id, version_no, status ('draft','published','superseded'), scope text, team_member_ids uuid[], guide ('sfbb','cooksafe','safe_catering','none'), prerequisites jsonb, review_due_on date, published_by, published_at, created_by, created_at`. One draft per plan at most (partial unique index).
  - `fs_haccp_steps`: `id, version_id, position int, name ≤120, description ≤1000`
  - `fs_haccp_hazards`: `id, step_id, hazard_type, description ≤500, control_measure ≤500`
  - `fs_haccp_ccps`: `id, step_id unique, critical_limit ≤300, limit_value numeric null, limit_unit text null ('°C','minutes','hours','pH','other'), monitoring ≤500, frequency ≤120, responsible ≤120, corrective_action ≤500, verification ≤500`
  - `fs_haccp_ccp_links`: `id, ccp_id, link_type ('equipment','cleaning_task','deliveries'), equipment_id null, cleaning_task_id null`, with a check that the type matches the id
  - `fs_haccp_changes`: `id, plan_id, change_kind ('dish','supplier','equipment','process','other'), note ≤500, recorded_by, recorded_at`
- **Functions** (SECURITY DEFINER, `food_safety.manage` unless noted, `search_path = ''`):
  - `public.fs_haccp_start(p_org uuid, p_location uuid, p_nation text, p_draft jsonb) returns uuid`: creates the plan and draft v1 from the client's template JSON. Fails if the plan exists.
  - `public.fs_haccp_save_draft(p_org uuid, p_version uuid, p_draft jsonb) returns void`: replaces the draft's header, steps, hazards, CCPs and links in one transaction. Fails with `version_not_draft` unless the status is draft. Validates every link id belongs to the org and property.
  - `public.fs_haccp_publish(p_org uuid, p_version uuid, p_review_due_on date default null) returns void`: draft → published (review defaults to +12 months), previous published → superseded. Needs at least 1 step. Fails with `version_not_draft` when re-published.
  - `public.fs_haccp_new_draft(p_org uuid, p_plan uuid) returns uuid`: copies the current published version into a new draft. Fails if a draft exists (returns the existing id instead).
  - `public.fs_haccp_record_change(p_org uuid, p_plan uuid, p_kind text, p_note text) returns uuid`: needs `food_safety.manage`.
  - `public.fs_haccp_ccp_monitoring(p_org uuid, p_version uuid, p_from date, p_to date) returns table (ccp_id uuid, expected int, recorded int, out_of_range int, missed_cleaning int, rejected_deliveries int)`: set-based over `fs_temperature_logs`, `fs_cleaning_signoffs` (the `cleaningPeriods` rules in `src/modules/reporting/reports/due.ts` mirrored in SQL, or the existing `private.fs_period_start`) and `fs_deliveries`. Needs `food_safety.record`.
- **Immutability:** a trigger on the versions, steps, hazards, CCPs and links tables refuses update or delete when the version's status is not draft (except the status move published → superseded inside `fs_haccp_publish`).
- **Events:**
  - `haccp.version_published {plan_id, version_no, steps, ccps}` (trigger on status → published)
  - `haccp.review_triggered {plan_id, change_kind}` (trigger on `fs_haccp_changes` insert)

- [ ] **Step 1: Add the suite cases.**
  - **H1:** cross-tenant reads return 0.
  - **H2:** anon has nothing.
  - **H3:** a record-only member can read but `fs_haccp_save_draft` raises.
  - **H4:** saving into a published version raises `version_not_draft`.
  - **H5:** publishing twice raises `version_not_draft`.
  - **H6:** publishing v2 makes v1 `superseded`, and v1's steps are unchanged.
  - **H7:** a direct update of a published step is refused.
  - **H8:** one `haccp.version_published` event per publish.
  - **H9:** monitoring for a CCP linked to an archived fridge returns a row with expected 0 and no error.
  - **H10:** a second draft for the same plan is not created; `fs_haccp_new_draft` returns the existing draft.
- [ ] **Step 2: Run and watch it fail.** Run: `scripts/db-local/test.sh haccp_suppliers_test`. Expected: FAIL at H1.
- [ ] **Step 3: Write the migration** to the Interfaces.
- [ ] **Step 4: Run the checks.** Run: `scripts/db-local/test.sh haccp_suppliers_test catalogue_test table_grants_test`. Expected: PASSED.
- [ ] **Step 5: Commit** with the message "feat(food-safety): HACCP plans, versions and monitoring (database)".

### Task 4: Action Centre, expiry sweep, download log, AI Core registration (database + core code)

**Files:**
- Create: `supabase/migrations/20261213001300_fs_haccp_attention.sql`
- Modify:
  - `src/core/events/types.ts`: the 5 kinds with their payload types
  - `src/core/export-audit.ts`: kind `haccp`
  - `supabase/tests/export_audit_test.sql`: E14, total 14
  - `supabase/tests/haccp_suppliers_test.sql`: A1–A4
  - `src/core/ai/tools/operational.ts`, `src/core/ai/tools/registry.ts`
  - the Action Centre kind labels in `src/messages/en-GB.json`
- Keep green: `action_centre_test.sql`, `action_centre_speed_test.sql` (8/8), `ai_core_test.sql` (21/21), `ai_tool_level_modules_test.sql` (6/6)

**Interfaces:**
- **`private.action_items_for(org, kinds)`:** copy the latest definition from `20261211000000_action_centre_prologue.sql` exactly and add these kinds:
  - `haccp_no_plan` (severity 2): property with Food safety and no published plan
  - `haccp_review_due` (2 when ≤30 days, 1 when overdue)
  - `haccp_change_recorded` (2): a change after the current version was published
  - `supplier_review_due` (2 / 1 overdue)
  - `supplier_document_expiring` (2 / 1 expired)
  - `delivery_unapproved_supplier` (2): last 7 days
  - Each is gated by `v_m_food_safety` and `food_safety.manage`, except `haccp_no_plan`, which also shows to `food_safety.record`.
  - Links: `/food-safety/haccp?location=…`, `/food-safety/suppliers/<id>`, `/food-safety/deliveries`.
- **`private.fs_supplier_doc_sweep()`:** emits `supplier.document_expiring` once per document. It sets `expiry_event_sent_on` when within 30 days of expiry and the column is null. It is scheduled as cron job `supplier-docs-sweep` daily at `17 3 * * *` (UTC).
- **`log_export`:** copy the latest definition (`20261213000900`) and add kind `haccp` (food_safety + `food_safety.record`).
- **`private.ai_core_tools`:** rows for `haccp_plan_status` (modules `{food_safety}`, permission `food_safety.record`) and `suppliers_attention` (modules `{food_safety}`, permission `food_safety.manage`), both operational, level 1, min level department.
- **TypeScript:**
  - `haccpPlanStatusTool` returns `{ properties: [{ property, version_no|null, published_on|null, review_due|null, review_overdue: boolean, ccps: number, monitoring_problems_7d: number }] }`.
  - `suppliersAttentionTool` returns `{ not_assessed: number, suspended: number, review_due: [{ supplier, due }], documents_expiring: [{ supplier, doc_type, expires }], unapproved_deliveries_30d: number }`.
  - Supplier = business name only.

- [ ] **Step 1: Write the tests first.**
  - **A1:** a manager sees `haccp_no_plan` for a property without a plan; a staff member without food-safety permissions doesn't.
  - **A2:** a supplier document expiring in 10 days produces `supplier_document_expiring`.
  - **A3:** `fs_supplier_doc_sweep()` run twice emits one event.
  - **A4:** the action centre speed suite still passes.
  - **E14:** an owner logs `haccp`; a time.manage-only role is refused.
  - **Vitest:** the registry test keeps code and SQL modules equal (it exists already, so it fails until both sides are added). The tool tests assert that no `contact_name`, `email` or `phone` key appears in the output.
- [ ] **Step 2: Run and watch it fail.**
  - Run: `scripts/db-local/test.sh haccp_suppliers_test export_audit_test`. Expected: FAIL.
  - Run: `pnpm test src/core/ai`. Expected: FAIL.
- [ ] **Step 3: Write the migration and code.**
- [ ] **Step 4: Run the checks.**
  - Run: `scripts/db-local/test.sh haccp_suppliers_test export_audit_test action_centre_test action_centre_speed_test ai_core_test ai_tool_level_modules_test business_events_test catalogue_test table_grants_test`. Expected: all PASSED.
  - Run: `pnpm test src/core`. Expected: PASS.
- [ ] **Step 5: Commit** with the message "feat(food-safety): Action Centre items, expiry sweep, AI tools for HACCP and suppliers".

### Task 5: Verify the legal text, then the catering template (pure TypeScript)

**Files:**
- Create: `src/modules/food-safety/haccp/template.ts`, `template.test.ts`, `nation.ts`, `nation.test.ts`
- Modify: `docs/superpowers/specs/2026-12-10-haccp-supplier-approval-design.md` (L8 tag), `docs/COMPLIANCE_CHECKLIST.md`

**Interfaces:**
- `export type Nation = "england" | "wales" | "northern_ireland" | "scotland"`
- `export function suggestNation(postcode: string | null): Nation | null`:
  - Scottish postcode areas: AB, DD, DG, EH, FK, G, HS, IV, KA, KW, KY, ML, PA, PH, TD, ZE.
  - BT is Northern Ireland.
  - Welsh areas are CF, LD, LL, NP, SA, SY (SY is mixed: return `null` for SY, and for CH/HR/LD border cases leave the choice to the user).
  - Everything else is England. Null or empty gives `null`.
- `export function cateringTemplate(nation: Nation): HaccpDraft`
- `export type HaccpDraft = { scope: string; guide: "sfbb"|"cooksafe"|"safe_catering"|"none"; prerequisites: { cleaning: boolean; training: boolean; pest_control: string; equipment: boolean }; steps: { name: string; description: string; hazards: { type: HazardType; description: string; control: string }[]; ccp: null | { critical_limit: string; limit_value: number|null; limit_unit: LimitUnit|null; monitoring: string; frequency: string; responsible: string; corrective_action: string; verification: string; links: { type: "equipment"|"cleaning_task"|"deliveries"; id: string|null }[] } }[] }`. This is the JSON shape passed to `fs_haccp_start` and `fs_haccp_save_draft`.

- [ ] **Step 1: Read the primary sources and record what they say.**
  - Pages: FSA cooking, cooling and reheating guidance on food.gov.uk; the four Schedule 4 texts on legislation.gov.uk; FSS CookSafe temperature control.
  - Record exact limits and dates read in `COMPLIANCE_CHECKLIST.md` as **[V]**, and update L8 in the spec.
  - If a page can't be read, keep **[S]**/**[A]** and say so in the template note.
- [ ] **Step 2: Write the tests.**
  - `cateringTemplate("scotland")` has a "Reheating" step whose CCP `limit_value` is `82`.
  - England has no 82 °C step; its reheating step has `limit_value` 75 or as Step 1 found.
  - Every nation has 11 steps in this order: Delivery, Chilled storage, Frozen storage, Dry storage, Preparation, Cooking, Cooling, Reheating, Hot holding, Chilled display, Serving.
  - The hot-holding CCP is 63 °C.
  - Chilled storage is `8` in England, Wales and NI, and `null` with the cool-place text in Scotland.
  - `suggestNation("EH1 1AA") === "scotland"`, `("BT1 1AA") === "northern_ireland"`, `("CF10 1AA") === "wales"`, `("SY1 1AA") === null`, `("SW1A 1AA") === "england"`, `(null) === null`.
- [ ] **Step 3: Run and watch it fail.** Run: `pnpm test src/modules/food-safety/haccp`. Expected: FAIL (module not found).
- [ ] **Step 4: Implement.** All copy comes from message keys (`haccp.template.*`). The template file holds keys and numbers, not prose.
- [ ] **Step 5: Run.** Run: `pnpm test src/modules/food-safety/haccp`. Expected: PASS.
- [ ] **Step 6: Commit** with the message "feat(food-safety): HACCP catering template by nation".

### Task 6: Suppliers screens

**Files:**
- Create:
  - `src/app/app/[orgSlug]/food-safety/suppliers/page.tsx` and `[supplierId]/page.tsx`
  - `src/modules/food-safety/suppliers/actions.ts`, `data.ts`, `rules.ts`, `rules.test.ts`
  - components under `src/modules/food-safety/components/suppliers/`
- Modify: the Food safety sub-navigation, `src/messages/en-GB.json` (`foodSafety.suppliers.*`)

**Interfaces:**
- **`rules.ts`:**
  - `export function supplierAttention(s: { status: SupplierStatus; review_due_on: string|null; docs: { expires_on: string|null }[] }, today: string): { reviewDue: boolean; reviewOverdue: boolean; expired: number; expiring: number; needsReason: boolean }`
  - `needsReason` is true unless the status is approved/conditional and none have expired.
- **Actions,** all through `runAction()` (workspace → module `food_safety` → permission `food_safety.manage` → Zod → RPC → revalidate):
  - `setSupplierStatus`
  - `saveSupplier`: wraps `st_save_supplier` with an address
  - `uploadSupplierDocument`: client uploads to the signed upload URL under `<org>/<supplier>/<uuid>.<ext>`, then calls `fs_add_supplier_document`
  - `removeSupplierDocument`
- **List page:** name, status badge, review due, documents, deliveries (90 days) with rejection %. Red for suspended, overdue review, expired documents, and rejection rate ≥ 20 %. Filter by status.
- **Detail page:** checks form, status history (newest first, who and when), documents with signed links (60-second expiry), and delivery history from `fs_deliveries` by `supplier_id`, using `fetchAll`.

- [ ] **Step 1: Write the `rules.test.ts` cases.**
  - approved, review in 40 days → no flags, `needsReason` false;
  - approved, review in 10 days → `reviewDue`;
  - review yesterday → `reviewOverdue`;
  - approved with one expired document → `expired: 1`, `needsReason` true;
  - `not_assessed` → `needsReason` true;
  - `conditional` → false.
- [ ] **Step 2: Run and watch it fail.** Run: `pnpm test src/modules/food-safety/suppliers`. Expected: FAIL.
- [ ] **Step 3: Implement the rules, actions, data and pages** within DESIGN_SYSTEM.md tokens and existing components.
- [ ] **Step 4: Run the checks.** Run: `pnpm test src/modules/food-safety && pnpm exec next typegen && pnpm exec tsc --noEmit && pnpm lint`. Expected: pass, clean.
- [ ] **Step 5: Commit** with the message "feat(food-safety): supplier list, approval and documents screens".

### Task 7: Delivery checks pick a supplier and warn

**Files:**
- Modify:
  - `src/modules/food-safety/actions.ts`: `recordDelivery`
  - the delivery form component under `src/modules/food-safety/components/`
  - `src/modules/food-safety/outbox.ts`
  - `src/app/app/[orgSlug]/food-safety/deliveries/page.tsx`
  - `src/modules/reporting/reports/food-detail.ts`: `buildDeliveryChecks`, with the unapproved red rule
  - messages
- Test: `src/modules/food-safety/delivery-supplier.test.ts`

**Interfaces:**
- **Schema change:** `supplierId: z.uuid().nullable()`, `supplierName` (still required when no id: a typed new name), `unapprovedReason: optionalText(500)`.
- **When `supplierId` is null and a name is typed,** call `st_save_supplier` first (creates `not_assessed`), then insert with the new id.
- **Map DB error `unapproved_reason_required`** to `t("errors.unapprovedReason")`. An offline-queued item that hits it stays in the outbox with that message, never dropped.
- **Form:** a supplier combobox from the page data, which includes `fs_supplier_current` status, so it works offline. When `supplierAttention(...).needsReason`, show the warning (`foodSafety.deliveries.unapprovedWarning`, interpolating the status) and a required reason field.
- **Report:** in `buildDeliveryChecks`, a row with `unapproved_reason` not null is red in the supplier and new "Supplier status" columns. The finding "{count} deliveries from suppliers you have not approved" counts towards `problemCount`.

- [ ] **Step 1: Write the tests.**
  - `deliveryNeedsReason("suspended", [])` is true.
  - The outbox keeps an item whose server answer is `errors.unapprovedReason`; uses the outbox's retry classifier.
  - The report builder with one unapproved row gives `problemCount` 1 and red cells on that row.
- [ ] **Step 2: Run and watch it fail.** Run: `pnpm test src/modules/food-safety/delivery-supplier src/modules/reporting`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the checks.** Run: `pnpm test src/modules/food-safety src/modules/reporting && pnpm exec tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** with the message "feat(food-safety): delivery checks pick a supplier and warn when not approved".

### Task 8: HACCP plan screens

**Files:**
- Create:
  - `src/app/app/[orgSlug]/food-safety/haccp/page.tsx`: plans per property
  - `haccp/[planId]/page.tsx`: current version, monitoring, history
  - `haccp/[planId]/edit/page.tsx`: draft builder
  - `haccp/[planId]/v/[versionNo]/page.tsx`: a past version, read-only, printable
  - `src/modules/food-safety/haccp/actions.ts`, `data.ts`, `draft.ts`, `draft.test.ts`
  - components under `src/modules/food-safety/components/haccp/`
- Modify: the Food safety sub-navigation and messages (`foodSafety.haccp.*`)

**Interfaces:**
- **`draft.ts`:**
  - `export function validateDraft(d: HaccpDraft): { ok: true } | { ok: false; errors: { path: string; key: string }[] }`. Rules: ≥1 step; names 1–120; every CCP has a critical limit, monitoring, frequency, responsible and corrective action; text lengths as Task 3.
  - `export function moveStep(d: HaccpDraft, from: number, to: number): HaccpDraft`
- **Actions** (`food_safety.manage`; Zod parses `HaccpDraft` before the RPC):
  - `startPlan(location, nation)`: builds `cateringTemplate(nation)`, calls `fs_haccp_start`
  - `saveDraft`, `publishVersion`, `newDraft`, `recordChange`
  - Map the errors `version_not_draft` and `plan_exists` to messages.
- **Builder:**
  - The step list has up/down buttons (keyboard accessible, no drag). Each step is a card with hazards (type select plus two text fields) and a "Critical control point" switch revealing the CCP fields and record links (equipment and cleaning tasks of that property, and "Delivery checks").
  - A save button, plus a warning when leaving with unsaved changes.
  - "Publish" opens a confirmation showing "You are publishing as {name}" and the review date (default +12 months, editable).
- **Plan page:**
  - The header shows the version, published by and on, the review date (red if overdue), and the guide in use.
  - The flow is a numbered list.
  - A CCP table with live monitoring (last 7 and 30 days from `fs_haccp_ccp_monitoring`), with problems in red.
  - Buttons for "Something changed" (a dialog with kind and note), "Edit (new draft)", Print, and Download, which uses the report route from Task 9.
  - Template note: "Starting point: adapt every line to your kitchen." No compliance claims.
- **Start screen** when a property has no plan: a nation picker pre-set from `suggestNation(location.postcode)`.

- [ ] **Step 1: Write the `draft.test.ts` cases.**
  - An empty steps array → error key `haccp.errors.noSteps`.
  - A CCP missing a critical limit → error at path `steps.0.ccp.critical_limit`.
  - `moveStep` swaps the order and keeps the content.
  - The template for every nation passes `validateDraft`.
- [ ] **Step 2: Run and watch it fail.** Run: `pnpm test src/modules/food-safety/haccp`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the checks.** Run: `pnpm test src/modules/food-safety && pnpm exec next typegen && pnpm exec tsc --noEmit && pnpm lint`. Expected: pass.
- [ ] **Step 5: Commit** with the message "feat(food-safety): HACCP plan builder, versions and monitoring screens".

### Task 9: "HACCP and suppliers" report and the inspection pack

**Files:**
- Create: `src/modules/reporting/reports/haccp.ts`, `haccp.test.ts`
- Modify:
  - `src/modules/reporting/reports/registry.ts`: key `haccp-suppliers`, group food-safety, `exportKind` "haccp", `usesPeriod` true, allowed = `food_safety` + `food_safety.record`
  - `src/modules/reporting/components/hub-card.tsx`: icon `ShieldCheck`
  - `src/app/app/[orgSlug]/food-safety/records/page.tsx`: inspection pack section "HACCP plan" with the current published version per property, linking to the printable version page
  - messages: `reportScreens.names.haccp-suppliers`, `reportScreens.haccp.*`, `reportsHub.cards.haccp-suppliers`

**Interfaces:**
- `export async function buildHaccpSuppliers(ctx: BuildContext): Promise<ReportFile>`, using `listReport` and `tableSection` from `list.ts`. Tables:
  1. **Plans:** property, version, published on, review due, CCPs, monitoring problems in the period. Red: no plan, review overdue, problems > 0.
  2. **CCP monitoring:** property, step, critical limit, expected, recorded, out of range, missed cleaning, rejected deliveries. Red cells where > 0 or recorded < expected.
  3. **Suppliers:** name, status, review due, documents expired or expiring. Red: suspended, not assessed, overdue, expired.
  4. **Deliveries from suppliers not approved:** date, property, supplier, status at delivery, reason. All red.
- Pure helper `export function planRowProblems(row: { versionNo: number|null; reviewDue: string|null; problems: number }, today: string): number[]` returns the red column indices.

- [ ] **Step 1: Write the tests.**
  - `planRowProblems({versionNo:null, reviewDue:null, problems:0}, "2026-12-10")` includes the version column.
  - An overdue review marks the review column.
  - `problems: 2` marks the problems column.
- [ ] **Step 2: Run and watch it fail.** Run: `pnpm test src/modules/reporting/reports/haccp`. Expected: FAIL.
- [ ] **Step 3: Implement** the builder, registry entry and inspection-pack section.
- [ ] **Step 4: Run the checks.** Run: `pnpm test src/modules/reporting && pnpm exec tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** with the message "feat(reports): HACCP and suppliers report; HACCP plan in the inspection pack".

### Task 10: Demo step, docs, full verification, e2e, live (with permission)

**Files:**
- Create:
  - `supabase/migrations/20261213001400_demo_haccp_suppliers.sql`: a demo step following the latest showcase-demo step pattern. It gives Oakmere a published Brasserie plan v1 and a draft v2, 6 suppliers (4 approved, 1 conditional, 1 suspended), an insurance document expiring in 20 days, and one delivery from the suspended supplier with a reason. Fictional data only. **Not run on live** until the owner asks for a demo rebuild.
  - `e2e/haccp-suppliers.spec.ts`: start from template → publish → new draft; set a supplier suspended → record a delivery → warning and reason → red in the report.
- Modify:
  - `CHANGELOG.md`
  - `docs/DATABASE_SCHEMA.md` (migration log rows 001000–001400)
  - `docs/AI_CORE.md` (tool table, events)
  - `docs/ARCHITECTURE.md` (decisions: core supplier list; HACCP tables; warn-not-block)
  - `docs/COMPLIANCE_CHECKLIST.md` (supplier contacts and HACCP team names as personal data; the legal items L1–L10 with tags)
  - `docs/ROADMAP.md` and the shared checklist (tick "Food safety: HACCP plan builder" and "Food safety: supplier approval")
  - `CLAUDE.md` (add `haccp_suppliers_test.sql (n/n)`, `export_audit_test.sql (14/14)`)

- [ ] **Step 1: Full local checks.**
  - Run: `scripts/db-local/up.sh --migrate && scripts/db-local/test.sh`. Expected: every suite PASSED.
  - Run: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && rm -rf .next && pnpm build`. Expected: all pass.
- [ ] **Step 2: Browser check** with my own server on port 3000, the local database or a development project. Pages: suppliers list and detail, delivery form with warning, HACCP start, builder, plan page, report, inspection pack. At 360 px and 1440 px, light and dark: no sideways scroll, 0 axe violations, 0 console errors. Remove any temporary script before committing.
- [ ] **Step 3: Self-review** of the whole diff against the spec and the Review Focus list (code-reviewer checklist), recorded as "Final review: self-review (no subagent tool)". Fix Critical and Important findings test-first.
- [ ] **Step 4: Docs** as listed. Then leak check, commit, push to both branches.
- [ ] **Step 5: Ask the owner** for permission to apply migrations 001000–001300 to live. After a yes, apply one at a time. After each: `haccp_suppliers_test`, then `catalogue_test`, `table_grants_test`, and for 001000 `stock_test`, for 001100 `food_safety_test`, for 001300 `export_audit_test` and `action_centre_speed_test`, one at a time; then `get_advisors` (security). Then `pnpm db:types` and commit the regenerated types.
- [ ] **Step 6: e2e** (only after live apply, and only that spec): `pnpm exec playwright test e2e/haccp-suppliers.spec.ts --trace off`, checking "Running 1 test". Confirm the Vercel deployment is ready. Report to the owner.
