# Module plans, grants and department access — design

_05/12/2026. Approach A chosen by the owner; open questions answered by the owner on 05/12/2026. Status: approved direction, implementation plan to follow._

## 1. Intent

Taventra Hub is sold by signed contract, not online. Each business pays a monthly base plan with the most important modules and can add any other modules it chooses. Prices are decided later. There are **no online payments and no Stripe**.

The owner (platform admin) must control which modules each business has. The business then controls, within what it has been granted, which modules are switched on and which of its departments use each one.

## 2. Goals

1. **Platform admin grants modules per business** in Admin → Businesses → a business: the base plan as one bundle, plus extra modules one at a time, each with a start date and an optional end date (the contract period).
2. **The business switches granted modules on and off** in Settings → Modules. Modules not granted are listed as **"Not in your plan"** with no switch.
3. **The business allocates switched-on modules to departments** (for example Kitchen: Food Safety, Allergens). A person only sees and reaches the modules allowed for the departments they work in.
4. **Enforced in the database**, not only in the menu: the same rule applies to every module's data, the Action Centre, reports, dashboard widgets and notifications.
5. **Nothing disappears on release day** for existing businesses and demos.

## 3. Non-goals

- Online payment, invoices, Stripe or any payment provider.
- Showing prices in the app (prices are set later, outside the app).
- Per-person module overrides (the owner chose departments).
- Changes to permissions: roles and `has_permission()` keys stay as they are. A module being available never grants a permission; both must be true.

## 4. Anti-goals (it fails if…)

- A business can switch on or use a module it has not been granted, by any route (UI, direct API call, old link).
- A department restriction only hides menu items while the data stays readable.
- Switching a module off or a grant ending deletes data. Data is kept and becomes unreachable, as today.
- An existing business or demo loses a module it uses today when this ships.

## 5. How it works today (facts from the code and database)

- `public.organisation_modules` holds the business's own on/off state (`disabled_at`). A trigger, `private.check_module_rules()`, enforces `modules.status = 'available'` and dependencies (`hr_pay` needs `staff`, `time_attendance` needs `rota`).
- `private.module_enabled(org, module)` is org-level and used inside about 10 SQL functions. `private.rls_module_orgs(module)` is the set-based form used by about 155 RLS policies (via `module_member()` rewritten by `private.rls_rewrite()`).
- `public.workspace_context()` returns the enabled modules; `src/core/tenancy.ts` puts them in `workspace.enabledModules`, used by `requireModule()` and the navigation.
- Settings → Modules (`setModuleEnabled` in `src/app/app/[orgSlug]/settings/actions.ts`, permission `modules.manage`) lets a business switch **any** available module on or off. This is the loophole to close.
- Admin → Businesses → a business already switches `organisation_modules` directly through `public.admin_set_module()` (platform-admin only, logged with `private.platform_log`).
- New businesses get recommended modules free via the trigger `private.enable_recommended_modules()` (from `business_templates`).
- `public.subscription_entitlements` (kind `module` | `package` | `limit`, source `trial` | `manual` | `package` | `stripe`, `valid_from`, `valid_to`) exists but is empty and unused.
- Departments belong to a location (`public.departments.location_id`). People are placed through `public.employee_assignments` (location, optional department). Department scoping already exists: a person is limited to their departments unless their role has `departments.access_all`; an assignment with no department means the whole location.

## 6. Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | Record grants in `subscription_entitlements` (module and package rows, contract dates). Business switch stays in `organisation_modules`. Access = granted ∧ switched on ∧ allowed for the person's department, inside the existing access functions. | A little more database work; gives contract dates, automatic expiry and a grant history. | **Chosen by the owner** |
| B | A `granted` flag on `organisation_modules`. | Simplest; no contract dates; the plan is only a UI shortcut. | Rejected |
| C | Departments only filter the menu. | Data still reachable; breaks the rule that UI visibility is never a security control. | Ruled out |

## 7. Design

### 7.1 Data

