# Martyn's Law readiness pack Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (owner rule: no subagents). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A per-site Martyn's Law (standard tier) page with a capacity check, four procedure SOPs, staff awareness counts, drill checklists with due dates, an SIA notification log and a readiness list. It never claims compliance.

**Architecture:**
- **Two new tables, written only through functions:**
  - `mlaw_sites`, one row per site, holding the capacity and the links to the pack's SOPs and checklists;
  - `mlaw_sia_notices`, the SIA notification log.
- **The pack's SOPs and drill checklists are ordinary records.** They are created by the signed-in user through the existing paths (SOP insert, `save_checklist_template`), so the existing RLS checks them.
- **`mlaw_readiness()`** reports the counts for the page.
- **The Action Centre** gets a `mlaw_drill_due` item.

**Tech Stack:** Postgres/Supabase (RLS, security definer functions), Next.js 16 App Router, next-intl, Zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-martyns-law-readiness-design.md`

## Global Constraints

- Module `regulatory_intelligence`. New permission `regulatory.protect` for owner, admin, general_manager and manager: in a migration, in `src/core/permissions.ts` and with a `permissionGroups` label.
- Tier thresholds:
  - under 200: `below`;
  - 200–799: `standard`;
  - 800 or more: `enhanced` ("not covered by this pack; take specialist advice").
- Capacity must be a whole number from 1 to 100000. The capacity note is 1–200 characters.
- Drill interval: 3, 6 or 12 months; default 6.
- Words never used in the UI: "compliant", "complies", "meets the law", "safe". Use "steps you have recorded".
- Always show: "A guide, not legal advice." and "Not yet in force. Expected spring 2027 at the earliest; the date is not confirmed."
- SIA notice reasons: `became_responsible`, `details_changed`, `no_longer_responsible`. The note is 0–300 characters. The app never contacts the SIA.
- Drills record a number of people, never names.
- British English. Every string goes in `src/messages/en-GB.json`.
- Definer functions use `set search_path = ''`.
- Policies use the set-based `private.rls_*` helpers.

## Review Focus

1. **A user without `sops.edit` or `checklists.manage` creates the pack.** The action must fail cleanly before anything is written, with nothing half-created. Task 4 checks both permissions first.
2. **Creating the pack twice for the same site.** No second set of SOPs or checklists. `mlaw_link_pack` refuses when links already exist (Task 1, test M8).
3. **A linked SOP or checklist is archived or deleted later.** The readiness list shows it as missing; it must not crash. Readiness uses left joins (Task 1, test M11).
4. **A site with nobody assigned.** The awareness count shows 0 of 0, not an error or division by zero (Task 3 Vitest).
5. **A drill completed at a different site using the same organisation-wide template.** It must not count for this site. Templates are created per site, and readiness filters runs by `location_id` (Task 1, test M10).

---

### Task 1: Database: permission, tables, functions, SQL suite

**Files:**
- Create: `supabase/tests/martyns_law_test.sql`, `supabase/migrations/20261218200000_martyns_law.sql`

**Interfaces:**
- Produces:
  - `public.mlaw_sites`:
    - `location_id` pk; `organisation_id`;
    - `expected_capacity int null`; `capacity_note text null`;
    - `drill_every_months smallint default 6 check in (3,6,12)`;
    - `sop_ids uuid[] default '{}'`; `drill_template_ids uuid[] default '{}'` (order: evacuation, invacuation, lockdown, communication);
    - `pack_created_at timestamptz null`; `updated_at`; `updated_by`.
  - `public.mlaw_sia_notices`: `id`, `organisation_id`, `location_id`, `notified_on date` (not in the future), `reason text`, `note text null`, `created_at`, `created_by`.
  - `public.mlaw_save_site(p_org uuid, p_location uuid, p_capacity int, p_note text, p_drill_months int) returns void`.
  - `public.mlaw_link_pack(p_org uuid, p_location uuid, p_sop_ids uuid[], p_template_ids uuid[]) returns void`. Each array must have exactly 4 ids, all belonging to the organisation. It raises 22023 if the pack is already linked. It also links to an org obligation whose item title is 'Terrorism (Protection of Premises) Act 2025', when one exists: `reg_control_links` rows of kind `sop` and `checklist_template`, with `on conflict do nothing`.
  - `public.mlaw_record_notice(p_org uuid, p_location uuid, p_notified_on date, p_reason text, p_note text) returns uuid`.
  - `public.mlaw_readiness(p_org uuid)` returns table:
    - `location_id`, `location_name`, `expected_capacity`, `capacity_note`, `drill_every_months`, `pack_created_at`;
    - `procedure smallint` (0–3), `sop_id`, `sop_published boolean`;
    - `aware int`, `staff int`;
    - `template_id`, `last_drill_on date`;
    - `last_notice_on date`, `last_notice_reason text`.

    It returns one row per site and procedure; sites without a pack get one row with a null procedure. `staff` counts active memberships with an `employee_assignments` row at the site. `aware` counts how many of those users have `sop_acknowledgements` on the document's current published version. `last_drill_on` is the latest `completed_at` (Europe/London date) of runs of that template at that site.
- All functions are security definer and check `private.can_reg(p_org, 'regulatory.protect')` (and site access via `private.can_access_location`). They raise 42501 for permission and 22023 for invalid input.
- Errors: 42501 permission; 22023 invalid.

- [ ] **Step 1: Write the failing suite `martyns_law_test.sql`** (a self-rolling-back `do` block in the style of `new_starters_test.sql`, with grants inserted before modules are switched on). Tests:
  - M1: anon has no grants on either table or function.
  - M2: a manager in org A cannot read org B's rows.
  - M3: staff without `regulatory.protect` cannot read or save.
  - M4: no direct insert or update for `authenticated`.
  - M5: save site, then capacity and note are stored.
  - M6: capacity 0 or 100001 gives 22023; drill months 5 gives 22023.
  - M7: link pack with 3 ids gives 22023; ids from another org give 22023.
  - M8: second link gives 22023.
  - M9: readiness reports `aware` = 1 of `staff` = 2 after one acknowledgement.
  - M10: a completed run at another site does not set `last_drill_on`.
  - M11: an archived SOP gives `sop_published` = false, with no error.
  - M12: notice with a future date gives 22023; a valid notice shows in `last_notice_on`.
  - M13: link creates `reg_control_links` when the obligation exists.
  - M14: the module switched off means saves raise 42501.

  The suite raises `'MARTYNS LAW TESTS PASSED (14/14)'`.
- [ ] **Step 2:** Run `scripts/db-local/up.sh --migrate && scripts/db-local/test.sh martyns_law_test`. Expected: FAIL (relation `mlaw_sites` does not exist).
- [ ] **Step 3: Write the migration.** Permission inserts as in `20261218190000_new_starters.sql` (module key `regulatory_intelligence`). Tables, RLS select policies like `reg_licences` but with `regulatory.protect`. Revoke direct writes. Indexes on every foreign key. Comments.
- [ ] **Step 4:** Run `scripts/db-local/test.sh martyns_law_test catalogue_test table_grants_test`. Expected: 14/14, 8/8, 3/3.
- [ ] **Step 5:** Commit: "Martyn's Law: tables, functions and SQL suite".

### Task 2: Action Centre item `mlaw_drill_due`

**Files:**
- Create: `supabase/migrations/20261218200100_martyns_law_attention.sql`
- Modify: `supabase/tests/martyns_law_test.sql` (M15)
- Modify the kind maps: `src/modules/action-centre` AREA_OF (`compliance` or the existing regulatory area key), `src/core/needs-you.ts` AREA_OF_KIND, the areas plan, and the messages label "Martyn's Law drill due".

**Interfaces:**
- Consumes: `mlaw_sites` and `checklist_runs` from Task 1.
- Produces: kind `mlaw_drill_due`, one per site and procedure. It is raised when the pack exists and the last drill (or `pack_created_at` if there has been none) is more than `drill_every_months` ago. Priority 3. It links to `/regulatory/martyns-law`.

- [ ] **Step 1:** Add M15 to the suite: a pack created 7 months ago with no drill gives one `mlaw_drill_due` item per procedure (4) from `private.action_items_for(org, null)` for a holder of `regulatory.protect`. The suite now expects 15/15.
- [ ] **Step 2:** Run it. Expected: FAIL at M15.
- [ ] **Step 3: Write the migration.** Copy the current `private.action_items_for` from `20261218190100_new_starters_attention.sql` and add the block before `order by 2, 5 nulls last;`. Add the kind to the app maps. Add a Vitest assertion in the existing kind-map test that the kind has an area.
- [ ] **Step 4:** Run `scripts/db-local/test.sh martyns_law_test action_centre_test action_centre_speed_test new_starters_test` and `pnpm test src/core`. Expected: all pass, 15/15.
- [ ] **Step 5:** Commit.

### Task 3: Pure logic and templates

**Files:**
- Create: `src/modules/regulatory/martyns-law.ts`, `src/modules/regulatory/martyns-law.test.ts`, `src/modules/regulatory/martyns-law-templates.ts`

**Interfaces:**
- Produces:
  - `PROCEDURES = ["evacuation","invacuation","lockdown","communication"] as const`.
  - `tierFor(capacity: number | null): "unknown" | "below" | "standard" | "enhanced"`.
  - `drillDue(last: string | null, packCreated: string | null, months: 3|6|12, today: string): { dueOn: string | null; overdue: boolean }`. Dates are ISO `YYYY-MM-DD`; `dueOn` is null when there is no pack.
  - `awareness(aware: number, staff: number): { aware: number; staff: number; all: boolean }`. When `staff` is 0, `all` is false.
  - `PACK_TEMPLATES: Record<Procedure, { sopTitle: string; sopBody: string; drillName: string; drillItems: { kind: "check"|"number"|"text"; label: string; required: boolean }[] }>`.

- [ ] **Step 1: Write the tests:**
  - `tierFor(null)` is "unknown"; 199 is "below"; 200 and 799 are "standard"; 800 is "enhanced".
  - `drillDue(null, "2026-06-01", 6, "2026-12-18")` gives `{dueOn:"2026-12-01", overdue:true}`.
  - `drillDue("2026-11-02", "2026-06-01", 6, "2026-12-18")` gives `{dueOn:"2027-05-02", overdue:false}`.
  - `awareness(0,0).all === false`.
  - No template text matches `/complian|complies|meets the law|\bsafe\b/i`.
  - Every drill has a `number` item "Number of people taking part".
- [ ] **Step 2:** Run `pnpm test src/modules/regulatory/martyns-law`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement.** Template bodies are short Markdown. Each says "Adapt this to your venue". Each uses the factsheet definition of its procedure, plus who decides, how staff are told, where to go, and how to stand down.
- [ ] **Step 4:** Run the tests again. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 4: Server actions

**Files:**
- Create: `src/modules/regulatory/martyns-law-actions.ts`, `src/modules/regulatory/martyns-law-schemas.ts`, `src/modules/regulatory/martyns-law-actions.test.ts`
- Modify: `src/core/permissions.ts` (+ `regulatory.protect`), `src/lib/supabase/database.types.ts` (two tables with `Insert`/`Update: never`, four rpcs)

**Interfaces:**
- Consumes: the Task 1 rpcs and Task 3 `PACK_TEMPLATES`.
- Produces three actions:
  - `saveMlawSite(_, fd)`: fields `locationId`, `capacity`, `note`, `drillMonths`.
  - `createMlawPack(_, fd)`: field `locationId`.
  - `recordSiaNotice(_, fd)`: fields `locationId`, `notifiedOn`, `reason`, `note`.

  All use `runAction` (module `regulatory_intelligence`, permission `regulatory.protect`, Zod). 22023 maps to `invalidInput()`.
- `createMlawPack` order:
  1. Check `can(ws,"sops.edit") && can(ws,"checklists.manage")`; otherwise return a forbidden result.
  2. Check `mlaw_readiness` shows no pack for the site; otherwise return invalid input.
  3. Create 4 SOP documents with draft versions: `requires_acknowledgement` true, `target_location_ids` = [site].
  4. Create 4 templates with `save_checklist_template`: location = site, category `safety`, frequency `on_demand`.
  5. Call `mlaw_link_pack`.
  6. If any step fails, archive what was created (SOP `archived_at`, template archive) and return the error.

- [ ] **Step 1: Write Vitest tests for the Zod schemas.** Capacity "abc" is rejected; 100001 is rejected; drillMonths "6" is accepted and "5" rejected; reason "other" is rejected; a note of 301 characters is rejected; a future `notifiedOn` is rejected using Europe/London today.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the schemas and actions, the permission key, the types and the `permissionGroups` label.
- [ ] **Step 4:** Run `pnpm typecheck && pnpm test src/modules/regulatory`. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 5: Page, entry point, messages, help

**Files:**
- Create: `src/app/app/[orgSlug]/regulatory/martyns-law/page.tsx` and components in `src/modules/regulatory/components/martyns-law-*.tsx`
- Modify: the regulatory page (a link card beside Licences, shown when `can(ws,"regulatory.protect")`), `src/messages/en-GB.json` (`regulatory.martynsLaw.*`), help guide for the page.

**Interfaces:**
- Consumes: `mlaw_readiness`, the Task 3 helpers and the Task 4 actions.
- Produces: the page with a site picker (`getCurrentProperty`) and the following cards:
  - status banner (not in force; guide, not legal advice);
  - capacity form with tier message, plus Events room capacities (`ev_spaces`) as a hint;
  - "Create the procedures and drills" button, or the four procedure rows. Each row shows the SOP status link, "aware x of y", last drill and due date with an overdue badge, and a "Start drill" link to the checklist;
  - SIA log form and last entry.
  The page checks `requireModule` and the permission; without them it returns notFound.

- [ ] **Step 1:** `pnpm typecheck && pnpm lint`. Expected: clean.
- [ ] **Step 2: Browser check** with the Node Playwright script against `pnpm start`, signed in as the demo owner. 360 px and 1440 px, light and dark: 0 axe violations, no sideways scrolling, banner text present, no word from the banned list in `document.body.innerText`. Read-only on live: don't press create.
- [ ] **Step 3:** Commit.

### Task 6: Verify, docs, push, ask before live

- [ ] Run `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, then `rm -rf .next && pnpm build`, then `scripts/db-local/test.sh` (all suites). Expected: everything passes.
- [ ] Update the docs:
  - CHANGELOG;
  - DATABASE_SCHEMA migration rows ("Not yet applied to live");
  - ARCHITECTURE decision row;
  - COMPLIANCE_CHECKLIST: a new item for verifying the Act's text and SIA guidance before launch ☐;
  - CLAUDE.md suite list `martyns_law_test.sql` (15/15);
  - ROADMAP line 93 stays open until live.
- [ ] Self-review the whole diff against the spec (no subagents). Run the leak check. Commit, and push both branches fast-forward only.
- [ ] Ask the owner to approve applying both migrations to live.
