# Department home implementation plan

**Goal:** each department manager signs in to their own department's dashboard and sees only their department, on screen and in the database.

**Spec:** the owner's message of 22/12/2026 (approved design). **Branch:** `claude/department-home`, from the live release `0a3e8cc`. Nothing here is applied to live, merged or published.

## Global constraints
- British English, `next-intl` strings, DESIGN_SYSTEM.md tokens, no new visual language.
- Never decide by role name or department name. No service-role client. Server checks and RLS are the boundary; the screen is not.
- RLS performance: set-based `private.rls_*` helpers, never a helper given the row's columns. `SECURITY DEFINER` sets `search_path = ''`.
- A failed read says "could not load". Never empty, zero or "all done".
- No live database, live site, demo rebuild or push to the live branch. Failing test first for access rules, the landing rule and SQL.
- At most one `action_centre` call per page view, loaded last and on its own.

## Decisions
1. **Render at `/app/[org]`, don't redirect.** Every Home link and deep link keeps working, with no extra trip or loop. `/departments/[id]` shows the same `DepartmentHome`.
2. **Landing rule** (`src/core/home.ts`, pure): `staff` → staff home. `department` level → department home, unless the person holds `locations.access_all` or `departments.access_all` or has a whole-property assignment (they keep the Overview). Candidates are managed ∩ assigned departments, not archived. No candidate → staff home, never the property-wide Overview.
3. **Main department:** main at the saved property → main at the home property (`is_primary`) → any main → name, then id. The switcher lists candidates only.
4. **Recognising Spa:** `spa_settings.department_id`, per property. When it is empty the spa is closed to everyone except whole-property/all-department people and that property's named therapists, and owners are asked to choose the department. Backfill only when exactly one active department at the property holds all named therapists. Rejected: matching the name; a new `spa` kind (editable, every existing row is `other`); removing the permissions from Department Manager.
5. **The property** is the department's own (`location_id`; for a business-wide spa department, `spa_settings.location_id`), not the property cookie.
6. **Records with no department** (covers, stock, 86, refusals, food safety, maintenance, hotel figures) are shown only where the brief asks for them on that kind, and labelled "Whole property"; allergens "Whole business".
7. **First panel is fixed** above the customise board; "Needs attention" is fixed below it, loaded in the browser after the page, with "Try again".

## Tasks (parallel ones own separate files)
| # | Task | Owns |
|---|---|---|
| 1 | Spa access by department | `202612222000xx` migrations, `spa_department_access_test.sql`, `src/modules/spa/settings*` prompt |
| 2 | Rota, briefings and under-18 leaks | `202612222100xx`, `department_rota_privacy_test.sql`, rota budget/forecast reads |
| 3 | Events and housekeeping leaks | `202612222200xx`, `department_events_hk_test.sql`, those modules' guards |
| 4 | Action Centre: speed, department scope, notification recipients | `202612222300xx`, its suite |
| 5 | Landing rule, Home links, menu, search, badges, policy redirect | `src/core/home.ts`, app-shell, `page.tsx`, `layout.tsx` |
| 6 | First panels: rota today, spa diary | `src/modules/rota/dept-day*`, `src/modules/spa/dept-day*`, their components |
| 7 | `DepartmentHome`, cards per kind, "Needs attention", switcher | `departments/_lib`, `departments/[departmentId]` |
| 8 | Docs, help guide, changelog, compliance, e2e spec | docs, `e2e/` |
| 9 | Fresh reviews (security, code, accessibility), then testing as every role on the local stack; speed before/after | none (reports) |

## Interfaces
- `homeFor(ws): "overview" | "staff" | "department"`; `loadHomeDepartments(ws): Promise<{ ok: true; departments: HomeDepartment[]; mainId: string | null } | { ok: false }>` with `HomeDepartment = { id; name; kind; location_id: string | null; locationName: string | null }` (task 5).
- `DepartmentHome({ ws, dept, departments, atHome }: { ws: Workspace; dept: HomeDepartment; departments: HomeDepartment[]; atHome: boolean })` in `src/app/app/[orgSlug]/departments/_lib/department-home.tsx` (task 7).
- `loadDeptRotaDay(ws, deptId, locationId, day)`, `<TodayRotaPanel ws dept />`; `spaLinkFor(ws, deptId): Promise<{ ok: true; locationId: string | null } | { ok: false }>`, `loadSpaDay(ws, locationId, day)`, `<TodayDiaryPanel ws dept locationId />` (task 6).

## Review focus
- A manager whose home department is at another property than the one selected.
- Two departments of the same kind; a department archived while someone is signed in.
- Unlinked spa on an existing business. `action_centre` failing or hanging. A failed first panel.
- A supervisor-grade role covering a whole property.

## Roll back
The app part is one merge to revert. Each migration comes with the previous function and policy text in its header reference, and a tested reverse script under `docs/rollback/2026-12-22-department-home.sql`.
