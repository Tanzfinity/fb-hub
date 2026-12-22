# Spa booking system (Phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn Spa v0 (one guest, one treatment) into a full staff-side booking system: opening hours, capacity, equipment, prices with VAT, packages, multi-guest bookings, couples and thermal sessions, vouchers, waitlist, room-charge list, guest-data retention and reports.

**Architecture:** Extend the existing `spa_*` tables and definer functions (Approach A). One new booking header (`spa_bookings`) owns appointments; every write goes through `spa_*` SECURITY DEFINER functions under the existing per-spa advisory lock; one rewritten slot rule (`private.spa_slot_problem`) serves booking, moving, availability and the clash refresh. App code stays in `src/modules/spa` with pages under `src/app/app/[orgSlug]/spa`.

**Tech Stack:** Supabase Postgres 17 (RLS, plpgsql), Next.js 16 App Router, React 19, next-intl (en-GB), Zod, Vitest, local SQL harness.

**Spec:** `docs/superpowers/specs/2026-12-21-spa-booking-design.md` (owner approved 21/12/2026; §7 holds the settled calls and owner answers). Background: `docs/research/2026-12-21-spa-module-current-state.md`.

## Global Constraints

- British English; money as integer pence; VAT as basis points (`vat_rate_bp`, default 2000, 0–10000); dates DD/MM/YYYY, Europe/London, `timestamptz` in UTC.
- Every new table: RLS on, set-based `private.rls_*` policies, select-only grant to `authenticated`, nothing to `anon`, `organisation_id`, writes only through `spa_*` definer functions with `set search_path = ''`.
- Permissions: `spa.view`, `spa.book`, `spa.manage`, `spa.consult` only (no new keys). Department scoping via the existing spa helpers (`private.spa_can`, `private.spa_can_at`).
- Guest contact details never appear in search, Action Centre text, AI tools or report rows. Notes hint: "no health details here".
- Never edit applied migrations; new files from `20261222100000_…`, one concern each. `action_items_for` and `log_export` are re-copied from the latest version (currently `20261218210100_recipe_costing_attention.sql`; check for a newer one first).
- Owner rule: SQL suites run on the local harness; live migrations only with owner approval at the time; demo data added in the demo step but rebuilt only on request.
- Existing suites stay green: `spa_test.sql` (20/20), `spa_consult_test.sql` (10/10), `catalogue_test.sql`, `table_grants_test.sql`.
- Treatment limits from the spec: `price_pence` 0–1,000,000; `category` ≤ 40; `description` ≤ 500; `turnover_minutes` 0–60 (null = spa default); `guests` 1–2; room `capacity` 1–20; equipment `quantity` 1–50, `units` 1–5; package inclusions ≤ 500; booking notes ≤ 500; `party_size` 1–20; `guest_retention_months` 1–84 (default 24).

## Review Focus

1. A booking that crosses midnight or a clock change (last Sunday of March/October): availability and opening-hours checks must use London local time, not UTC. → test S8 in Task 2.
2. Two staff booking the last place in a capacity-2 room at the same moment: the advisory lock must make the second fail, not overbook. → test S6 (sequential under lock, second refused) in Task 2.
3. Cancelling one guest of a two-guest booking: header status, total and voucher reversal must follow only that guest's line. → test B7 in Task 3, V5 in Task 4.
4. A treatment archived or re-priced after booking: existing bookings keep their snapshot price and VAT. → test B6 in Task 3.
5. A spa with no opening hours, no equipment and no shifts (the live and demo spa today) keeps booking exactly as before. → test S1 in Task 2.

---

### Task 1: Set-up tables and save functions

**Files:**
- Create: `supabase/migrations/20261222100000_spa_setup_extend.sql`, `supabase/migrations/20261222100100_spa_setup_extend_functions.sql`
- Create: `supabase/tests/spa_booking_test.sql` (cases P1–P6 now; later tasks append)
- Modify: `src/lib/supabase/database.types.ts`

