# Staff import from a spreadsheet: design and plan

Owner approved the design on 18/12/2026 ("Yes go ahead"); executed natively, no subagents.

## Design (as approved)

- **People → Import from a spreadsheet** (`/settings/people/import`, `people.manage`).
- Template columns: First name, Last name, Email, Role, Property, Department, Job position, Start date (DD/MM/YYYY). Only Email and Role are required. CSV or .xlsx (first sheet), up to 500 rows, 1 MB.
- Preview first: each row is Ready, Already in the team, Already invited (new link replaces the old one) or Problem with a reason. Names match roles, properties, departments and positions without regard to capitals.
- "Invite N people" creates invitations for the Ready and Already invited rows only, all in one transaction. The result lists name, email and link, with a CSV download (links last 7 days).
- Department, job position, start date and name travel with the invitation and are applied on acceptance (name only if the person has none yet).
- Nothing saved before confirmation; the server re-checks every row; roles the importer cannot give are refused (existing `holds_all_role_permissions` policy, plus "Role you can't give" in the preview); the file is not stored.
- Not in scope: people without a login (owner did not ask for it); sending emails (no provider).

## Approaches considered

1. Invitations only (email, role, property): no migration, but every detail typed twice. Rejected.
2. **Invitations carry extra details, applied on acceptance (chosen):** small migration, no new tables.
3. People without logins on the rota before they sign up: large change across rota, timesheets and HR. Not asked for.

## Global constraints

British English; messages in en-GB.json; no secrets in logs; Core does not import from modules (shared spreadsheet reading moves to `src/lib/spreadsheet.ts`); RLS remains the boundary; tokens generated on the server, only hashes stored; the demo blocks invitations (`invitations_block_demo`), so the live browser check covers the preview only.

## Review focus

1. The same email twice in one file → refused on both rows.
2. A department that belongs to another property → refused (preview and database trigger).
3. An archived job position or department → refused.
4. An importer without a role's permissions → row marked, and the database still refuses.
5. A file with Excel dates (cells as dates, not text) → read as DD/MM/YYYY.

## Tasks

### Task 1: database (test first)
- `supabase/tests/staff_import_test.sql` (I1–I8): column grants; trigger rejects department of another property / department without property / archived position / other-org ids; `invite_import()` creates many in one call, replaces open invitations, refuses over 500, refuses duplicates, all-or-nothing when one row's role is not assignable; anon nothing; another business refused; `accept_invitation()` applies department, position, start date and name (keeps an existing name).
- Migration `20261218120000_staff_import.sql`: `invitations` gains `full_name` (≤120), `department_id`, `job_position_id`, `starts_on` with composite FKs (on delete set null for the column) and indexes; insert grants on the new columns; BEFORE INSERT trigger `private.invitation_details_check`; `public.invite_import(p_org uuid, p_rows jsonb) returns integer` (SECURITY INVOKER, `search_path = ''`, at most 500 rows, revokes open invitations for the same emails, inserts all); `accept_invitation()` replaced to apply the details.
- Run: `scripts/db-local/test.sh staff_import_test catalogue_test table_grants_test rls_phase2_test deleted_people_test employment_dates_test` → all pass.

### Task 2: parser (test first)
- `src/core/people-import.ts` + `people-import.test.ts`: `parsePeopleRows(rows: string[][], ctx) → { rows: PeopleImportRow[]; problems }` with header aliases, required Email and Role, e-mail format, duplicate emails, matching of role/property/department (within the property)/position, role not assignable, DD/MM/YYYY dates, max 500, status existing / invited / ready.
- `src/lib/spreadsheet.ts`: `readSpreadsheet(file: File, maxRows) → string[][]` (CSV or .xlsx) and `parseCsv` (moved from rota; rota re-exports).

### Task 3: page and actions
- `previewPeopleImport` and `confirmPeopleImport` in settings actions (`run()` with `people.manage`): confirm re-reads the uploaded file contents passed back as JSON rows, re-validates against the database, generates tokens, calls `invite_import`, returns links.
- `/settings/people/import/page.tsx` + client form: template download, upload, preview table, confirm, links with CSV download. "Import from a spreadsheet" button on People.
- Messages under `people.import.*`.

### Task 4: verify and ship
- format, lint, typecheck, test, build; browser check at 360/1440 light/dark (preview on the demo); docs (CHANGELOG, ARCHITECTURE, DATABASE_SCHEMA, ROADMAP, CLAUDE.md suite list, checklist item); self-review; commit and push both branches; ask before the live migration.
