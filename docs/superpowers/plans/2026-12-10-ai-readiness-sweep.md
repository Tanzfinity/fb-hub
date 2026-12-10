# AI Readiness Sweep Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every module gets a read-only "needs attention" AI tool and its key business events, plus a drafted AI Core DPIA. Nothing is switched on.

**Architecture:**
- Eight tools come from one factory that filters `action_centre()` to a module's kinds.
- Two direct tools cover Housekeeping (`hk_board`) and PMS (`pms_daily_figures`).
- Sixteen new event kinds come from AFTER triggers (one sweep), each with a branch added to `business_events_read`.
- One migration registers the tools in `private.ai_core_tools`.

**Tech Stack:** Next.js 16 / TypeScript strict, Vitest, Supabase Postgres 17 (local harness), pg_cron.

**Spec:** `docs/superpowers/specs/2026-12-10-ai-readiness-sweep-design.md`

## Global Constraints

- No AI switched on: no key, no `AI_CORE_LIVE`, no spend.
- Tools run as the signed-in person (RLS); permission, module and `minLevel` checks happen in `policy.ts`.
- Event payloads hold ids, codes, dates and counts only. Never titles, names, notes or free text.
- `business_events_read` is extended, never rewritten: read the current qual and OR the new branches in (pattern: `20261213001100`, lines 386–414).
- Set-based RLS helpers only (`private.rls_*`); no per-row helper calls in policies.
- Definer functions use `set search_path = ''` and fully qualified names; triggers are revoked from public, anon and authenticated.
- SQL suites run on the local harness (`scripts/db-local/test.sh`). Live migrations need the owner's approval.
- British English; `next-intl` for any new UI string. Migrations are timestamped after `20261213001400`.

## Review Focus

