# Spa & Wellness module: current state (21/12/2026)

Read-only review of what Taventra Hub has today, as the input for a "complete spa booking system" design. Evidence: [V] read in the repository on 21/12/2026 unless marked [A] (my inference). Nothing here was checked against the live database.

Sources: `supabase/migrations/20261216100000_spa_module.sql` … `20261216100900_demo_spa.sql`, later redefinitions (`20261218190100_new_starters_attention.sql`, `20261218200100_martyns_law_attention.sql`, `20261218210100_recipe_costing_attention.sql` re-copy `private.action_items_for` / `public.log_export`), `supabase/tests/spa_test.sql`, `spa_consult_test.sql`, `src/modules/spa/**`, `src/app/app/[orgSlug]/spa/**`, `docs/superpowers/specs/2026-12-15-spa-wellness-design.md`, `docs/superpowers/plans/2026-12-15-spa-wellness-v0.md`, ARCHITECTURE.md (decision 15/12/2026), COMPLIANCE_CHECKLIST.md §24, ACTIVATION.md §11, LAUNCH_REMINDERS.md §7.

v0 was deliberately **staff-only**: the approved design lists as non-goals guest-facing booking pages, online payments, packages and vouchers, retail, commission/therapist pay, write-back to an outside system and guest self-entry of consultations (spec §1, owner decision 3: "staff only, no guest pages, no payments").

---

## 1. What exists

