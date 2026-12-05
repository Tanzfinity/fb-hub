# Module plans, grants and department access Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The platform admin grants modules per business (a plan bundle plus extra modules, with contract dates). Businesses switch on only granted modules and allocate operational modules to departments. All of this is enforced in the database.

**Architecture:**
- **Grants:** rows in the existing `public.subscription_entitlements`. Plan contents live in a new `public.plans` table.
- **Access rule:** lives in the existing access functions:
  - `private.module_enabled` (business level: granted and switched on);
  - `private.module_member` and `private.rls_module_orgs` (person level: plus the department rule for department-scoped modules).

  The ~155 RLS policies and the ~60 functions that already call them change behaviour without edits.
- **UI:** a new Plan card and Plans tab in Admin; a "Not in your plan" state and a Departments grid in Settings → Modules.

**Tech Stack:** Supabase Postgres 17 (RLS, `security definer` functions), Next.js 16 App Router server actions (`runAction`/`run` wrappers, Zod), next-intl (en-GB), Tailwind/shadcn components, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-module-plans-design.md`

## Global Constraints

- British English in all copy. Dates shown DD/MM/YYYY, Europe/London; stored `timestamptz` UTC.
- Exact UI copy fixed by the spec:
  - "Not in your plan"
  - "This module is not in your plan."
  - "Grant {module} first."
- Every new table: RLS on, explicit policies, explicit `GRANT`s, nothing to `anon`.
- Every new `security definer` function: `set search_path = ''`, fully qualified names.
  - Admin functions start with `perform private.require_platform_admin();`.
  - Business functions check `private.has_permission(org, 'modules.manage')`.
- RLS performance: no per-row helper calls with the row's own columns. Use set-based `private.rls_*` helpers (CLAUDE.md, SECURITY.md §1u).
- Removing a grant sets `valid_to = now()`; grants are never deleted.
- End dates include that day: `valid_to` = 00:00 Europe/London on the next day.
- Grant and plan changes never clear a business's own `disabled_at`. They only insert an `organisation_modules` row where none exists.
- People modules (`staff`, `rota`, `time_attendance`, `hr_pay`) have `department_scoped = false`. No module keys are hardcoded in functions.
- No Stripe, no payment fields, no prices.
- Remote migrations on `ydqcnuypokrdcpplzaie` are an external change. Apply them only after the owner has approved this plan, through the Supabase MCP `apply_migration`, one concern per file. Never edit an applied migration.
- Each commit:
  - `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`;
  - the demo-password grep must print 0;
  - commit message ends with the session attribution lines;
  - push to `claude/fb-hub-product-spec-21oa66`.

## Review Focus

1. **Grant ends while staff have a module page open.** The next navigation or form post gets "Page not found" or the module's normal access error, never a 500. Covered by test M14 and e2e step 5.
2. **Contract end date around the clock change.** An end date of 29/03/2027 (BST starts 28/03) gives access until 23:59 BST on 29/03. Covered by test M13 (`admin_grant_module` with `p_valid_to_date`).
3. **Module both in the plan and granted as an extra.** Removing it from the plan keeps access through the extra grant, and the reverse. Covered by test M11.
4. **Person whose only department is archived.** Treat them as having no department, so they get all switched-on modules, never none. Covered by test M9.
5. **Dependency grant ends** (Staff grant ends while HR & Pay is still granted). The refusal "Switch off … first" style applies to ending grants: ending `staff` is refused while `hr_pay` is granted. Covered by test M12.

---

### Task 1: Write the failing SQL suite

**Files:**
- Create: `supabase/tests/module_plans_test.sql`

**Interfaces:**
- Consumes: nothing new (fixtures built like `supabase/tests/platform_admin_test.sql`: `auth.users` inserts, `access_grants`, `private.platform_admins`, `public.create_organisation`).
- Produces: the contract for Tasks 2–4. The function names used here are the ones those tasks must create:
  - `public.admin_grant_plan(p_org uuid, p_plan text, p_valid_from_date date, p_valid_to_date date, p_note text) returns uuid`
  - `public.admin_grant_module(p_org uuid, p_module text, p_valid_from_date date, p_valid_to_date date, p_note text) returns uuid`
  - `public.admin_end_grant(p_grant uuid) returns void`
  - `public.admin_save_plan(p_plan text, p_name text, p_modules text[]) returns int` (returns the number of businesses on that plan)
  - `public.set_department_modules(p_org uuid, p_department uuid, p_modules text[]) returns void` (an empty array means "no restriction": it deletes the rows)

- [ ] **Step 1: Write `module_plans_test.sql`** as one self-rolling-back `do` block. On success it raises `MODULE PLANS TESTS PASSED (15/15)`. Fixture: business A (owner, a team member placed in Kitchen at property 1, a Bar member, a manager with `departments.access_all`), business B, and a platform admin. Tests:
  - **M1** `anon` has no privileges on `plans` or `department_modules`, and cannot execute any new function.
  - **M2** The owner of A cannot insert into `subscription_entitlements` or `plans`, cannot call `admin_*`, and gets `insufficient_privilege`.
  - **M3** With no grant, the owner of A switching on `stock` in `organisation_modules` raises `This module is not in your plan.`
  - **M4** After `admin_grant_module(A, 'stock', …)`:
    - an `organisation_modules` row exists with `disabled_at is null`;
    - the owner can read `stock_items` for A;
    - the owner of B cannot.
  - **M5** The owner switches `stock` off, then the admin grants it again (after `admin_end_grant`). `disabled_at` stays set, so the business's choice is kept.
  - **M6** `admin_end_grant` hides A's `stock_items` from the owner (0 rows), and the rows still exist (count as postgres equals the count before).
  - **M7** `set_department_modules(A, kitchen, '{food_safety}')`:
    - the Kitchen member reads 0 `stock_items`;
    - the Kitchen member still reads their own `shifts` (`rota` is not department-scoped);
    - the `access_all` manager reads all `stock_items`.
  - **M8** A member placed in Kitchen and Bar (Bar unrestricted) reads `stock_items`.
  - **M9** A member whose only department is archived reads `stock_items`.
  - **M10** As the Kitchen member, `public.action_items(A)` returns no item whose kind belongs to `stock`, and `public.workspace_context(slug)->'modules'` lacks `stock` while `->'org_modules'` has it.
  - **M11** `stock` is in plan `base` and also granted as an extra. After `admin_save_plan('base', 'Base plan', '{}')` the owner still reads `stock_items`; after ending the extra grant, they read 0.
  - **M12** `admin_end_grant` on the `staff` grant while `hr_pay` is granted raises `P0001`.
  - **M13** `admin_grant_module(A, 'events', current_date, '2027-03-29', null)` stores `valid_to = '2027-03-30 00:00 Europe/London'` (that is, `'2027-03-29 23:00:00+00'`).
  - **M14** With an expired grant (`valid_to` in the past, set as postgres), `private.rls_module_orgs('events')` excludes A for the owner.
  - **M15** `set_department_modules` by a member without `modules.manage` raises `insufficient_privilege`; for another business's department it also raises `insufficient_privilege`.
- [ ] **Step 2: Run it through Supabase MCP `execute_sql`.** Expected: an error naming a missing function or relation (for example `function public.admin_grant_module(...) does not exist`).
- [ ] **Step 3: Commit** `supabase/tests/module_plans_test.sql` ("Add failing module plans security tests").

### Task 2: Schema — plans, department-scoped flag, department modules

**Files:**
- Create: `supabase/migrations/<ts>_plans_and_department_modules.sql`
- Modify: `docs/DATABASE_SCHEMA.md` (tables + migration log)

**Interfaces:**
- Produces:
  - `public.plans(key text pk, name text not null, module_keys text[] not null default '{}', archived_at timestamptz, created_at, updated_at)`, seeded with `('base', 'Base plan', '{}')`.
  - `public.modules.department_scoped boolean not null default true`, set to false for `staff`, `rota`, `time_attendance`, `hr_pay`.
  - `public.department_modules(organisation_id uuid, department_id uuid references public.departments on delete cascade, module_key text references public.modules, created_at, primary key (department_id, module_key))`.
  - `subscription_entitlements.created_by uuid references auth.users on delete set null`, `subscription_entitlements.note text`, and an FK-style check that `package_key` exists in `plans` (trigger, since the table has mixed kinds).

- [ ] **Step 1: Write the migration.**
  - RLS:
    - `plans`: select for `authenticated` (names are shown in Settings); no writes.
    - `department_modules`: select where `organisation_id IN (SELECT private.rls_member_orgs())`; no direct insert/update/delete grants.
    - `subscription_entitlements`: select for members of the organisation where `organisation_id IN (SELECT private.rls_permission_orgs('modules.manage'))`, for the plan summary.
  - Indexes on `department_modules(organisation_id)` and `(module_key)`.
  - Audit trigger on `department_modules` using the existing generic audit trigger.
  - `revoke all … from anon`.
- [ ] **Step 2: Apply** with `apply_migration` (after owner approval), then run `catalogue_test.sql` and `table_grants_test.sql`. Expected: both pass.
- [ ] **Step 3: Regenerate types** (`pnpm db:types`), then run `pnpm typecheck`. Expected: pass.
- [ ] **Step 4: Commit.**

### Task 3: The access rule

**Files:**
- Create: `supabase/migrations/<ts>_module_access_rule.sql`

**Interfaces:**
- Produces:
  - `private.org_granted_modules(org uuid) returns setof text`: active module grants union active package grants' `plans.module_keys`. Active means `valid_from <= now() and (valid_to is null or valid_to > now())`.
  - `private.person_module_ok(org uuid, person uuid, module text) returns boolean`: the spec §7.2 person rule. True when the module is not department-scoped, or any of:
    - the role has `departments.access_all`;
    - the person has no assignment;
    - they have an assignment with a null department, or an archived one;
    - one of their departments has no `department_modules` rows;
    - one of their departments lists the module.
  - `private.module_enabled(org, module)`: adds `module in (select private.org_granted_modules(org))`.
  - `private.module_member(org, module)`: `is_org_member(org) and module_enabled(org, module) and person_module_ok(org, auth.uid(), module)`.
  - `private.rls_module_orgs(p_module)`: same as today, plus granted now and the person rule, kept set-based (one query, no per-row calls).
  - `private.check_module_rules()`: on switching on, raises `This module is not in your plan.` when the module is not in `org_granted_modules`.
  - `public.workspace_context(p_slug)` returns:
    - `modules`: the person's modules;
    - `org_modules`: switched-on and granted, for the business;
    - `granted_modules`;
    - `plan`: `{name, valid_to}` or null.
  - `private.notify(...)`: skips the recipient when `p_kind`'s module (from new reference table `private.notification_kind_modules(kind_prefix text pk, module_key text)`, seeded from every `private.notify` call site's kinds, found with grep in `supabase/migrations`) fails `person_module_ok` or `module_enabled`.

- [ ] **Step 1: Write the migration.** Re-create the functions with `create or replace`, keeping their signatures.
- [ ] **Step 2: Apply**, then run `EXPLAIN ANALYZE` as an owner session on `select * from public.action_items(<org>)` and the Today page queries. Expected: no plan worse than before (compare with the same query run before applying; record both timings in the commit message).
- [ ] **Step 3: Commit.**

### Task 4: Admin and business functions, sign-up, demos, backfill

**Files:**
- Create: `supabase/migrations/<ts>_module_grant_functions.sql`
- Create: `supabase/migrations/<ts>_module_grants_backfill.sql`

**Interfaces:**
- Consumes: Task 3 helpers.
- Produces:
  - the five functions named in Task 1;
  - `public.admin_business(p_org)` gains `grants: [{id, kind, module_key, package_key, valid_from, valid_to, note}]` and `plan`;
  - `public.admin_set_module` is dropped (the UI moves to grants);
  - `private.enable_recommended_modules()` and its trigger are dropped;
  - `public.start_demo()` and `private.seed_demo_base()` add `trial` module grants for every module they switch on, with `valid_to = demo_expires_at`.

- [ ] **Step 1: Write the functions migration.**
  - Each grant function:
    1. calls `require_platform_admin()`;
    2. refuses a missing dependency grant with `Grant {name} first.` (`P0001`);
    3. inserts the entitlement with `source = 'manual'` and `created_by = auth.uid()`;
    4. inserts `organisation_modules` rows only where missing;
    5. calls `private.platform_log('grant.add' | 'grant.end' | 'plan.save', org, detail)`.
  - `admin_end_grant` refuses when it would remove a dependency of another granted module.
  - `set_department_modules` checks that `modules.manage` holds and that the department belongs to `p_org`, then replaces the department's rows. Unknown or people modules raise `P0001`.
- [ ] **Step 2: Write the backfill migration.** For every non-demo organisation, insert one `manual` module grant (note `'Granted at launch of plans, 05/12/2026'`) per module with `disabled_at is null`. For demo organisations, insert `trial` grants with `valid_to = demo_expires_at`; for the showcase, use `valid_to null`.
- [ ] **Step 3: Apply both, then run `module_plans_test.sql`.** Expected: `MODULE PLANS TESTS PASSED (15/15)`.
- [ ] **Step 4: Commit.**

### Task 5: Keep every existing SQL suite green

**Files:**
- Modify: each `supabase/tests/*.sql` whose fixture calls `public.create_organisation` and relies on modules being switched on.

**Interfaces:**
- Consumes: `subscription_entitlements` (insert as postgres inside fixtures).

- [ ] **Step 1: Run every suite listed in CLAUDE.md** and record which fail.
- [ ] **Step 2: Fix each failing fixture.** Right after `create_organisation`, as postgres, add:
  - `insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select org, 'module', key, 'manual' from public.modules where status = 'available';`
  - plus `insert into public.organisation_modules … on conflict do nothing` for the modules the suite expects switched on.

  Change nothing else in the tests' assertions.
- [ ] **Step 3: Re-run all suites, plus `catalogue_test.sql` and `table_grants_test.sql`, then read `get_advisors` (security).** Expected:
  - every suite prints its PASSED line with the counts in CLAUDE.md;
  - advisors show only the known, accepted warnings.
- [ ] **Step 4: Update the suite list in CLAUDE.md** (add `module_plans_test.sql` (15/15)) and commit.

### Task 6: App wiring — workspace, Settings → Modules

**Files:**
- Modify: `src/core/tenancy.ts` (type `WorkspaceContext`, `Workspace`)
- Modify: `src/app/app/[orgSlug]/settings/modules/page.tsx`
- Modify: `src/app/app/[orgSlug]/settings/actions.ts` (`setModuleEnabled`)
- Modify: `src/messages/en-GB.json` (`settings.modules.*`)

**Interfaces:**
- Consumes: Task 3 `workspace_context` fields.
- Produces:
  - `Workspace.enabledModules` stays the person's set, so the menu and `requireModule()` are unchanged in name.
  - New fields:
    - `Workspace.orgModules: ReadonlySet<ModuleKey>`
    - `Workspace.grantedModules: ReadonlySet<ModuleKey>`
    - `Workspace.plan: { name: string; validTo: string | null } | null`

- [ ] **Step 1: Map the new fields** in `getWorkspace()`.
- [ ] **Step 2: Settings → Modules page.**
  - Plan summary line at the top: plan name, plus "until DD/MM/YYYY" if set.
  - Granted modules keep the switch.
  - Others show a neutral badge "Not in your plan" and the line "Contact Taventra Hub to add this module.", with no switch.
  - "On" state comes from `orgModules`.
- [ ] **Step 3: `setModuleEnabled`** rejects ungranted modules before calling the database. It returns the translated `errors.notInPlan`, and the database trigger stays the real check.
- [ ] **Step 4: Run** `pnpm typecheck && pnpm lint && pnpm test`. Expected: pass.
- [ ] **Step 5: Commit.**

### Task 7: Settings → Modules → Departments grid

**Files:**
- Create: `src/app/app/[orgSlug]/settings/modules/departments/page.tsx`
- Create: `src/app/app/[orgSlug]/settings/modules/departments/department-grid.tsx` (client component)
- Modify: `src/app/app/[orgSlug]/settings/actions.ts` (add `saveDepartmentModules`)
- Modify: `src/messages/en-GB.json`
- Modify: the settings section tabs, so Modules shows "Modules | Departments"

**Interfaces:**
- Consumes: `public.set_department_modules`, `public.department_modules` (select), `Workspace.orgModules`, `modules.department_scoped`.
- Produces: `saveDepartmentModules(_: ActionResult, fd: FormData)`. Fields: `departmentId` (uuid), `modules` (repeated module keys), `applySameName` ("true" applies to every non-archived department of the business with the same name, case-insensitive).

- [ ] **Step 1: Page.**
  - Requires `modules.manage` (as the Modules page does).
  - Departments grouped by property; one row per department, with tick boxes for switched-on department-scoped modules.
  - A department with no rows shows every box ticked plus a small "All modules (not restricted)" note.
  - A line: "Staff, Rota, Time & Attendance and HR & Pay are always available to everyone."
- [ ] **Step 2: Action.**
  - Uses `run(fd, ["modules.manage"], …)`, validating with Zod.
  - Ticking every box saves an empty array, meaning unrestricted.
- [ ] **Step 3: Check the screen** with a Node Playwright script at 360 px and 1280 px, in light and dark: 0 axe violations, no sideways scrolling.
- [ ] **Step 4: Run the four checks and commit.**

### Task 8: Admin — Plan and modules card, Plans tab

**Files:**
- Modify: `src/app/admin/businesses/[id]/page.tsx` (replace the Modules card)
- Modify: `src/app/admin/actions.ts`:
  - remove `setBusinessModule`;
  - add `grantPlan`, `grantModule`, `endGrant`, `savePlan`.
- Create: `src/app/admin/plans/page.tsx`
- Modify: `src/app/admin/admin-tabs.tsx` (add "Plans")
- Modify: `src/messages/en-GB.json` (`admin.*`)

**Interfaces:**
- Consumes: the Task 4 functions and `admin_business().grants/plan`.
- Produces: server actions using the existing `asAdmin` wrapper and Zod.
  - Dates come from `<input type="date">` as `YYYY-MM-DD` and are passed as `p_valid_from_date` / `p_valid_to_date`.
  - `savePlan` returns the affected-business count in its message.

- [ ] **Step 1: Business card "Plan and modules".**
  - Current plan with dates and note, a "Change plan" form, and "End" button.
  - Extra modules list: each with dates, note, switched-on state from `modules[].on`, and an "End" button.
  - An "Add module" form with module select, start date (default today), optional end date and note.
  - Modules included in the plan are marked "In plan".
- [ ] **Step 2: Plans tab.**
  - Lists plans with checkbox editing of `module_keys` and the name.
  - Before saving, shows "This changes {n} businesses" using `admin_businesses()` counts.
- [ ] **Step 3: Run the four checks.** Do the same browser check as Task 7 for both admin screens. Commit.

### Task 9: End-to-end test, docs, review, push

**Files:**
- Create: `e2e/module-plans.spec.ts`
- Modify:
  - `docs/ARCHITECTURE.md` (§6 and a decisions row: "Contract-based plans and grants; no online payments; departments allocate operational modules");
  - `docs/SECURITY.md`;
  - `docs/DATABASE_SCHEMA.md`;
  - `docs/COMPLIANCE_CHECKLIST.md` (contract records: business data, no new personal data);
  - `CHANGELOG.md`;
  - the Help Centre guide for Settings → Modules (`src/help/…`, match the existing guide files).

- [ ] **Step 1: Write `module-plans.spec.ts`** (skipped without `E2E_*` accounts, like the other specs):
  1. admin grants Stock;
  2. owner sees Stock and switches it on;
  3. Events shows "Not in your plan";
  4. owner restricts Kitchen to Food Safety;
  5. the Kitchen staff member opening `/app/<slug>/stock` gets "Page not found".
- [ ] **Step 2: Run** `rm -rf .next && pnpm build`, then `pnpm e2e -- --trace off` if credentials exist. Otherwise, say so plainly and run the same flow with a Node Playwright script against the local server.
- [ ] **Step 3: Code review** with the `code-review` skill on the branch diff for this feature. Handle findings with `superpowers:receiving-code-review`.
- [ ] **Step 4: Update the docs**, then run the final four checks and the build.
- [ ] **Step 5: Commit and push.** Check that the Vercel deployment is READY with no new runtime errors.
