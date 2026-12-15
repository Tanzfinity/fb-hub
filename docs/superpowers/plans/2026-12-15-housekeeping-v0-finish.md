# Housekeeping v0 finish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (owner rule: no subagents) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish Housekeeping & Rooms v0 with the owner's 15/12/2026 answers: an occupancy permission, faults sent to Maintenance with out-of-order rooms that come back when the repair is done, a lost property log with a 90-day keeping period and a disposal permission, three Action Centre kinds, and out-of-order rows in the report.

**Architecture:** Slices 1–2 are live (migrations `20261209310000`–`20261209310600`, `housekeeping_test.sql` 22/22, demo step `20261210300100`). This plan adds four migrations (permissions and occupancy, faults, lost property, Action Centre), one new SQL suite, and app changes inside `src/modules/housekeeping` and `src/app/app/[orgSlug]/housekeeping`. Every write goes through `SECURITY DEFINER` `hk_*` functions that check `private.hk_can` / `private.hk_can_any`; nothing writes the tables directly.

**Tech Stack:** Postgres 17 (Supabase), plpgsql, Next.js 16 App Router, next-intl, Zod, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-housekeeping-rooms-design.md` (§10 owner answers 15/12/2026).

## Global Constraints

- British English; dates DD/MM/YYYY; 24-hour time; Europe/London; money not involved.
- Migrations timestamped, one concern per file, never edited after being applied; live apply only with the owner's approval at the time.
- Every new table: `organisation_id`, RLS on, explicit policies and grants, nothing to `anon`; definer functions `set search_path = ''`, fully qualified names.
- New permission keys go in a migration, `src/core/permissions.ts` and a `permissionGroups` label in `src/messages/en-GB.json`.
- Never check role names in code; default grants go through `role_template_permissions` only.
- Linen is out of scope (owner 15/12/2026). No PMS room sync in this plan (needs Guestline answers, spec §7).
- No built-in "Operations Manager" role (owner 15/12/2026).
- SQL tests must not depend on the time of day (CI runs at any hour).
- Lost property owner name and contact are personal data: readable only by `housekeeping.manage`, never in reports, AI tools or the event log.
- UI: existing components and DESIGN_SYSTEM.md tokens; 360 px and desktop, light and dark, 0 axe violations. Do not change Maintenance screens beyond showing the new source.
- Checks before every commit: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`; `rm -rf .next && pnpm build` before pushing UI; push to both branches fast-forward only, leak check 0.

## Review Focus

1. A second fault on a room already out of order: the room stays linked to the first job; fixing the second job does not bring the room back (test O7).
2. A manager puts the room back in service by hand before the job is fixed: fixing the job later must not make the room dirty again (test O8).
3. Maintenance switched off while Housekeeping is on: the fault button is hidden and `hk_report_fault` refuses with a plain message (test O5).
4. "Not ready by check-in" across the day: the rule runs on London time with an explicit "now", so it is tested at fixed times, never the clock (tests O15–O16).
5. Lost property owner details: a user with `housekeeping.view` only cannot read them by any route (table, function, report) (test O12).

---

### Task 1: Occupancy permission and disposal permission

**Files:**
- Create: `supabase/tests/housekeeping_ops_test.sql` (cases O1–O3 now; later tasks add theirs)
- Create: `supabase/migrations/20261215200000_hk_ops_permissions.sql`
- Modify: `src/core/permissions.ts`, `src/messages/en-GB.json`, `src/app/app/[orgSlug]/housekeeping/rooms/[roomId]/page.tsx`

**Interfaces:**
- Produces: permission keys `housekeeping.occupancy`, `housekeeping.lost_dispose`; `public.hk_set_occupancy(uuid, uuid, text)` (same signature) now also allowed by `housekeeping.occupancy` at the room.

