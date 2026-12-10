# AI readiness sweep: design

Date: 10/12/2026. Owner decisions: "make the whole platform ready for the AI Core" (HACCP design §7); approach B, "build on the Action Centre" (10/12/2026).

## 1. Intent

When the owner switches the AI Core on, the Copilot should be able to answer "what needs attention in X?" for every module, and the AI Core should be able to react to the important things that happen in every module. It must see only what the person could see in the app, and never personal data it does not need. Nothing is switched on by this work: no provider key, no spend, `AI_CORE_LIVE` stays unset.

## 2. Where we are (measured 10/12/2026)

- **Business events (13 kinds):** checklist.completed, temperature.out_of_range, incident.reported, task.completed, shift.published, shift.unpublished, leave.approved, leave.cancelled, haccp.version_published, haccp.review_triggered, supplier.status_changed, supplier.document_expiring, delivery.unapproved_supplier.
- **Read-only tools (14):** action_centre_items, approvals_waiting, checklists_today, food_safety_today, maintenance_open_jobs, certificates_expiring, labour_summary, incidents_open, haccp_plan_status, suppliers_attention, and four staff tools.
- **Gaps:**
  - No events and no tool: Allergens, Audits, Briefings, Events, Handovers, Housekeeping, Stock, SOPs, Time and attendance, PMS.
  - No events only: Maintenance, Staff.
  - No DPIA for the AI Core (COMPLIANCE_CHECKLIST 14.6).

## 3. Goals, non-goals, anti-goals

**Goals**
- A read-only "needs attention" tool for each of the 10 modules above.
- Two or three business events for each of the 12 modules that have none.
- A drafted AI Core DPIA.
- The docs list every tool and event.

**Non-goals**
- Switching the AI Core on.
- Write tools (Level 2+).
- New Action Centre kinds or screens.
- HR & Pay, which stays out by design.
- Event consumers (handlers). Events are recorded for later use.

**Anti-goals**
- A tool that shows anything the person could not see in the app.
- Names, contact details or free text in event payloads.
- Any health or pay data reaching a tool.
- A slower Action Centre.

## 4. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | Hand-written tool and events per module | Most code; each module's "attention" rules would exist twice (Action Centre and tool) and could drift apart |
| **B (chosen)** | Tools read the Action Centre, filtered to each module's kinds; events through one shared pattern | Same coverage with about half the code; the AI sees exactly what the Action Centre shows |
| C | Events only | Smallest, but the assistant cannot answer "what's wrong in Stock?" |

## 5. Design

### 5.1 "Needs attention" tools

**One factory, eight tools.** `attentionTool({ name, module, kinds, description })` in `src/core/ai/tools/attention.ts`. Each tool:
- calls `action_centre(p_org)` as the person (RLS, snoozes, raised priority);
- keeps only its module's kinds and the chosen property;
- sorts and masks exactly as `action_centre_items` does (`MASKED_ACTION_KINDS`);
- returns `{ open_items, urgent_items, items[≤10] }` with kind, severity, title or null, `masked`, due and link.

The Action Centre already applies each kind's module, permission and property rules, so the tool adds:
- module required;
- permission `assistant.copilot`;
- `minLevel: "department"`;
- not department-scoped (like `action_centre_items`).

Sensitivity follows the titles it can pass on:
- `personal` where titles are free text that can name a person (audits actions, events, handovers, briefings);
- `operational` where they cannot, or all are masked (allergens dish names, stock locations, SOP titles, time).

| Tool | Module | Kinds |
|---|---|---|
| `allergens_attention` | allergens | allergen_review, allergen_unapproved, allergen_unread |
| `audits_attention` | audits | audit_approval, audit_action_overdue, audit_action_mine, audit_due |
| `briefings_attention` | briefings | briefing_unread |
| `events_attention` | events | event_numbers_due, event_sheet_unissued, event_task_mine |
| `handovers_attention` | handovers | handover_unacknowledged |
| `stock_attention` | stock | stock_low, stocktake_approval, stocktake_open |
| `sops_attention` | sop_library | sop_acknowledgement, sop_review |
| `time_attention` | time_attendance | clock_in_missing, timesheets_to_approve (both masked: counts and kinds only) |

`action_centre_items` is rebuilt on the same helper (same output; existing tests must stay green).

**Two direct tools (no Action Centre kinds exist for these modules):**
- **`housekeeping_rooms`**
  - Reads `hk_board(org, location)` for each property the person can reach (one property when given).
  - Returns per property: counts by cleanliness, occupancy and service, rooms out of order, and up to 10 priority rooms by number.
  - Never includes who is assigned or room notes.
  - Module housekeeping, permission `housekeeping.view`, `minLevel: "department"`, operational.
- **`hotel_figures`**
  - Reads `pms_daily_figures` for today and tomorrow (RLS).
  - Returns per property: arrivals, departures, in-house rooms and guests, occupancy %, and when figures were last synced (stale after 24 hours).
  - Module pms, permission `pms.view`, `minLevel: "department"`, operational.

