# Events: extra fields, sheet templates and sheet writers — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Managers set up extra fields and ready-made function sheet templates once; bookings and sheets show the fields; people with the new `events.sheets` permission edit working sheets without ever seeing prices or organiser details; issued sheets can be emailed from the sender's own email app and shared read-only with chosen departments or people; the head chef attaches the event's menu.

**Architecture:** Three new tenant tables (`ev_fields`, `ev_event_field_values`, `ev_sheet_templates`), written only through `SECURITY DEFINER` functions. `ev_save_sheet` keeps line ids stable and enforces the priced-line lock for non-managers; sheet writers read lines through a function that drops prices. UI changes stay inside `src/modules/events` and the `/events` routes; a new `/events/settings` page holds fields and templates.

**Tech Stack:** Next.js 16 App Router, React, TypeScript strict, next-intl (en-GB), Supabase Postgres 17 (RLS, plpgsql), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-event-sheet-fields-templates-design.md` (approved 05/12/2026).

## Global Constraints

- Every rule in `CLAUDE.md` applies. The ones that bite most here:
  - British English.
  - GBP stored as integer pence.
  - DD/MM/YYYY, 24-hour time.
  - All UI strings in `src/messages/en-GB.json`.
- Migrations are timestamped, one concern per file, and never edited after being applied. Apply them with the Supabase MCP to project `ydqcnuypokrdcpplzaie` only.
- RLS policies use only the set-based `private.rls_*` helpers. Never call a helper with a row's own columns.
- Tables follow the security rules:
  - Signed-in users get `select` only; no `insert`, `update` or `delete` grants.
  - Nothing is granted to `anon`.
  - Definer functions use `set search_path = ''`, fully qualified names, `revoke all … from public, anon` and `grant execute … to authenticated`.
- Server actions go through `runAction()` (workspace → module → permission → Zod → RPC → revalidate).
- Limits (from the spec, exact):

  | Item | Limit |
  |---|---|
  | Field name | 2–60 characters, unique among active fields (case-insensitive), 50 active per business |
  | Answer | 1–500 characters; an empty answer is no row |
  | Template name | 2–80 characters, unique among active templates, 50 active per business |
  | Template lines | Same shape and limits as sheet lines; 200 lines per sheet |

- Prices never reach a browser session that lacks `events.manage`.
- Issued sheets stay immutable. Archiving never deletes answers.
- After each migration, run:
  - the new suite;
  - `events_test.sql` (12/12), `catalogue_test.sql` (8/8) and `table_grants_test.sql` (3/3);
  - `module_plans_test.sql` (15/15), `module_plans_fixes_test.sql` (6/6), `module_plans_minors_test.sql` (6/6) and `access_demo_test.sql`;
  - `get_advisors` (security).
- Before every commit:
  - `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`;
  - the demo-password grep;
  - `rm -rf .next && pnpm build` before pushing UI.
- The demo data does not change.

## Review Focus

1. **Stale editor**: a sheet writer saves a copy that still holds a line a manager has since deleted. The save is refused with "This sheet changed while you were editing. Reload it and try again." The deleted line is not brought back. *Test: Task 3, `T09`.*
2. **Field archived while a form is open**: saving still changes or clears an existing answer to that field. A new answer to an archived field is refused. *Test: Task 2, `T06`.*
3. **Template names a field that was later archived**: applying it skips that answer and still adds the lines. *Test: Task 3, `T10`.*
4. **Writer moves or rewords a priced line**: allowed, and the stored price is unchanged. Changing its quantity or dropping it is refused. *Test: Task 3, `T08`.*
5. **Event closed while the editor is open**: saving the sheet, saving answers and applying a template all refuse with the existing "This event is closed…" message. *Test: Task 3, `T11`.*

---

### Task 1: `events.sheets` permission, new tables and read rules

**Files:**
- Create: `supabase/tests/events_sheets_test.sql`
- Create: `supabase/migrations/<ts>_ev_sheets_permission.sql`
- Create: `supabase/migrations/<ts>_ev_fields_templates_tables.sql`
- Create: `supabase/migrations/<ts>_ev_sheets_read_policies.sql`
- Modify: `src/core/permissions.ts`, `src/messages/en-GB.json` (`permissionGroups` label)

**Interfaces:**
- Produces:
  - Permission `events.sheets`, labelled "Write function sheets", with the spec's description.
  - Tables `public.ev_fields`, `public.ev_event_field_values` and `public.ev_sheet_templates`, with the columns in the spec.
  - Helper `private.ev_can_write_sheet(p_org uuid, p_location uuid) returns boolean`. It is true when `ev_can(org, loc, 'events.manage')` or `ev_can(org, loc, 'events.sheets')`. It is plpgsql, matching the 05/12 speed fix.

- [ ] **Step 1: Write the suite skeleton and tests `T01`–`T04`.**
  - Copy the fixture pattern from `events_test.sql`, with these users: owner, manager, supervisor, team member, team member at site 2, and the owner of another business.
  - Give the team member role `events.sheets` in the fixture.
  - Tests:
    - **T01 isolation**: the other business's owner sees 0 rows in all three new tables.
    - **T02 anon**: `has_table_privilege('anon', t, 'select')` is false for all three.
    - **T03 no direct writes**: an `insert` into each table as `authenticated` raises `42501`.
    - **T04 sheet writer reads**:
      - The team member sees an enquiry and a provisional event at site 1, but none at site 2.
      - They see 0 rows in `ev_event_details` and 0 rows in `ev_sheet_lines`.
      - They see the event's dietary needs and tasks.
      - A view-only team member (no `events.sheets`) still sees only confirmed and completed events.
  - Success message: `EVENTS SHEETS TESTS PASSED (n/n)`.
- [ ] **Step 2: Run it through `execute_sql`.** Expected: it fails, because the `ev_fields` relation does not exist.
- [ ] **Step 3: Write the permission migration.**
  - Insert the `permissions` row.
  - Add `role_template_permissions` for every template that holds `events.manage`, plus `duty_manager` and `supervisor` (the leads that hold `events.view`).
  - Back-fill `role_permissions` for system roles, using the same statement pattern as `20261204201504_p7d_event_tables.sql` lines 26–39.
- [ ] **Step 4: Write the tables migration.**
  - Create the three tables. Each has `foreign key (event_id, organisation_id) references ev_events (id, organisation_id) on delete cascade` where it applies.
  - Field values reference `(field_id, organisation_id)` on `ev_fields`.
  - Add partial unique indexes on `(organisation_id, lower(btrim(name))) where archived_at is null` for fields and for templates.
  - Template checks:
    - `jsonb_typeof(field_values) = 'object'`
    - `jsonb_typeof(lines) = 'array'`
    - `jsonb_array_length(lines) <= 200`
  - Indexes on `organisation_id`.
  - Audit triggers with `private.audit_row_change('organisation_id')` on all three tables. For field values, include `delete` if the trigger function handles `TG_OP = 'DELETE'`; check `20261201164951_core_audit.sql` first.
  - Enable RLS. `grant select … to authenticated`.
- [ ] **Step 5: Write the read-policies migration.** Each change below is a `drop policy` plus `create policy`.
  - `ev_events`: the "see everything" branch becomes `events.manage` **or** `events.sheets`.
  - `ev_spaces`: also allow `events.sheets`.
  - `ev_tasks`: the manager branch also allows `events.sheets`.
  - `ev_dietary`: `events.manage` or `events.sheets`, with `event_id in (select id from ev_events)`.
  - `ev_fields`: module members with `events.view`, `events.manage` or `events.sheets`.
  - `ev_event_field_values`: `events.manage` or `events.sheets`, and the event is visible.
  - `ev_sheet_templates`: `events.manage` only. Template lines carry prices.
- [ ] **Step 6: Apply the three migrations and run the suite.** Expected: `T01`–`T04` pass.
- [ ] **Step 7: Run the regression set and advisors** (Global Constraints). Expected: every suite still passes, and no new advisor warnings beyond the accepted list.
- [ ] **Step 8: Add `events.sheets` to the TypeScript side.**
  - Add it to `src/core/permissions.ts` and its label to the messages file.
  - Update `src/components/app-shell/nav-items.ts:113` so the Events link also shows for `events.sheets`.
  - Run `pnpm typecheck`.
- [ ] **Step 9: Commit.**
  - Message: `feat(events): sheet writer permission and field/template tables`.
  - Include the migrations, the suite, the TypeScript changes, and a DATABASE_SCHEMA log row for each migration.

### Task 2: Fields, answers and templates functions

**Files:**
- Create: `supabase/migrations/<ts>_ev_fields_templates_functions.sql`
- Modify: `supabase/tests/events_sheets_test.sql`

**Interfaces:**
- Produces. All functions return their id unless noted, and raise `42501` when the caller is not allowed.

  | Function | Who may call it |
  |---|---|
  | `ev_save_field(p_organisation_id uuid, p_field_id uuid, p_name text)` | `events.manage` |
  | `ev_set_field_archived(p_organisation_id uuid, p_field_id uuid, p_archived boolean) returns void` | `events.manage` |
  | `ev_move_field(p_organisation_id uuid, p_field_id uuid, p_direction text) returns void` | `events.manage`; `'up'` or `'down'` swaps it with its active neighbour |
  | `ev_save_field_values(p_organisation_id uuid, p_event_id uuid, p_values jsonb) returns void` | `ev_can_write_sheet` |
  | `ev_save_template(p_organisation_id uuid, p_template_id uuid, p_name text, p_event_type text, p_field_values jsonb, p_lines jsonb)` | `events.manage` |
  | `ev_set_template_archived(p_organisation_id uuid, p_template_id uuid, p_archived boolean) returns void` | `events.manage` |
  | `ev_template_choices(p_organisation_id uuid) returns table (id uuid, name text, event_type text, line_count integer)` | `ev_can_write_sheet`; active templates only, no prices |

- `ev_save_field_values`:
  - Input is `[{field_id, value}]`. An empty or null value deletes the answer.
  - It sets `sheet_changed_at` only when a stored answer actually changes.
  - It refuses closed events.
- `ev_save_template`:
  - Validates lines with the same rules as sheet lines (sections, lengths, quantity, price).
  - Drops `field_values` keys that are not fields of this business.

- [ ] **Step 1: Add tests `T05`–`T07`.**
  - **T05 fields**:
    - A manager adds "Cake". Adding "cake " again raises the unique message.
    - The 51st active field is refused.
    - A sheet writer calling `ev_save_field` gets `42501`.
    - `ev_move_field('down')` swaps positions.
  - **T06 answers**:
    - A writer saves "Cake → Three tier"; it is stored, and `sheet_changed_at` is set.
    - Saving the same value again leaves `sheet_changed_at` unchanged.
    - After archiving "Cake": changing the answer works, clearing it works, and a new answer to another archived field raises "This field is no longer used."
    - A view-only user gets `42501`.
  - **T07 templates**:
    - A manager saves a template with 2 lines (one priced) and one answer. An unknown field key is dropped.
    - The writer's `ev_template_choices` returns name and `line_count = 2`, and no price column.
    - A writer reading `ev_sheet_templates` directly sees 0 rows.
- [ ] **Step 2: Run the suite.** Expected: it fails on `T05`, because `ev_save_field` does not exist.
- [ ] **Step 3: Write the migration** with the functions above and their grants.
- [ ] **Step 4: Apply it and run the suite.** Expected: `T01`–`T07` pass. Then run the regression set and advisors.
- [ ] **Step 5: Commit.** Message: `feat(events): functions for extra fields, answers and templates`, plus a DATABASE_SCHEMA row.

### Task 3: Sheet save with stable ids, priced-line lock, apply template, issued fields

**Files:**
- Create: `supabase/migrations/<ts>_ev_sheet_lines_deferrable.sql`, which makes `unique (event_id, position)` `deferrable initially deferred`. Look up the constraint name in `pg_constraint` first.
- Create: `supabase/migrations/<ts>_ev_save_sheet_writers.sql`, which does a `create or replace` of `ev_save_sheet` (same signature) and adds `ev_sheet_lines_for_editor`.
- Create: `supabase/migrations/<ts>_ev_apply_template.sql`
- Create: `supabase/migrations/<ts>_ev_issue_sheet_fields.sql`, which does a `create or replace` of `ev_issue_sheet` (same signature).
- Modify: `supabase/tests/events_sheets_test.sql`

**Interfaces:**
- Consumes: `ev_can_write_sheet` (Task 1). Templates and answers (Task 2).
- Produces:
  - `ev_save_sheet(p_organisation_id, p_event_id, p_lines jsonb, p_dietary jsonb)`. Lines may now carry `"id"`.
    - A known id updates that line.
    - A missing id inserts a new line.
    - A stored line absent from the payload is deleted.
    - An id that is not a line of this event raises the stale message from Review Focus 1.
  - The caller must pass `ev_can_write_sheet`. When the caller lacks `events.manage`:
    - the stored price of every known line is kept, and any `unit_price_pence` in the payload is ignored;
    - new lines get a null price;
    - dropping a priced line, or changing its quantity, raises "Only an events manager can remove a priced line or change its quantity."
  - `ev_sheet_lines_for_editor(p_organisation_id uuid, p_event_id uuid) returns table (id uuid, position integer, section text, at_time time, description text, quantity integer, notes text, priced boolean, unit_price_pence integer)`.
    - `unit_price_pence` is null unless the caller holds `events.manage`.
    - The caller must pass `ev_can_write_sheet`.
  - `ev_apply_template(p_organisation_id uuid, p_event_id uuid, p_template_id uuid) returns jsonb`, shaped `{"lines_added": int, "answers_filled": int}`.
    - It appends the template's lines after the last position, with the template's prices.
    - It fills only empty answers of active fields.
    - It sets `sheet_changed_at`.
    - If the sheet would pass 200 lines, it raises "This template has % lines; the sheet has room for %." and changes nothing.
    - It refuses archived templates and closed events.
  - `ev_issue_sheet`: the snapshot gains `'fields'`. This is an array of `{name, value}` for every answered field (archived ones included), ordered by field `position`. Nothing else changes.

- [ ] **Step 1: Add tests `T08`–`T12`.**
  - **T08 lock**:
    - A manager saves a priced line (£12.50 × 40) and an unpriced line.
    - The writer then resaves both, with the priced line moved to second, its wording changed, and `unit_price_pence: 1` sent. The stored price is still 1250.
    - The writer changing the quantity to 41 raises the lock message.
    - The writer omitting the priced line raises the lock message.
    - The writer deleting the unpriced line works.
    - A new writer line stores a null price.
  - **T09 stale**: a payload with a random uuid id raises the stale message, and the line count is unchanged.
  - **T10 apply**:
    - The event has "Cake" answered. The template has Cake = "Two tier", Parking = "20 spaces", and an archived field answer.
    - Result: `lines_added = 2` and `answers_filled = 1`. Cake is still "Three tier". The archived field has no answer.
    - Applying to a sheet with 199 lines raises the room message and adds nothing.
    - `ev_sheet_lines_for_editor` as the writer returns `priced = true` and `unit_price_pence` null on the template's priced line.
  - **T11 closed**: after cancelling, the writer's `ev_save_sheet`, `ev_save_field_values` and `ev_apply_template` all raise the closed message.
  - **T12 issue**:
    - After confirming and issuing, `snapshot -> 'fields'` contains `{"name":"Cake","value":"Three tier"}`.
    - Archiving Cake and issuing again still includes it.
    - The writer calling `ev_issue_sheet` gets `42501`.
- [ ] **Step 2: Run the suite.** Expected: it fails on `T08`. The current `ev_save_sheet` refuses the writer with `42501`.
- [ ] **Step 3: Write and apply the four migrations**, in the order listed.
- [ ] **Step 4: Run the suite.** Expected: `EVENTS SHEETS TESTS PASSED (12/12)`.
  - Run `events_test.sql`: expected 12/12. Its existing sheet tests send no ids, so they still replace every line.
  - Run the rest of the regression set and the advisors.
- [ ] **Step 5: Run a code review** on the four migrations (`code-review`) and handle the findings.
- [ ] **Step 6: Commit.**
  - Message: `feat(events): sheet writers keep prices, priced lines locked, apply template, fields on issued sheets`.
  - Include DATABASE_SCHEMA rows.
  - Add `events_sheets_test.sql (12/12)` to the CLAUDE.md test list.

### Task 4: Types, loaders, pure helpers and server actions

**Files:**
- Modify: `src/modules/events/constants.ts`
- Create: `src/modules/events/fields.ts` and `src/modules/events/fields.test.ts`
- Modify: `src/modules/events/data.ts`, `src/modules/events/actions.ts`
- Regenerate: `src/lib/supabase/database.types.ts` (via `generate_typescript_types`)

**Interfaces:**
- Produces, in `constants.ts`:
  - `SheetLine` gains `id?: string` and `priced?: boolean`.
  - `SheetSnapshot` gains `fields?: { name: string; value: string }[]`.
  - `MAX_FIELDS = 50` and `MAX_TEMPLATES = 50`.
- Produces, in `fields.ts`:
  - `type EventField = { id: string; name: string; position: number; archived_at: string | null }`.
  - `changedAnswers(initial: Record<string, string>, current: Record<string, string>): { field_id: string; value: string | null }[]`. Values are trimmed; an empty string becomes `null`; unchanged keys are left out.
  - `fieldsToShow(fields: EventField[], answers: Record<string, string>): (EventField & { retired: boolean })[]`. This is the active fields in order, then archived fields that have an answer, with `retired: true`.
- Produces, in `data.ts`:
  - `loadFields(supabase, org)`
  - `loadAnswers(supabase, org, eventId): Promise<Record<string, string>>`
  - `loadTemplateChoices(supabase, org)`
  - `loadEditorLines(supabase, org, eventId)`, which calls `ev_sheet_lines_for_editor`.
  - `loadTemplates(supabase, org)`, for managers only.
- Produces, in `actions.ts`:
  - `saveField`, `setFieldArchived`, `moveField`, `saveTemplate`, `setTemplateArchived`, `duplicateTemplate`: all `events.manage`.
  - `saveFieldValues` and `applyTemplate`: these need `events.manage` **or** `events.sheets`. Use `runAction` without `permissions`, then `if (!can(ws, "events.manage") && !can(ws, "events.sheets")) throw new ForbiddenError("events.sheets")`.
  - `saveSheet` uses the same either-permission check. Its `lineSchema` gains `id: z.uuid().optional()`.
  - `saveEvent` also takes an `answers` JSON field and, on new bookings only, `templateId`. After `ev_save_event` it calls:
    1. `ev_save_field_values` with `changedAnswers`;
    2. if a template was chosen, `ev_apply_template`.

    The booking is saved first. If applying the template fails, the success message says the booking was saved but the template was not applied, and why.

- [ ] **Step 1: Write the Vitest cases for `changedAnswers`.**
  - Unchanged → `[]`.
  - Edited → the new value.
  - Cleared → `null`.
  - `" x "` where the stored value is `"x"` → `[]`.
  - A new key → its value.
- [ ] **Step 2: Write the Vitest cases for `fieldsToShow`.**
  - It keeps position order.
  - It hides an archived field with no answer.
  - It shows an archived field that has an answer, marked `retired`.
- [ ] **Step 3: Run `pnpm test src/modules/events/fields.test.ts`.** Expected: it fails, because the module is not found.
- [ ] **Step 4: Implement `fields.ts`. Run the tests.** Expected: they pass.
- [ ] **Step 5: Regenerate the database types, then add the loaders and actions.** Run `pnpm typecheck && pnpm lint`. Expected: both pass.
- [ ] **Step 6: Commit.** Message: `feat(events): field helpers, loaders and actions for sheet writers`.

### Task 5: Events settings page (fields and templates)

**Files:**
- Create: `src/app/app/[orgSlug]/events/settings/page.tsx`, which shows the field list and the template list.
- Create: `src/app/app/[orgSlug]/events/settings/templates/[templateId]/page.tsx`, where `templateId` is a uuid or `new`.
- Create: `src/modules/events/components/fields-manager.tsx` and `src/modules/events/components/template-editor.tsx`.
- Modify: `src/modules/events/components/sheet-editor.tsx`. Extract the line-list editor into `sheet-lines-editor.tsx` so the template editor can reuse it with prices.
- Modify: `src/app/app/[orgSlug]/events/page.tsx`, to add a "Settings" link next to "Rooms".
- Modify: `src/messages/en-GB.json` (`events.settings.*`).

**Interfaces:**
- Consumes: the Task 4 actions and loaders.
- Produces: `SheetLinesEditor({ lines, showPrices, lockPriced, onChange })`. Task 7 uses it.

- [ ] **Step 1: Build both pages.** Both guard with `requireModule(ws, "events")` and `requirePermission(ws, "events.manage")`.
  - **Fields**:
    - add;
    - rename inline;
    - move up and down;
    - archive and restore, with archived fields in a collapsed "No longer used" list.
  - **Templates**:
    - list with name, type and line count;
    - create and edit;
    - duplicate;
    - archive.
- [ ] **Step 2: Check it in a browser** (Node script with the pre-installed Chromium).
  - Check both pages at 360 px and 1280 px, in light and dark.
  - Expected: no sideways scrolling, and axe reports 0 violations.
- [ ] **Step 3: Run `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`.** Expected: all pass. Then commit: `feat(events): events settings for extra fields and templates`.

### Task 6: Booking form — template picker and extra details

**Files:**
- Modify: `src/modules/events/components/event-form.tsx`
- Modify: `src/app/app/[orgSlug]/events/new/page.tsx` and `src/app/app/[orgSlug]/events/[eventId]/edit/page.tsx`, to load fields, answers and template choices in the existing `Promise.all`.
- Modify: `src/messages/en-GB.json`

**Interfaces:**
- Consumes: `fieldsToShow`, `changedAnswers`, `loadTemplateChoices` and `saveEvent` (Task 4).

- [ ] **Step 1: Add the template picker (new bookings only).**
  - Options: "No template", then the active templates.
  - When the event type changes, pre-select the template only if exactly one active template has that type and the person has not picked one by hand.
- [ ] **Step 2: Add the "Extra details" section.**
  - One labelled text box per field from `fieldsToShow`. Archived fields show the "No longer used" hint.
  - Send the original answers in a hidden field, so `changedAnswers` runs on the server.
- [ ] **Step 3: Check it in a browser** at 360 px and desktop, light and dark, with 0 axe violations. Book an event with a template, then open its sheet. Expected: the template's lines are present, and answers you typed are not overwritten.
- [ ] **Step 4: Run the four checks, then commit.** Message: `feat(events): template and extra details on the booking form`.

### Task 7: Sheet editor and event pages for sheet writers

**Files:**
- Modify: `src/app/app/[orgSlug]/events/[eventId]/sheet/edit/page.tsx`
  - Guard: module, plus `events.manage` or `events.sheets`.
  - Load data with `loadEditorLines`, `loadFields`, `loadAnswers` and `loadTemplateChoices` instead of the direct `ev_sheet_lines` select.
- Modify: `src/modules/events/components/sheet-editor.tsx`. Add:
  - the "Extra details" section;
  - `SheetLinesEditor` with `showPrices = manager` and `lockPriced = !manager`;
  - "Apply template", which asks the person to save first when there are unsaved changes, then shows a summary;
  - for writers, the note "An events manager issues the sheet to the team."
- Modify: `src/app/app/[orgSlug]/events/[eventId]/page.tsx` and `src/app/app/[orgSlug]/events/page.tsx`.
  - Introduce `const writer = manager || can(ws, "events.sheets")`.
  - Writers see every status and the "Edit function sheet" link.
  - Status, edit-booking, issue, organiser details and prices stay behind `manager`.
- Modify: `src/messages/en-GB.json`

**Interfaces:**
- Consumes: `SheetLinesEditor` (Task 5), and `saveSheet`, `saveFieldValues` and `applyTemplate` (Task 4).

- [ ] **Step 1: Make the changes above.**
  - Priced lines in writer mode: disable the quantity input and the delete button.
  - Show the lock note "Priced line — only an events manager can remove it or change the quantity."
- [ ] **Step 2: Check it in a browser** as a sheet writer (a test account given `events.sheets`). Expected:
  - no prices on any page;
  - no organiser details;
  - no status or issue buttons;
  - editing and saving works;
  - the priced line is locked.

  Repeat as a manager: prices are visible and nothing is locked. Check 360 px and desktop, light and dark, with 0 axe violations.
- [ ] **Step 3: Run the four checks, then commit.** Message: `feat(events): sheet writers edit function sheets without prices`.

### Task 8: Sheet readers and share audit (database)

**Files:**
- Create: `supabase/migrations/<ts>_ev_sheet_readers_table.sql` (table, audit triggers, RLS, grants, `private.rls_reader_events()`, replaced `ev_events` policy)
- Create: `supabase/migrations/<ts>_ev_sheet_readers_functions.sql` (`ev_set_sheet_readers`, `ev_reader_options`, `create or replace` of `ev_issue_sheet` to notify readers, `create or replace` of `public.log_export` with kind `event_sheet`)
- Modify: `supabase/tests/events_sheets_test.sql`

**Interfaces:**
- Consumes: `ev_can_write_sheet` (Task 1); `ev_issue_sheet` with fields (Task 3) — keep its snapshot exactly.
- Produces:
  - Table `public.ev_sheet_readers (id, organisation_id, event_id, department_id null, user_id null, added_by, created_at)`; `check (num_nonnulls(department_id, user_id) = 1)`; unique `(event_id, department_id)` and `(event_id, user_id)`; composite FKs to `ev_events`, `departments`, with `on delete cascade`. Select-only grant; policy: `events.manage` or `events.sheets` and event visible.
  - `private.rls_reader_events() returns setof uuid` (plpgsql, stable, definer): event ids where the caller is a named reader, or has an active membership with an `employee_assignments` row at the event's location whose `department_id` is a reader department.
  - `ev_events` select policy gains the branch `status in ('confirmed','completed') and id in (select private.rls_reader_events())`, still inside the existing module and location conditions. `ev_sheet_versions` needs no change (it follows `ev_events`).
  - `ev_set_sheet_readers(p_organisation_id uuid, p_event_id uuid, p_department_ids uuid[], p_user_ids uuid[]) returns void` (`ev_can_write_sheet`): replaces the event's readers; departments must be active and at the event's location or business-wide; people must pass `private.can_own_incident(org, location, person)`; at most 20 departments and 50 people ("Choose up to 20 departments and 50 people."); refuses cancelled events; when `sheet_version > 0`, notifies newly added people (named and department members, not the caller) with `events.sheet_issued` and link `/events/<id>/sheet`.
  - `ev_reader_options(p_organisation_id uuid, p_event_id uuid) returns jsonb` (`ev_can_write_sheet`): `{"departments":[{id,name,events_open}], "people":[{id,name,departments:[name]}]}` for the event's property; `events_open` uses the same department rule as `private.person_module_ok`.
  - `ev_issue_sheet` also notifies readers (deduplicated with coordinator and task owners).
  - `log_export(p_org, 'event_sheet', {event_id, version, via})` allowed when `ev_can_write_sheet(org, event's location)`; `via` is `email` or `pdf`; existing kinds unchanged.

- [ ] **Step 1: Add tests `T13`–`T17`** (new users: kitchen member site 1, kitchen member site 2, bar member site 1, a porter with no events permission).
  - **T13 named reader**: porter named on a provisional event sees 0 events; after confirming and issuing, sees that event and its issued versions, 0 other events, 0 `ev_sheet_lines`, 0 `ev_dietary`, 0 `ev_event_details`, 0 `ev_event_field_values`.
  - **T14 department reader**: Kitchen as reader → kitchen site 1 sees it; kitchen site 2 and bar site 1 do not; after a department module limit closes Events for Kitchen, kitchen site 1 sees 0.
  - **T15 who assigns**: writer succeeds; view-only and the other business get `42501`; a person who does not work at the property, a department at another property, or 21 departments are refused.
  - **T16 notifications and removal**: issuing notifies porter and kitchen site 1 once each, not bar; adding the bar department after issue notifies bar; removing the porter removes his access.
  - **T17 share audit**: writer's `log_export('event_sheet', …, via 'email')` writes one audit row with only `kind, event_id, version, via`; the porter gets `42501`; `via 'fax'` is refused.
- [ ] **Step 2: Run the suite.** Expected: fails on `T13` (`ev_sheet_readers` does not exist).
- [ ] **Step 3: Write and apply the two migrations.**
- [ ] **Step 4: Run the suite** (expected 17/17; update the success count) **plus the regression set (including `export_audit_test.sql` 6/6) and advisors.**
- [ ] **Step 5: Code review** of both migrations; handle findings.
- [ ] **Step 6: Commit.** Message: `feat(events): read-only sheet readers by department or person, share audit`; DATABASE_SCHEMA rows; CLAUDE.md count `events_sheets_test.sql (17/17)`.

### Task 9: Email the sheet, PDF, and the readers picker (app)

**Files:**
- Create: `src/modules/events/share.ts`, `src/modules/events/share.test.ts`
- Create: `src/modules/events/components/share-sheet-buttons.tsx`, `src/modules/events/components/readers-picker.tsx`
- Modify: `src/modules/events/actions.ts` (`setSheetReaders`, `logSheetShared`, both manage-or-sheets), `src/modules/events/data.ts` (`loadReaders`, `loadReaderOptions`)
- Modify: `src/app/app/[orgSlug]/events/[eventId]/sheet/page.tsx` (share buttons for writers; readers see the sheet), `src/app/app/[orgSlug]/events/[eventId]/page.tsx` ("Who can read the sheet" card for writers), `src/components/app-shell/nav-items.ts` (Events shows for every module member; the list is already filtered by RLS), `src/app/app/[orgSlug]/events/page.tsx` (people with no events permission see "Function sheets shared with you" and its empty state)
- Modify: `src/messages/en-GB.json`

**Interfaces:**
- Consumes: Task 8 functions.
- Produces: `sheetMailto(input: { title: string; startsAt: string; endsAt: string; room: string | null; guests: number; version: number; url: string }): string` returning `mailto:?subject=…&body=…` (no recipient), dates formatted DD/MM/YYYY 24-hour Europe/London, body ending "Attach the PDF from Taventra Hub if needed."

- [ ] **Step 1: Vitest for `sheetMailto`**: subject is `Function sheet: <title>, <DD/MM/YYYY>, version <n>` URL-encoded; body contains the link and the room; `&` and newlines in the title are encoded; the whole string stays under 1,800 characters with a 120-character title.
- [ ] **Step 2: Run it.** Expected: fails (module not found). **Step 3: Implement; run.** Expected: passes.
- [ ] **Step 4: Build the share buttons** ("Email sheet" opens `sheetMailto(...)`; "Print or save as PDF" replaces the existing print button's label), each calling `logSheetShared` first without blocking the action on failure; and the readers picker (department tick list with unavailable ones disabled and explained; people search filtered by department; save with `setSheetReaders`).
- [ ] **Step 5: Browser check**: as a writer, email link opens with the right subject (inspect the `href`), PDF prints; as a named reader without events permissions, Events in the menu shows only the shared sheet, read-only, no Edit button; 360 px and desktop, light and dark, 0 axe violations.
- [ ] **Step 6: Four checks, commit.** Message: `feat(events): email the function sheet and choose who can read it`.

### Task 10: Event menu (database and storage)

**Files:**
- Create: `supabase/migrations/<ts>_ev_menu_permission.sql` (`events.menu` permission; Head Chef template plus back-fill for system roles, as in Task 1)
- Create: `supabase/migrations/<ts>_ev_menus.sql` (table, bucket, storage policies, functions, `create or replace` of `ev_issue_sheet` adding `menu` to the snapshot)
- Modify: `supabase/tests/events_sheets_test.sql`, `src/core/permissions.ts`, `src/messages/en-GB.json`

**Interfaces:**
- Consumes: `ev_issue_sheet` from Task 8 (keep fields and reader notifications); storage pattern of `20261204172852_p7b_audit_tables.sql` lines 279–310 (bucket insert, `storage.foldername`, `private.try_uuid`).
- Produces:
  - `private.ev_can_attach_menu(p_org uuid, p_location uuid) returns boolean`: `ev_can(…,'events.manage') or ev_can(…,'events.menu')`.
  - Table `public.ev_menus (id, organisation_id, event_id, version int, file_path text unique, file_name text 1–200, mime_type text, size_bytes int, uploaded_by, uploaded_at, withdrawn_at, withdrawn_by)`; unique `(event_id, version)`; select-only grant; policy: event visible and (`events.manage` or `events.sheets` or `events.menu`, or `withdrawn_at is null` and the event is confirmed/completed). Audit trigger.
  - Bucket `event-menus`: private, `file_size_limit` 10485760, `allowed_mime_types` `{application/pdf,image/jpeg,image/png,image/webp}`. Insert policy: path `<org>/<event>/<uid>/<file>` where `<uid>` is the caller and `ev_can_attach_menu` holds for the event's location. Select policy: the path is the `file_path` of an `ev_menus` row the caller can see. No update or delete policies.
  - `ev_add_menu(p_organisation_id uuid, p_event_id uuid, p_file_path text, p_file_name text) returns integer` (new version): checks permission, closed events, that the object exists in `storage.objects` under the caller's folder for this event, reads `mime_type` and size from its metadata, at most 20 versions ("An event can have up to 20 menu versions."); sets `sheet_changed_at`.
  - `ev_withdraw_menu(p_organisation_id uuid, p_menu_id uuid) returns void`: uploader or `events.manage`; sets `sheet_changed_at`.
  - Issued snapshot gains `menu: {id, version, file_name} | null` (newest non-withdrawn version at issue).

- [ ] **Step 1: Add tests `T18`–`T21`.**
  - **T18 permission**: the Head Chef template holds `events.menu`; a team member without it gets `42501` from `ev_add_menu`; `anon` has no access to `ev_menus`.
  - **T19 add**: head chef uploads (insert a `storage.objects` row in the fixture), `ev_add_menu` returns 1, then 2; a path in someone else's folder or another event is refused; a 21st version is refused; a cancelled event is refused.
  - **T20 who sees**: view-only team member sees 0 menus while provisional; after confirming sees only non-withdrawn versions; a named reader (Task 8) sees them; other business sees 0; `storage.objects` select follows the same rule.
  - **T21 issue**: issuing records `menu.version = 2`; withdrawing v2 then issuing records v1; withdrawal by a non-uploader without `events.manage` gets `42501`.
- [ ] **Step 2: Run the suite.** Expected: fails on `T18`.
- [ ] **Step 3: Write and apply both migrations;** add `events.menu` to `permissions.ts` and its label.
- [ ] **Step 4: Run the suite** (expected 21/21) **and the regression set and advisors.**
- [ ] **Step 5: Code review; commit** `feat(events): event menu attachments with versions`; DATABASE_SCHEMA rows; CLAUDE.md count 21/21.

### Task 11: Event menu (app)

**Files:**
- Create: `src/modules/events/components/menu-card.tsx` (current menu, older versions, upload, withdraw), `src/modules/events/menu.ts` + `menu.test.ts`
- Modify: `src/modules/events/actions.ts` (`addMenu`, `withdrawMenu`, `menuLink` returning a 300-second signed URL), `src/modules/events/data.ts` (`loadMenus`)
- Modify: `src/app/app/[orgSlug]/events/[eventId]/page.tsx` (menu card beside the function sheet card), `src/modules/events/components/issued-sheet.tsx` (link to the snapshot's menu version), `src/messages/en-GB.json`

**Interfaces:**
- Consumes: Task 10 functions and bucket.
- Produces: `menuUploadPath(org: string, eventId: string, userId: string, fileName: string): string` → `<org>/<event>/<user>/<uuid>.<ext>` with the extension from the MIME type; `checkMenuFile(file: { type: string; size: number }): "ok" | "type" | "size"`.

- [ ] **Step 1: Vitest**: `checkMenuFile` accepts PDF/JPEG/PNG/WebP up to 10,485,760 bytes and rejects `image/gif` ("type") and 10,485,761 bytes ("size"); `menuUploadPath` never contains the original file name and ends in `.pdf` for `application/pdf`.
- [ ] **Step 2: Run** (fails), **implement, run** (passes).
- [ ] **Step 3: Build the menu card**: upload (client upload to the bucket, then `addMenu`; on failure the person is told nothing was saved), open (signed link in a new tab), "Older versions", withdraw with confirmation, and the fixed note "This menu is for information. Allergen information comes from the kitchen's allergen records." Upload shows only for `events.manage` or `events.menu`.
- [ ] **Step 4: Browser check**: as a head chef upload a PDF, replace it, withdraw the new one; as a team member on the confirmed event open the current menu; as a reader too; 360 px and desktop, light and dark, 0 axe violations.
- [ ] **Step 5: Four checks; commit** `feat(events): attach the menu to an event`.

### Task 12: Issued sheet, e2e, help guide, docs, final checks

**Files:**
- Modify: `src/modules/events/components/issued-sheet.tsx`. Add an "Extra details" block when `snapshot.fields?.length`; older snapshots show as today. The print layout follows it.
- Create: `e2e/events-sheets.spec.ts`
- Modify: `src/help/guides.ts` (Events guide: fields, templates, sheet writers)
- Modify: `CHANGELOG.md`, `docs/ARCHITECTURE.md` (decisions table), `docs/COMPLIANCE_CHECKLIST.md`
  - In the compliance checklist, note that extra-field answers are free text and may hold personal data, and that emailed or saved PDFs leave Taventra Hub (the sender chooses where; shares are audited; privacy notice to cover this). They are covered by the existing events retention and audit, so no new vendor is involved.
- Modify: `docs/DATABASE_SCHEMA.md` (table descriptions)

- [ ] **Step 1: Write `e2e/events-sheets.spec.ts`.**
  1. The owner turns on Events for a fresh `e2e-…` workspace.
  2. In Settings → Roles, the owner ticks "Write function sheets" on the Team member role.
  3. In Events settings, the owner adds the field "Cake" and the template "Wedding package" (one priced line, Cake = "Two tier").
  4. The owner books a wedding. The template is pre-selected. The owner types Cake = "Three tier".
  5. Staff open the sheet: no "£" text, the priced line's quantity is disabled. Staff add a line and save.
  6. The owner confirms and issues. The issued sheet shows "Cake: Three tier" and staff's line.
  7. A head chef account uploads a small PDF menu; after issuing, the issued sheet links "Menu (version 1)".
  8. Staff add the Kitchen department as readers. The "Email sheet" link's `href` starts with `mailto:?subject=Function%20sheet`.
- [ ] **Step 2: Run only this spec** with `pnpm e2e -- e2e/events-sheets.spec.ts --trace off`, then the cleanup SQL. Expected: it passes. Run only this spec, to spare the database CPU.
- [ ] **Step 3: Run the final checks.**
  - `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`
  - `rm -rf .next && pnpm build`
  - The full SQL regression set, and the advisors.

  Expected: all pass. Quote the results.
- [ ] **Step 4: Run a whole-branch review** (`superpowers:requesting-code-review`) and handle the findings.
- [ ] **Step 5: Commit and push.**
  - Message: `feat(events): extra details on issued sheets, e2e, help and docs`.
  - Push to `claude/fb-hub-product-spec-21oa66`.
  - Check the Vercel build with the MCP. Do not deploy.