- [ ] **Step 1: Write the failing tests** (suite header in the style of `housekeeping_test.sql`; self-rolling-back; success `HOUSEKEEPING OPS TESTS PASSED (n/n)`)
  - O1 both keys exist in `public.permissions` with `module_key = 'housekeeping'`; `role_template_permissions` gives `housekeeping.occupancy` to `owner`, `admin`, `general_manager`, `manager`, `duty_manager` and every template holding `housekeeping.manage`; `housekeeping.lost_dispose` to `owner`, `admin`, `general_manager` and every template holding `housekeeping.manage`; neither to `team_member`.
  - O2 a member whose custom role has only `housekeeping.view` + `housekeeping.occupancy` (property setting `occupancy_by_view = false`) sets a room to `arriving`; one with only `housekeeping.view` gets 42501 "You cannot change who is in this room."
  - O3 existing system roles in a business got the new keys (backfill), and a second business sees nothing of the first's rooms (isolation unchanged).
- [ ] **Step 2: Run, expect FAIL at O1** — `scripts/db-local/test.sh housekeeping_ops`
- [ ] **Step 3: Write the migration**: insert the two permissions (descriptions: "Set whether a room is vacant, occupied, due out, departed or arriving"; "Mark lost property as disposed of, with a reason"); template grants as O1; backfill system roles as `20261209310000` does; `create or replace public.hk_set_occupancy` from its latest body (`20261209310600`) with the permission test widened to `private.hk_can_any(p_org, r.location_id, r.department_id, array['housekeeping.manage','housekeeping.occupancy'])` or the existing `occupancy_by_view` rule (kept: Ruling, the setting still works for businesses that use it).
- [ ] **Step 4: Run** `scripts/db-local/test.sh housekeeping_ops housekeeping catalogue table_grants` → all PASS.
- [ ] **Step 5: App**: add both keys to `src/core/permissions.ts` and their labels; in the room page `canOccupancy = manager || can("housekeeping.occupancy") || settings.occupancyByView`. Run `pnpm typecheck && pnpm test`.
- [ ] **Step 6: Commit** "Housekeeping: occupancy and lost-property disposal permissions".

### Task 2: Report a fault, out of order, back when fixed

**Files:**
- Create: `supabase/migrations/20261215200100_hk_faults.sql`
- Modify: `supabase/tests/housekeeping_ops_test.sql` (O4–O9)

**Interfaces:**
- Produces: `public.hk_report_fault(p_org uuid, p_room_id uuid, p_title text, p_details text, p_priority text, p_out_of_order boolean, p_client_id uuid) returns uuid` (the `mt_jobs.id`); columns `hk_room_status.service_job_id uuid`, `hk_room_status.service_since timestamptz`; event kind `fault_reported`; `mt_jobs.source_type` value `housekeeping` (`source_id` = room id); trigger `hk_after_job_fixed` on `mt_jobs`.

