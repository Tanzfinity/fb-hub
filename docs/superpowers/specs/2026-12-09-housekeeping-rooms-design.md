# Housekeeping & Rooms v0 (design)

_Date: 09/12/2026 · Status: **v0 built; owner answered §10 on 15/12/2026; the finish (faults, lost property, Action Centre items) is built and applied to the live database (15/12/2026)** · Author: agent A4 (domains). Evidence tags: [V] verified in this repository, [S] stated by a source, [A] assumption or Claude's call._

## 1. Intent

Domain 03 of the Master Assessment (§4) is "Absent" today [V]: no rooms, room status, housekeeping workflow, linen or lost property exist in the schema or the app. The assessment's direction is to build room status on the existing engines (checklists, tasks, rota) and take the room list from the PMS later, with "room readiness and priority by arrival" as the first useful intelligence [V, assessment §4].

v0 gives a housekeeping team one place to see every room's state for today, clean and inspect rooms with the checklists they already use, report faults to maintenance and log lost property, without a PMS (linen tracking comes later, owner 15/12/2026). It must work for a 12-room inn typed in by hand and leave a clean path to a PMS room list (RezLynx is already connected for daily figures, [V] `pms_daily_figures`).

**Not in v0:** linen tracking (a later step, owner 15/12/2026), guest-facing anything, room allocation or reservations (the PMS owns those), minibar or billing, laundry vendor integration, automatic assignment or AI scheduling, and training of any kind (permanent scope rule).

## 2. What exists to reuse [V]

| Engine | Where | Reuse in v0 |
| --- | --- | --- |
| Locations and departments | `locations`, `departments` (kind `housekeeping` already allowed) | Rooms belong to a property; housekeeping staff are scoped by the Housekeeping department |
| Checklists | `checklist_templates` → `checklist_template_versions` → `checklist_runs` / `checklist_responses` (immutable once completed) | The cleaning and inspection standard for a room type is a checklist template; each clean or inspection is a checklist run |
| Tasks and Action Centre | `tasks`, `private.action_items_for` | Rooms not ready by an arrival time and overdue inspections become Action Centre items |
| Maintenance | `mt_jobs` (`source_type` manual / handover / incident) | "Report a fault" from a room creates a maintenance job linked to the room; out-of-order rooms point at the job |
| Rota | `shifts` with departments | Who is on housekeeping today (for the assignment picker); no new scheduling |
| Stock | `st_items`, `st_movements` (append-only), stocktakes | Linen as stock items in a "Linen" category at a housekeeping location; par and reorder levels already exist |
| PMS | `pms_connections`, `pms_daily_figures`, sync queue | Arrivals/departures counts today; a room list and per-room occupancy later (§7) |
| Event spine (A2, in progress) | `business_events` | Room status changes are emitted as events for metrics and briefings once it lands (board item 11 depends on item 5) |

## 3. Data model (proposed)

All tables: `organisation_id`, RLS on with explicit grants, set-based `private.rls_*` helpers, department scoping through `private.rls_rewrite()` forms, audit triggers, module key `housekeeping` with entitlement grants, a SQL suite `housekeeping_test.sql`.

| Table | Purpose | Key columns |
| --- | --- | --- |
| `hk_room_types` | Per property: "Double", "Twin", "Suite" | `location_id`, `name`, `clean_template_id` (checklist template, nullable), `inspect_template_id` (nullable), `standard_minutes` (cleaning time, for workload), `archived_at` |
| `hk_rooms` | One row per room | `location_id`, `room_type_id`, `number` (text, unique per property), `floor`, `zone` (text), `department_id` (housekeeping department, nullable), `external_ref` (PMS room id, nullable, unique per connection), `archived_at` |
| `hk_room_status` | Current state, one row per room (updated only through functions) | `room_id` PK, `occupancy` (`vacant`, `occupied`, `due_out`, `departed`, `arriving`; manual in v0, PMS later), `cleanliness` (`dirty`, `in_progress`, `clean`, `inspected`), `service` (`in_service`, `out_of_order`, `out_of_service`), `priority` (0–3), `assigned_to` (membership), `note`, `updated_by`, `updated_at` |
| `hk_room_events` | Append-only history of every change (who, what, from → to, when); feeds reports and the event spine | `room_id`, `kind`, `from_value`, `to_value`, `checklist_run_id`, `mt_job_id`, `actor_id`, `at` |
| `hk_settings` | One row per property (owner 15/12/2026) | `location_id` PK, `inspect_every_clean` (boolean, default true), `checkin_time` (time, default 15:00, Europe/London), `lost_keep_days` (int, default 90) |
| `hk_lost_items` | Lost property log | `location_id`, `room_id` (nullable), `found_at`, `found_by`, `description`, `category`, `storage_location`, `status` (`held`, `claimed`, `returned`, `disposed`, `handed_to_police`), `owner_name`, `owner_contact` (personal data, §6), `returned_at`, `disposed_at`, `dispose_after` (date) |

