# Database Schema

_Last updated: 02/12/2026 · Live database: **"Taventra Hub app (London)"** (`ydqcnuypokrdcpplzaie`, eu-west-2), rebuilt from every migration below on 02/12/2026. The previous Ireland project (`rsunrzmqwyklcxfbjdlz`, eu-west-1) is **paused**, not deleted, and can be restored until about 02/03/2027._

Conventions:
- `id uuid primary key default gen_random_uuid()`
- `created_at timestamptz not null default now()`, `updated_at` maintained by trigger, `created_by uuid references profiles(id)`
- Tenant tables: `organisation_id uuid not null references organisations(id) on delete cascade` + index
- Soft delete via `archived_at` for business records; hard delete only for GDPR erasure procedures
- Enums as Postgres enums only when stable; otherwise `text` + `check`
- Every table: RLS enabled, explicit `grant` to `authenticated`, nothing granted to `anon` except deliberately public data (none in MVP)
- Every migration documented in the change log at the bottom

## 1. Phase 1 – Core (implemented)

Differences from the original design, decided during implementation:
- `role_permissions` carries `organisation_id` (tenant rule + simpler RLS).
- `memberships.status` is `active | suspended`; invitations will be a separate `invitations` table in Phase 2.
- Reference catalogues added: `role_templates`, `role_template_permissions` (system roles are data, not code).
- `modules.status` (`coming_soon | available | retired`): only `available` modules can be enabled. All are `coming_soon` until their phase ships.
- Child tables use composite `(id, organisation_id)` foreign keys so a row can never reference another tenant's location, department, role or membership.
- Helper functions live in schema `private` (not exposed by the Data API).
- Guard trigger: an organisation must always keep at least one active Owner.
- Note: deleting an auth user who is the last Owner of an organisation is blocked by that guard. Account deletion must transfer ownership or delete the organisation first (to be handled in the GDPR erasure procedure).

### organisations
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| name | text not null | |
| slug | citext unique not null | used in URLs |
| business_types | text[] not null default '{}' | multi-select: restaurant, coffee_shop, cafe, pub, bar, hotel, bnb, catering, group, other |
| country_code | text default 'GB' | |
| timezone | text default 'Europe/London' | |
| locale | text default 'en-GB' | |
| currency | text default 'GBP' | |
| onboarding_completed_at | timestamptz | |
| archived_at | timestamptz | |

### profiles (1:1 with auth.users)
| column | type | notes |
|---|---|---|
| id | uuid PK → auth.users(id) on delete cascade | |
| full_name | text | |
| preferred_name | text | |
| preferred_locale | text default 'en-GB' | multilingual readiness |
| avatar_path | text | storage path |

Created by trigger on `auth.users` insert. Users can read/update only their own profile, plus read basic fields of people who share an organisation.

### locations
`id, organisation_id, name, address_line1, address_line2, town, postcode, phone, timezone, archived_at`

### departments
`id, organisation_id, location_id (nullable = org-wide), name, kind (kitchen|foh|bar|housekeeping|events|maintenance|management|other), archived_at`

### outlets
`id, organisation_id, location_id, department_id (nullable), name, archived_at` — e.g. hotel restaurant vs rooftop bar.

### roles
`id, organisation_id, key, name, description, is_system boolean, archived_at` — unique `(organisation_id, key)`.

### permissions (global reference, seeded)
`key text PK, module_key text null → modules(key), description` — e.g. `org.manage`, `people.manage`, `roles.manage`, `modules.manage`, `sops.edit`, `sops.approve`, `checklists.complete`.

### role_permissions
`role_id → roles, permission_key → permissions` — PK both.

### memberships
`id, organisation_id, user_id → profiles, role_id → roles, status (invited|active|suspended), invited_email citext, invited_by, joined_at` — unique `(organisation_id, user_id)`.

### employee_assignments
`id, organisation_id, membership_id, location_id, department_id null, job_title, is_primary` — drives location-scoped visibility.

### modules (global reference, seeded)
`key text PK, name, description, category, depends_on text[], is_core boolean, sort_order`

### organisation_modules
`organisation_id, module_key, enabled_at, enabled_by, disabled_at` — PK `(organisation_id, module_key)`.

### subscription_entitlements
`id, organisation_id, kind (module|package|limit), module_key null, package_key null, limit_key null, limit_value int null, source (trial|manual|package|stripe), valid_from, valid_to null, external_ref text null` — external_ref reserved for Stripe subscription item id.

### business_templates (global reference, seeded)
`business_type text PK, recommended_modules text[], dashboard_widgets jsonb, starter_content_key text`

### notifications
`id, organisation_id, recipient_id → profiles, kind, title, body, link, read_at, created_at`

