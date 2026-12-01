# Database Schema

_Last updated: 01/12/2026 · Status: design only. No migrations exist yet. Remote project: "F&B Hub app" (eu-west-1) has an empty `public` schema._

Conventions:
- `id uuid primary key default gen_random_uuid()`
- `created_at timestamptz not null default now()`, `updated_at` maintained by trigger, `created_by uuid references profiles(id)`
- Tenant tables: `organisation_id uuid not null references organisations(id) on delete cascade` + index
- Soft delete via `archived_at` for business records; hard delete only for GDPR erasure procedures
- Enums as Postgres enums only when stable; otherwise `text` + `check`
- Every table: RLS enabled, explicit `grant` to `authenticated`, nothing granted to `anon` except deliberately public data (none in MVP)
- Every migration documented in the change log at the bottom

## 1. Phase 1 – Core (to implement first)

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

### Helper functions (SECURITY DEFINER, `set search_path = ''`)
- `is_org_member(org uuid) returns boolean`
- `has_permission(org uuid, perm text, loc uuid default null) returns boolean`
- `module_enabled(org uuid, module text) returns boolean`
- `can_access_location(org uuid, loc uuid) returns boolean`
- `create_organisation(name, slug, business_types)` — RPC that creates org, system roles, owner membership and recommended modules atomically (avoids chicken-and-egg RLS on first insert).

## 2. Phase 3 – Daily Operations, SOPs, Handovers (designed, not yet implemented)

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

## 3. Later phases (outline only)

- **Training:** courses, course_versions, lessons, quizzes, quiz_questions, training_assignments, training_attempts, certificates, skills, role_skill_requirements, competency_signoffs.
- **Food safety & allergens:** allergens (14 UK, seeded), ingredients, ingredient_allergens (contains | may_contain), suppliers, recipes, recipe_versions, recipe_ingredients, menu_items, menu_item_versions (approved allergen snapshot), allergen_reviews, allergen_change_events, allergen_acknowledgements, food_safety_incidents.
- **Stock:** stock_items, stock_categories, stock_movements, deliveries, waste_records, stocktakes.
- **Maintenance:** equipment, maintenance_requests, maintenance_updates.
- **Events:** events, event_requirements, event_tasks, function_sheets.
- **Audits:** audit_templates (reuse checklist engine), audit_runs, audit_findings.

## 4. Storage buckets (planned)

| bucket | public | path | policy |
|---|---|---|---|
| `evidence` | no | `{org_id}/{module}/{yyyy}/{mm}/{uuid}.jpg` | members of org with module enabled |
| `documents` | no | `{org_id}/sops/{version_id}/...` | members; write requires `sops.edit` |
| `avatars` | no | `{user_id}/...` | self write; org co-members read |

## 5. Migration log

| Migration | Date | Description |
|---|---|---|
| _none yet_ | | |