Why a separate status row and an event log, rather than updating `hk_rooms`: the board reads one small row per room; the history stays immutable (CLAUDE.md: records are append-only where they are evidence) and is what the event spine and reports consume [A].

`checklist_runs` gains nothing: a clean or inspection run is linked from `hk_room_events.checklist_run_id`, so the checklist engine stays room-agnostic and Core never imports the module [A]. The checklist `category` list would need a `housekeeping` value (one-line migration) so these templates do not mix into the daily checklist screen; alternatively templates with `frequency = 'on_demand'` are already excluded from "today's checklists" ([V] `todays_checklists` reads only `frequency in ('daily', 'weekly')`).

## 4. Workflow

```
departed / due out ──► dirty ──(start: checklist run opens)──► in_progress
      ▲                                                            │
      │                                         (run completed)    ▼
   (PMS or manual)                                               clean
                                                                   │  (inspection run by a supervisor;
                                                                   │   optional per property)
                                                                   ▼
                                                               inspected ──► ready for arrival
   any state ──(fault reported)──► maintenance job ──(if blocking)──► out_of_order ──(job fixed)──► dirty
```

- **Board (phone first, 360 px):** rooms grouped by floor or zone with large status chips (colour plus a word, WCAG 2.2 AA), filters "Mine", "Arrivals first", "Dirty", "To inspect". One tap to start cleaning opens the room's cleaning checklist; completing it marks the room clean. Works with the existing offline-tolerant checklist run screen.
- **Supervisor:** assigns rooms (drag or multi-select), sees progress against arrivals (`pms_daily_figures.arrivals_rooms` today, or the manual arrivals flag), inspects with the inspection checklist; a failed inspection item sends the room back to `dirty` with a note.
- **Fault:** "Report a fault" from a room creates `mt_jobs` (`source_type = 'housekeeping'`, a new allowed value) with the room in the title and location detail; ticking "Room can't be sold" sets `out_of_order`. When the job is marked fixed the room returns to `dirty`.
- **Action Centre (new kinds, `housekeeping` module):** `room_not_ready` (an arriving room not inspected or clean by the property's check-in time), `room_out_of_order` (longer than 24 h), `lost_item_due` (past `dispose_after`, still held). Added the same way as the qualification kinds (copy the latest `action_items_for`, add parts, keep `action_centre_test` and `action_sweep_test` passing; coordinate with A2's performance work first).
- **Linen:** not in v0 (owner 15/12/2026). Later: stock items in a "Linen" category at the property, counted in stocktakes, and a "linen used" quick action per clean.
- **Lost property:** log found items from a room or public area; a search by date, room and description; status changes recorded; disposal date defaults to 90 days after the find, changeable per property in `hk_settings` (owner 15/12/2026). Only people with `housekeeping.lost_dispose` can mark an item disposed, and must give a reason.

## 5. Permissions (new keys; migration + `src/core/permissions.ts` + messages label)

| Key | Who (default templates) | Allows |
| --- | --- | --- |
| `housekeeping.view` | everyone in the Housekeeping department, front office, managers | See the board for their properties |
| `housekeeping.clean` | room attendants | Start and finish cleans of rooms assigned to them or unassigned; report faults; log lost items |
| `housekeeping.inspect` | supervisors, head housekeeper | Inspect, send back, assign rooms |
| `housekeeping.manage` | head housekeeper, managers | Rooms, room types, templates, settings, out-of-order, lost-property returns |
| `housekeeping.occupancy` | reception (front office), housekeeping managers, Owner, Admin, General Manager, Manager, Duty Manager | Set a room's occupancy by hand (owner 15/12/2026) |
| `housekeeping.lost_dispose` | Owner, Admin, General Manager, `housekeeping.manage` holders | Mark lost property disposed, with a reason (owner 15/12/2026) |