### audit_logs (append-only)
`id bigint identity PK, organisation_id null, actor_id null, action text, entity_type text, entity_id uuid null, changes jsonb, ip inet null, user_agent text null, occurred_at timestamptz default now()` — no UPDATE/DELETE grants; readable by members with `audit.view`.
Downloads are `action = 'event'`, `entity_type = 'export'`, `entity_id` = the property, `changes = {kind: rota|timesheets|payroll, week | from+to, location_id, format, rows}`, written only by `public.log_export()` (never the file's contents).

### Helper functions (SECURITY DEFINER, `set search_path = ''`)
- `is_org_member(org uuid) returns boolean`
- `has_permission(org uuid, perm text, loc uuid default null) returns boolean`
- `module_enabled(org uuid, module text) returns boolean`
- `can_access_location(org uuid, loc uuid) returns boolean`
- `create_organisation(name, slug, business_types)` — RPC that creates org, system roles, owner membership and recommended modules atomically (avoids chicken-and-egg RLS on first insert).

## 2. Phase 3 – Daily Operations, SOPs, Handovers (implemented 01/12/2026)

Implemented as designed below, with these simplifications: schedules are `frequency` (`daily` | `weekly` + `weekdays` | `on_demand`) plus `due_time` rather than RRULE; task assignment is `assignee_id` **or** `assigned_role_id` on `tasks` (no separate assignments table); SOP approvals are recorded on `sop_versions` (`approved_by`, `decision_comment`) and in the audit log; signature items and SOP attachments are deferred. All tables carry `organisation_id`, have RLS and explicit grants, and use composite `(id, organisation_id)` foreign keys so a row can never reference another organisation's data.

Key rules enforced in the database (triggers/RPCs, not only the app):
- Checklist items are insert-only and only while their version has never been used; templates always point at their latest version.
- Responses: `responded_by = auth.uid()`; device time may be at most 5 minutes ahead or 72 hours old; out-of-range is calculated in the database; `client_id` is unique (idempotent offline sync).
- Out-of-range response → `corrective_actions` row + notification to holders of `actions.resolve` at that location. Resolving requires a resolution note.
- A run can only be completed when all required checks are answered; `completed_at` = the latest device time of its answers.
- Tasks: people without `tasks.manage` may only change status; completing a recurring task creates the next one; assignment notifies the assignee.
- SOPs: at most one working copy per document; published/superseded versions are immutable; workflow changes only through `sop_transition()`; approval requires `sops.approve`.
- Handovers: author cannot acknowledge their own; acknowledgement is one-off; submission notifies acknowledgers.
- `action_items(org)` computes the Action Centre from live data (no stored alerts), filtered by the caller's permissions and locations.

### Design (as originally proposed)

```
checklist_templates (org, location?, department?, name, category, schedule rrule, current_version_id)
checklist_template_versions (template_id, version_no, status, published_at)  -- immutable when published
checklist_items (template_version_id, position, kind[check|text|number|temperature|photo|signature], label, required, min_value, max_value, unit, guidance_sop_id?)
checklist_runs (org, location, template_version_id, due_at, window_start, window_end, status, completed_by, completed_at, received_at, client_id uuid unique)
checklist_responses (run_id, item_id, value jsonb, is_out_of_range, comment, evidence_paths text[], responded_at, client_id uuid unique)
corrective_actions (org, location, source_type, source_id, description, assigned_to, due_at, resolved_at, resolution, verified_by)

tasks (org, location?, title, description, priority, due_at, recurrence rrule?, status, created_by, source_type?, source_id?)
task_assignments (task_id, assignee_membership_id | assignee_role_id)
task_comments (task_id, author_id, body, attachment_paths)

sop_documents (org, category_id, title, owner_id, review_due_on, current_version_id, archived_at)
sop_categories (org, name)
sop_versions (document_id, version_no, status[draft|in_review|approved|published|superseded], body jsonb/markdown, change_summary, requires_acknowledgement, target_role_ids uuid[], target_location_ids uuid[], submitted_by, approved_by, published_at)
sop_approvals (version_id, approver_id, decision, comment, decided_at)
sop_acknowledgements (version_id, membership_id, acknowledged_at) unique(version_id, membership_id)
sop_attachments (version_id, storage_path, filename, mime, size)

handovers (org, location, department?, shift_label, author_id, submitted_at, acknowledged_by, acknowledged_at)
handover_items (handover_id, kind[note|incident|maintenance|stock|guest|task], body, severity, carried_from_item_id?, converted_task_id?, resolved_at)
```

Temperature records are checklist responses of kind `temperature` with configurable limits; out-of-range values auto-create a `corrective_action` (draft) and an action-centre item.

## 2b. Phase 4 – Staff & Training (implemented 01/12/2026)

```
staff_profiles (membership_id PK, org, job_title, employment_type, start_date, phone, notes)
onboarding_steps (org, title, position, archived_at)
onboarding_progress (org, membership_id, step_id, completed_by, completed_at) unique(membership, step)
certificates (org, membership_id, name, issuer, issued_on, expires_on, source[manual|training], source_id)
skills (org, name unique, archived_at) · staff_skills (org, membership_id, skill_id, level, signed_off_by, signed_off_at)
courses (org, title, description, valid_months, linked_sop_document_id, assign_on_sop_publish, current_version_id, archived_at)
course_versions (course_id, version_no, status[draft|published|superseded], pass_mark) one draft per course
course_lessons (version_id, position, title, body) · course_questions (version_id, position, prompt, options text[])
course_answer_keys (question_id PK, correct_index) — readable only with training.manage
training_assignments (org, course_id, membership_id, user_id, due_on, status, source[manual|sop], assigned_by, score…) one open per course+person
training_attempts (assignment_id, version_id, user_id, answers int[], score, passed)
```

Rules enforced in the database: staff records are visible to the person and to holders of `staff.view` who share a site with them (or have `locations.access_all`), via `private.can_view_member()`/`can_manage_member()`; course content changes only through `save_course_draft()`/`publish_course()`; attempts only through `submit_training_attempt()`, which scores server-side and on a pass completes the assignment and creates a training certificate; assignments can't be marked completed directly; training certificates can't be edited or deleted; a trigger on `sop_documents.current_version_id` assigns linked courses (due in 14 days) when a procedure version is published. `action_items()` gained `training_due`, `training_overdue` and `certificate_expiring`.

## 2c. Redesign Stage C – Issues and briefings (implemented 02/12/2026)

### incident_reports
`kind` (maintenance, accident, guest, stock, food_safety, security, other), `severity` (low–critical), `title`, `description`, `photo_path`, `status` (open, in_progress, resolved), `reported_by` (forced to the caller), `assigned_to`, `resolution_notes`, `resolved_by/at` (stamped by trigger). Visible to the reporter, the owner (assignee) and `incidents.manage` holders at that property. Updates: managers (status, severity, owner, notes) or the owner (status, notes only). Owners must work at the property. Photos: bucket `incident-photos`, path `{org}/{uploader}/{uuid}.jpg`, upload only into your own folder, read only if you can see the report.

### briefings / briefing_acknowledgements
A briefing targets a property (or every property — needs `locations.access_all`) and optionally a department, for a date between yesterday and +14 days. Audience: people assigned there (or with access to every property). Only `archived_at` can change after publishing. Acknowledgements: one per person, as themselves, immutable; publishers see who has read.

## 2d. Redesign Stage D – Department-level access (implemented 02/12/2026)

`employee_assignments.department_id` (already present) now matters: an assignment with a department limits a person to that department at that property, unless their role has `departments.access_all` (or `locations.access_all`). Records with no department stay property-wide. The rule lives in one function, `private.person_can_access_department(org, person, location, department)`, used by RLS on `tasks`, `handovers`, `incident_reports`, by `can_view_member`/`can_manage_member` for staff records, and by `members_with_permission_in()` for notifications. `tasks.department_id` (optional, must belong to the task's property). Briefings already target departments by audience.

## 2e. Phase 5b – Food safety records (implemented 03/12/2026)

Module `food_safety`; permissions `food_safety.record` (roles with `checklists.complete`) and `food_safety.manage` (roles with `checklists.manage`). Every table has `organisation_id` and `location_id`; reading needs the module and access to the property.

### fs_equipment
`name` (unique per property), `kind` (fridge, freezer, hot_hold, display, other), `min_c` / `max_c` (`numeric(4,1)`, at least one, min below max), `archived_at`. Managers add, edit and archive; never deleted.

### fs_temperature_logs
`equipment_id`, `reading_c`, limits copied from the equipment, `in_range` (computed), `action_taken` (required when out of range), `note`, `corrective_action_id`, `recorded_by` / `recorded_at` (set by trigger), `client_id` (unique). Out of range opens a corrective action (`source_type = 'temperature'`) through `private.fs_open_action()`, which notifies `actions.resolve` holders. Immutable; archived equipment refuses readings.

### fs_deliveries
`supplier_name`, `items`, `invoice_ref`, `chilled_temp_c`, `frozen_temp_c`, `packaging_ok`, `dates_ok`, `outcome` (accepted, accepted_with_issue, rejected), `issue` (required unless accepted), `corrective_action_id`, `recorded_by` / `recorded_at`, `client_id`. Anything but accepted opens a corrective action (`source_type = 'delivery'`). Immutable.

### fs_cleaning_tasks / fs_cleaning_signoffs
Tasks: `title`, `area`, `frequency` (daily, weekly, monthly; cannot change), `method`, `chemicals`, `sop_document_id` (same organisation), `starts_on` (today or earlier), `archived_at`. Sign-offs: `task_id`, `period_start` (unique per task), `late`, `note` (required when late), `signed_by` / `signed_at`, `client_id`. A sign-off is for the current period, or a period that ended up to 7 days ago (late). `public.fs_cleaning_schedule(org, from, to)` (SQL, not `SECURITY DEFINER`, so RLS applies; up to 92 days, ending today) lists each period as done, late, due or missed. Periods: `private.fs_period_start()` / `fs_period_end()` (ISO week from Monday, calendar month).

### incident_reports.food_category
complaint, suspected_illness, pest, foreign_body, other. Required for `kind = 'food_safety'` (trigger on insert); must be empty for other kinds (check).

### Temperature limits (evidence)
Suggested limits are only defaults the business can change. [V] FSA "Food hygiene for businesses": fridges "5°C or below"; chilled food "8°C or below" (legal requirement in England, Wales and Northern Ireland, recommended in Scotland); hot food "at or above 63°C". [A] Freezer −18°C is common practice and was not found on the FSA pages read.

## 3. Later phases (outline only)

- **Training:** courses, course_versions, lessons, quizzes, quiz_questions, training_assignments, training_attempts, certificates, skills, role_skill_requirements, competency_signoffs.
- **Food safety & allergens:** allergens (14 UK, seeded), ingredients, ingredient_allergens (contains | may_contain), suppliers, recipes, recipe_versions, recipe_ingredients, menu_items, menu_item_versions (approved allergen snapshot), allergen_reviews, allergen_change_events, allergen_acknowledgements, food_safety_incidents.
- **Stock:** stock_items, stock_categories, stock_movements, deliveries, waste_records, stocktakes.
- **Maintenance:** equipment, maintenance_requests, maintenance_updates.
- **Events:** events, event_requirements, event_tasks, function_sheets.
- **Audits:** audit_templates (reuse checklist engine), audit_runs, audit_findings.

## 4. Storage buckets (`evidence` implemented in Phase 3; others planned)

| bucket | public | path | policy |
|---|---|---|---|
| `evidence` | no | `{org_id}/{module}/{yyyy}/{mm}/{uuid}.jpg` | members of org with module enabled |
| `documents` | no | `{org_id}/sops/{version_id}/...` | members; write requires `sops.edit` |
| `avatars` | no | `{user_id}/...` | self write; org co-members read |

## 5. Migration log

| Migration | Date | Description |
|---|---|---|
| `20261201164736_extensions_and_helpers` | 01/12/2026 | `citext`, `private` schema, `set_updated_at()` trigger function |
| `20261201164820_core_reference` | 01/12/2026 | `modules` (14 seeded), `permissions` (10), `role_templates` (5) + permissions, `business_templates` (10) |
| `20261201164827_core_tenancy` | 01/12/2026 | `organisations`, `profiles` (+ auth trigger), `locations`, `departments`, `outlets` |
| `20261201164846_core_access` | 01/12/2026 | `roles`, `role_permissions`, `memberships`, `employee_assignments` |
| `20261201164852_core_entitlements` | 01/12/2026 | `organisation_modules`, `subscription_entitlements` |
| `20261201164905_core_security_functions` | 01/12/2026 | `is_org_member`, `has_permission`, `module_enabled`, `can_access_location`, `holds_all_role_permissions`, `shares_organisation_with`, last-owner guard |
| `20261201164945_core_rls_policies` | 01/12/2026 | All RLS policies and explicit column-level grants; nothing granted to `anon` |
| `20261201164951_core_audit` | 01/12/2026 | Append-only `audit_logs` + generic row-audit trigger on 10 core tables |
| `20261201164956_core_notifications` | 01/12/2026 | `notifications` (recipient read / mark-as-read only) |
| `20261201165005_rpc_create_organisation` | 01/12/2026 | `create_organisation()` RPC with validation, reserved slugs and a 5-owned-organisations limit |

| `20261201173548_phase2_invitations` | 01/12/2026 | `invitations` (hashed single-use tokens, email-bound, 7-day expiry), `get_invitation()` / `accept_invitation()` RPCs, archived-role guards |
| `20261201173622_phase2_modules_and_dashboard` | 01/12/2026 | Module availability + dependency trigger, `organisations.dashboard_widgets` (validated), business-type check, `create_organisation()` seeds widgets |
| `20261201190435_p3_permissions_and_modules` | 01/12/2026 | 8 permissions + role-template grants; `daily_operations`, `tasks`, `sop_library`, `handovers` made available; helpers `module_member`, `try_uuid`, `org_today`, `notify`, `members_with_permission`; recommended modules switched on for new organisations |
| `20261201190552_p3_daily_operations` | 01/12/2026 | Checklist templates/versions/items/runs/responses, corrective actions, validation and completion triggers, `save_checklist_template()` and `todays_checklists()` RPCs |
| `20261201190646_p3_tasks_and_handovers` | 01/12/2026 | `tasks`, `task_comments` (recurrence, assignment notifications, status-only edits for staff); `handovers`, `handover_items` (acknowledgement rules, convert-to-task) |
| `20261201190910_p3_sop_library` | 01/12/2026 | `sop_categories`, `sop_documents`, `sop_versions`, `sop_acknowledgements`; `sop_transition()` workflow RPC; `sop_acknowledgement_status()` |
| `20261201190932_p3_evidence_and_action_centre` | 01/12/2026 | Private `evidence` storage bucket + policies; `action_items()` Action Centre RPC |
| `20261201200340_p4_permissions_and_staff` | 01/12/2026 | `staff.view/manage`, `training.manage/assign`; Staff and Training modules available; `can_view_member`/`can_manage_member`; staff profiles, onboarding, certificates, skills |
| `20261201200640_p4_training` | 01/12/2026 | Courses, versions, lessons, questions, answer keys, assignments, attempts; `save_course_draft`, `publish_course`, `submit_training_attempt`; SOP-publish → training assignment trigger |
| `20261201200720_p4_action_centre_training` | 01/12/2026 | `action_items()` adds training due/overdue and expiring certificates |
| `20261202004727_remove_training` | 02/12/2026 | Training module removed (owner decision): course/assignment/attempt tables, RPCs, permissions, module and widget dropped; `action_items()` without training |
| `20261202005507_access_and_demo` | 02/12/2026 | `private.platform_admins`, `access_grants`, `access_requests`, `request_access()` (public, rate limited), `can_create_organisation()`, organisation access gate trigger, `organisations.is_demo/demo_expires_at`, `start_demo()` + `seed_demo()` + 24 h cleanup, demo invitations blocked |
| `20261202010654_titles_and_demo_seed_fix` | 02/12/2026 | Corrective-action titles show the safe range; demo seed records readings on the right items |
| `20261202012554_stage_c_incidents` | 02/12/2026 | `incidents` module + `incidents.report/manage`; `incident_reports` (reporter/owner/manager visibility, managers or owner update, column grants, notify on report/assign/resolve, audit); private `incident-photos` bucket; switched on for existing workspaces |
| `20261202012635_stage_c_briefings` | 02/12/2026 | `briefings` module + `briefings.publish`; `briefings` (immutable, archive only) and `briefing_acknowledgements`; `private.briefing_audience()`; notify the audience on publish; switched on for existing workspaces |
| `20261202200000_push_function_url_setting` | 02/12/2026 | `private.app_settings` (not exposed); `private.queue_push()` reads `functions_base_url` from it instead of a hard-coded project address (set per project; London value set at the move) |
| `20261202213718_platform_admin_businesses` | 02/12/2026 | `organisations.suspended_at/suspended_reason`; membership, permission and tablet checks exclude suspended businesses; `my_suspended_workspace()`; `private.platform_audit_log`, `require_platform_admin()`, `platform_log()`; admin RPCs `admin_businesses`, `admin_overview`, `admin_business`, `admin_set_suspension`, `admin_set_module`, `admin_set_demo`, `admin_activity`, `admin_log_access` (authenticated, admin check inside, metadata only) |
| `20261202220801_hr_pay` | 02/12/2026 | `hr_pay` module, `hr.view` / `pay.manage`, `hr_payroll` role; Vault key `hr_field_key`; `private.staff_personal` (NI encrypted), `private.pay_rates` (append-only), `private.hr_access_log`; `private.hr_can()` (module + permission + aal2); RPCs `hr_get_personal`, `hr_reveal_ni`, `hr_save_personal`, `pay_history`, `pay_current`, `pay_set_rate`, `payroll_export`, `labour_cost`, `hr_access_log_list` |
| `20261202221040_hr_pay_recommend_fix` | 02/12/2026 | HR & Pay only recommended for business types that also recommend Staff Management (otherwise creating a workspace failed) |
| `20261202221158_hr_ni_example` | 02/12/2026 | `private.normalise_ni()` error message uses a valid example number |
| `20261202233843_leave_types` | 03/12/2026 | Stage H3a: `leave_types` (nine UK defaults per workspace, no sickness type), `bank_holidays`, `rota_settings.bank_holiday_region` / `leave_day_hours`, `leave_requests.leave_type_id` / `hours_per_day` / `recorded_by` (`kind` now follows the type), `record_leave()` for managers |
| `20261202234457_leave_recorded_cancel` | 03/12/2026 | Leave a manager recorded (e.g. a no-show) can only be withdrawn by a manager of that person, not by the person |
| `20261203000605_h3b_payroll_readiness` | 03/12/2026 | Stage H3b: `clock_settings.auto_approve` / `auto_approve_minutes`, `time_entries.auto_approved` (set only by the clock-out trigger), `add_time_for_shift()`, `payroll_checks()`, `labour_cost_actual()`, `payroll_export()` recreated with rota, contracted and paid-leave columns (`private.paid_leave_days()`) |
| `20261203002541_h3c_workforce` | 03/12/2026 | Stage H3c: `availability.status` / `starts_on` / `ends_on` / `decided_by` / `decided_at` / `decision_note` (status set by the insert trigger), `rota_settings.availability_needs_approval`, `decide_availability()`, new table `birthdays` (opt-in, day and month), report functions `attendance_summary()`, `overtime_summary()`, `labour_cost_breakdown()`, `pay_rate_changes()` (logged) and `team_leavers()` |
| `20261203010718_h4_department_rota_training` | 03/12/2026 | Stage H4: `private.can_manage_department()` and `private.manages_all_departments()`; shift, template-shift and staffing-level policies and `publish_rota()` now use the planning rule (department-limited managers plan only their departments; property-wide records need whole-property access); `shift_before_write()` stops a department-limited manager putting someone from another department on a department's shift; `shifts.is_training` and `rota_template_shifts.is_training`; `labour_cost()`, `labour_cost_actual()`, `labour_cost_breakdown()` and `payroll_export()` recreated with training columns (operational cost excludes training; payroll includes it); new `training_report()` |
| `20261203031105_p5a_head_chef` | 03/12/2026 | Phase 5a owner decision: only the Head Chef keeps and approves allergen information. New permission `allergens.assign` (Owner, Admin); new role template and system role `head_chef` in every organisation (Department Manager permissions plus `allergens.manage` and `allergens.approve`); those two permissions removed from every other role, custom roles included; `private.holds_all_role_permissions()` lets a holder of `allergens.assign` invite or move people into a role with the allergen permissions; `private.can_approve_allergens()` is now just `allergens.approve` (no Kitchen-assignment check) |
| `20261203034529_showcase_demo` | 03/12/2026 | Showcase demo (owner request): `private.showcase_demo` (singleton: the demo login and its organisation; no grants), `private.demo_allergen_items()` and `private.build_showcase_demo()` (`SECURITY DEFINER`, `search_path = ''`, no grants: platform only). The builder deletes the previous demo, its 69 fictional people (`@team.oakmere-demo.test`) and the login's MFA factors, then creates "Oakmere House Hotel & Brasserie" (`is_demo`, no expiry) with fictional data in every module except HR & Pay, acting as each person so triggers record the right people |
| `20261203035247_showcase_demo_fixes` | 03/12/2026 | Builder fixes: acts as the demo login straight after creating its membership; birthdays added by each person; ingredient source `supplier` |
| `20261203035535_showcase_demo_absence_note` | 03/12/2026 | The demo's absence notes no longer give a reason (managers record the type only) |
| `20261203041216_rls_set_based_checks` | 03/12/2026 | Performance: set-returning twins of the RLS helpers (`private.rls_member_orgs`, `rls_module_orgs`, `rls_permission_orgs`, `rls_my_memberships`, `rls_assigned_locations`, `rls_all_department_orgs`, `rls_department_assignments`, `rls_manageable_members`, `rls_viewable_members`; `SECURITY DEFINER`, `search_path = ''`, execute for `authenticated` only) and `private.rls_rewrite()` (no grants), which turns a helper call on row columns into the same condition as a set test |
| `20261203042254_rls_set_based_policies` | 03/12/2026 | Rewrites 152 of 179 policies with `private.rls_rewrite()` so permission, location, department and person checks run once per statement instead of once per row. Same rules; proved equivalent (see SECURITY.md §1u) |
| `20261203112400_p5b_food_safety` | 03/12/2026 | Phase 5b: `food_safety` module available; permissions `food_safety.record` and `food_safety.manage`; `corrective_actions.source_type` adds `temperature` and `delivery`; tables `fs_equipment`, `fs_temperature_logs`, `fs_deliveries`, `fs_cleaning_tasks`, `fs_cleaning_signoffs` (records immutable; who and when set by triggers); `private.fs_period_start()`, `fs_period_end()`, `fs_open_action()`; `fs_cleaning_schedule()`; `incident_reports.food_category` |
| `20261203112418_p5b_action_centre` | 03/12/2026 | `action_items()` adds `cleaning_missed` (missed periods that ended in the last 7 days) and `temperature_missing` (no reading today after 12:00, organisation time) |
| `20261203112527_p5b_cleaning_start_date` | 03/12/2026 | `fs_cleaning_tasks.starts_on` has no default; the trigger sets it to the given date or today, never later than today |
| `20261203120435_showcase_demo_food_safety` | 03/12/2026 | Demo builder: `private.demo_food_safety()` and `private.demo_resolve_action()` (`SECURITY DEFINER`, `search_path = ''`, no grants: platform only); `build_showcase_demo()` now calls the food safety step before it finishes. Records are added through the normal triggers, then back-dated; past problems get an already-resolved corrective action |
| `20261203120921_p5c_device_times` | 03/12/2026 | Phase 5c: insert grants on `fs_temperature_logs.recorded_at` and `fs_cleaning_signoffs.signed_at`; `private.fs_device_time()` (null → now; refuses more than 5 minutes ahead or more than 72 hours old; never later than now); temperature and sign-off triggers use it; a sign-off's default period, lateness and "future period" check use the day it was signed (organisation time) |
| `20261203120933_p5c_food_safety_photos` | 03/12/2026 | `photo_path` (≤300) on `fs_temperature_logs`, `fs_deliveries`, `fs_cleaning_signoffs`, with insert grants; `private.fs_photo_before_insert` (path must be `{org}/{caller}/{uuid}.jpg|jpeg|png|webp`); private bucket `food-safety-photos` (5 MB; JPEG, PNG, WebP); storage policies: upload to your own folder with the module and record/manage permission; view only when a record you can see refers to the photo; owners delete photos no record refers to |
| `20261203120946_p5c_checklist_countersign` | 03/12/2026 | `checklist_verifications` (one per run; note ≤500; who, when and property set by trigger; run must be completed and by someone else; audited; no update or delete grants); RLS: read with the module and property access, insert with `checklists.manage`; `action_items()` adds `checklist_countersign` |
| `20261203120956_p5c_food_safety_retention` | 03/12/2026 | `organisations.food_safety_retention_months` (null or 12–120; owners update it); `fs_purge_expired(org, dry_run)` (`SECURITY DEFINER`, `search_path = ''`; needs `org.manage` and the module; dry run counts; otherwise deletes temperature logs, deliveries and sign-offs older than the cutoff, writes an audit event and returns the photo paths) |
| `20261203121236_p5c_photo_cleanup_select` | 03/12/2026 | Storage: owners can also read photos no record refers to (needed so they can delete them) |
| `20261203123920_showcase_demo_countersign` | 03/12/2026 | Demo builder: `private.demo_countersign()` (`SECURITY DEFINER`, `search_path = ''`, no grants); yesterday's kitchen checks get one reading at 6.8°C; the run two days ago is countersigned by the GM; `build_showcase_demo()` calls it after the food safety step |
| `20261203124002_showcase_demo_countersign_fix` | 03/12/2026 | `demo_countersign()` finds yesterday's corrective action by its run and dates it at the reading |
| `20261203130004_rota_days_off` | 03/12/2026 | `rota_days_off` (membership, day; unique per person and day): select own or managed people, insert/delete by `rota.manage` for managed people (set-based `rls_manageable_members`), no update; module `rota` required |
| `20261203140025_rota_versions_history` | 03/12/2026 | Permissions `rota.override`, `rota.lock`. `shifts`: `changed_since_publish`, `published_version`, `previous_version`, `required_skill_id`; trigger `shifts_track_changes`; change notifications moved to `publish_rota`. `shift_history` (immutable log; managers at their properties, people their announced removals), `rota_publications` (read-only snapshots), `rota_overrides` (insert with `rota.override`; no update/delete), `rota_settings.validation_rules`. Functions `apply_rota_changes` (atomic, invoker), `revert_rota_week` (definer, scoped), rewritten `publish_rota` |
| `20261203141522_rota_history_withdrawn` | 03/12/2026 | `shift_history.withdrawn_at`: removals undone by a revert are hidden from the person |
| `20261203144114_rota_history_cascade` | 03/12/2026 | `private.shift_log()`: removals by cascade when a property or organisation is deleted are not logged (fixes deleting an organisation with shift history) |
| `20261203153234_rota_staff_tags` | 03/12/2026 | `rota_tags`, `rota_tag_members`: planning tags for the rota board; rota managers only (RLS), cascade on tag, membership or organisation removal |
| `20261203161433_rota_regular_and_timesheets` | 03/12/2026 | `rota_regular_shifts` (person, property, weekday, times, break, department, job title, every 1 or 2 weeks from `anchor_week`, optional end date): select by rota managers for people they plan and by the person (set-based `rls_manageable_members`, `rls_my_memberships`), insert at managed properties, delete; no update. `rota_timesheet_candidates(location, week)` and `create_timesheets_from_shifts(location, week, shift_ids)`: `SECURITY DEFINER`, `search_path = ''`, need `time.manage` at the property and to manage each person; never change existing time |
| `20261203165033_showcase_demo_rota_planning` | 03/12/2026 | Demo builder: `private.demo_rota_planning()` (`SECURITY DEFINER`, `search_path = ''`, no grants) adds fictional opening hours, time bands, events, a blackout, budgets, forecasts, comments, staff tags, regular shifts (from this week's published shifts) and a locked past week; `build_showcase_demo()` calls it after the countersign step |
| `20261203220033_leave_types_owner_list` | 03/12/2026 | Owner's list of leave types (owner request 03/12/2026): new defaults Compassionate leave, Explained absence, Holiday leave, Bank holiday, Maternity leave, Paternity leave, Statutory sick leave, TOIL (lieu day), Unpaid absence / no-show, Unpaid leave. `leave_types.reason_required` / `reason_prompt` (≤ 120 characters); `system_key` allows `maternity`, `paternity`, `sick`. Existing workspaces: default names left unchanged are renamed, the old Family leave / Other leave defaults are archived (only if still named as created), and the new types are added. Sick leave asks for no reason and staff cannot request it |
| `20261203220114_leave_window` | 03/12/2026 | `leave_requests.start_time` / `end_time` (part day, same day only) and `department_id`; a reason is required where the type asks for one; managers can delete (cancel) any pending or approved leave for people they manage and the person is told; the person can only cancel their own requests. `record_leave()` takes times, department and pending; new `record_leave_with_shifts()` (SECURITY INVOKER) records leave and keeps, vacates or deletes the person's overlapping shifts in one transaction and clears marked days off |
| `20261203232604_export_audit` | 03/12/2026 | `public.log_export(org, kind, detail)` (SECURITY DEFINER, `search_path = ''`): records a rota, timesheet or payroll download in `audit_logs` (who, which week or period and property, format, row count; never contents). The caller needs the download's own permission (`rota.manage`; `time.manage`; `pay.manage` with MFA via `hr_can`) and module; only known keys with checked values are kept, and a property from another business is dropped. Not callable by `anon`. Tests: `export_audit_test.sql` 6/6 |
| `20261204002021_showcase_demo_new_features` | 04/12/2026 | `private.demo_new_features(org, a, b, users, today)` (SECURITY DEFINER, `search_path = ''`, no grants) patched into `private.build_showcase_demo()` as step 15: sick leave with shifts left open, part-day leave, a pending TOIL day entered by a manager, and three download events via `public.log_export()`. Demo data only; no schema change |
| `20261204020412_p6a_action_centre` | 04/12/2026 | Phase 6A. Permissions `actions.manage` and `actions.escalations` (templates and existing system roles). `public.action_settings` (one row per organisation: `raise_after_hours`, `alert_after_hours`, `alerts_on`; members read, `org.manage` writes). `public.action_item_states` (owner and snooze per item, keyed by organisation, kind and reference; read by `actions.manage` or the owner; no delete grant; trigger checks the owner holds `actions.manage` and snoozes are at most 7 days). `public.action_items()` recreated with `location_id` and rota/time kinds. New `public.action_centre()` (raised priority, owner, snooze), `public.set_action_item()` (invoker), `public.action_assignees()` (definer). `private.action_alerts` and `private.action_escalation_sweep()`; extension **pg_cron** switched on (owner approved 04/12/2026) with job `action-escalations` every 15 minutes |
| `20261204021405_p6a_escalation_kinds` | 04/12/2026 | Only operational kinds (checks, issues, tasks, handovers, cleaning, temperatures, allergen reviews, clock-ins, open shifts) rise in priority or alert by age |
| `20261204021917_p6a_assign_notify_once` | 04/12/2026 | Assignment notification moved to an AFTER trigger (`private.action_item_state_notify`) so an upsert notifies once |
| `20261204031426_p6c_reports` | 04/12/2026 | Phase 6C. `public.report_labour(p_org, p_from, p_to, p_location)` (per property: published rota minutes, training minutes, open shifts, clocked minutes, weekly budgets pro rata, forecast covers and sales) and `public.report_food_safety(...)` (readings, out of range, equipment-days logged, cleaning outcomes, deliveries, food safety issues, corrective actions and median hours to fix). Both jsonb, `SECURITY INVOKER`, Reports module + `reports.view`, periods up to ten years, `authenticated` only |
| `20261204031507_p6c_food_safety_dates` | 04/12/2026 | `report_food_safety` day series cast to dates |
| `20261204031659_p6c_equipment_days` | 04/12/2026 | Equipment-days start from the first reading when that is earlier than the day the equipment was added (imported or back-filled records) |
| `20261204032334_p6c_food_safety_today` | 04/12/2026 | Today's unfinished work is not counted: cleaning counts only done, late or missed items; today's equipment-days count once a reading exists |
| `20261204033127_p6_showcase_demo` | 04/12/2026 | `private.demo_phase6(org, a, b, users, today)` (SECURITY DEFINER, `search_path = ''`, no grants) patched into `private.build_showcase_demo()` as step 16: the demo business's start date moved back to its first record (so Reports have earlier periods to compare), and as the general manager through `public.set_action_item()` one Action Centre item taken, one given to the demo login and one snoozed until 08:00 tomorrow. Demo data only; no schema change |
| `20261204035612_p6_showcase_demo_checklists` | 04/12/2026 | `private.demo_checklist_history(org, a, b, users, today)` (SECURITY DEFINER, `search_path = ''`, no grants) patched into `private.build_showcase_demo()` before step 16: dates demo locations and checklist templates four weeks back and adds 27 days of completed, late and missed daily checklist runs. Demo data only; no schema change |
| `20261204104358_p6c_report_operations_today` | 04/12/2026 | `public.report_operations()` replaced: today's scheduled checklists count as due only once their due time has passed or they are completed. Grants unchanged (authenticated only) |
| `20261204125211_speed_approvals_count` | 04/12/2026 | `public.approvals_count(p_org)` (SECURITY INVOKER, stable): the number on the menu's Approvals badge in one call, with the same module and permission gates and RLS as the inbox and the same per-list caps. Execute for authenticated only. Tests: `approvals_count_test.sql` **5/5** |
| `20261204131744_bugfix_allergen_approve` | 04/12/2026 | Bug scan. `public.allergen_fingerprint(p_recipe)` (invoker, stable): the current suggested result as text. `allergen_approve(p_recipe, p_note, p_expected)` replaces the two-argument version: it refuses while any allergen is still "not checked" and, when `p_expected` is given, when the ingredients changed after the page was opened. Tests: `allergens_test.sql` **12/12** |
| `20261204132231_bugfix_assignment_guard` | 04/12/2026 | Bug scan (security). `private.can_change_assignment()` and invoker trigger `employee_assignment_guard` on `employee_assignments`: a direct write needs `people.manage`, every permission of the person's role, and either access to all properties or (not your own assignment, you work at that property and the department is yours or you have `departments.access_all`). Stops a manager assigning themselves to other properties. Tests: `assignment_guard_test.sql` **6/6** |
| `20261204132522_bugfix_table_grants` | 04/12/2026 | Bug scan (security). Revokes Supabase's default table grants (including TRUNCATE, which ignores RLS) from `anon` and `authenticated` on `staff_profiles`, `onboarding_steps`, `onboarding_progress`, `certificates`, `skills`, `staff_skills`, `access_grants`, `access_requests`, then re-grants only the intended table and column grants. Tests: `table_grants_test.sql` **3/3**, `rls_phase4_test.sql` **8/8** |
| `20261204132859_bugfix_invitation_revoke` | 04/12/2026 | Bug scan (security). The invitations update policy only allows revoking an open invitation (USING `revoked_at is null`, WITH CHECK `revoked_at is not null`); a revoked invitation can no longer be reinstated. Tests: `bugfix_scan_test.sql` B1 |
| `20261204132908_bugfix_checklist_run_date` | 04/12/2026 | Bug scan. Invoker trigger `checklist_run_before_insert`: a run started through the API must be for today or yesterday (London) and use the template's current version, so records cannot be back-dated. Tests: `bugfix_scan_test.sql` B2 |
| `20261204132912_bugfix_auto_approve_no_location` | 04/12/2026 | Bug scan. `private.auto_approvable()`: when the property has a location set, a QR clock-in with no device location is no longer auto-approved; it waits for a manager. Tests: `bugfix_scan_test.sql` B3 |
| `20261204135541_gdpr_deleted_people` | 04/12/2026 | Delete a person (owner decision: keep 10 years). `memberships.deleted_at`; `public.deleted_members` archive (name, email, role, properties, who deleted, reason, `retain_until` = London date + 10 years, `restored_at`), select for `people.manage` only, no API writes. `delete_member(p_membership, p_reason)` (definer: `people.manage`, holds every permission of the person's role, may manage them, never self, never the last owner) suspends the membership, sets `deleted_at`, snapshots the archive row, removes their notifications in that business and revokes open invitations. Invoker trigger `memberships_deleted_guard` blocks API updates to a deleted membership. `accept_invitation` restores the same membership on re-invite and sets `restored_at`. `memberships.user_id` FK now ON DELETE RESTRICT (deleting an account directly is refused while memberships exist, so records cannot cascade away); NOT NULL dropped on `briefings.published_by`, `checklist_responses.responded_by`, `handovers.author_id`, `incident_reports.reported_by`, `rota_overrides.overridden_by`. pg_cron job `purge-deleted-people` (03:17 daily) runs `private.purge_deleted_members()`: after `retain_until` it deletes the membership (and its records), the archive row, and the account when it has no other memberships and is not a platform admin. Tests: `deleted_people_test.sql` **9/9** |
| `20261204140446_bugfix_private_function_grants` | 04/12/2026 | Bug scan round 2 (security). `private.membership_org()` only answers for businesses the caller belongs to; execute revoked from `public`/`anon` on helper and trigger functions (re-granted to `authenticated` where policies need them); `fs_cleaning_schedule` no longer callable by `anon`. Tests: `bugfix_round2_test.sql` R6, R7 |
| `20261204140452_bugfix_atomic_invite_handover` | 04/12/2026 | Bug scan round 2. Invoker functions `create_invitation(p_org, p_email, p_role, p_location, p_token_hash)` (revokes the open invitation and inserts the new one in one transaction) and `create_handover(p_org, p_location, p_department, p_shift_label, p_notes, p_items)` (handover and up to 50 items in one transaction). RLS still applies. Tests: `bugfix_round2_test.sql` R3, R4 |
| `20261204140509_bugfix_sop_draft_title` | 04/12/2026 | Bug scan round 2. `sop_versions.draft_title`, `draft_category_id` (update grant): a draft of a published procedure keeps its new title and category until approval; `sop_transition('approve')` copies them to the document. Tests: `bugfix_round2_test.sql` R5 |
| `20261204140514_bugfix_recurring_tasks` | 04/12/2026 | Bug scan round 2. `task_after_write`: completing a recurring task again (after reopening) no longer makes a second next task; the next due date keeps the local clock time in the business's time zone across BST/GMT and is moved past now. Tests: `bugfix_round2_test.sql` R2 |
| `20261204140520_bugfix_cleaning_schedule_range` | 04/12/2026 | Bug scan round 2. `fs_cleaning_schedule` starts at `greatest(p_from, starts_on, p_to - 3660)`, so reports over long periods are no longer cut to 93 days. |
| `20261204140644_bugfix_action_centre_items` | 04/12/2026 | Bug scan round 2. `action_items()`: recurring items get a fresh id per occurrence (checklist overdue per template, property and day; cleaning missed per task and period; temperature missing per equipment and day) so a "done" or snooze from one day no longer hides the next. Direct writes to `action_item_states` are refused by trigger `action_item_state_via_rpc`; only `set_action_item()` (which sets a transaction-local flag) can write. Tests: `bugfix_round2_test.sql` R1, `action_centre_test.sql` |
| `20261204144349_people_employment_dates` | 04/12/2026 | Owner request: start and end dates for people. `memberships.starts_on` (default today, London; backfilled from `staff_profiles.start_date` or the join date) and `ends_on` (last day), check `ends_on >= starts_on`. Written only through `set_member_dates(p_membership, p_starts_on, p_ends_on, p_end_now)` and `reactivate_member(p_membership, p_starts_on)` (definer; same checks as `delete_member` via `private.check_member_manageable()`; an end date is refused for the last active owner). An end date in the past or "end now" suspends at once; otherwise pg_cron job `end-memberships` (hourly, minute 7) runs `private.end_due_memberships()` after the last day. People who left stay as `status = 'suspended'` with `ends_on` set until reactivated or deleted. Trigger `memberships_reactivate_clears_end` clears a past end date when reactivated through the old Suspend/Reactivate control; trigger `staff_profiles_sync_start` keeps `starts_on` in step with the Staff profile start date. Tests: `employment_dates_test.sql` **9/9** |
| `20261204145724_showcase_demo_people_dates` | 04/12/2026 | Demo builder step 17: `private.demo_people_dates(org, a, b, users, today)` and `private.demo_drop_shifts_after(membership, from)` (SECURITY DEFINER, `search_path = ''`, no grants). As the demo login (owner), through `set_member_dates()` and `delete_member()`: two team members who left (last day 18 and 40 days ago), one leaving in 12 days, one deleted with a reason; their shifts after their last day are removed (locked weeks are left). Demo data only; no schema change |
| `20261204155658_p7a_maintenance_tables` | 04/12/2026 | Phase 7A. Module `maintenance` set to available; permissions `maintenance.report` (roles holding `checklists.complete`) and `maintenance.manage` (roles holding `checklists.manage`). Tables `mt_assets` (equipment register; generated `next_service_on` = last service or purchase date + interval; optional unique link to `fs_equipment`; contractor name/phone/email), `mt_jobs` (fault or service; priority low/normal/high/urgent; status reported/assigned/waiting/fixed/cancelled; assignee and/or contractor; due date; source manual/handover/incident; photo; `client_id` for retries; resolution, cost in pence, fixed by/at) and `mt_job_notes` (immutable timeline: notes plus automatic status/assigned/priority/due entries with `meta` jsonb). RLS with set-based `private.rls_*` helpers: equipment and jobs visible to members at the property (jobs also to the reporter and assignee); equipment written by `maintenance.manage` at the property; faults inserted by `maintenance.report` at the property (column grants; trigger sets reporter, status and clears manager fields; services and due dates only for managers; source must be visible to the reporter); **no UPDATE or DELETE grants on jobs or notes**; notes insert only `organisation_id, job_id, body`. Notifications: `maintenance.reported(_urgent)` to managers at the property, `maintenance.assigned`, `maintenance.fixed`. Private bucket `maintenance-photos` (`{org}/{user}/{uuid}.jpg`, readable only with a visible job). Audit triggers on equipment and jobs |
| `20261204155807_p7a_maintenance_job_functions` | 04/12/2026 | `public.mt_manage_job(job, priority, assigned_to, contractor, due_on)` (managers at the property; assignee must work there; logs timeline entries; reported→assigned when someone is assigned) and `public.mt_set_job_status(job, status, text, cost_pence)` (managers: any change; the assignee: assigned/waiting/fixed on an open job only; fixed and cancelled need text; a fixed service moves `mt_assets.last_serviced_on` to today). Both SECURITY DEFINER, `search_path = ''`. `public.mt_import_fs_equipment(org)` (security invoker) copies food-safety equipment not yet listed. Helper `private.mt_is_manager(org, location)` |
| `20261204155932_p7a_maintenance_action_centre` | 04/12/2026 | `public.action_items()` gains `maintenance_urgent`, `maintenance_overdue` (managers), `maintenance_mine` (assignee), `service_due` (14 days ahead or overdue, no open service job) and `warranty_expiring` (30 days); per-occurrence md5 ids for the service and warranty items. Rest unchanged |
| `20261204162402_p7a_showcase_demo_maintenance` | 04/12/2026 | Demo builder step 18: `private.demo_maintenance(org, a, b, users, today)` — equipment (food-safety fridges copied in, plus eight fictional items), jobs at every stage, one raised from the demo's walk-in fridge issue, a fixed job with a cost, a completed and a booked service. Contractors fictional; phone numbers from Ofcom's drama range. Dry-run in a rolled-back transaction: 16 equipment items, 8 jobs, 15 timeline entries. Not yet applied to the live demo |
| `20261204172852_p7b_audit_tables` | 04/12/2026 | Phase 7B. Module `audits` set to available; permissions `audits.conduct` (roles holding `actions.resolve`) and `audits.manage` (roles holding `checklists.manage`). Tables `au_templates` (location null = all properties; category; pass mark; frequency none/weekly/fortnightly/monthly/quarterly; `current_version_id`; archived), `au_template_versions` (immutable; version number and pass mark), `au_questions` (position, section, label, guidance, weight 1–10, critical, photo_on_fail), `au_runs` (in_progress/submitted/approved/cancelled; score, points, pass mark, critical_failed, passed fixed at submit; approval and cancellation), `au_answers` (append-only; pass/fail/na, note, photo, action owner and due date; `client_id` unique for retries; the latest answer counts) and `au_actions` (one per failed question per audit; owner, due date, open/done/cancelled, closing note and photo). **Signed-in users have SELECT only; every write goes through the functions below.** RLS with set-based `private.rls_*` helpers: templates and audits visible to `audits.conduct`/`audits.manage` at the property; questions also to the owner of an action; actions to their owner or anyone who can see the audit. Private bucket `audit-photos` (`{org}/{user}/{uuid}.jpg`; upload to your own folder; readable only through a visible answer or action). Audit triggers on templates, versions, audits and actions |
| `20261204174620_p7b_audit_functions` | 04/12/2026 | SECURITY DEFINER, `search_path = ''`: `au_save_template` (new version only when questions or pass mark change; all-properties templates need `locations.access_all`), `au_set_template_archived`, `au_start_run` (idempotent with a device id), `au_record_answer` (auditor only, while in progress; device time within 72 hours), `au_submit_run` (every question answered, photos where needed; scores; creates actions; notifies `audit.action_assigned`, `audit.submitted`/`audit.failed`), `au_approve_run` (another manager), `au_cancel_run`, `au_manage_action`, `au_set_action_status` (owner: done only; done and cancelled need a note; notifies `audit.action_done`). Invoker `au_schedule(org)` (next due date per template and property). Helpers `private.au_can`, `private.au_version_questions`, `private.au_latest_answers` |
| `20261204174754_p7b_audit_action_centre` | 04/12/2026 | `public.action_items()` gains `audit_approval`, `audit_action_overdue`, `audit_action_mine` and `audit_due` (repeating audits due within 3 days with none in progress; md5 id per occurrence). Rest unchanged |
| `20261204174914_p7b_report_audits` | 04/12/2026 | `public.report_audits(org, from, to, location)` → `{properties: [...], trend: [...]}`: audits, average score, passed, failed, critical fails and actions raised/done/on time/overdue per property, and the average score per property per month. Needs the reporting module and `reports.view`; only properties the person can see |
| `20261204182855_p7b_showcase_demo_audits` | 04/12/2026 | Demo builder step 19: `private.demo_audits(org, a, b, users, today)` and helper `private.demo_audit_run(...)` — the three example templates, eight weeks of audits at both properties (scores improving), actions mostly closed with a few late, one open and overdue, one audit awaiting approval, one in progress. Back-dated notifications removed. Dry-run in a rolled-back transaction: 24 audits, 29 actions (1 overdue). Not yet applied to the live demo |
| `20261204185715_p7c_stock_tables` | 04/12/2026 | Phase 7C. Module `stock` set to available; permissions `stock.count` (roles holding `food_safety.record`) and `stock.manage` (roles holding `checklists.manage`), in role templates and system roles. Tables `st_suppliers` (contact, account, order days; archived; active names unique per organisation), `st_items` (property, name, category, unit, storage area, supplier and code, `unit_cost_pence`, par and reorder levels with reorder ≤ par, `on_hand`, `last_counted_at`; archived; active names unique per property), `st_stocktakes` (everything or one category; in_progress/submitted/approved/cancelled; one in progress per property; counted / not counted), `st_stocktake_counts` (append-only; `client_id` unique) and `st_movements` (append-only ledger: opening, delivery, waste, count, adjustment; change, quantity after, cost snapshot, reason, note, supplier, reference, stocktake, batch; `client_id` unique). **Signed-in users have SELECT only, and the cost columns are left out of the column grants; every write goes through the functions below.** RLS with set-based `private.rls_*` helpers: items, stocktakes, counts and movements visible to `stock.count`/`stock.manage` at the property; suppliers organisation-wide. Audit triggers |
| `20261204190040_p7c_stock_functions` | 04/12/2026 | SECURITY DEFINER, `search_path = ''`: `st_save_supplier`, `st_set_supplier_archived`, `st_save_item` (opening quantity writes an opening movement), `st_set_item_archived`, `st_record_waste` (Other needs a note), `st_book_delivery` (lines as JSON; only managers' costs change the item), `st_adjust` (managers; note required), `st_start_stocktake` (joins the one in progress), `st_record_count`, `st_submit_stocktake` (applies the latest count per item as count movements), `st_cancel_stocktake` (starter or manager), `st_approve_stocktake` (manager; notifies `stock.stocktake_approved`), `st_item_costs` and `st_stocktake_lines` (values for managers only). Device times accepted up to 7 days back. Helpers `private.st_can`, `private.st_can_count`, `private.st_when`, `private.st_move` |
| `20261204191106_p7c_stock_action_centre` | 04/12/2026 | `public.action_items()` gains `stock_low` (one line per property; severity 2 when something has run out), `stocktake_approval` and `stocktake_open` (in progress for over 12 hours; starter or manager). Rest unchanged |
| `20261204191158_p7c_report_stock` | 04/12/2026 | `public.report_stock(org, from, to, location)` → `{properties, reasons, top_waste}`: delivered, wasted and stocktake difference (values at the recorded cost), stock value now and items to reorder per property, waste by reason and the five most wasted items by value. Needs `reports.view` and `stock.manage` |
| `20261204194314_p7c_demo_stock` | 04/12/2026 | Demo builder step 20: `private.demo_stock(org, a, b, users, today)` — five fictional suppliers, 22 items, a week of deliveries and waste, a signed-off bar stocktake at the Brasserie and a food stocktake at the House awaiting sign-off, all through the `st_*` functions. Dry-run in a rolled-back transaction: 22 items, 48 movements, 5 to reorder |
| `20261204201504_p7d_event_tables` | 04/12/2026 | Phase 7D. Module `events` set to available; permissions `events.view` (roles holding `food_safety.record`) and `events.manage` (roles holding `checklists.manage`), in role templates and system roles. Tables `ev_spaces` (rooms per property, capacities; archived; active names unique per property), `ev_events` (room, title, type, status enquiry/provisional/confirmed/completed/cancelled, start/finish ≤ 7 days, guests and final numbers, layout, team notes, coordinator, sheet version / issued / changed, lifecycle stamps), `ev_event_details` (organiser contact and money; managers only), `ev_sheet_lines` and `ev_dietary` (working sheet; managers only), `ev_sheet_versions` (immutable issued snapshots, no prices) and `ev_tasks`. **Signed-in users have SELECT only; every write goes through the functions below.** RLS: managers see everything at their properties; the team sees confirmed and completed events, their issued versions and their own tasks. Audit triggers |
| `20261204201946_p7d_event_functions` | 04/12/2026 | SECURITY DEFINER, `search_path = ''`: `ev_save_space`, `ev_set_space_archived`, `ev_save_event` (with organiser details; room clash check for provisional/confirmed; flags the issued sheet as changed), `ev_set_status` (allowed moves only; cancel needs a reason and closes open tasks; notifies the coordinator), `ev_set_final_numbers`, `ev_save_sheet` (replaces the working lines and dietary needs; allergens checked against `allergens`), `ev_issue_sheet` (confirmed only; new version needs a note; notifies the coordinator and task owners), `ev_save_task`, `ev_set_task_done` (owner or manager), `ev_delete_task` (open tasks only). Helpers `private.ev_can`, `private.ev_check_clash` |
| `20261204202031_p7d_event_action_centre` | 04/12/2026 | `public.action_items()` gains `event_numbers_due` (severity 2 when overdue), `event_sheet_unissued` (detail `new`/`changed`; severity 2 within 2 days) and `event_task_mine` (severity 2 when overdue). Rest unchanged |
| `20261204202108_p7d_report_events` | 04/12/2026 | `public.report_events(org, from, to, location)` → `{properties, types}`: events starting in the period by property (confirmed, completed, cancelled, enquiries and provisional, guests, quoted value of confirmed and completed) and by type. Needs `reports.view` and `events.manage` |
| `20261204210858_p7d_demo_events` | 04/12/2026 | Demo builder step 21: `private.demo_events(org, a, b, users, today)` — four rooms and eight fictional events through the `ev_*` functions. Dry-run in a rolled-back transaction: 4 rooms, 8 events, 4 issued versions, 6 tasks |
| `20261204222023_p8a_assistant` | 04/12/2026 | Phase 8A: module `assistant`; permissions `assistant.ask`, `assistant.copilot`, `assistant.manage`; `tasks.source_type` allows 'assistant'; tables `ai_settings` (mode practice/live, automation level, monthly limit) and `ai_requests` (question log, 90 days); functions `ai_save_settings`, `ai_begin_request`, `ai_finish_request`, `ai_usage`, `assistant_search_sops` (invoker, published versions only); nightly purge `purge-ai-requests` |
| `20261204222424_p8a_assistant_audit_fix` | 04/12/2026 | `ai_save_settings` writes an `event` row to `audit_logs` (entity `assistant_settings`) |
| `20261204232700_p8a_demo_assistant` | 04/12/2026 | Demo builder step 22: `private.demo_assistant(org, users)` turns the assistant on in practice mode |
| `20261204234226_p8b_foreign_key_indexes` | 04/12/2026 | Phase 8B: adds an index (`<table>_<columns>_fk_idx`) for each of the 172 foreign keys in `public` and `private` that had none |
| `20261205141000_module_grants_backfill` | 05/12/2026 | Module plans (2/4): a grant for every module switched on (manual for businesses, trial for demos ending with the demo; showcase no end), applied before the access rule |
| `20261205142000_module_access_rule` | 05/12/2026 | Module plans (3/4): `org_granted_modules`, `person_module_ok`; `module_enabled` needs a grant; `module_member` / `rls_module_orgs` add the department rule; `check_module_rules` refuses ungranted modules (demos get trial grants); `enable_recommended_modules` dropped; `private.notification_kind_modules` and `notify` skip people who cannot reach the module; `workspace_context` returns `modules` (person), `org_modules`, `granted_modules`, `plan` via `private.workspace_modules()` |
| `20261205143000_module_grant_functions` | 05/12/2026 | Module plans (4/4): `admin_grant_module`, `admin_grant_plan` (one plan per business), `admin_end_grant` (refused under a dependant), `admin_save_plan` (returns businesses on the plan), `set_department_modules` (`modules.manage`, own departments, audit-logged); UK contract days (end date includes the day); grants switch a module on only where the business never had it; `admin_business` gains `grants`, `plan` and a `granted` flag; `admin_set_module` dropped; entitlement end may equal start (cancelled before starting) |
| `20261205150000_module_plans_review_fixes` | 05/12/2026 | Module plans review fixes: `org_granted_modules` drops a module whose dependency is not granted (raw set in `org_granted_modules_raw`); `admin_grant_plan` keeps the current plan until a future plan starts and refuses a change that strands a dependant; `admin_save_plan` checks the raw set; `check_module_rules` lets a module be switched off when its dependants are no longer granted; triggers `organisations_demo_grants_follow_expiry` (trial grants follow `demo_expires_at`) and `memberships_enable_demo_modules` (a visitor demo's first member switches on the recommended modules). Suite `module_plans_fixes_test.sql` (6/6) |
| `20261205140000_plans_and_department_modules` | 05/12/2026 | Module plans (1/4): `public.plans` (contract bundles, read-only to members, seeded with an empty `base`); `modules.department_scoped` (false for staff, rota, time_attendance, hr_pay); `subscription_entitlements.created_by` / `note`, an unknown-plan check trigger and a read policy for `modules.manage`; `public.department_modules` (which department-scoped modules a department uses; no rows = unrestricted; written only by function) |
| `20261205101815_p8e_legal_acceptances` | 05/12/2026 | Acceptance of the legal pages: `public.legal_acceptances` (user, optional organisation, document, version, time; unique per person, business, document and version; RLS: own rows, plus the business's for `org.manage`; select only) and `public.accept_legal_documents(p_documents, p_version, p_organisation_id)` (definer; refuses demo sessions; business acceptances need `org.manage`; without a business only the acceptable use policy) |
| `20261205002141_p8b_request_access_challenge` | 05/12/2026 | Request-access check: `private.access_challenge_key` (signing key), `private.access_challenge_uses` (used challenges, 3 hours), `public.access_challenge()` (anon), private helpers; `request_access()` now takes `p_challenge`, `p_signature` and `p_solution`, and the old five-argument version is dropped |
| `20261204234514_p8b_private_tables_rls` | 04/12/2026 | Phase 8B: RLS on for `private.platform_admins`, `demo_sessions`, `platform_audit_log`, `app_settings`, `showcase_demo`, `action_alerts` (defence in depth; no grants) |
| `20261203155711_rota_planning_calendar` | 03/12/2026 | `private.rota_managed_locations()` (set-based). `rota_opening_hours` (location, weekday), `rota_time_bands`, `rota_events` (event or blackout): everyone at the property reads, rota managers write. `rota_budgets` (location, week; hours and cost in pence), `rota_forecasts` (location, day; covers, sales in pence, note), `rota_comments` (author removes own): rota managers only. `rota_week_locks`: rota managers read, insert/delete need `rota.lock`; trigger `shift_week_lock` refuses any insert, update or delete of shifts in a locked week (deletes allowed when the property is being removed). `rota_settings.covers_per_labour_hour`. `updated_by`/`updated_at` set by trigger |
| `20261203124302_rename_taventra_hub` | 03/12/2026 | Product renamed: "Taventra Hub" replaces the old name in `require_platform_admin()`, a `report_operations()` comment and `build_showcase_demo()` texts (settings and grants unchanged) |
| `20261203022422_p5a_allergens` | 03/12/2026 | Phase 5a: `allergens` module available; permissions `allergens.manage` and `allergens.approve`; reference table `allergens` (the 14, with named cereals and nuts); `allergen_suppliers`, `allergen_ingredients` (+ `allergen_ingredient_allergens`, 14 rows seeded per ingredient), `allergen_recipes` (dishes and sub-recipes, review flag), `allergen_recipe_items`, `allergen_recipe_cross_contact`, immutable `allergen_dish_versions`, `allergen_acknowledgements`; change-control triggers (`private.allergen_flag`), loop and archive guards; `allergen_suggestion()`, `allergen_save_ingredient()`, `allergen_approve()` (needs `allergens.approve` and Kitchen or every-department access, blocked while anything is not checked); private bucket `allergen-specs`; `action_items()` adds `allergen_review`, `allergen_unapproved`, `allergen_unread` |
| `20261202182200_department_colours` | 02/12/2026 | `departments.colour` (teal, blue, violet, pink, red, orange, amber, green, slate; column grants), existing departments coloured by type |
| `20261202175210_time_attendance` | 02/12/2026 | `time_attendance` module, `time.clock` / `time.manage`; `clock_settings` (method kiosk/qr, position, radius, QR token, hashed tablet link), `clock_pins` (no client access), `time_entries` (with clock-event locations, originals on correction, approval lock), `time_breaks`; `clock_do`, `clock_action`, `clock_status`, `clock_resolve_qr`, `set_clock_pin`, `rotate_clock_qr`, `create_kiosk_link`, `kiosk_info`/`kiosk_clock` (anon, link + PIN), `add_time_entry`; late, away and short-break notifications |
| `20261202170458_shift_swaps` | 02/12/2026 | `shift_swaps` (offer, take with optional give-back, approve/decline, withdraw) with triggers and notifications; quiet mode in `private.shift_after_change()` |
| `20261202170402_rota_planning` | 02/12/2026 | `shifts.break_start`; `rota_settings` (swap approval, leave year, default leave days); `rota_people.leave_days`; `rota_templates` and `rota_template_shifts`; `staffing_requirements` |
| `20261202141116_stage_h_rota` | 02/12/2026 | Rota module and `rota.view` / `rota.manage`; `shifts` (draft/published), `shift_claims`, `leave_requests`, `availability`, `rota_people` (48-hour opt-out, contracted hours); `publish_rota()`; overlap and property triggers; notifications; module on for every workspace |
| `20261202134922_workspace_context` | 02/12/2026 | `workspace_context(slug)` SECURITY INVOKER: one round trip for organisation, membership, role, permissions, modules, profile name, organisation list, unread count and assignments |
| `20261202133701_reports_since_start` | 02/12/2026 | `report_operations()` accepts up to ten years, clamps the start to the organisation's creation date and returns it as `since` |
| `20261202130918_stage_e_reports` | 02/12/2026 | `reporting` module available (renamed Reports and Performance) and switched on; `reports.view`; `report_operations(org, from, to, location)` SECURITY INVOKER report over existing records (no new tables) |
| `20261202121504_stage_d_roles_and_departments` | 02/12/2026 | `departments.access_all`; General/Department/Duty Manager templates (and roles for existing organisations); `person_can_access_department()`, `can_access_department()`, `members_with_permission_in()`; department scoping on tasks, handovers, issues and staff records; `tasks.department_id` |
| `20261202121009_push_service_grants` | 02/12/2026 | Minimal grants for the Edge Function's service role: read notifications and set `pushed_at`; read, delete and update `last_used_at` on `push_subscriptions` |
| `20261202110020_push_notifications` | 02/12/2026 | `pg_net`; `push_subscriptions` (owner-only), `save_push_subscription()`; `notifications.pushed_at`; trigger handing new notifications to the `send-push` Edge Function |
| `20261202012717_stage_c_action_centre_and_demo` | 02/12/2026 | `action_items()` adds open issues and unread briefings; `seed_demo()` wraps the previous seed (`seed_demo_base`) and adds sample issues and a briefing |

Tests (self-rolling-back): `rls_core_test.sql` — **17/17**, `rls_phase2_test.sql` — **14/14**, `rls_phase3_test.sql` — **15/15**, `allergens_test.sql` — **12/12**, `rls_phase4_test.sql` — **8/8**, `access_demo_test.sql` — passed, `rls_stage_c_test.sql` — **14/14**, `push_test.sql` — **5/5**, `rls_stage_d_test.sql` — **10/10**, `reports_test.sql` — **7/7**, `workspace_context_test.sql` — **4/4**, `rota_test.sql` — **8/8**, `rota_h1b_test.sql` — **7/7**, `time_attendance_test.sql` — **9/9**, `platform_admin_test.sql` — **6/6**, `hr_pay_test.sql` — **12/12**, `leave_types_test.sql` — **12/12**, `payroll_checks_test.sql` — **7/7**, `workforce_h3c_test.sql` — **8/8**, `rota_h4_test.sql` — **8/8**, `approvals_count_test.sql` — **5/5** (04/12/2026), `assignment_guard_test.sql` — **6/6**, `table_grants_test.sql` — **3/3**, `bugfix_scan_test.sql` — **3/3** (bug scan, 04/12/2026), `deleted_people_test.sql` — **9/9**, `bugfix_round2_test.sql` — **7/7**, `employment_dates_test.sql` — **9/9** (04/12/2026), `maintenance_test.sql` — **12/12** (Phase 7A, 04/12/2026), `audits_test.sql` — **12/12** (Phase 7B, 04/12/2026), `stock_test.sql` — **12/12** (Phase 7C, 04/12/2026), `events_test.sql` — **12/12** (Phase 7D, 04/12/2026), `assistant_test.sql` — **12/12** (Phase 8A, 04/12/2026), `access_challenge_test.sql` — **9/9** (request-access check, 05/12/2026), `catalogue_test.sql` — **8/8** (Phase 8B, 05/12/2026: RLS, policies, grants, search paths, caller checks, foreign-key indexes and buckets across the whole database); last full run 05/12/2026 (Phase 8B): every suite passes.

## 1b. Phase 2 additions (implemented)

### invitations
`id, organisation_id, email citext, role_id (composite FK), location_id (composite FK, nullable), token_hash (sha256 hex, unique, never selectable), invited_by default auth.uid(), created_at, expires_at (default +7 days, max 30), accepted_at, accepted_by, revoked_at` — one open invitation per email per organisation.
- Insert: `people.manage` + inviter holds every permission of the role + can access the location.
- `get_invitation(token)` (anon + authenticated): organisation name, role name, email, status — only for a valid-format token that matches.
- `accept_invitation(token)` (authenticated): requires a **confirmed** email matching the invitation; creates the membership (or keeps an existing one), adds the location assignment, marks accepted. Single use.

### organisations.dashboard_widgets
Ordered `text[]` validated against the widget catalogue (CHECK). Seeded from `business_templates` at creation; editable with `org.manage`.

### Rules enforced by triggers
- Modules: only `available` modules can be switched on; dependencies must be on first; a module others depend on can't be switched off.
- Roles: archived roles can't be assigned (memberships, invitations); a role with active members can't be archived; archiving withdraws its open invitations.