- [ ] **Step 1: Write the failing tests**
  - O4 a cleaner (`housekeeping.clean` at the room) reports "Shower leaking" with `p_out_of_order = true`: one `mt_jobs` row (`source_type = 'housekeeping'`, `source_id` = room, `location_id` = room's property, title `Room 12: Shower leaking`, priority as given); room `service = 'out_of_order'`, `service_job_id` = job, `service_since` set; events `fault_reported` and `service` both carry `mt_job_id`; the same `p_client_id` again returns the same job id and adds nothing.
  - O5 with Maintenance switched off for the business: raises P0001 "Maintenance is not switched on for this business."
  - O6 a direct insert into `mt_jobs` with `source_type = 'housekeeping'` by a maintenance reporter fails (insert policy unchanged); `view`-only member calling `hk_report_fault` gets 42501.
  - O7 a second fault with `p_out_of_order = true` on the same room: second job created; `service_job_id` still the first job.
  - O8 `mt_set_job_status(first_job, 'fixed', 'Washer replaced')`: room `service = 'in_service'`, `cleanliness = 'dirty'`, `service_job_id` null, a `service` event with the job; if a manager had already called `hk_set_service(..., 'in_service', ...)` first, fixing the job leaves cleanliness as it was and adds no event.
  - O9 `cancelled` jobs leave the room as it is (Ruling: a manager decides).
- [ ] **Step 2: Run, expect FAIL at O4.**
- [ ] **Step 3: Write the migration**: replace `mt_jobs_source_type_check` (confirm the name in `pg_constraint` first) to add `housekeeping` and keep `(source_type = 'manual') = (source_id is null)`; add the two status columns; widen the `hk_room_events.kind` check with `fault_reported`; `hk_report_fault` (definer; `private.module_enabled(p_org, 'maintenance')`; `private.hk_can_any(..., array['housekeeping.clean','housekeeping.inspect','housekeeping.manage'])`; title 3–80 chars after the room prefix; priority in `low|normal|high|urgent`; reuse `private.hk_client_seen` for retries); `hk_set_service` (copy latest body) also sets `service_since` and clears `service_job_id` when going back to `in_service`; trigger function `private.hk_after_job_fixed()` (definer, `after update of status`, only `new.status = 'fixed' and old.status <> 'fixed' and new.source_type = 'housekeeping'`, acts only when the room's `service_job_id = new.id`).
- [ ] **Step 4: Run** `scripts/db-local/test.sh housekeeping_ops housekeeping maintenance catalogue table_grants` → all PASS.
- [ ] **Step 5: Commit** "Housekeeping: report a fault to Maintenance; room back when fixed".

### Task 3: Lost property log

**Files:**
- Create: `supabase/migrations/20261215200200_hk_lost_property.sql`
- Modify: `supabase/tests/housekeeping_ops_test.sql` (O10–O14)

**Interfaces:**
- Produces: table `public.hk_lost_items` (`id, organisation_id, location_id, room_id null, found_at timestamptz, found_by uuid, description text 3–300, category text in ('clothing','electronics','jewellery','documents','money','keys','bag','other'), storage_location text ≤120, status text in ('held','claimed','returned','disposed','handed_to_police') default 'held', dispose_after date, closed_at, closed_by, close_note ≤500, client_id unique per org, created_at`); `private.hk_lost_owners (item_id pk, organisation_id, owner_name ≤120, owner_contact ≤200, updated_at)`; column `hk_settings.lost_keep_days int default 90 check (between 1 and 3650)`.
- Functions: `public.hk_log_lost_item(p_org uuid, p_location_id uuid, p_room_id uuid, p_description text, p_category text, p_storage_location text, p_found_at timestamptz, p_client_id uuid) returns uuid`; `public.hk_set_lost_status(p_org uuid, p_item_id uuid, p_status text, p_note text) returns void`; `public.hk_set_lost_owner(p_org uuid, p_item_id uuid, p_owner_name text, p_owner_contact text) returns void`; `public.hk_lost_owner(p_org uuid, p_item_id uuid) returns table (owner_name text, owner_contact text)`; `public.hk_save_settings(uuid, uuid, boolean, boolean, time, integer)` (new overload; the old 5-argument one stays and keeps `lost_keep_days` as it is, so the live app keeps working before deploy); `private.hk_lost_owner_purge() returns integer`, cron `hk-lost-owner-purge` at `29 4 * * *`.

- [ ] **Step 1: Write the failing tests**
  - O10 a cleaner logs an item at a property they can reach: `status = 'held'`, `dispose_after` = London date of `found_at` + the property's `lost_keep_days` (set to 30 in the test, expect +30); retry with the same client id returns the same id; at a property they cannot reach: 42501.
  - O11 `hk_set_lost_status(..., 'disposed', null)` raises P0001 "Give a reason for disposing of this item."; with a reason but without `housekeeping.lost_dispose`: 42501; with it: `closed_at`, `closed_by`, `close_note` set; any later status change raises P0001 "This item is closed." (Ruling: closed is final). `returned`, `claimed`, `handed_to_police` need `housekeeping.manage`.
  - O12 owner details: `hk_set_lost_owner` needs `housekeeping.manage`; `hk_lost_owner` returns them to a manager and raises 42501 for a `view`-only member; `authenticated` has no grant on `private.hk_lost_owners`.
  - O13 `private.hk_lost_owner_purge()` deletes owner rows whose item closed more than 90 days ago and keeps the others (Ruling and owner check at hand-off: 90 days after closing).
  - O14 RLS: `hk_lost_items` readable with any `housekeeping.*` view-level key at the item's property, not by other businesses, nothing for `anon`; no direct insert/update/delete grant.
- [ ] **Step 2: Run, expect FAIL at O10.**
- [ ] **Step 3: Write the migration** as the Interfaces block; RLS select policy with the set-based helpers used by `hk_rooms` (`20261209310100`); audit trigger like the other `hk_` tables; indexes on every foreign key (catalogue K7); cron job registered with `cron.schedule`.
- [ ] **Step 4: Run** `scripts/db-local/test.sh housekeeping_ops housekeeping catalogue table_grants cron_spread` → all PASS.
- [ ] **Step 5: Commit** "Housekeeping: lost property log with keeping period and disposal permission".

### Task 4: Action Centre kinds

**Files:**
- Create: `supabase/migrations/20261215200300_hk_attention.sql`
- Modify: `supabase/tests/housekeeping_ops_test.sql` (O15–O18), `src/core/action-centre.ts`, `src/components/action-centre/action-icons.tsx`, `src/components/app-shell/needs-you.ts`, `src/app/app/[orgSlug]/areas/_areas/plan.ts`, `src/messages/en-GB.json` (+ their existing tests)

**Interfaces:**
- Consumes: `service_since` (Task 2), `hk_lost_items` (Task 3).
- Produces: `private.hk_not_ready_rooms(p_org uuid, p_now timestamptz) returns setof uuid`; kinds `room_not_ready` (severity 2), `room_out_of_order` (3), `lost_item_due` (3), link `/housekeeping/rooms/<id>` or `/housekeeping/lost/<id>`.

- [ ] **Step 1: Write the failing tests**
  - O15 `hk_not_ready_rooms(org, '2026-06-01 14:30+01')` with `check_in_time 15:00`: an arriving dirty room is not listed; at `'2026-06-01 15:01+01'` it is; with `inspection_required = true` a `clean` room is listed and an `inspected` one is not; with it false a `clean` room is not listed; out-of-order rooms are never listed.
  - O16 the same in winter (`'2026-12-01 15:01+00'`), proving London time.
  - O17 `private.action_items_for(org, array['room_out_of_order'])` lists a room whose `service_since` is 25 hours ago and not one at 23 hours; `lost_item_due` lists a `held` item past `dispose_after` for a holder of `housekeeping.manage` or `housekeeping.lost_dispose` only.
  - O18 with the module off, none of the three kinds appear.
- [ ] **Step 2: Run, expect FAIL at O15.**
- [ ] **Step 3: Write the migration**: copy the latest `private.action_items_for` exactly (from `20261213003400_reg_attention.sql`, or newer if one exists), add `v_m_housekeeping` and `v_p_housekeeping_*` flags computed only when the three kinds are asked for, and three `union all` parts; `room_not_ready` uses `hk_not_ready_rooms(p_organisation_id, now())` for `housekeeping.inspect` / `housekeeping.manage` holders at the room.
- [ ] **Step 4: Run** `scripts/db-local/test.sh housekeeping_ops action_centre action_centre_speed action_sweep catalogue table_grants` → all PASS (speed suite within its limits).
- [ ] **Step 5: App wiring**: add the three kinds to the four maps (area `rooms` where `plan.ts` has one, else the area the existing housekeeping items use) and messages "Room not ready for check-in", "Room out of order for over a day", "Lost property past its keeping date"; extend the existing Vitest cases that list every kind. Run `pnpm test`.
- [ ] **Step 6: Commit** "Housekeeping: Action Centre items for rooms and lost property".

### Checkpoint: screen sketches (owner approval)

Before Task 5, show the owner sketches of: the "Report a fault" form on the room page, the Lost property list (filters: date, room, text, status) and an item page (status buttons, owner details for managers). Build Task 5 only after approval.

### Task 5: App screens

**Files:**
- Modify: `src/modules/housekeeping/actions.ts`, `data.ts`, `components/setup-forms.tsx`, `src/app/app/[orgSlug]/housekeeping/rooms/[roomId]/page.tsx`, `src/components/app-shell/nav-model.ts`, `src/messages/en-GB.json`
- Create: `src/app/app/[orgSlug]/housekeeping/lost/page.tsx`, `lost/new/page.tsx`, `lost/[itemId]/page.tsx`, `src/modules/housekeeping/components/lost-forms.tsx`, `src/modules/housekeeping/lost.ts` + `lost.test.ts`

**Interfaces:**
- Consumes: Task 2–3 functions.
- Produces: server actions (all through `runAction()`, module `housekeeping`): `reportFaultAction`, `logLostItemAction`, `setLostStatusAction`, `setLostOwnerAction`; settings form field `lostKeepDays` (1–3650); pure helpers in `lost.ts`: `lostStatusTone(status) -> "info" | "success" | "warning" | "neutral"`, `isPastKeeping(disposeAfter: string, today: string) -> boolean`.

- [ ] **Step 1: Write failing Vitest** for `lost.ts` (each status's tone; `isPastKeeping("2026-12-15","2026-12-15") === false`, `("2026-12-14","2026-12-15") === true`) and for the Zod schemas (title 3–80, reason required for disposed, keep days 1–3650).
- [ ] **Step 2: Run, expect FAIL.** `pnpm vitest run src/modules/housekeeping`
- [ ] **Step 3: Build** the helpers, actions and screens as sketched; fault card on the room page only when the Maintenance module is on and the person has a housekeeping key that allows it; the room page links the open job; Lost property in the Housekeeping sub-menu; owner details only rendered for `housekeeping.manage`.
- [ ] **Step 4: Run** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, then check the new screens and the room page at 360 px and 1440 px, light and dark, 0 axe violations (local server against the local harness or demo with owner-approved data only).
- [ ] **Step 5: Commit** "Housekeeping: fault form and lost property screens".

### Task 6: Report, demo step, docs, e2e

**Files:**
- Modify: `src/modules/reporting/reports/module-detail.ts` (`buildHousekeeping`), its messages; `e2e/` housekeeping spec if one exists (else add `e2e/housekeeping-ops.spec.ts` covering report-fault and log-lost-item); docs: spec status line, `CHANGELOG.md`, `docs/DATABASE_SCHEMA.md` (migration log), `docs/ARCHITECTURE.md` (decision row), `docs/COMPLIANCE_CHECKLIST.md` (lost property personal data, 90-day keeping, purge), `docs/ROADMAP.md` + checklist artifact (tick "Answer the five housekeeping design questions"), `CLAUDE.md` suite list.
- Create: `supabase/migrations/20261215200400_demo_housekeeping_ops.sql` (showcase builder step: one fault with an out-of-order room, three lost items, one past its date), in the style of `20261210300100_demo_housekeeping.sql`.

- [ ] **Step 1: Failing check** for the report: add `service` and `fault_reported` to the fetched kinds and expect rows "Out of order (job: …)" / "Back in service"; write the Vitest or report test the module already uses, see it fail, then pass.
- [ ] **Step 2: Demo step** run on the local harness: the builder completes and creates the rows. Never rebuild the live demo without the owner asking.
- [ ] **Step 3: Docs** as listed; full local harness run of every suite touched; `rm -rf .next && pnpm build`.
- [ ] **Step 4: Self-review** of the whole branch (no subagents; owner rule), fix Critical/Important with a failing test first.
- [ ] **Step 5: Commit, push both branches; ask the owner before applying the five migrations to live** (one at a time, then `housekeeping_ops`, `housekeeping`, `catalogue`, `table_grants` on live and the security advisor).