**Registration:**
- All ten go into `copilotRegistry()`, so `assistantRegistry` offers them from department level up and never to staff.
- One migration adds them to `private.ai_core_tools` with sensitivity, access, permission, min_level and modules, so `ai_run_tool_call()` refuses an `ok` record for someone without them.

### 5.2 Business events

One migration per group of modules. Each new kind gets:
- **An AFTER trigger** (or an emit in the owning function where one already writes the change) calling `private.emit_business_event`. The payload holds ids, codes, dates and counts only: no titles, names, notes or free text.
- **A branch in `business_events_read`.** The policy is extended, not copied, as in `20261213001100`. Each branch requires member, module on, the permission and property rules of the source record, and for department-tagged sources the department block used by `shift.published`.

| Module | Kind | When | Payload | Read rule |
|---|---|---|---|---|
| Allergens | `allergen.dish_approved` | `allergen_dish_versions` insert | recipe_id, version_no, allergen_count | allergens on; `allergens.manage`, `.approve` or `.assign` |
| Audits | `audit.submitted` | `au_runs.status` → submitted | run_id, template_id, passed, score_pct, critical_failed | audits on; `audits.manage` or `.conduct`; property |
| Audits | `audit.approved` | `au_runs.approved_at` set | run_id, passed | as above |
| Briefings | `briefing.published` | `published_at` set | briefing_id, requires_ack, briefing_date | briefings on; property; department block |
| Events | `event.confirmed` | `ev_events.confirmed_at` set | event_id, starts_at, guests, space_id | events on; `events.view`; property |
| Events | `event.cancelled` | `cancelled_at` set | event_id, starts_at | as above |
| Handovers | `handover.submitted` | `submitted_at` set | handover_id | handovers on; property; department block |
| Housekeeping | `room.inspected` | `hk_room_events` insert, kind = inspection result | room_id, passed | housekeeping on; `housekeeping.view`; property (room's location) |
| Maintenance | `maintenance.job_reported` | `mt_jobs` insert | job_id, kind, priority, asset_id | maintenance on; `maintenance.report` or `.manage`; property |
| Maintenance | `maintenance.job_fixed` | status → fixed | job_id, priority, days_open | as above |
| PMS | `pms.sync_failed` | `private.pms_sync_alerts` insert (already once per failure run) | connection_id | pms on; `pms.view` or `.manage`; property |
| SOPs | `sop.version_published` | `sop_versions.status` → published | document_id, version_no, requires_acknowledgement | sop_library on; member |
| Staff | `certificate.expiring` | daily sweep, once per certificate within 30 days (new `certificates.expiry_event_sent_on`) | certificate_id, expires_on; personal, subject = holder | staff on; `staff.view` |
| Stock | `stock.below_reorder` | `st_items.on_hand` crosses to ≤ reorder_level | item_id, on_hand, reorder_level | stock on; `stock.count` or `.manage`; property |
| Stock | `stocktake.approved` | `approved_at` set | stocktake_id, items_counted, items_not_counted | as above |
| Time | `timesheet.approved` | `time_entries.approved_at` set | entry_id, auto_approved; personal, subject = person | time_attendance on; `time.manage`; property |

The exact source columns and values (for example which `hk_room_events.kind` means an inspection, `mt_jobs` "fixed" status) are checked against the schema in the plan.

### 5.3 Masking and privacy

- Event payloads carry no free text (a SQL test checks the keys of every new kind).
- Tools follow the existing masking rules.
- `housekeeping_rooms` names no person.
- `time_attention` is fully masked.
- **DPIA:** `docs/DPIA_AI_CORE.md`, drafted not signed off. It covers:
  - purposes and lawful basis;
  - data classes per tool and event;
  - what is masked, and what is refused (HR & pay, health);
  - the provider (not chosen; location and retention to confirm at activation);
  - retention of run records (90 days);
  - risks and actions.
- COMPLIANCE_CHECKLIST 14.6 evidence updated; it stays unticked until signed off.

### 5.4 Constraints

- Every tool has the same permission and RLS as the app.
- Run SQL suites on the local harness.
- Live migrations only with the owner's approval.
- British English; `next-intl` strings for any labels the answers show (masked kind labels already exist).

## 6. Testing

- **SQL suite `ai_readiness_test.sql`** (local harness), for each new kind:
  - fires once on the right change, and not on unrelated updates;
  - payload keys only from the allowed list;
  - readable by a permitted member, not by a member without the permission, another business, or with the module off;
  - no direct insert into `business_events` by `authenticated`.
- **SQL suite, other checks:**
  - certificate sweep is idempotent;
  - `ai_core_tools` rows match code (modules, permission, min_level).
- **Vitest:**
  - per tool: kind filter, masking, property filter, module off refused, staff not offered;
  - `action_centre_items` output unchanged;
  - registry ↔ migration parity.
- **Existing suites stay green:** `business_events_test`, `action_centre*`, `ai_*`, `catalogue_test`, `table_grants_test`, and the module suites whose tables get triggers.

## 7. Left to the builder (the plan)

- Exact trigger conditions against live column values.
- Migration file split.
- The helper's shared code with `action_centre_items`.
