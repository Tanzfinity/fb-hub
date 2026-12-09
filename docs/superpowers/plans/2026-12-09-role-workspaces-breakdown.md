# Role-based workspaces, staff experience, holiday and unavailability: implementation breakdown

Status: owner requirement "Role-Based Workspaces, Department-Level Access, Staff Experience, Holiday & Unavailability Management", approved for development 09/12/2026. This is the short breakdown the requirement asks for (section 13), based on three read-only inspections of the code on 09/12/2026.

Binding limits:
- No spend.
- No production deployment.
- Migrations are written and tested on the local database harness only. Applying them to the live project needs the owner's go-ahead, as always.
- No duplicate leave, rota or HR system.

## What already exists (reuse)

**Roles and permissions**
- Per-organisation, editable roles with templates. These include owner, admin, general manager, duty manager, department manager, supervisor and team member.
- Permission keys are checked by `has_permission()`.
- Each member has one role.

**Scope**
- `employee_assignments` gives many property and department rows per person, with a free-text `job_title`.
- SQL helpers: `can_access_location`, `can_access_department`, `can_manage_member` and the set-based `private.rls_*` helpers.
- Department module grants: `department_modules`, enforced by `person_module_ok`.

**What a person sees**
- `workspace_context()` returns permissions, per-person modules and assigned locations. It returns no departments.
- `isFrontline()` is the only split between managers and staff. A frontline person gets `StaffHome`.
- `navItemsFor` and `phoneTabs` filter by module and permission.
- `DASHBOARD_CARDS` cards have `visible(ctx)` gates.

**Leave**
- `leave_requests` holds types, part-day times and a department. Auto-approval is set per leave type (`needs_approval`), and a TypeScript balance is shown on `rota/me`.
- Manager tools: record leave, and record leave with shifts.
- `availability` covers recurring weekdays, date ranges and times, with an optional approval step.
- `/approvals`, `approvals_count` and the Action Centre items cover leave and availability.
- `private.notify` sends notifications, and the `send-push` function sends phone push.
- Rota rules `on_leave` and `unavailable` warn. Nothing changes a published rota automatically.

**AI**
- Tools are defined with `defineTool`, declaring modules, permission, sensitivity and level, and checked by `policy.ts`.
- They use the person's own session. There is no service role.

## Gaps this work closes

1. **Three experience levels.** Management, department management and staff, worked out from permissions and assignments. This replaces the yes/no `isFrontline`.
2. **Department ids and job position on the workspace.** Job positions become a configurable list per organisation, separate from role, linked from `employee_assignments`.
3. **Personal workspace preferences.** A `member_preferences` table holds the dashboard layout, shortcuts and landing page, with organisation, role and department defaults.
   - A preference can only order or hide cards the person is already allowed.
   - Mandatory cards cannot be hidden.
4. **Staff experience.** A staff home built from cards, a staff phone tab set, a "My requests" page, and a self-view of the person's own record without `staff.view`.
5. **Department workspaces.** One configurable page per department, built on `departments.kind` and shared cards. There is no hard-coded list.
6. **Leave and unavailability completed:**
   - full or partial day on staff requests;
   - `withdrawn` and `clarification_requested` statuses;
   - a request history (events table);
   - an internal decision note, kept separate from the note the requester sees;
   - overlap checks;
   - SQL functions to request, decide, withdraw, ask for clarification and respond;
   - one-off unavailability with a reason, a withdraw that keeps history, and no use of leave entitlement;
   - notifications for every event, aimed at department managers;
   - approval filters (department, person, date, type) and coverage and conflict information.
7. **Role-aware AI.**
   - Department added to the tool scope and the system prompt.
   - Staff-scoped read tools: my shifts, my tasks, my requests, and procedures for my department.
   - Staff refused management tools.
8. **Security tests.** Cross-department, cross-property and cross-organisation isolation for everything above, plus AI permission tests.

## Ownership (agents work in separate worktrees on `agent/*` branches)

| Stream | Agent | Owns | Migration numbers | Must not touch |
|---|---|---|---|---|
| L: Leave and unavailability (database, actions, staff and manager UI) | Backend + frontend | `supabase/migrations/20261210100000…100999`, `supabase/tests/leave_requests_v2_test.sql`, `src/modules/rota/requests/**`, `src/app/app/[orgSlug]/requests/**`, the leave and availability sections of `approvals/page.tsx` and `components/approvals/approvals.ts`, the leave and availability cards of `rota/me/page.tsx` | 20261210100000–100999 | `workspace_context`, nav and phone tabs, the dashboard registry, `src/core/ai/**` |
| W: Workspace foundation (database) | Backend | `supabase/migrations/20261210200000…200999` (`job_positions`, `member_preferences`, department ids and level in `workspace_context`), `supabase/tests/workspaces_test.sql`, `src/core/tenancy.ts` (Workspace type, `workspaceLevel()`), `src/core/workspace-prefs.ts` | 20261210200000–200999 | leave tables, `src/core/ai/**`, page UI |
| U: Workspaces UI (after W merges) | Frontend | staff home cards, staff phone tabs (`phone-tabs.ts`, `nav-model.ts`), `/departments/[departmentId]`, dashboard customise mode, `/me` self-record | none | migrations |
| A: Role-aware AI | AI | `src/core/ai/**`, `src/modules/assistant/core.ts`, AI tests | none (reuses existing permission keys) | `src/modules/assistant/components/**` (owned by N4) |
| S: Security and test review | Security | new SQL suites' review, cross-department suite, AI permission tests, responsive regression | none (tests only) | product code |

**Order**
- L, W and A run in parallel.
- U starts when W is merged.
- S reviews each stream before merge, then runs a whole-feature pass.
- The N4 redesign stage runs separately; its files do not overlap with these streams.

**Shared-file rule.** Only stream W edits `workspace_context` and the `Workspace` type. Stream L may notify department managers with its own helper, `private.leave_request_managers(...)`, which reuses `can_manage_member`.

**Local database.** Each agent uses its own harness folder and port: `TAVENTRA_DB_DIR=/tmp/taventra-db-<stream>`, `TAVENTRA_DB_PORT=5440+n`.

**Acceptance.** Taken from the requirement, section 14. Each stream reports the suites it added and ran, with outputs. Nothing is reported as passing unless it was run.