**Interfaces:**
- Produces tables: `spa_opening_hours(id, organisation_id, location_id, weekday 1–7, opens time, closes time, check closes > opens)`; `spa_closures(id, organisation_id, location_id, on_date date, reason ≤ 80, unique(location_id, on_date))`; `spa_equipment(id, organisation_id, location_id, name ≤ 60, quantity, archived_at)`; `spa_treatment_equipment(organisation_id, treatment_id, equipment_id, units, pk(treatment_id, equipment_id))`.
- Produces columns: `spa_rooms.capacity int not null default 1`; `spa_settings.default_turnover_minutes int not null default 0 (0–60)`, `guest_retention_months int not null default 24`; `spa_treatments.price_pence int not null default 0`, `vat_rate_bp int not null default 2000`, `category text`, `description text`, `turnover_minutes int null`, `room_kinds text[] not null default '{}'`, `online boolean not null default false`, `guests int not null default 1`, `needs_therapist boolean not null default true`.
- Produces functions (all `spa.manage` via `private.spa_require_manage`): `spa_save_opening_hours(p_org uuid, p_location uuid, p_rows jsonb) returns void` (replaces the location's rows; `[{weekday, opens:'HH:MM', closes:'HH:MM'}]`, several per weekday allowed, overlaps refused 22023); `spa_save_closure(p_org, p_location, p_on date, p_reason text) returns uuid`; `spa_delete_closure(p_org, p_id) returns void`; `spa_save_equipment(p_org, p_id uuid null, p_location, p_name, p_quantity, p_archived boolean) returns uuid`; `spa_save_treatment_extras(p_org, p_treatment uuid, p_extras jsonb) returns void` (price_pence, vat_rate_bp, category, description, turnover_minutes, room_kinds, online, guests, needs_therapist, equipment `[{equipment_id, units}]`); `spa_save_room_capacity(p_org, p_room uuid, p_capacity int) returns void`; `spa_save_booking_settings(p_org, p_location, p_turnover int, p_retention int) returns void`.
- `needs_therapist = false` requires `guests = 1` (check); a `guests = 2` treatment needs a room of capacity ≥ 2 at booking time (Task 2).

- [ ] **Step 1: Write suite header and cases P1–P6 in `spa_booking_test.sql`** (same fixture style as `spa_test.sql`: owner/manager/therapist/kitchen member/other business, two locations, grants inserted before switching `spa` on). Cases:
  - P1 cross-tenant: other business sees 0 rows in each of the four new tables and gets 42501 from every save function.
  - P2 role limits: therapist (`spa.book` only) gets 42501 from `spa_save_opening_hours`, `spa_save_equipment`, `spa_save_treatment_extras`.
  - P3 anon: `has_table_privilege('anon', t, 'select')` false for the four tables; authenticated has no insert/update/delete.
  - P4 opening hours: rows Mon 09:00–13:00 and 14:00–20:00 save; overlapping Mon 12:00–15:00 → 22023; closes ≤ opens → 22023.
  - P5 treatment extras: price 7500, vat 2000, guests 2, equipment units 2 save and read back; `guests = 2, needs_therapist = false` → 22023; price −1 → 22023.
  - P6 capacity 0 and 21 refused; 2 saves.
  Success message: `SPA BOOKING TESTS PASSED (6/6)`.
- [ ] **Step 2: Run it and see it fail** — `scripts/db-local/up.sh --migrate && scripts/db-local/test.sh spa_booking_test` → fails (relation `spa_opening_hours` does not exist).
- [ ] **Step 3: Write the two migrations** (tables + RLS select policies via `private.rls_rewrite()`/spa helpers as in `20261216100100_spa_setup_tables.sql`; functions as in `20261216100200_spa_setup_functions.sql`).
- [ ] **Step 4: Run** `scripts/db-local/test.sh spa_booking_test spa_test spa_consult_test catalogue_test table_grants_test` → all pass (6/6, 20/20, 10/10, …).
- [ ] **Step 5: Regenerate types** (`database.types.ts` from the local harness, same method as earlier tasks), `pnpm typecheck` → passes. Commit `Spa booking: set-up tables (hours, closures, equipment, prices, capacity)`.

### Task 2: Slot rule, availability and clash refresh

**Files:**
- Create: `supabase/migrations/20261222100200_spa_slot_rule.sql`
- Modify: `supabase/tests/spa_booking_test.sql` (S1–S10)

**Interfaces:**
- Consumes: Task 1 tables/columns.
- Produces: `private.spa_slot_problem(p_org uuid, p_location uuid, p_except uuid[], p_treatment uuid, p_therapist uuid, p_room uuid, p_starts timestamptz, p_ends timestamptz, p_turnover int, p_extra_places int) returns text` — null when free, else a reason code: `therapist_busy`, `room_full`, `equipment_short`, `closed`, `on_leave`, `outside_shift`, `room_kind`. Occupied interval is `[starts, ends + turnover)`; live statuses `booked`, `checked_in`; room places = count of live overlapping appointments (each appointment = one guest) + `p_extra_places`; equipment = sum of `units` over live overlapping appointments of treatments using it; hours check only when the location has any `spa_opening_hours` row, using London local time of both ends; closure dates refuse.
- Produces: `private.spa_check_slot(...)` kept with its old signature as a thin wrapper that raises on a non-null reason (messages/errcodes as today: clash 23P01, others 22023), so `spa_move` keeps working; `spa_check_booking_parts` allows a null therapist only when the treatment has `needs_therapist = false` (and refuses a therapist for such treatments); appointment check constraint replaced so `therapist_id` may be null for manual rows.
- Produces: `spa_availability(p_org uuid, p_location uuid, p_on date, p_treatment uuid) returns table(starts_at timestamptz, therapist_ids uuid[], room_ids uuid[])` — `spa.book`, 5-minute grid within opening hours (or 07:00–22:00 London when none set), only start times where at least one therapist (who does the treatment; for staff use, shift rule as booking) and one room fit.
- `private.spa_refresh_clash` uses `spa_slot_problem` (imports still never refused).

- [ ] **Step 1: Add cases S1–S10**:
  - S1 no hours/equipment/shifts: `spa_book` behaves as v0 (booking at 06:00 succeeds; same-therapist overlap → 23P01).
  - S2 turnover 15: back-to-back booking in the same room starting at previous end → refused `room_full`; at end + 15 → succeeds.
  - S3 capacity 2 room: two different therapists same time → OK; third → `room_full`.
  - S4 equipment quantity 1, two treatments needing it in different rooms same time → second `equipment_short`.
  - S5 hours Mon 09:00–13:00 + 14:00–20:00: booking 12:30–13:30 → `closed`; 14:00 → OK; closure date → `closed`.
  - S6 sequential bookings for the last place under the lock: second refused.
  - S7 thermal treatment (`needs_therapist = false`) in capacity-4 thermal room: 4 bookings OK, 5th `room_full`; passing a therapist → 22023.
  - S8 hours on the October clock-change Sunday: 09:00 London booking accepted and stored as 09:00 UTC+0; on the March Sunday as 08:00Z.
  - S9 `spa_availability` for a 60-minute treatment on a day with one booking 10:00–11:00 and turnover 0 for the only therapist: 10:00 and 10:30 absent, 11:00 present; result rows ≤ 288.
  - S10 `room_kinds = {thermal}` treatment booked into a `treatment` room → `room_kind`.
  Update success count to 16/16.
- [ ] **Step 2: Run** → S-cases fail.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** `scripts/db-local/test.sh spa_booking_test spa_test spa_consult_test catalogue_test` → 16/16, 20/20, 10/10, pass.
- [ ] **Step 5: Commit** `Spa booking: one slot rule with capacity, equipment, turnover and hours; availability`.

### Task 3: Bookings, packages and payment recording

**Files:**
- Create: `supabase/migrations/20261222100300_spa_bookings.sql`, `supabase/migrations/20261222100400_spa_book_booking.sql`
- Modify: `supabase/tests/spa_booking_test.sql` (B1–B8)

**Interfaces:**
- Produces tables: `spa_packages(id, organisation_id, location_id, name ≤ 80, description ≤ 500, inclusions ≤ 500, price_pence, vat_rate_bp, online, archived_at)`, `spa_package_items(package_id, treatment_id, sort)`; `spa_bookings` exactly as spec §4.2 plus `department_id` (from settings) and `vat_pence` (sum of line VAT); `ref` = `'SPA-' || 5 chars from 23456789ABCDEFGHJKMNPQRSTUVWXYZ`, unique per org.
- Produces columns on `spa_appointments`: `booking_id uuid`, `guest_label text ≤ 40`, `price_pence int`, `vat_rate_bp int`, `turnover_minutes int`. Backfill: one booking per existing appointment (source `desk` for manual, `import` for integration; status from appointment), then `booking_id` set not null for new manual rows via check `(source = 'integration' or booking_id is not null)`.
- Produces: `spa_save_package(p_org, p_id uuid null, p_location, p_payload jsonb) returns uuid` (`spa.manage`); `spa_book_booking(p_org uuid, p_location uuid, p_payload jsonb) returns jsonb {booking_id, ref}` (`spa.book`). Payload: `{guest_name, guest_email?, guest_phone?, guest_stay_ref?, notes?, payment, package_id?, voucher_code?, lines:[{guest_label, treatment_id, therapist_id?, room_id, starts_at}]}`. A `guests = 2` treatment line expands to two appointments: payload gives `therapist_ids [a, b]` for it; both in the same room (capacity ≥ 2) at the same time; price per person. Package: lines must match its items in order for each guest; booking total = package price × guests; per-line price = package price split pro rata by treatment price (rounding remainder on the last line). All lines checked with `spa_slot_problem` (passing the booking's own earlier lines as extra places) inside one lock; any failure raises with the line number: `Line 2: that room is full then.`
- RLS: `spa_bookings`, `spa_packages`, `spa_package_items` readable with `spa.view` in the spa's department (as `spa_appointments` today); guest contact columns are only returned to `spa.book` holders through `data.ts` selects (never in search, reports or AI).
- Produces: `public.spa_book` becomes a wrapper calling `spa_book_booking` with one line (same signature, still returns the appointment id).
- Produces: `spa_set_booking_status(p_org, p_booking uuid, p_status text)` (cancelled/completed/no_show for all its live lines) and header status derivation trigger: all cancelled → cancelled; any no_show and rest cancelled → no_show; all completed/cancelled with ≥1 completed → completed; else confirmed. `payment` values: unpaid / desk / room_charge / voucher / mixed; room_charge needs stay ref (22023).

- [ ] **Step 1: Add cases B1–B8**:
  - B1 two guests, two treatments each, one booking: 4 appointments, one header, total = sum of prices, ref matches `^SPA-[2-9A-HJKMNP-Z]{5}$`.
  - B2 couples treatment (price 9000) with therapists a, b in capacity-2 room: 2 appointments, total 18000; capacity-1 room → 22023.
  - B3 package of two treatments for one guest: lines back to back accepted, total = package price, line prices sum to it.
  - B4 any line clashing → whole booking refused, 0 rows written.
  - B5 room_charge without stay ref → 22023.
  - B6 treatment re-priced after booking: appointment `price_pence` and `vat_rate_bp` unchanged.
  - B7 cancel one guest's line: header stays confirmed, `total_pence` recomputed from live lines.
  - B8 existing v0 rows were backfilled: every appointment with source manual has a booking; `spa_book` still returns an id; therapist (`spa.book`) from another department → 42501.
  Count 24/24.
- [ ] **Step 2: Run** → fail.
- [ ] **Step 3: Write the migrations.**
- [ ] **Step 4: Run** `scripts/db-local/test.sh spa_booking_test spa_test spa_consult_test catalogue_test table_grants_test` → all pass.
- [ ] **Step 5: Commit** `Spa booking: booking header, multi-guest and couples bookings, packages`.

### Task 4: Vouchers

**Files:**
- Create: `supabase/migrations/20261222100500_spa_vouchers.sql`
- Modify: `supabase/tests/spa_booking_test.sql` (V1–V6)

**Interfaces:**
- Produces tables: `spa_vouchers(id, organisation_id, location_id null = all, code unique per org (8 chars, same alphabet), kind value|treatment, value_pence, treatment_id, purpose single|multi, issued_at, expires_on not null, buyer_name ≤ 80, balance_pence, status active|void|used, voided_reason)`; `spa_voucher_redemptions(id, organisation_id, voucher_id, booking_id, amount_pence (negative = reversal), reason redeem|cancel_reversal|manager_restore|expiry_override, actor, created_at)` append-only (trigger refuses update/delete).
- Produces: `spa_issue_voucher(p_org, p_payload jsonb) returns jsonb {id, code}` (`spa.manage`); `spa_void_voucher(p_org, p_id, p_reason) ` (`spa.manage`); `spa_voucher_lookup(p_org, p_code) returns jsonb {kind, balance_pence, expires_on, status, treatment_id}` (`spa.book`); redemption inside `spa_book_booking` via `voucher_code` + optional `voucher_override boolean` (override only with `spa.manage`, logged as `expiry_override`); `spa_restore_voucher(p_org, p_booking)` (`spa.manage`, after no-show). Cancelling a voucher-paid booking (all lines cancelled) writes a `cancel_reversal` row restoring the amount; partial cancel reverses that line's share.
- Visibility: `location_id is null` vouchers readable with `spa.book` anywhere in the org; property vouchers by location access.

- [ ] **Step 1: Cases V1–V6**: V1 issue (manager) ok, therapist 42501; V2 redeem £50 voucher on £75 booking → balance 0, payment `mixed`; V3 expired → 22023 for therapist, manager with override succeeds and a redemption row has reason `expiry_override`; V4 cancel whole booking → balance back to 5000 via a negative row; V5 cancel one of two lines → half restored; V6 no-show keeps redemption, `spa_restore_voucher` restores, update/delete on redemptions refused. Count 30/30.
- [ ] **Step 2: Run** → fail. **Step 3: Migration.** **Step 4: Run** the five suites → pass.
- [ ] **Step 5: Commit** `Spa booking: vouchers with strict expiry and manager override`.

### Task 5: Waitlist, room-charge list and Action Centre

**Files:**
- Create: `supabase/migrations/20261222100600_spa_waitlist_posting.sql`, `supabase/migrations/20261222100700_spa_attention_waitlist.sql` (re-copies `action_items_for` from the latest version, adds kind `spa_waitlist_match`)
- Modify: `supabase/tests/spa_booking_test.sql` (W1–W4); `src/modules/action-centre` kind labels/links (find with `grep -rn "spa_unassigned" src`)

**Interfaces:**
- Produces: `spa_waitlist` (spec §4.2 fields) with `spa_save_waitlist(p_org, p_id null, p_location, p_payload jsonb) returns uuid` and `spa_set_waitlist_status(p_org, p_id, p_status)` (`spa.book`); `spa_mark_posted(p_org, p_booking uuid)` (`spa.book`; only completed room_charge bookings; sets `posted_to_room_at`); `spa_to_post(p_org, p_location) returns table(booking_id, ref, guest_stay_ref, total_pence, completed_on)`.
- `spa_attention` adds `spa_waitlist_match` severity 2 when an open entry's date/time window and treatment match a slot freed by a cancellation that day; text: treatment name and time only.

- [ ] **Step 1: Cases W1–W4**: W1 waitlist save/read with department scope, other business 0 rows; W2 cancel a matching appointment → one `spa_waitlist_match` item whose text contains no guest name; W3 `spa_mark_posted` on unpaid booking → 22023, on completed room charge → sets timestamp and drops from `spa_to_post`; W4 module off → no spa items. Count 34/34.
- [ ] **Step 2: Run** → fail. **Step 3: Migrations + app kind label/link.** **Step 4: Run** suites + `action_centre_test`, `action_centre_speed_test` → pass; `pnpm vitest run src/modules/action-centre` → pass.
- [ ] **Step 5: Commit** `Spa booking: waitlist, room-charge list, waitlist Action Centre item`.

### Task 6: Guest data retention, export and erase

**Files:**
- Create: `supabase/migrations/20261222100800_spa_guest_retention.sql`
- Modify: `supabase/tests/spa_booking_test.sql` (G1–G4); `docs/COMPLIANCE_CHECKLIST.md` §24

**Interfaces:**
- Produces: `private.spa_guest_purge(p_today date)` called from `private.spa_consult_purge` (same cron job, no new schedule): blanks `guest_name` (to `'—'`), email, phone, stay ref, notes on bookings and their appointments when the last appointment ended more than `guest_retention_months` ago; deletes waitlist rows 30 days after their date. `spa_booking_export(p_org, p_booking) returns jsonb` and `spa_booking_erase(p_org, p_booking)` (`spa.manage`, written to `private.spa_access_log` with actions `exported`/`erased` — extend its check to allow a null appointment and a booking id column).

- [ ] **Step 1: Cases G1–G4**: G1 purge with retention 1 month on a 3-month-old booking blanks fields, keeps prices; a 2-week-old booking untouched; G2 export returns the guest fields and logs; therapist 42501; G3 erase blanks and logs; G4 waitlist row 31 days old deleted. Count 38/38.
- [ ] **Step 2–4:** run → fail; migration; run suites (+ `spa_consult_test`) → pass.
- [ ] **Step 5: Commit** `Spa booking: guest contact retention, export and erase`.

### Task 7: Reports and dashboard figures

**Files:**
- Create: `supabase/migrations/20261222100900_spa_booking_report.sql`
- Modify: `supabase/tests/spa_booking_test.sql` (R1–R3); `src/modules/reporting/reports/spa-rows.ts` and `spa-rows.test.ts`

**Interfaces:**
- Produces: `spa_booking_summary(p_org uuid, p_location uuid null, p_from date, p_to date) returns jsonb {revenue_gross_pence, revenue_net_pence, booked_minutes, room_utilisation_pct, therapist_utilisation_pct, therapist_basis 'shifts'|'opening_hours', revenue_per_treatment_hour_pence, no_show_rate_pct, cancellation_rate_pct, waitlist_not_booked, to_post_count}` (`spa.view`). Net = gross × 10000 / (10000 + vat_rate_bp) per line, rounded per line. Thermal rooms: place-minutes ÷ (capacity × open minutes).
- `spa-rows.ts` adds these figures to the spa report rows (no guest fields).

- [ ] **Step 1: Cases R1–R3**: R1 one £90 booking at 20% → gross 9000, net 7500; R2 therapist with a 480-minute shift and 120 booked → 25%, basis `shifts`; no shifts → basis `opening_hours`; R3 other business → 42501. Count 41/41. Vitest: `spa-rows.test.ts` new case "adds revenue and utilisation rows without guest fields".
- [ ] **Step 2–4:** run both → fail; implement; `scripts/db-local/test.sh spa_booking_test reports_test` and `pnpm vitest run src/modules/reporting` → pass.
- [ ] **Step 5: Commit** `Spa booking: revenue, VAT, utilisation and no-show figures`.

### Task 8: Set-up screens

**Files:**
- Modify: `src/app/app/[orgSlug]/spa/setup/page.tsx`, `src/app/app/[orgSlug]/spa/treatments/page.tsx`, `src/modules/spa/components/forms.tsx`, `src/modules/spa/actions.ts`, `src/modules/spa/schemas.ts` (+ `schemas.test.ts`), `src/modules/spa/data.ts`, `src/messages/en-GB.json` (`spa.setup.*`, `spa.treatments.*`, `spa.packages.*`)
- Create: `src/app/app/[orgSlug]/spa/packages/page.tsx`

**Interfaces:**
- Consumes: Task 1/3 functions.
- Produces actions (all `runAction`, module `spa`, permission `spa.manage`): `saveOpeningHours`, `saveClosure`, `deleteClosure`, `saveEquipment`, `saveTreatmentExtras`, `saveRoomCapacity`, `saveBookingSettings`, `savePackage`. Zod: price entered as pounds string `^\d{1,5}(\.\d{1,2})?$` → pence; VAT entered as percent 0–100 → basis points.

- [ ] **Step 1: Failing Vitest** in `schemas.test.ts`: `"£75.50" → 7550`, `"20" % → 2000`, hours row `09:00–08:00` rejected, couples + no-therapist rejected.
- [ ] **Step 2: Run** `pnpm vitest run src/modules/spa` → fail. **Step 3: Implement schemas, actions, forms, pages** (existing Card/Field/Select components, DESIGN_SYSTEM tokens). **Step 4:** vitest → pass; `pnpm typecheck` → pass.
- [ ] **Step 5: Commit** `Spa booking: set-up screens for hours, equipment, prices and packages`.

### Task 9: Booking screens

**Files:**
- Create: `src/modules/spa/components/booking-panel.tsx`, `src/app/app/[orgSlug]/spa/bookings/page.tsx`, `src/app/app/[orgSlug]/spa/bookings/[ref]/page.tsx`, `src/app/app/[orgSlug]/spa/waitlist/page.tsx`, `src/app/app/[orgSlug]/spa/vouchers/page.tsx`, `src/modules/spa/booking.ts` (+ `booking.test.ts`)
- Modify: `src/modules/spa/components/diary-grid.tsx` (Book opens the panel; turnover shown as hatched block), `src/app/app/[orgSlug]/spa/page.tsx` (dashboard figures from Task 7 and to-post list), `src/modules/spa/actions.ts`, `src/modules/spa/data.ts`, messages, `src/app/app/[orgSlug]/spa/appointments/[id]/page.tsx` (consultation export/erase buttons, link to booking)

**Interfaces:**
- Consumes: `spa_book_booking`, `spa_availability`, `spa_set_booking_status`, voucher, waitlist, posting, export/erase functions.
- Produces: `buildBookingPayload(form: BookingForm): BookingPayload` in `booking.ts` (pure); actions `bookBooking`, `setBookingStatus`, `issueVoucher`, `voidVoucher`, `restoreVoucher`, `saveWaitlist`, `setWaitlistStatus`, `markPosted`, `exportBooking`, `eraseBooking`, `exportConsultation`, `eraseConsultation`. Load failures show the error state, never "no bookings".

- [ ] **Step 1: Failing Vitest** `booking.test.ts`: couples line gives `therapist_ids` of length 2; package lines keep item order; empty guest name rejected; email optional but validated when given.
- [ ] **Step 2: Run** → fail. **Step 3: Implement.** **Step 4:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` → pass; `rm -rf .next && pnpm build` → pass.
- [ ] **Step 5: Browser check** on the local server with the local harness or development data: book a two-guest booking, a couples treatment and a thermal session, cancel one line, redeem a voucher; every new screen at 360 px and 1440 px, light and dark, 0 axe violations, no sideways scroll.
- [ ] **Step 6: Commit** `Spa booking: booking panel, booking page, bookings, waitlist and vouchers tabs`.

### Task 10: Demo, docs, review, hand-over

**Files:**
- Modify: demo spa step (`grep -rn "demo_spa\|spa" supabase/migrations/20261216100900_demo_spa.sql` for the pattern → new migration `20261222101000_demo_spa_booking.sql` adding hours, equipment, prices, a package, a couples room, a thermal session, two bookings, a voucher, a waitlist entry); `CLAUDE.md` (suite list: `spa_booking_test.sql (41/41)`), `CHANGELOG.md`, `docs/DATABASE_SCHEMA.md` (migration log), `docs/ARCHITECTURE.md` (decision row), `docs/COMPLIANCE_CHECKLIST.md`, help guide for spa bookings, `docs/ROADMAP.md`.

- [ ] **Step 1:** `scripts/db-local/up.sh --migrate && scripts/db-local/test.sh` (all suites) → every suite passes.
- [ ] **Step 2:** full checks + build → pass.
- [ ] **Step 3:** whole-branch review (`code-review`), fix Critical/Important test-first.
- [ ] **Step 4:** push `claude/mint-redesign` (leak check 0); ask the owner to approve applying migrations `20261222100000`–`20261222101000` live; after approval apply one at a time, run `spa_booking_test`, `spa_test`, `catalogue_test`, `table_grants_test` live, read security advisors, push the feature branch.

## Phase 2 (outline only; its own plan after Phase 1 is approved)
- Settle first with the owner: whether an online request holds the slot, and who picks therapist and room.
- Online settings on `spa_settings` (spec §4.1), `/book/[slug]` page, anon functions `spa_public_menu`, `spa_public_availability` (therapists with a published shift only), `spa_public_request` (proof-of-work, per-spa and per-email daily limits, party ≤ 4, no notes), `spa_public_view`, `spa_public_cancel` (hashed token), `spa_online_request` Action Centre item, on-screen confirmation only, privacy notice link, `spa_online_test.sql`.
