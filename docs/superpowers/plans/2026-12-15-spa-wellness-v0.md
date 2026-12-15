# Spa & Wellness v0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (owner rule: no subagents) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Spa & Wellness v0 as approved on 15/12/2026: a spa diary with clash and rota checks, a consent record, a protected consultation store for health answers (HR & Pay pattern), imports from an outside booking system through the integrations framework, and a ninth header area "Spa".

**Architecture:** A new optional module `spa`, limited by department. Ordinary diary data lives in `public.spa_*` tables. Every write goes through `SECURITY DEFINER` `spa_*` functions that check `private.spa_can*`. Health answers live only in `private.spa_consultations`, encrypted with their own Vault key and reached through `spa_consult_*` functions that need `spa.consult` and an `aal2` session. Every open is logged in `private.spa_access_log`. App code lives in `src/modules/spa` and `src/app/app/[orgSlug]/spa`.

**Tech Stack:** Postgres 17 (Supabase), plpgsql, pgcrypto, Vault, pg_cron, Next.js 16 App Router, next-intl, Zod, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-spa-wellness-design.md`. The owner approved it on 15/12/2026 with the §15 answers as proposed: `spa.consult` goes to nobody by default; alerts come 15 minutes before the start; therapists need two-step sign-in. Mock-up: design canvas boards Spa 1–3.

## Global Constraints

- British English. Dates DD/MM/YYYY, 24-hour time, Europe/London. No money in v0.
- Migrations are timestamped `20261216xxxxxx`, one concern per file, and never edited after they are applied anywhere. Live apply, the new cron job and the Vault key each need the owner's approval at the time.
- Every new public table:
  - has `organisation_id` and RLS on;
  - has explicit policies and grants, and nothing for `anon`;
  - uses set-based `private.rls_*` helpers, with department scoping through `private.rls_rewrite('private.can_access_department(organisation_id, location_id, department_id)')`;
  - gives `authenticated` select only: functions own every write.
- Definer functions: `set search_path = ''`, fully qualified names, `revoke all … from public, anon`, and `grant execute … to authenticated` only where the app calls them.
- New permission keys go in a migration, in `src/core/permissions.ts`, and as a `permissionGroups` label in `src/messages/en-GB.json`. Default grants go through `role_template_permissions` only, never role names in code.
- **Health answers and decision notes** must never appear in:
  - `business_events`, `spa_appointment_events`, reports, the Manager Assistant's tools or notifications;
  - integration payloads or `integration_external_refs`;
  - server logs or error messages.
  Server actions pass them straight to the function.
- The product never says a treatment is safe. The screen copy is "Taventra keeps the answers; the therapist decides". The DPIA sign-off records the business's own decision, not a certification.
- SQL tests must not depend on the time of day. Use explicit times with `p_now` arguments.
- UI uses existing components and DESIGN_SYSTEM.md tokens. Check every screen at 360 px and 1440 px, light and dark, with 0 axe violations.
- Do not change the Taventra logo. Do not change other modules' behaviour beyond the wiring named here.
- Before every commit: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`. Before pushing UI: `rm -rf .next && pnpm build`. The leak check must print 0. Push to both branches, fast-forward only.

## Review Focus

1. **Imported overlaps.** Two imported bookings for the same room at 14:00 are both stored with `clash = true`. Cancelling one clears `clash` on the other (test S9).
2. **Session that is no longer aal2.** A therapist with `spa.consult` whose session drops back to aal1 gets 42501 from every `spa_consult_*` call, reads included, and no log row is written for the refused call (test C2).
3. **Gate switched off with answers already stored.** A manager switches consultations off after answers exist. Reads still work for `spa.consult` + aal2 (export and erase are subject rights); new entries and decisions are refused (test C6).
4. **A provider sends extra fields.** Notes, health or email fields in an imported record are dropped before storage. Nothing outside the allow-list reaches any table, `integration_external_refs` or the event log (test I3).
5. **Therapist removed from the business.** Their future appointments keep the row with the therapist set to null and raise a clash item. Their past consultations stay readable only to `spa.consult` holders (test S10).