- **`public.plans`** (new, reference data, platform-admin editable): `key` (text, primary key), `name`, `module_keys text[]`, `archived_at`. Seeded with one plan, `base` ("Base plan"). Its contents are set by the owner (see §9, open question 1).
- **`public.subscription_entitlements`** (existing) is the record of grants:
  - Base plan: `kind = 'package'`, `package_key = 'base'` (references `plans.key`), `source = 'manual'`.
  - Extra module: `kind = 'module'`, `module_key`, `source = 'manual'`.
  - Demos: `source = 'trial'`.
  - `valid_from` / `valid_to` are the contract dates (UK dates in the UI, stored as `timestamptz`). Removing a grant sets `valid_to = now()` instead of deleting, so history is kept.
  - Add `created_by uuid` and `note text` (for example a contract reference) if not already present.
- **`private.org_granted_modules(org)`** (new helper): module keys granted now, from active module rows plus the modules of active package rows.
- **`public.department_modules`** (new): `organisation_id`, `department_id`, `module_key`, primary key (`department_id`, `module_key`). A department with **no rows** uses all switched-on modules (default, so nothing changes until a business sets it). RLS: members of the organisation can read; writes only through a function that checks `modules.manage`. Explicit grants; nothing for `anon`. Audit trigger like other settings tables.

### 7.2 The access rule (one place)

A module is **available to the business** when it is granted now **and** switched on in `organisation_modules`.

**People modules are never limited by department** (owner, 05/12/2026). Staff Management, Rota, Time & Attendance and HR & Pay stay reachable for everyone in the business, so each person can always see their own shifts, clock in and out, request leave and see their own pay details. What they see beyond their own records is decided by their role's permissions, as today. Recorded as data: a new column `modules.department_scoped boolean` (false for `staff`, `rota`, `time_attendance`, `hr_pay`; true for the rest), so no module keys are hardcoded in functions.

A department-scoped module is **available to a person** when it is available to the business **and** one of these is true:
- their role has `departments.access_all`;
- they have no assignment, or an assignment with no department (whole location);
- one of their assignment departments has no `department_modules` rows;
- one of their assignment departments lists the module.