1. **A status update that does not change the watched column** (for example editing an audit's summary after submit) must not emit a second event. Each trigger compares OLD and NEW.
2. **Bulk changes:** a stocktake approval moves many `st_items` at once. Expect one `stock.below_reorder` per item that crosses the line, none for items already below.
3. **A member at another property, or in another department of the same property,** must not read the event (department block for briefings and handovers).
4. **Masked kinds inside module tools** (`time_attention`) must return null title and detail, exactly as `action_centre_items` does.
5. **The certificate sweep run twice the same day,** or after a certificate's expiry date is edited, emits again only for the new date.

---

### Task 1: Attention tool factory and eight Action Centre tools

**Files:**
- Create: `src/core/ai/tools/attention.ts`, `src/core/ai/eval/attention-tools.test.ts`
- Modify: `src/core/ai/tools/operational.ts` (`action_centre_items` uses the shared helper; `copilotRegistry()` adds the eight tools)

**Interfaces:**
- Produces:
  - `attentionTool(spec: { name: string; module: ModuleKey; kinds: readonly string[]; description: string; sensitivity: "operational" | "personal" }): ToolDef`
  - `readActionItems(ctx, input, kinds?: ReadonlySet<string>): { open_items; urgent_items; items; sources }`, shared with `action_centre_items`
  - Tool names: `allergens_attention`, `audits_attention`, `briefings_attention`, `events_attention`, `handovers_attention`, `stock_attention`, `sops_attention`, `time_attention`, with the kinds in spec §5.1
  - All tools: `permission: "assistant.copilot"`, `minLevel: "department"`, `departmentScoped: false`, `access: "read"`, `maxLevel: 1`
  - Sensitivity: `personal` for audits, events, handovers and briefings; `operational` for the rest

- [ ] **Step 1: Write the failing tests** in `attention-tools.test.ts`, using the `harness.ts` fakeDb with action rows of mixed kinds:
  - `stock_attention` returns only stock kinds: `open_items` equals the stock rows, and each item's `kind` is in the stock list.
  - `time_attention` items have `title === null`, `detail === null`, `masked === true`.
  - With `locationId` given, rows at other properties are dropped; rows with a null location are kept.
  - A person without the `stock` module gets `not_permitted` with reason `module_off`, and the db is never called.
  - `assistantRegistry("staff")` offers none of the eight; `assistantRegistry("department")` offers all eight.
  - `action_centre_items` output for the harness rows is deep-equal to a snapshot taken before the refactor. Take the snapshot in Step 2 from the current code.
- [ ] **Step 2: Run it to see it fail.**
  - Run: `pnpm vitest run src/core/ai/eval/attention-tools.test.ts`
  - Expected: FAIL. The tools are not in the registry. The snapshot test passes against the old code.
- [ ] **Step 3: Implement `attention.ts`** and refactor `action_centre_items` onto `readActionItems`.
- [ ] **Step 4: Run it to see it pass.**
  - Run: `pnpm vitest run src/core/ai`
  - Expected: all pass, including the existing golden, redteam, role-level and staff-wiring tests.
- [ ] **Step 5: Commit.** Message: `feat(ai): needs-attention tools for eight modules from the Action Centre`

### Task 2: Housekeeping and hotel figures tools

**Files:**
- Modify: `src/core/ai/tools/attention.ts` (add both tools), `operational.ts` (registry)
- Modify: `src/core/ai/eval/harness.ts` (fake `hk_board` rpc and `pms_daily_figures` table)
- Test: `src/core/ai/eval/attention-tools.test.ts`

**Interfaces:**
- `housekeeping_rooms`:
  - housekeeping module, `housekeeping.view`, `minLevel: "department"`, operational.
  - Calls `hk_board(p_org, p_location_id)` once per property in `ctx.scope.locationIds`, or for the given property.
  - Output: `properties: [{ property, rooms, by_cleanliness: {dirty, in_progress, clean, inspected}, occupied, out_of_order, priority_rooms: string[≤10] }]`.
  - Never includes `assigned_to` or a note.
- `hotel_figures`:
  - pms module, `pms.view`, `minLevel: "department"`, operational.
  - Reads `pms_daily_figures` for days today and tomorrow (London).
  - Output: `properties: [{ property, day, arrivals_rooms, departures_rooms, inhouse_rooms, inhouse_guests, occupancy_pct, synced, stale }]`, where `stale` = `synced_at` older than 24 hours.

- [ ] **Step 1: Write the failing tests:**
  - Counts per cleanliness add up to `rooms`.
  - Priority rooms are numbers only. The JSON of the result contains no assignee id or note text from the fake rows.
  - `hotel_figures` marks a row synced 25 hours ago as `stale: true`.
  - Each tool is refused with `module_off` when its module is off.
- [ ] **Step 2: Run to see it fail.** Run: `pnpm vitest run src/core/ai/eval/attention-tools.test.ts`. Expected: FAIL (unknown tool).
- [ ] **Step 3: Implement both tools.** Check the `hk_board` return columns in `supabase/migrations/*housekeeping*` before mapping.
- [ ] **Step 4: Run to see it pass.** Run: `pnpm vitest run src/core/ai`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(ai): housekeeping rooms and hotel figures tools`

### Task 3: Register the ten tools in the database

**Files:**
- Create: `supabase/migrations/20261213001500_ai_readiness_tools.sql`, `supabase/tests/ai_readiness_test.sql` (tool section T1–T3)
- Modify: `src/core/ai/eval/staff-wiring.test.ts` (or the existing parity test), so the registry and the migrations agree

**Interfaces:**
- Produces one row per tool in `private.ai_core_tools` with: `name`, `sensitivity`, `access='read'`, `permission`, `min_level`, `modules`.

- [ ] **Step 1: Write the failing SQL tests:**
  - **T1:** all ten rows exist with the expected permission, min_level and modules.
  - **T2:** `ai_run_tool_call` refuses an `ok` record for `stock_attention` when stock is off for the caller's business.
  - **T3:** a staff-level caller cannot record `ok` for `housekeeping_rooms`.
  - Also extend the Vitest parity test to cover the new migration.
- [ ] **Step 2: Run them to see them fail.**
  - Run: `scripts/db-local/up.sh --migrate && scripts/db-local/test.sh ai_readiness_test` and `pnpm vitest run src/core/ai/eval/staff-wiring.test.ts`
  - Expected: FAIL (no rows).
- [ ] **Step 3: Write the migration.** Insert the rows, then update `modules`, as in `20261213001300` lines 1070–1079.
- [ ] **Step 4: Run to see them pass.** Run the same commands, plus `catalogue_test`, `table_grants_test`, `ai_core_test`, `ai_staff_tools_test` and `ai_tool_level_modules_test`. Expected: all PASSED.
- [ ] **Step 5: Commit.** Message: `feat(ai): register the readiness tools in the AI Core catalogue`

### Task 4: Events for audits, maintenance, stock, briefings, handovers and SOPs

**Files:**
- Create: `supabase/migrations/20261213001600_ai_events_operations.sql`
- Modify: `supabase/tests/ai_readiness_test.sql` (E1–E9)

**Interfaces (kinds and exact triggers):**
- `audit.submitted`:
  - Fires on `au_runs` AFTER UPDATE when OLD.status <> 'submitted' and NEW.status = 'submitted'.
  - Payload: run_id, template_id, passed, score_pct, critical_failed.
  - location = run's location.
- `audit.approved`:
  - Fires on `au_runs` AFTER UPDATE when OLD.approved_at is null and NEW.approved_at is not null.
  - Payload: run_id, passed.
- `maintenance.job_reported`:
  - Fires on `mt_jobs` AFTER INSERT.
  - Payload: job_id, kind, priority, asset_id.
- `maintenance.job_fixed`:
  - Fires on `mt_jobs` AFTER UPDATE when OLD.status <> 'fixed' and NEW.status = 'fixed'.
  - Payload: job_id, priority, days_open (whole days from reported_at to fixed_at).
- `stock.below_reorder`:
  - Fires on `st_items` AFTER UPDATE OF on_hand when NEW.reorder_level is not null, OLD.on_hand > NEW.reorder_level and NEW.on_hand <= NEW.reorder_level.
  - Payload: item_id, on_hand, reorder_level.
- `stocktake.approved`:
  - Fires on `st_stocktakes` AFTER UPDATE when OLD.approved_at is null and NEW.approved_at is not null.
  - Payload: stocktake_id, items_counted, items_not_counted.
- `briefing.published`:
  - Fires on `briefings` AFTER INSERT OR UPDATE when NEW.published_at is not null and (TG_OP = 'INSERT' or OLD.published_at is null).
  - Payload: briefing_id, requires_ack, briefing_date.
  - location and department taken from the row.
- `handover.submitted`:
  - Fires on `handovers` AFTER INSERT OR UPDATE with the same rule on submitted_at.
  - Payload: handover_id.
  - location and department taken from the row.
- `sop.version_published`:
  - Fires on `sop_versions` AFTER UPDATE (and INSERT) when NEW.status = 'published' and (TG_OP = 'INSERT' or OLD.status <> 'published').
  - Payload: document_id, version_no, requires_acknowledgement.
- Read branches:
  - **Briefings and handovers** copy the department block from the `shift.published` branch in `20261209100100` lines 129–140.
  - **The other kinds** use member, module, permission orgs and property: `locations.access_all` or the `rls_assigned_locations()` pair.
  - **Permissions per kind:**
    - audits: `audits.manage` or `audits.conduct`
    - maintenance: `maintenance.report` or `maintenance.manage`
    - stock: `stock.count` or `stock.manage`
    - SOPs: member and sop_library only

- [ ] **Step 1: Write the failing SQL tests:**
  - **E1–E9, one per kind:** do the change as a permitted member. Assert exactly one event of the kind for the entity, with the payload keys equal to the listed set (`array(select jsonb_object_keys(payload) order by 1)`).
  - **E10:** an unrelated update (audit summary, job details, item name) adds no event.
  - **E11:** a member without the permission, a member of business B, and a member of the business with the module switched off read 0 of the new kinds.
  - **E12:** a kitchen-department member does not read a restaurant-department briefing event.
  - **E13:** an `authenticated` insert into `business_events` is refused.
- [ ] **Step 2: Run to see it fail.** Run: `scripts/db-local/test.sh ai_readiness_test`. Expected: FAIL at E1.
- [ ] **Step 3: Write the migration:** trigger functions (definer, `search_path=''`, revoked), triggers, and the policy extension.
- [ ] **Step 4: Run to see it pass.**
  - Run: `scripts/db-local/test.sh ai_readiness_test business_events_test audits_test maintenance_test stock_test catalogue_test table_grants_test action_centre_test action_centre_speed_test`
  - Also run the suites for briefings, handovers and SOPs: `rls_stage_c_test` and `rls_phase3_test`.
  - Expected: all PASSED.
- [ ] **Step 5: Commit.** Message: `feat(events): business events for audits, maintenance, stock, briefings, handovers and SOPs`

### Task 5: Events for allergens, events, housekeeping, PMS, staff and time

**Files:**
- Create: `supabase/migrations/20261213001700_ai_events_more.sql`
- Modify: `supabase/tests/ai_readiness_test.sql` (E14–E22)

**Interfaces:**
- `allergen.dish_approved`:
  - Fires on `allergen_dish_versions` AFTER INSERT.
  - Payload: recipe_id, version_no, allergen_count (`jsonb_array_length` or the count of keys in `allergens`, whichever the column holds; check one live row's shape locally).
  - Read: allergens on and (`allergens.manage` or `.approve` or `.assign`).
- `event.confirmed` / `event.cancelled`:
  - Fire on `ev_events` AFTER UPDATE when confirmed_at, respectively cancelled_at, goes from null to set.
  - Payload: event_id, starts_at, guests, space_id (cancelled: event_id, starts_at).
  - Read: events on, `events.view`, property.
- `room.inspected`:
  - Fires on `hk_room_events` AFTER INSERT when kind in ('inspected', 'sent_back').
  - Payload: room_id, passed (= kind = 'inspected').
  - location from `hk_rooms`.
  - Read: housekeeping on, `housekeeping.view`, property.
- `pms.sync_failed`:
  - Fires on `private.pms_sync_alerts` AFTER INSERT.
  - organisation and location from `pms_connections`.
  - Payload: connection_id.
  - Read: pms on, (`pms.view` or `pms.manage`), property.
- `certificate.expiring`:
  - New column `certificates.expiry_event_sent_on date`.
  - `private.certificate_expiry_sweep()` emits once per certificate with expires_on within 30 days and `expiry_event_sent_on` null or older than expires_on − 30.
  - Sensitivity `personal`, `p_subject_membership_id` = holder.
  - Payload: certificate_id, expires_on.
  - pg_cron `certificate-expiry-sweep`, daily `23 3 * * *`.
  - Read: staff on, `staff.view`.
- `timesheet.approved`:
  - Fires on `time_entries` AFTER UPDATE when OLD.approved_at is null and NEW.approved_at is not null.
  - Sensitivity `personal`, subject = membership_id.
  - Payload: entry_id, auto_approved.
  - Read: time_attendance on, `time.manage`, property.
- The new column needs no grant beyond the table's existing ones. Check `table_grants_test`.

- [ ] **Step 1: Write the failing SQL tests:**
  - **E14–E21:** one per kind, as in Task 4.
  - **E22:** run the sweep twice: one event. Move expires_on later and run again: a second event.
  - **E23:** read limits, as E11, for the personal kinds. A team member without `staff.view` or `time.manage` reads none, including events about themselves.
- [ ] **Step 2: Run to see it fail.** Run: `scripts/db-local/test.sh ai_readiness_test`. Expected: FAIL at E14.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run to see it pass.**
  - Run: `scripts/db-local/test.sh ai_readiness_test business_events_test allergens_test events_test housekeeping_test pms_test pms_sync_test time_attendance_test rls_phase4_test catalogue_test table_grants_test`
  - Expected: all PASSED.
- [ ] **Step 5: Commit.** Message: `feat(events): business events for allergens, events, housekeeping, PMS, certificates and timesheets`

### Task 6: DPIA, docs, whole-branch checks

**Files:**
- Create: `docs/DPIA_AI_CORE.md`
- Modify:
  - `docs/AI_CORE.md` (tool table, event list)
  - `docs/DATABASE_SCHEMA.md` (migration log 001500–001700)
  - `CHANGELOG.md`
  - `docs/COMPLIANCE_CHECKLIST.md` (14.6 evidence)
  - `docs/ROADMAP.md` and the shared checklist
  - `CLAUDE.md` (add `ai_readiness_test.sql (n/n)` to the suite list)

- [ ] **Step 1: Write the DPIA draft.** Use the sections from spec §5.3, with each tool and event kind listed by data class and the masked and refused categories. Mark it "Draft, not signed off".
- [ ] **Step 2: Update the docs.**
- [ ] **Step 3: Run the full checks.**
  - Run: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && rm -rf .next && pnpm build`, then the full harness `scripts/db-local/test.sh`.
  - Expected: exit 0; every suite PASSED.
- [ ] **Step 4: Whole-branch self-review** (no subagents, owner rule). Fix Critical and Important findings with a failing test first.
- [ ] **Step 5: Commit and push both branches.** Leak-check before each. Then ask the owner before applying 001500–001700 to live.