---

### Task 1: Module, permissions and set-up tables

**Files:**
- Create: `supabase/tests/spa_test.sql` (S1–S4 now; later tasks add theirs; success message `SPA TESTS PASSED (n/n)`; self-rolling-back, in the style of `housekeeping_test.sql`)
- Create: `supabase/migrations/20261216100000_spa_module.sql`, `20261216100100_spa_setup_tables.sql`, `20261216100200_spa_setup_functions.sql`
- Modify: `src/core/permissions.ts`, `src/messages/en-GB.json`, `CLAUDE.md` (suite list)

**Interfaces:**
- Produces:
  - module `spa` (name "Spa & Wellness", category `operations`, `department_scoped = true`, sort_order 126);
  - keys `spa.view`, `spa.book`, `spa.manage`, `spa.consult`;
  - tables `spa_settings`, `spa_rooms`, `spa_treatments`, `spa_therapist_treatments`, `spa_consent_form_versions`, `spa_consult_form_versions` (columns as spec §4, plus `department_id` on `spa_settings`: the property's Spa department);
  - `private.spa_can(p_org uuid, p_location uuid, p_perm text) returns boolean` (module member + permission at that location's Spa department);
  - functions:
    - `public.spa_save_settings(p_location uuid, p_department uuid, p_idle_minutes int) returns void`;
    - `public.spa_save_room(p_id uuid, p_location uuid, p_name text, p_kind text, p_archived boolean) returns uuid`;
    - `public.spa_save_treatment(p_id uuid, p_location uuid, p_name text, p_minutes int, p_needs_consultation boolean, p_external_code text, p_archived boolean) returns uuid`;
    - `public.spa_set_therapist_treatments(p_membership uuid, p_treatments uuid[]) returns void`;
    - `public.spa_publish_consent_form(p_location uuid, p_title text, p_body text) returns uuid`;
    - `public.spa_publish_consult_form(p_location uuid, p_questions jsonb) returns uuid`.

- [ ] **Step 1: Write the failing tests**
  - S1 Module and keys:
    - module `spa` exists with `department_scoped = true`, and the four keys have `module_key = 'spa'`;
    - `spa.view` and `spa.book` go to every template holding `checklists.complete`;
    - `spa.manage` goes to `owner`, `admin` and `general_manager`;
    - `spa.consult` is in **no** `role_template_permissions` row.
  - S2 Set-up access:
    - a `spa.manage` member saves a room, a treatment (60 min, code `MASS60`) and a therapist link;
    - a `spa.book`-only member gets 42501 "You cannot change the spa set-up.";
    - a second treatment with code `MASS60` at the same property is refused 23505, and at another property is allowed.
  - S3 Form versions:
    - publishing the consent form twice gives versions 1 and 2;
    - a direct `update` on a published version is refused (no grant);
    - `spa_publish_consult_form` refuses questions that are not an array of `{id, text, type in (yes_no, text)}`, with 22023.
  - S4 Isolation:
    - business B sees none of A's rooms, treatments or forms;
    - `anon` has no grant on any `spa_*` table or function;
    - `authenticated` has no insert, update or delete on any `spa_*` table.
- [ ] **Step 2: Run, expect FAIL at S1.** Command: `scripts/db-local/up.sh --migrate && scripts/db-local/test.sh spa`.
- [ ] **Step 3: Write the three migrations.**
  - Grants: as S1, with a system-role backfill as in `20261209310000_housekeeping_module.sql`.
  - `spa_can`: built like `private.hk_can`.
  - Starter consultation questions: inserted as an **unpublished** suggestion only, through the set-up screen (Task 5), never published by the migration.
- [ ] **Step 4: Run** `scripts/db-local/test.sh spa catalogue table_grants`. Expected: all PASS.
- [ ] **Step 5: App keys.** Add the four keys and their labels. The `spa.consult` label: "Enter and read guests' health consultations (needs two-step sign-in)". Add `spa_test.sql` to the CLAUDE.md suite list. Run `pnpm typecheck && pnpm test`.
- [ ] **Step 6: Commit** "Spa: module, permissions and set-up tables".

### Task 2: Appointments, clash and rota checks, consent

**Files:**
- Create: `supabase/migrations/20261216100300_spa_appointments.sql`, `20261216100400_spa_booking_functions.sql`
- Modify: `supabase/tests/spa_test.sql` (S5–S12)

**Interfaces:**
- Consumes: Task 1 tables, `public.shifts` (status `published`), `public.leave_requests` (status `approved`, `starts_on`/`ends_on`).
- Produces:
  - tables `spa_appointments`, `spa_appointment_events`, `spa_consents` (spec §4; `spa_appointments.department_id` copied from `spa_settings.department_id`);
  - `private.spa_clashes(p_appointment uuid) returns setof uuid`;
  - `private.spa_refresh_clash(p_location uuid, p_from timestamptz, p_to timestamptz) returns void`;
  - functions:
    - `public.spa_book(p_location uuid, p_treatment uuid, p_therapist uuid, p_room uuid, p_starts_at timestamptz, p_guest_name text, p_guest_stay_ref text) returns uuid` (`ends_at` = start + treatment minutes);
    - `public.spa_move(p_appointment uuid, p_therapist uuid, p_room uuid, p_starts_at timestamptz) returns void`;
    - `public.spa_set_status(p_appointment uuid, p_status text) returns void`;
    - `public.spa_record_consent(p_appointment uuid, p_given boolean) returns uuid` (uses the property's latest consent form version);
    - `public.spa_consult_status(p_appointment uuid) returns text` (`not_needed`, `not_started`, `entered` or `decided`; needs `spa.view`; until Task 3, `not_needed` or `not_started` only).

- [ ] **Step 1: Write the failing tests**
  - S5 Booking: `spa.book` books 10:00 Swedish 60 min with therapist T and room R. `ends_at` is 11:00 and one `created` event is written.
  - S6 Manual clashes are refused with 23P01 "That clashes with another booking.":
    - an overlapping booking in room R at 10:30;
    - an overlapping booking for therapist T in another room;
    - back-to-back at 11:00 is allowed.
  - S7 Rota and leave:
    - booking T at 18:00 when T's published shift ends 17:00 is refused 22023 "Outside their shift.";
    - booking T on a day of approved leave is refused 22023 "They are on leave that day.";
    - a draft shift does not count.
  - S8 Status and history:
    - `booked → checked_in → completed` writes events;
    - `completed → booked` is refused;
    - a cancelled appointment frees its slot for a new booking.
  - S9 Imported overlaps (Review Focus 1): call the private insert path used by imports (Task 4) twice for room R 14:00. Both have `clash = true`. `spa_set_status(…, 'cancelled')` on one clears `clash` on the other.
  - S10 Removed therapist (Review Focus 5): deleting T's membership sets `therapist_id` null on future appointments and marks them `clash = true`. Past appointments keep their history.
  - S11 Consent:
    - consent is recorded against version 2 when 2 is the latest;
    - a later `given = false` adds a row and does not change the first;
    - a direct update on `spa_consents` is refused;
    - `spa_consult_status` returns `not_needed` for a treatment without consultation and `not_started` otherwise.
  - S12 Department scope:
    - a team member in Kitchen with `spa.view` sees no appointments;
    - one in the Spa department sees them;
    - business B sees none.
- [ ] **Step 2: Run, expect FAIL at S5.**
- [ ] **Step 3: Write the migrations.**
  - Shift-hour checks use Europe/London days.
  - The membership-delete behaviour is an `on delete set null` foreign key plus an `after delete` trigger that marks the affected appointments.
- [ ] **Step 4: Run** `scripts/db-local/test.sh spa rota_test leave_requests_v2 catalogue table_grants`. Expected: all PASS.
- [ ] **Step 5: Commit** "Spa: appointments, clash and rota checks, consent".

### Task 3: Protected consultation store

**Files:**
- Create: `supabase/tests/spa_consult_test.sql` (C1–C10; success message `SPA CONSULT TESTS PASSED (n/n)`)
- Create: `supabase/migrations/20261216100500_spa_consult_store.sql`, `20261216100600_spa_consult_purge_cron.sql`
- Modify: `supabase/tests/cron_spread_test.sql` (if its hourly list needs the new daily job, keep it on its own minute), `CLAUDE.md` (suite list)

**Interfaces:**
- Consumes: `private.session_is_aal2()`, `spa_appointments`, `spa_consult_form_versions`, `spa_settings`.
- Produces:
  - Vault secret `spa_field_key` (created if absent, as `hr_field_key` in `20261202220801_hr_pay.sql`) and `private.spa_key() returns text` (no grants);
  - `private.spa_consultations` and `private.spa_access_log` (spec §4; no grants, RLS on);
  - `private.spa_consult_can(p_org uuid, p_location uuid) returns boolean` = `spa_can(…, 'spa.consult') and private.session_is_aal2()`;
  - functions:
    - `public.spa_set_consultations(p_location uuid, p_enabled boolean, p_retention_months int, p_dpia_signed_off boolean) returns void` (needs `spa.manage` + aal2; enabling needs sign-off and retention 1–120);
    - `public.spa_consult_enter(p_appointment uuid, p_answers jsonb) returns void` (answers must match the published form's question ids);
    - `public.spa_consult_open(p_appointment uuid) returns jsonb` (`{questions, answers, decision, note}`, logged `opened`);
    - `public.spa_consult_decide(p_appointment uuid, p_decision text, p_note text) returns void`;
    - `public.spa_consult_export(p_appointment uuid) returns jsonb` (logged `exported`);
    - `public.spa_consult_erase(p_appointment uuid) returns void` (logged `erased`);
    - `public.spa_consult_log(p_org uuid, p_from date, p_to date) returns table(appointment_id uuid, actor_id uuid, action text, at timestamptz)` (needs `audit.view` + aal2);
    - `private.spa_consult_purge(p_today date) returns integer`;
  - `spa_consult_status` now returns `entered` and `decided` too;
  - cron `spa-consult-purge` at `33 4 * * *`, calling `select private.spa_consult_purge(current_date)`.

- [ ] **Step 1: Write the failing tests** (aal1/aal2 through `request.jwt.claims` as `hr_pay_test.sql` does)
  - C1 Two-step sign-in: with `spa.consult` and aal2 (gate on), a therapist enters answers, opens them (matching values) and decides `go_ahead_with_changes` with a note. The log holds `entered`, `opened` and `decided`.
  - C2 aal1 (Review Focus 2): the same member at aal1 gets 42501 from enter, open, decide, export and erase. No log rows are added for those calls.
  - C3 No permission: a manager with `spa.manage` and aal2 but no `spa.consult` gets 42501 on open.
  - C4 Gate:
    - with `consult_enabled = false`, enter is refused 55000 "Consultations are switched off until the DPIA is signed off.";
    - enabling without sign-off or without retention is refused 22023.
  - C5 Storage and other routes:
    - `answers_enc` is not plain text (no question answer string appears in `encode(answers_enc,'escape')`);
    - `spa_appointment_events`, `business_events` and `spa_consult_status` contain no answer or note text.
  - C6 Gate off later (Review Focus 3): after answers exist, switching off refuses enter and decide; open, export and erase still work.
  - C7 Erase and export: export returns the answers and logs `exported`. Erase nulls `answers_enc` and `decision_note_enc`, keeps `decision` and who/when, and logs `erased`. Open after erase returns null answers.
  - C8 Purge:
    - `purge_after` = `entered_at` date + retention months;
    - `spa_consult_purge('<day before>')` purges nothing;
    - `spa_consult_purge('<purge_after>')` purges one and logs `purged`.
  - C9 Cross-tenant and log rules:
    - business B's `spa.consult` + aal2 member gets 42501 on A's appointment;
    - `authenticated` cannot select either private table;
    - nobody can update or delete `spa_access_log`;
    - `spa_consult_log` needs `audit.view` + aal2.
  - C10 Cron: one job `spa-consult-purge` exists on `33 4 * * *`.
- [ ] **Step 2: Run, expect FAIL at C1.** Command: `scripts/db-local/test.sh spa_consult`.
- [ ] **Step 3: Write the two migrations.**
  - Encryption: `extensions.pgp_sym_encrypt(p_answers::text, private.spa_key())`.
  - Error messages never include input values.
  - Run the cron migration only on the local harness until the owner approves live.
- [ ] **Step 4: Run** `scripts/db-local/test.sh spa_consult spa hr_pay cron_spread catalogue table_grants`. Expected: all PASS.
- [ ] **Step 5: Commit** "Spa: protected consultation store, access log and purge".

### Task 4: Booking-system import

**Files:**
- Create: `supabase/migrations/20261216100700_spa_import.sql`, `src/modules/spa/import.ts`, `src/modules/spa/import.test.ts`
- Modify: `supabase/tests/spa_test.sql` (I1–I4), `src/core/integrations/fixtures/mock-data.ts` (add `therapist_ref` and `room_ref` to two spa records, plus one record with an extra `notes` field and one with an unknown code)

**Interfaces:**
- Consumes: `integration_connections` (kind `spa_booking`), `integration_upsert_ref` logic, Task 2's clash refresh.
- Produces:
  - `public.spa_import(p_connection uuid, p_location uuid, p_rows jsonb) returns jsonb` (`{created, updated, unmapped, clashes}`), which needs `spa.manage` + `integrations.manage`;
  - `public.spa_assign_import(p_appointment uuid, p_therapist uuid, p_room uuid) returns void` (`spa.book`; only for `source = 'integration'`; only fills nulls);
  - `spa_appointments.unmapped_code text` (nullable; set when the code matches no treatment);
  - pure `toImportRows(records: SyncRecord[]): SpaImportRow[]` in `import.ts`, where `SpaImportRow = { externalId: string; date: string; start: string; minutes: number; treatmentCode: string; status: string; therapistRef?: string; roomRef?: string }`.

- [ ] **Step 1: Write the failing tests**
  - Vitest `toImportRows`:
    - keeps only the allow-listed fields;
    - drops `notes` and any other key;
    - drops a record with `minutes` outside 5–480 or a bad date;
    - maps status `confirmed → booked` and `cancelled → cancelled`.
  - I1 Two rows import with `source = 'integration'`, refs with `entity_type = 'spa_appointment'`, and `created = 2`. Running again gives `created = 0`, `updated = 0`.
  - I2 A status change to `cancelled` updates the appointment and writes a `status` event.
  - I3 Allow-list (Review Focus 4): a row with extra keys `notes`, `health`, `email` imports. None of those values appear in any `spa_*` table, `integration_external_refs` or `spa_appointment_events` (search for the marker string `XX-HEALTH-XX`).
  - I4 Unknown code `ZZZ` imports with `unmapped_code = 'ZZZ'`. Edits through `spa_move` are refused for imported rows. `spa_assign_import` fills a null room once and refuses to overwrite it.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Write** the migration and `import.ts`. The SQL function also strips non-allow-listed keys: defence in depth, as the provider shape cannot be trusted.
- [ ] **Step 4: Run** `pnpm vitest run src/modules/spa` and `scripts/db-local/test.sh spa integrations_framework integrations_sync_jobs catalogue table_grants`. Expected: all PASS.
- [ ] **Step 5: Commit** "Spa: booking-system import with an allow-list".

### Task 5: Header area, Diary, appointment, set-up and phone screens

**Files:**
- Modify:
  - `src/components/app-shell/header-areas.ts`, `nav-model.ts`, `more-sections.ts` and their tests;
  - `src/core/area-key.ts` or wherever `HeaderAreaKey` is checked (follow the type);
  - `src/messages/en-GB.json`.
- Create:
  - `src/modules/spa/{actions.ts,data.ts,schemas.ts,schemas.test.ts,diary.ts,diary.test.ts}`, `src/modules/spa/components/*`;
  - `src/app/app/[orgSlug]/spa/{page.tsx,diary/page.tsx,appointments/[id]/page.tsx,treatments/page.tsx,setup/page.tsx,my-day/page.tsx}`.

**Interfaces:**
- Consumes: Tasks 1–4 functions.
- Produces:
  - `HeaderAreaKey` gains `"spa"`, placed after `"rooms"` in `HEADER_AREA_ORDER`, with colours `{disc, dark, tint}` (a green with dark-on-tint contrast ≥ 4.5:1, checked in `header-areas.test.ts`);
  - nav group `spa` leaves `SOON_GROUPS` when the module is on;
  - server actions through `runAction()` (module `spa`): `bookAction`, `moveAction`, `setStatusAction`, `recordConsentAction`, `saveRoomAction`, `saveTreatmentAction`, `saveSettingsAction`, `setConsultationsAction`, `publishFormAction`, `consultEnterAction`, `consultOpenAction`, `consultDecideAction`, `importAction`, `assignImportAction`;
  - pure helpers in `diary.ts`: `diaryColumns(appointments, by: "therapist" | "room")`, `slotTop(startsAt: string, dayStart: string, pxPerMinute: number): number`, `isIdle(lastInputAt: number, now: number, idleMinutes: number): boolean`.

- [ ] **Step 1: Write failing Vitest tests.**
  - `header-areas.test.ts`: `"spa"` comes after `"rooms"`, and the contrast is ≥ 4.5.
  - `diary.test.ts`: `slotTop("10:30", "08:00", 2) === 300`; `isIdle(0, 600_000, 10) === true`; `isIdle(0, 599_999, 10) === false`.
  - `schemas.test.ts`: guest name 1–80; stay ref ≤ 20; minutes 5–480; decision in the three values; note ≤ 1000; retention months 1–120.
- [ ] **Step 2: Run, expect FAIL.** Command: `pnpm vitest run src/modules/spa src/components/app-shell`.
- [ ] **Step 3: Build** the screens to match boards Spa 1–3.
  - Imported bookings are dashed and read-only, apart from assigning a therapist or room.
  - The consultation panel calls `consultOpenAction` only on a click, closes after `consult_idle_minutes`, and asks for two-step sign-in when the session is aal1 (reuse the HR MFA challenge flow).
  - "What others see" uses `spa_consult_status` only.
  - The DPIA notice shows while consultations are off.
  - Consultation actions never log or echo the request body.
- [ ] **Step 4: Run** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`.
  - Check Diary, Appointment, Set-up and My spa day at 360 px and 1440 px, light and dark, with 0 axe violations, one page at a time.
  - Use a local server against the local harness.
- [ ] **Step 5: Commit** "Spa: header area, diary, appointment, set-up and phone screens".

### Task 6: Action Centre, dashboard, reports, demo, docs, e2e

**Files:**
- Create: `supabase/migrations/20261216100800_spa_attention.sql`, `20261216100900_demo_spa.sql`, `e2e/spa.spec.ts`, `docs/legal/spa-dpia-template.md`
- Modify:
  - `supabase/tests/spa_test.sql` (A1–A3);
  - `src/core/action-centre.ts`, `src/components/action-centre/action-icons.tsx`, `src/components/app-shell/needs-you.ts`, `src/app/app/[orgSlug]/areas/_areas/plan.ts`;
  - `src/modules/reporting/reports/module-detail.ts`;
  - docs: `CHANGELOG.md`, `docs/DATABASE_SCHEMA.md`, `docs/ARCHITECTURE.md` (the decision row becomes "built"), `docs/COMPLIANCE_CHECKLIST.md`, `docs/LAUNCH_REMINDERS.md`, `docs/ROADMAP.md` plus the checklist artifact (item build-01), and the spec status line.

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `private.spa_attention(p_org uuid, p_now timestamptz) returns table(kind text, appointment_id uuid, location_id uuid, department_id uuid)`;
  - Action Centre kinds:
    - `spa_consent_missing` (severity 2);
    - `spa_consult_undecided` (severity 2);
    - `spa_clash` (severity 3);
    - `spa_unmapped_code` (severity 2);
    - link `/spa/appointments/<id>`;
  - report "Spa" (counts only: booked, completed, cancelled, no-shows, utilisation by therapist and room).

- [ ] **Step 1: Write the failing tests**
  - A1 Alert window, with `p_now` fixed at `'2026-06-01 13:44+01'` and an appointment starting 14:00 without consent: it is not listed at 13:44 and is listed at `13:45+01`. The same in winter at `'2026-12-01 13:45+00'`, proving London time.
  - A2 The kinds for an undecided consultation, a clash and an unmapped code are listed. A completed or cancelled appointment is never listed. The `spa_consult_undecided` item text holds no answer.
  - A3 With the module off, no spa kinds are listed.
  - Add a report Vitest: the Spa report has no guest name or consultation field.
- [ ] **Step 2: Run, expect FAIL at A1.**
- [ ] **Step 3: Write the attention migration.** Copy the latest `private.action_items_for` exactly (from `20261215200300_hk_attention.sql`, or newer) and add the four kinds, computed only when asked for. Wire the four kind maps and messages. Build the report.
- [ ] **Step 4: Write the demo step** in the style of `20261215200400_demo_housekeeping_ops.sql`: treatments, rooms, a day's diary with one clash and one imported booking, consultations **off**, and no health answers. Run it on the local harness only. Never rebuild the live demo without the owner asking.
- [ ] **Step 5: Write `e2e/spa.spec.ts`:** book a treatment, see the clash refusal, record consent, and see the DPIA notice.
- [ ] **Step 6: Docs.**
  - The DPIA template covers what is collected, why, who sees it, how long it is kept, and risks and controls, with the §5 controls filled in. It is marked for the business to complete.
  - Compliance items: data map, DPIA, retention, subject access and erasure, access log, aal2. Tick only with evidence.
  - Launch reminders: a processor-terms section and a privacy-notice section for spa health data.
- [ ] **Step 7: Run** the full local harness for every touched suite, then `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` and `rm -rf .next && pnpm build`.
- [ ] **Step 8: Review and push.**
  - Self-review the whole branch: no subagents, owner rule. Fix Critical and Important findings with a failing test first.
  - Commit and push both branches.
  - **Ask the owner before applying the ten migrations to live.** That approval also covers the Vault key and the cron job. Apply them one at a time. Then run on live only `spa`, `spa_consult`, `catalogue` and `table_grants`, and read the security advisor.

### Ruling for the owner to check

The design gives `spa.book` to "Reception". There is no Reception role template. The plan instead grants `spa.view` and `spa.book` to every template holding `checklists.complete`, and the module is limited by department. So by default only staff in the property's Spa department, and managers who see all departments, see the diary. Reception staff can book once the business adds the Spa department to their departments in Settings → People. If wrong, this costs one extra migration to widen the defaults.