All status changes go through `SECURITY DEFINER` functions (`hk_start_clean`, `hk_finish_clean`, `hk_inspect`, `hk_set_service`, `hk_assign`) that check the caller with `has_permission()` and the department scope, write the status row and append the event in one transaction, and take a client id for safe retries (as `st_*` and `mt_*` do). No direct writes to `hk_room_status` or `hk_room_events`.

## 6. Personal data and compliance

- Lost property can hold a guest's name and contact details (UK GDPR personal data). Proposed: owner fields visible to `housekeeping.manage` only, cleared (not just hidden) on return or disposal after a retention period; added to the data map and retention schedule in COMPLIANCE_CHECKLIST.md before build [A; legal review of retention period].
- Items handed to police and high-value items: record only what was done and when; the product does not decide legal duties.
- Room status carries no guest identity in v0. When the PMS room list arrives, store the room's occupancy state only, never guest names, on the housekeeping side (the PMS design already avoids guest personal data, [V] 2026-12-06 PMS design §8).
- No new vendors and no cost.

## 7. PMS room list later

Not in v0. RezLynx `pmscfg_RoomTypeList` returns room types without counts and the booking search returns `RoomPickID` per booking [S, PMS design §2]; whether a room list and per-room status (dirty/clean) can be read or written back is unknown and needs Guestline [A]. Design hooks now: `hk_rooms.external_ref`, `hk_room_status.occupancy` set by a sync function when connected (manual otherwise), and a mapping screen to match PMS rooms to `hk_rooms` by number. Writing housekeeping status back to the PMS is a separate owner decision (it changes the PMS of record).

## 8. AI and metrics (after the event spine)

Room readiness by arrival (counts of ready vs arriving rooms per hour), average clean and inspection times per room type, out-of-order room-nights, and a "priority order" suggestion (arrivals first, then early check-ins, then stay-overs) shown as a suggestion only. The AI never sees guest names or lost-property owner details.

## 9. Build plan (for approval, in slices)

1. Module key, permissions, `hk_room_types`, `hk_rooms`, `hk_room_status`, `hk_room_events`, functions, SQL suite; rooms set-up screen.
2. Board (phone and desktop), start/finish clean via checklists, inspection, assignment.
3. Fault → maintenance link and out-of-order; Action Centre kinds.
4. Lost property log with retention.
5. Reports (cleans per day, times, out-of-order nights). Linen comes in a later step.
6. PMS room list mapping (needs Guestline answers).

## 10. Owner answers (15/12/2026)

1. **Inspection:** a per-property setting, "Inspect every clean", on by default. When it is off, a finished clean makes the room ready straight away; a supervisor can still inspect when they choose.
2. **Check-in time:** a per-property setting, default 15:00. An arriving room that is not ready (clean, or inspected when inspection is on) by then becomes a `room_not_ready` Action Centre item.
3. **Lost property:** kept 90 days by default (changeable per property). Disposal needs the new permission `housekeeping.lost_dispose` (with a reason), given by default to Owner, Admin, General Manager and anyone with `housekeeping.manage`. The owner also wants an Operations Manager to be able to dispose; there is no Operations Manager role template, and each business creates its own (see below).
4. **Occupancy:** set by hand in v0 by reception (front office) and housekeeping managers, through a new permission `housekeeping.occupancy` (default: Owner, Admin, General Manager, Manager, Duty Manager and `housekeeping.manage` holders). The owner also wants a linked PMS to set occupancy automatically. Hooks for that stay in v0 (`hk_rooms.external_ref`, a sync function that writes `occupancy`); whether RezLynx can give a per-room list and status is still unknown and needs Guestline (§7) [A]. Until then the PMS gives today's arrival and departure counts only.
5. **Linen:** later, not in v0.

Decided 15/12/2026: no built-in "Operations Manager" role. A business that wants one creates it in Settings → Roles and ticks `housekeeping.lost_dispose` (and `housekeeping.occupancy`).