(A person in Kitchen and Bar gets both departments' modules.)

The rule is worked out **across the whole business**, not per property: someone with a restricted Kitchen placement at one property and an unrestricted placement at another gets every switched-on module, and the existing property scoping still limits which property's records they see. Per-property module rules would need a location-aware helper and edits to every property-tagged policy; not worth it for this rare case. _(Builder call; the owner can ask for per-property later.)_

Implementation:
- `private.module_enabled(org, module)` (org-level): add the "granted now" condition. Used by functions that act for the business as a whole.
- `private.rls_module_orgs(module)` (per signed-in user, used by about 155 policies): add "granted now" and the person rule. This enforces departments for every module table without touching the policies.
- Functions that build per-person views (Action Centre `action_items()`, dashboard widgets, reports, `workspace_context()`) must use the per-person rule, so a waiter's Action Centre does not list stock items. `private.notify()` must not notify a person about a module they cannot reach.
- `public.workspace_context()` returns both sets: `modules` (the person's, used by the menu and `requireModule()`) and `org_modules` (the business's switched-on set, used by Settings).
- `private.check_module_rules()` also refuses switching on a module that is not granted ("This module is not in your plan.").

### 7.3 When grants change

- **Granting** a module (or a plan, or adding a module to a plan) switches it on only where the business has never had it (no `organisation_modules` row): a row is inserted. If the business switched it off itself earlier, its choice is kept. _(Builder call.)_
- **Ending or removing** a grant never writes to `organisation_modules`: the module simply stops being available, and data is kept. Granting it again therefore brings it back exactly as the business left it.
- **End date includes that day:** an end date of 31/12/2026 means access until 23:59 on 31/12/2026 UK time; stored as `valid_to` = 00:00 on 01/01/2027 Europe/London, converted to UTC. _(Builder call.)_
- **Dependencies:** granting `hr_pay` without `staff` (or `time_attendance` without `rota`) is refused with the same wording as today ("Grant Staff Management first."). Ending a grant that another granted module depends on is refused likewise.
- **A plan's contents change:** every business on that plan gains or loses those modules from that moment. The admin page warns how many businesses are affected before saving.

### 7.4 Screens

- **Admin → Businesses → a business → "Plan and modules"** (replaces the current Modules card):
  - Plan: choose a plan or none, start date, optional end date, note.
  - Extra modules: add or remove, each with start date, optional end date and note; modules already in the plan are shown as included.
  - Each row shows whether the business has it switched on.
  - All changes go through new `admin_*` functions (platform admin only) and are logged with `private.platform_log`, as today.
- **Admin → Plans** (new tab): edit the base plan's modules (and name). Optional extra plans later; the design allows several.
- **Settings → Modules** (business, permission `modules.manage`):
  - Granted modules: switch on/off as today.
  - Not granted: listed with the label "Not in your plan" and no switch, plus a line telling them to contact Taventra Hub to add it.
  - A plan summary at the top: plan name and contract end date if set.
- **Settings → Modules → Departments** (business, `modules.manage`): a grid of departments (grouped by property) against switched-on department-scoped modules (people modules are not listed; a line explains they are always available), with tick boxes. Default for a department with nothing set: everything ticked. A "Same for all properties' [department name]" option applies one department's ticks to departments with the same name at other properties.
- Follow DESIGN_SYSTEM.md tokens and existing components; check 360 px and desktop, light and dark, 0 axe violations.

### 7.5 Sign-up, demos and existing businesses

- **New businesses** no longer get modules free: `enable_recommended_modules()` stops switching modules on. They start with the core workspace (dashboard, people, properties, settings, Action Centre) until the platform admin grants their plan.
- **Demos:** `start_demo()` and the showcase demo add `trial` grants for the modules they use, with `valid_to` matching the demo expiry for visitor demos.
- **Existing businesses (migration):** for each business, add a `manual` module grant for each module switched on today, so nothing disappears. The owner then tidies them into plans.

### 7.6 Security and tests

- Every new function: `security definer`, `set search_path = ''`, fully qualified names; admin functions start with `private.require_platform_admin()`; business functions check `has_permission(org, 'modules.manage')`.
- No direct writes by businesses to `subscription_entitlements` or `plans`; `department_modules` written only through its function.
- New SQL suite `supabase/tests/module_plans_test.sql`, written before the code (TDD):
  - cross-tenant isolation;
  - a business cannot grant itself anything;
  - it cannot switch on an ungranted module;
  - an ended grant blocks reads;
  - department rules block reads for a restricted person, while `departments.access_all`, no department and an unset department see everything;
  - Action Centre items follow the person rule;
  - `anon` has nothing.
- Re-run all existing SQL suites (the module rule changes affect them), plus `catalogue_test.sql`, `table_grants_test.sql` and `get_advisors`.
- Vitest for any pure TypeScript helpers.
- Playwright spec for:
  1. admin grants a module;
  2. the business sees it and switches it on;
  3. an ungranted module shows "Not in your plan";
  4. a restricted department member does not see it.
- Remote migrations count as an external change: applied only with owner approval.

### 7.7 Docs

Update:
- ARCHITECTURE.md: §6 and the decisions table ("contract-based plans, no online payments");
- DATABASE_SCHEMA.md and its migration log;
- SECURITY.md;
- CHANGELOG;
- the Help Centre guide for Settings → Modules;
- COMPLIANCE_CHECKLIST (contract records are business data, no new personal data).

## 8. Left to the builder

- Migration split (one concern per file) and exact function names.
- Exact wording, in en-GB message files.
- Layout details of the department grid within the design system.
- The existing showcase demo is covered by the migration (grants for every module switched on today); it is not rebuilt automatically (owner's standing rule: rebuild the showcase only when asked). Visitor demos get `trial` grants in code.
- Performance: keep the new checks set-based (`rls_*` style, cached per statement); confirm with `EXPLAIN` on the heaviest pages (Action Centre, Today) given the earlier statement timeouts.

## 9. Owner decisions (05/12/2026)

1. **People modules** are not limited by department (see §7.2).
2. **Base plan contents** are decided later: the `base` plan is seeded **empty** and the owner fills it in Admin → Plans.
3. Modules not granted are shown as **"Not in your plan"** in Settings → Modules.