### 1.1 Module, gating and permissions
- Module key `spa` ("Spa & Wellness"), category operations, `department_scoped = true`, sort 126. No business is granted or switched on by the migration; grants only via `admin_*` → `subscription_entitlements`, as for every module.
- SQL gate: `private.module_member(org,'spa')` inside `private.spa_can(org, location, perm)` (module + permission + `can_access_location` + `can_access_department` against the property's Spa department from `spa_settings`) and `private.spa_can_at(org, location, department, perm)` (same, explicit department). RLS uses the set-based `private.rls_module_orgs('spa')` / `rls_permission_orgs(...)` / `rls_assigned_locations()` / `rls_department_assignments()` helpers.
- App gate: every page calls `requireModule(ws, "spa")`; actions use `runAction()` with `module: "spa"`.
- Permission keys (migration + `src/core/permissions.ts`):

| Key | Meaning | Default holders |
| --- | --- | --- |
| `spa.view` | See diary, statuses, Spa dashboard | Every template holding `checklists.complete` |
| `spa.book` | Book, move, cancel, check in, record consent | Same as `spa.view` |
| `spa.manage` | Rooms, treatments, forms, DPIA gate, retention, import | Owner, Admin, General Manager |
| `spa.consult` | Enter/read health consultations; **also needs aal2** | Nobody (business ticks per role) |

Who sees whose diary is decided by department scope (the property's Spa department), not by a separate key. There is no Reception template; reception staff get the Spa department added.

### 1.2 Tables (public schema; signed-in users SELECT only, every write through `spa_*` definer functions; `anon` has nothing)

| Table | Key columns / constraints |
| --- | --- |
| `spa_settings` (PK `location_id`) | `department_id` (Spa department), `consult_enabled`, `consult_retention_months` 1–120, `dpia_signed_off_at/by`, `consult_idle_minutes` 1–60; check: consult on ⇒ DPIA + retention set. No opening hours, no booking rules. |
| `spa_rooms` | `location_id`, `name` (unique live per property), `kind` ∈ treatment / nail_bar / thermal / other, `archived_at`. **No capacity** (one booking per room at a time is assumed by the clash rule). |
| `spa_treatments` | `name`, `minutes` 5–480, `needs_consultation`, `external_code` (unique live per property, case-insensitive), `archived_at`. **No price, no VAT, no category, no buffer/clean-down time, no room-kind requirement, no online flag, no description.** |
| `spa_therapist_treatments` | (`membership_id`, `treatment_id`) — the only "skill" model. |
| `spa_consent_form_versions` / `spa_consult_form_versions` | Numbered per property, immutable (no update grant). Consult questions: JSON array of 1–50 `{id,text,type}`, type `yes_no` or `text`. Questions only, never answers. |
| `spa_appointments` | `location_id`, `department_id` (copied from settings), `treatment_id`, `therapist_id`, `room_id` (all nullable for imports), `starts_at`/`ends_at` (≤ 8 h), `status` ∈ booked / checked_in / completed / cancelled / no_show, `guest_name` (≤ 80), `guest_stay_ref` (≤ 20, free text room number/stay ref), `source` manual / integration, `connection_id`, `clash` (system-set), `unmapped_code`. Manual rows require treatment + guest name. **One guest, one treatment, one therapist, one room per row; no booking/group id, no price, no payment, no notes, no contact details.** |
| `spa_appointment_events` | Append-only history: kind ∈ created / moved / status / consent / assigned / imported / import_update; `from_value`/`to_value` ≤ 60 chars. Never answers. |
| `spa_consents` | Append-only: `form_version_id`, `given` (withdrawal = new row `false`), `recorded_by/at`. Tick only, no signature. |

Private schema (no API grants): `private.spa_consultations` (encrypted answers/note), `private.spa_access_log` (append-only, update trigger raises).

Audit triggers (`private.audit_row_change`) on settings, rooms, treatments and appointments.

### 1.3 Functions (all `SECURITY DEFINER`, `search_path = ''`, revoked from `public, anon`, granted to `authenticated`)
- Set-up (`spa.manage`): `spa_save_settings`, `spa_save_room`, `spa_save_treatment`, `spa_set_therapist_treatments` (caller must manage every affected property), `spa_publish_consent_form`, `spa_publish_consult_form` (advisory lock per property for version numbers).
- Booking (`spa.book`): `spa_book(org, location, treatment, therapist, room, starts_at, guest_name, stay_ref)` — end = start + treatment minutes; `spa_move` (manual only; keeps duration); `spa_set_status` (transitions booked→checked_in/cancelled/no_show, checked_in→completed/cancelled; imports may only be checked in/completed/no-show here); `spa_record_consent` (against latest consent form); `spa_consult_status` (stage only: not_needed / not_started / entered / decided).
- Checks: `private.spa_check_booking_parts` (live treatment at property, therapist linked to treatment and active, live room at property — room and therapist are mandatory for manual bookings); `private.spa_check_slot` (refuses overlap with a live booking in the same room or for the same therapist — back-to-back allowed, **no buffers**; refuses approved leave that London day; refuses outside a published shift **only if** the therapist has any published shift that day — no shifts ⇒ no rota check). Serialised by `pg_advisory_xact_lock('spa_diary:'||location)`.
- Clash marking: `private.spa_refresh_clash` (sets `clash` on overlapping live rows, and on future manual rows that lost their therapist); trigger `spa_appointments_therapist_removed`.
- Import (`spa.manage` + `integrations.manage`): `spa_import(org, connection, location, rows)` ≤ 500 rows; allow-list `externalId, date, start, minutes, treatmentCode, status, therapistRef, roomRef` (`private.spa_import_row` drops everything else); idempotent through `integration_external_refs` (`external_type 'spa_booking'`, `entity_type 'spa_appointment'`); imports never refused, clashes marked; unknown code → `unmapped_code`. `spa_assign_import` fills a missing therapist/room once.
- Consultations (§2 below): `spa_set_consultations`, `spa_consult_enter/open/decide/export/erase`, `spa_consult_log`, `private.spa_consult_purge`.
- Action Centre: `private.spa_attention(org, now)` → kinds `spa_consent_missing` (sev 2, from 15 min before start, only if a consent form exists), `spa_consult_undecided` (2), `spa_clash` (3), `spa_unmapped_code` (2); wired into `private.action_items_for` (latest copy: `20261218210100_recipe_costing_attention.sql`). Item text = treatment or code + time, never guest name.
- Export log: `public.log_export` kind `'spa'` requires module + `spa.manage`.
- Search: `search_workspace` returns spa **treatments** only; guests, appointments and consultations are deliberately never searched.

### 1.4 Pages (`src/app/app/[orgSlug]/spa/`) and code
| Route | What it does |
| --- | --- |
| `/spa` | Dashboard: today's counts at current property (no guest details). |
| `/spa/diary` | Day or week, by therapist or by room (`DiaryDay` grid), Book form, import card for the booking connection, "needs you" list. |
| `/spa/appointments/[id]` | Details (guest name, stay ref or "day guest"), status buttons, move, consent card, protected `ConsultPanel` (idle auto-close), DPIA notice while off. **No export/erase buttons yet.** |
| `/spa/my-day` | Phone-first list of the signed-in therapist's bookings today. |
| `/spa/treatments` | Treatments and who does them (`spa.manage`). |
| `/spa/setup` | Settings/department, rooms, consent & consultation forms, consultations gate, access log (`spa.manage`). |

`src/modules/spa/`: `actions.ts` (15 `runAction` server actions), `data.ts` (loaders; appointments and links via `fetchAll`), `schemas.ts` (Zod), `diary.ts` (pure layout/idle helpers), `import.ts` (`toImportRows`, second allow-list), components `diary-grid`, `forms`, `consult-panel`; Vitest tests for diary, import, schemas. Nav: Spa header area + `SpaTabs`; `nav-model.ts` still lists `spa` in `SOON_GROUPS` for the area menu when the module is off.

### 1.5 Cron, demo, tests
- Cron: `spa-consult-purge` daily 04:33 UTC (`private.spa_consult_purge(current_date)`). No other spa job (no reminders, no import schedule).
- Demo (`private.demo_spa`, builder step 35): Oakmere House Spa department, two demo therapists with published shifts, Willow/Birch rooms + Nail bar, four treatments (two with codes; facial needs consultation), published consent and three consultation questions, today's diary via `spa_book` (mixed statuses, consents), `mock_spa_booking` connection with one clashing import and one unmapped code. Consultations stay off; no health answers. Per LAUNCH_REMINDERS the current demo predates this step (rebuild only when the owner asks).
- Tests: `spa_test.sql` 20/20 (S1–S12 module/set-up/booking/clash/rota/leave/status/consent/department scope; I1–I4 import; A1–A4 Action Centre and export log); `spa_consult_test.sql` 10/10 (C1–C10: aal2, permission, gate, encryption, no leaks, retention, export/erase, log, purge job). Also `cron_spread_test.sql` covers the job.

### 1.6 Connections to the rest of the product
- **PMS:** none at guest level. The PMS module holds connection settings and **daily aggregate figures only** (`pms_daily_figures`: arrivals/departures/in-house counts). `guest_stay_ref` is free text, unvalidated, not linked to any stay or folio.
- **Till / sales:** none per appointment. `sales_store` has a `stream = 'spa'` for daily sales totals entered/imported at aggregate level. No charge-to-room, no EPOS posting.
- **Integrations:** provider kind `spa_booking`; only `mock_spa_booking` exists. The import action feeds fixture data (`spaAppointments(londonToday())`), not a live feed. The generic webhook route (`/api/integrations/webhooks/[provider]/[connectionId]`, anon, signature checked in SQL) exists, but no spa-specific live provider is researched (ACTIVATION.md §11: "not researched; mock only; awaiting partnership").
- **Rota / leave:** read in `spa_check_slot` (published `shifts`, approved `leave_requests`).
- **Reports:** spa report (`registry.ts`, `module-detail.ts`, `spa-rows.ts`) — booked/completed/cancelled/no-show counts and booked hours by therapist and room, selected through `SPA_REPORT_SELECT` (no guest fields). `spa.manage` only. No revenue figures (no prices exist).
- **AI:** no spa tools. The tool registry forbids `health` sensitivity outright (`FORBIDDEN_SENSITIVITIES`), with eval tests that a spa/health tool can never be registered.
- **Guest feedback:** `guest_recoveries.area` accepts `'spa'` (no guest names).
- **Public / anon surface:** none. Every spa table and function is revoked from `anon`; no public route under `src/app` serves spa data.

---

## 2. Data-protection position
- **Health data (UK GDPR Art. 9):** consultation answers and the therapist's decision note live only in `private.spa_consultations`, encrypted with `pgp_sym_encrypt` using a dedicated Vault secret `spa_field_key` (`private.spa_key()`, revoked from everyone). The decision value itself (`go_ahead` / `go_ahead_with_changes` / `do_not_treat`) is stored in clear.
- **Who can read:** only through `spa_consult_*` functions, which require `spa.consult` at the booking's property and Spa department **and** an aal2 session (`private.require_spa_consult`); refusals raise 42501 before logging. `spa.consult` is held by nobody by default. Others see the stage only (`spa_consult_status`).
- **Gate:** entering and deciding are refused until someone with `spa.manage` + aal2 records the business's DPIA sign-off and retention (`spa_set_consultations`); reading, export and erase still work when switched off. Template: `docs/legal/spa-dpia-template.md`.
- **Access log:** `private.spa_access_log` (entered/opened/decided/exported/erased/purged; never values), append-only, read via `spa_consult_log` with `audit.view` + aal2, capped at 1,000 rows per call.
- **Retention:** `purge_after` = London entry date + retention months in force at entry; daily purge nulls answers and note and logs `purged`; the row and decision stay. (COMPLIANCE_CHECKLIST §24 says the job "deletes consultations past it"; it actually clears the encrypted fields — wording worth correcting.)
- **Subject access / erasure:** `spa_consult_export` / `spa_consult_erase` exist and are tested, but **no UI button** yet (open item in COMPLIANCE_CHECKLIST §24 and LAUNCH_REMINDERS §7 — must be done before any business switches consultations on).
- **Leak barriers:** answers never in events, notifications, reports, search, Action Centre text, integration payloads (two allow-lists), AI, or error text (tests A2, C5).
- **Ordinary personal data:** `guest_name` and `guest_stay_ref` on appointments, kept indefinitely (no retention or purge for them, and none for `spa_consents`). There is no function to erase or export a guest's name; only the consultation has export/erase. [A] This becomes a real gap once guest profiles arrive.
- **Open legal items:** DPA wording for health data and each business's guest privacy notice (LAUNCH_REMINDERS §7); future spa booking vendor needs a DPA before activation (COMPLIANCE_CHECKLIST 14.4).

---

## 3. Gaps for a complete booking system

Legend: **Extends** = the existing object it would build on. **⚠ Security decision** = needs an explicit owner/security decision (anon access, guest PII, special category data, new vendor/spend).

### Booking
- [ ] **Online guest booking (public pages).** Extends `spa_treatments` (online flag, description, price), `spa_book` logic (`spa_check_booking_parts`, `spa_check_slot`) via a new availability function. ⚠ First **anon** surface in the product besides webhooks/legal: needs rate limiting, bot protection, a public-safe availability function that reveals no guest/therapist data, guest identity/verification, and a reversal of owner decision 3 (staff only). Reuses no service-role client by rule, so anon writes must go through narrowly granted definer functions.
- [ ] **Multi-item bookings / itineraries** (one guest, several treatments back to back). New parent `spa_bookings` (booking ref) with `spa_appointments.booking_id`; `spa_book` becomes per-line inside one transaction under the existing advisory lock.
- [ ] **Packages / spa days** (bundle of treatments + facilities + lunch, fixed price). New `spa_packages`, `spa_package_items` referencing `spa_treatments`; may need F&B link (events/restaurant) [A].
- [ ] **Couples / groups** (same time, adjacent therapists, a twin room). Needs `spa_rooms.capacity` (today clash rule = one booking per room) and the group parent above; `spa_check_slot` must count against capacity instead of any-overlap.
- [ ] **Day passes / facility access** (thermal suite, pool, gym — capacity-limited, no therapist). `spa_rooms.kind = 'thermal'` exists but has no capacity or session model; new `spa_sessions` / capacity slots; `spa_appointments` requires a treatment for manual rows (check constraint would need relaxing or a separate table).
- [ ] **Waitlist.** New `spa_waitlist` (treatment, window, guest contact) + a trigger/notification when `spa_apply_status` frees a slot. ⚠ Holds guest contact details.
- [ ] **Booking notes / special requests** (non-health). New column on the booking parent; must be kept clearly separate from consultations so health info is not typed there [A]. ⚠ Free-text fields attract health data — needs a UI warning and possibly length limits.
- [ ] **Edit an imported booking / write-back to an outside system.** Out of scope in v0; depends on a real provider (vendor ⚠).

### Scheduling & resources
- [ ] **Room capacity and room-kind requirements per treatment** (`spa_treatments.room_kind`, `spa_rooms.capacity`); update `spa_check_booking_parts` / `spa_check_slot` / `spa_refresh_clash`.
- [ ] **Equipment** (e.g. hot-stone heater, pedicure chair) as bookable resources: new `spa_equipment` + treatment requirements; generalised overlap check.
- [ ] **Therapist skills / levels and gender preference.** Today only `spa_therapist_treatments`; add level/price tier and an optional profile attribute. ⚠ Gender preference involves staff personal data; keep to a business-set attribute, not HR data.
- [ ] **Buffers / clean-down / set-up time** per treatment or room; `spa_check_slot` currently allows exact back-to-back.
- [ ] **Availability rules:** spa opening hours, room closures, therapist working pattern when the rota is not used (today "no published shift ⇒ no check"), max treatments per therapist per day, breaks. Extend `spa_settings` and `spa_check_slot`; reuse `shifts`/`leave_requests`.
- [ ] **Availability search** ("next free slot for a 60-min massage") — new stable function over appointments + shifts + rooms; essential for both staff speed and online booking. Must aggregate in SQL (see §4).
- [ ] **Drag-and-drop diary moves** — UI only on top of `spa_move`.

### Guests
- [ ] **Guest profiles** (name, contact, visit history, preferences, marketing consent). Nothing exists: appointments hold a free-text name only. New `spa_guests` (or a core `guests` entity shared with Front Office, since `guests` is a "Soon" area). ⚠ Guest PII: lawful basis, retention + purge, subject access/erasure (today only consultations have these), department/role visibility, exclusion from search/AI/reports remains.
- [ ] **Linking consultations across visits** (re-use last answers). ⚠ Special category: today answers are per appointment with per-entry retention; a profile-level health record is a new DPIA scope and a bigger breach impact. Keep it per-appointment unless the owner decides otherwise.
- [ ] **Guest self-entry of consultation on their own device** (pre-arrival form). ⚠ Anon or magic-link access to the protected store — the highest-risk change; v0 explicitly excluded it.
- [ ] **Contraindication flags visible to staff without answers** (e.g. "check before treatment"). Today only the stage is visible; any flag derived from answers is itself health data ⚠.

### Payments
- [ ] **Prices** on treatments/packages (integer pence, VAT rate) — none exist today; prerequisite for everything below and for revenue reporting.
- [ ] **Deposits / card on file / prepayment.** ⚠ Paid third-party payment provider (Stripe or similar) = new vendor, fees, PCI scope, DPA; needs owner approval and budget entry (docs/BUDGET.md). No payment code exists anywhere.
- [ ] **Cancellation and no-show policy & charges** — status `no_show`/`cancelled` exist; need policy fields in `spa_settings`, cancellation timestamps/reasons on events, and charging (depends on payments ⚠).
- [ ] **Gift vouchers** (sell, redeem, balances, expiry). New `spa_vouchers` + redemption ledger; online sale needs payments ⚠ and anon pages ⚠; vouchers are money-like — ledger must be immutable and tested (TDD critical path: money).
- [ ] **Memberships / courses** (recurring credits, member pricing). New tables; recurring billing is a paid service ⚠.
- [ ] **Retail products at checkout.** Out of scope; overlaps the stock module [A].

### Hotel / PMS & till links
- [ ] **Validate in-house guest / stay** against the PMS (today `guest_stay_ref` is free text). The PMS module stores only daily counts; a guest-level feed is a new PMS scope and ⚠ new guest PII flowing in.
- [ ] **Charge to room / post to folio.** Requires PMS write-back (RezLynx or other) — vendor scope ⚠, not built for any module.
- [ ] **Till / EPOS posting per appointment.** None; `sales_store` has a `spa` stream for daily totals only. Per-booking revenue needs prices first.
- [ ] **Live spa booking system integration** (replacing `mock_spa_booking`): research + partnership + DPA ⚠ (ACTIVATION.md §11). Extend `spa_import` (keep the allow-list) and the webhook intake.

### Communications
- [ ] **Booking confirmations, reminders, cancellations to guests** (email/SMS). Nothing exists; in-app `private.notify()` is staff-only. ⚠ Email/SMS provider = new vendor, cost and DPA; needs guest contact data; Nano DB load from a reminder cron (spread the schedule, `cron_spread_test.sql`).
- [ ] **Staff notifications** (new booking in my diary, moved/cancelled): can reuse `private.notify()` + `send-push`; names only, never answers.
- [ ] **Calendar files (.ics)** for guests — no cost [A].

### Reporting
- [ ] **Revenue, average spend, rebook rate, package mix, voucher liability** — need prices/payments.
- [ ] **Utilisation % against available hours** (today: booked hours only; available = shifts × rooms needs aggregation in SQL).
- [ ] **No-show / cancellation rates by channel** — needs a `channel` (phone, walk-in, online, PMS, import) on bookings; today only `source` manual/integration.
- [ ] **Therapist commission / productivity** — out of v0 scope; touches HR & Pay (`aal2`, `private` tables) ⚠ if pay-related.
- [ ] Add spa counts to `metrics_daily` / business events if not already present [A — not checked].

### Staff app
- [ ] `My spa day` exists (today only). Missing: tomorrow/week view, check-in/complete from the phone list, consent capture on a tablet, "open consultation" quick path (exists on appointment page), offline tolerance.
- [ ] **Export and erase buttons** for consultations (compliance blocker before switch-on).
- [ ] **Front-desk check-in screen** (arrivals list for the day, late/no-show marking) — extends `spa_set_status`.

---

## 4. Risks and constraints
- **Nano database (owner, 09/12/2026):** availability search, online booking traffic and reminder crons are new sustained load on a shared-CPU free-plan instance. Availability must be one set-based SQL function per request, cached nowhere across tenants (`cacheComponents` is off), with indexes on `(location_id, starts_at, ends_at)` (exists) plus any new resource tables. Public endpoints need rate limiting before the database, or anon traffic could stall the whole product.
- **1,000-row limit:** diary and report reads already use `fetchAll`; week views, guest history and reports over months must keep doing so (stable order ending in `id`) or aggregate in SQL. `spa_consult_log` hard-caps at 1,000 rows. `spa_import` caps at 500 rows per call.
- **Entitlements:** any new spa surface (including public pages) must check `module_enabled`/`module_member` for the business behind the public URL; never a plan check. Core must not import from `src/modules/spa`.
- **No service-role client:** public booking cannot "write as admin"; it needs narrowly scoped definer functions granted to `anon` (a first for business data), each with its own validation, plus tests that anon can do nothing else. The webhook intake is the only anon precedent.
- **Special category data:** any widening (guest self-entry, profile-level health record, flags derived from answers) changes the DPIA scope and the protected-store pattern; `aal2` cannot apply to guests. Keep health data out of booking notes, comms, AI and reports.
- **Guest PII retention:** names/stay refs have no retention today; adding contact details without purge and subject-access tooling would open a compliance gap (COMPLIANCE_CHECKLIST must gain items).
- **Paid services and vendors:** payments, SMS/email, a real spa booking system and PMS write-back each need owner approval, budget entries (£100 total cap) and DPAs; Vercel Hobby cannot be used for commercial public booking pages (CLAUDE.md).
- **Clash semantics:** current model is "a room or therapist can hold one live booking at a time"; capacity, couples and buffers change `spa_check_slot`, `spa_refresh_clash`, `spa_attention` and tests S6/S9 together. Imports are never refused — keep that.
- **Redefined functions:** `private.action_items_for` and `public.log_export` are copied whole by later migrations; new spa Action Centre kinds or export kinds must copy the latest version (currently `20261218210100_recipe_costing_attention.sql`) and run `catalogue_test.sql`.
- **Migrations applied live 16/12/2026:** never edit them; every change is a new migration, with `spa_test.sql`, `spa_consult_test.sql`, `catalogue_test.sql`, `table_grants_test.sql` on the local harness first.
- **Rota coupling:** the shift check only applies when a therapist has a published shift that day; spas that do not use the rota get no hours check at all.
