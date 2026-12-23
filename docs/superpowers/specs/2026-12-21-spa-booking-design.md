# Spa booking system: design (Phases 1 and 2)

Date: 21/12/2026. Status: approved by the owner 21/12/2026 (builder check done; owner answers in §7).
Inputs: `docs/research/2026-12-21-spa-booking-systems.md` (UK market research), `docs/research/2026-12-21-spa-module-current-state.md` (what Spa v0 has), owner answers 21/12/2026.

## 1. Intent

Make Taventra's Spa & Wellness module a complete spa booking system for UK hotel spas and day spas, matching what the leading UK spa systems do (research §1–3), built in Taventra's own design. Spa stays an optional module: Core never depends on it, access is through `module_enabled()` / `requireModule()` only.

Owner decisions (21/12/2026):
1. **Free features first.** Phase 1 = everything spa staff use; Phase 2 = a public online booking page; Phase 3 (later, needs budget) = card payments, deposits, no-show charges, online voucher sales, memberships, SMS.
2. **Guests can book online in Phase 2**, with no card payment. Health consultations stay staff-only until a separate decision.

## 2. Goals, non-goals, anti-goals

**Goals (Phase 1, staff):**
- Diary that checks therapist, room (with capacity) and equipment together, with set-up/turnover time, opening hours and no double booking.
- Treatments with price, category, description, turnover time, room kind and equipment needs, and an "online" flag.
- Bookings that hold several guests and several appointments (couples, groups, spa days), with one booking reference and a lead guest's contact details.
- Spa days and packages (treatments plus inclusions such as spa access and lunch) at a package price.
- Waitlist that is offered when a slot frees up (Action Centre item; staff contact the guest).
- How the guest pays, recorded (not taken): at the desk, charge to room, voucher, or unpaid. Charge-to-room shows on a "to post to the room" list until posting to the PMS is approved.
- Gift vouchers sold in person and redeemed on bookings: code, value or treatment, expiry shown, balance, single- or multi-purpose flag for VAT.
- Reports: utilisation, revenue per treatment hour, therapist productivity, no-show rate, waitlist demand.
- Guest data rules: retention and erase for booking contact details, and the missing export/erase buttons for consultations.

**Goals (Phase 2, guests):**
- Public booking page per spa (no sign-in): online treatments and packages, real availability, booking request with name, email and phone, booking reference on screen, a link to view or cancel.
- Spa controls: online booking on/off, how far ahead, minimum notice, which treatments, auto-confirm or "request" (staff confirm), cancellation-policy text.

**Non-goals (Phase 3 or later, need owner approval and budget):** card payments, deposits, no-show charges, online voucher sales, memberships with recurring billing, SMS and email reminders, dynamic pricing, marketplace/channel feeds (Spabreaks, Buyagift, Treatwell), real posting of charges to a PMS, POS/retail, therapist commission pay.

**Anti-goals (a failure even if it works):**
- Health answers leaving the protected consultation store, appearing on the public page, in search, in the Action Centre, in AI tools or in reports.
- A public page that lets anyone list other guests' bookings or names, or that can flood the database.
- Claiming the product makes treatments safe or legally compliant.
- Copying any vendor's names, screens or wording.

## 3. Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Extend the existing Spa tables and definer functions (`spa_*`), add a booking header table and new set-up tables. | Reuses the tested clash check, department scope, Action Centre and report. The clash function must be rewritten for capacity, equipment and turnover, touching several tests at once. |
| B | A separate generic "booking engine" module shared with Events and restaurants. | More reusable, but much larger and delays spa by weeks; no other module needs it now. |
| C | Rely on a third-party spa system and only import. | Least code, but needs a paid partner contract and does not give Taventra its own booking system, which is what the owner asked for. |

Owner picked "free features first"; A is my recommendation within that.

## 4. Design

### 4.1 Set-up (`spa.manage`)
- `spa_settings` gains: opening hours (`spa_opening_hours`: location, weekday 1–7, opens, closes; closed if no row), default turnover minutes, online settings (Phase 2: `online_enabled`, `online_slug` unique, `online_days_ahead` 1–180, `online_min_notice_hours` 0–72, `online_auto_confirm`, `online_policy_text` ≤ 2,000), `guest_retention_months` 1–84 (default 24).
- `spa_rooms` gains `capacity` 1–20 (default 1; couples room 2; thermal area many).
- New `spa_equipment` (location, name, quantity 1–50, archived) and `spa_treatment_equipment` (treatment, equipment, units 1–5).
- `spa_treatments` gains `price_pence` 0–1,000,000, `category` (free text ≤ 40, for grouping), `description` ≤ 500, `turnover_minutes` 0–60 (null = spa default), `room_kinds text[]` (empty = any), `online` boolean, `guests` 1–2 (2 = couples treatment, two guests, same room, same time).
- New `spa_packages` (location, name, description, price_pence, online, archived) with `spa_package_items` (package, treatment, sort) and free-text inclusions (e.g. "Spa access 10:00–17:00, two-course lunch") ≤ 500. Inclusions are text only in Phase 1 (no restaurant booking).

### 4.2 Bookings
- New `spa_bookings` (header): organisation, location, department, `ref` (short human code, unique per org, e.g. `SPA-7K3P9`), `status` (requested / confirmed / cancelled / completed / no_show — derived from its appointments where possible), `source` (desk / phone / online / import), lead `guest_name`, `guest_email`, `guest_phone` (Phase 1: optional; online: name + email required, phone optional), `guest_stay_ref`, `party_size` 1–20, `package_id`, `notes` ≤ 500 (staff only; hint "no health details here"), `payment` (unpaid / desk / room_charge / voucher / mixed), `total_pence`, `voucher_id`, `posted_to_room_at`, `cancel_token_hash` (online), created/updated.
- `spa_appointments` gains `booking_id` (required for new rows; v0 rows backfilled with one booking each), `guest_label` (e.g. "Guest 2" or a first name), `price_pence` (snapshot at booking), `turnover_minutes` (snapshot).
- One definer function books a whole booking: `spa_book_booking(org, location, payload jsonb)` validates every line, checks every slot in one transaction under the existing per-spa advisory lock, and creates header + appointments + events. `spa_book` stays as a thin wrapper for one-line bookings.
- **Slot rule (replaces `spa_check_slot`):** an appointment occupies `[start, end + turnover)`. Refuse when: the therapist has an overlapping live appointment; the room's live overlapping appointments would exceed capacity (a couples treatment counts once per guest); any required equipment's overlapping units would exceed its quantity; the time falls outside opening hours; the therapist has approved leave; the therapist is outside a published shift when they have shifts that day (as today). Imports still never refuse, they mark `clash`.
- **Availability:** `spa_availability(org, location, date, treatment)` returns free start times on a 5-minute grid for one day and one treatment (bounded work for the Nano database), with the therapists and rooms that fit. Packages chain their items back to back for one guest.
- Waitlist: `spa_waitlist` (location, date, treatment or package, earliest/latest time, guest name, email/phone, notes, status open/offered/booked/closed). When an appointment is cancelled, `spa_attention` adds `spa_waitlist_match` (severity 2) for matching open entries that day; text shows treatment and time only.
- Vouchers: `spa_vouchers` (organisation, location or all, `code` unique per org, `kind` value/treatment, `value_pence` or `treatment_id`, `purpose` single/multi (VAT note in help), `issued_at`, `expires_on` required, `buyer_name` optional, `balance_pence`, status) and `spa_voucher_redemptions` (append-only). Redeeming happens in `spa_book_booking` or on the booking page. Sold in person only.
- Charge to room: `payment = room_charge` needs a stay ref. A "To post to rooms" list on the Spa dashboard shows completed, unposted room charges; staff tick "posted" (`spa_mark_posted`). Real PMS posting is Phase 3.

### 4.3 Guest data
- Contact details are personal data (not special category). Who can see them: `spa.book` within the spa's department, as for guest names today. Never in search, Action Centre text, AI tools or report rows.
- Daily purge (extend `spa-consult-purge` job, no new schedule): bookings whose last appointment is older than `guest_retention_months` get name, email, phone, stay ref and notes blanked; waitlist entries 30 days after their date. `spa_booking_export` and `spa_booking_erase` (`spa.manage`) per booking, logged.
- Add the missing **consultation export and erase buttons** to the appointment page (functions exist).
- COMPLIANCE_CHECKLIST §24: correct "deletes" to "clears the encrypted fields", add guest contact retention, the public page's privacy notice and the online booking items.

### 4.4 Reports and dashboard
- Spa report gains: revenue booked (from price snapshots), utilisation (room minutes booked ÷ open room minutes; therapist minutes booked ÷ shift minutes), revenue per treatment hour, no-show and cancellation rate, waitlist entries not booked. Figures only, no guest fields.
- Spa dashboard: today's bookings, revenue booked today, utilisation, to post to rooms, waitlist matches.

### 4.5 Staff screens
- Diary: Book opens a booking panel (guests, treatments/package, time, therapist, room, payment, voucher). Couples treatments pick a capacity-2 room. Turnover shows as a hatched block after each appointment.
- Booking page `/spa/bookings/[ref]`: all appointments, guests, payment, voucher, notes, cancel/complete/no-show, export/erase.
- Set-up gains: opening hours, equipment, packages, vouchers, online booking settings.
- New tabs: Bookings (list, filter by day/status/source), Waitlist, Vouchers.

### 4.6 Phase 2: public online booking
- Route `/book/[slug]` outside the app (no sign-in), noindex, the spa's name and the business's privacy notice link; British English via next-intl.
- Anon-granted definer functions only, each with its own narrow return shape:
  - `spa_public_menu(slug)` — online treatments/packages with name, description, minutes, price.
  - `spa_public_availability(slug, date, item)` — start times only (no therapist names, no other bookings).
  - `spa_public_request(slug, payload, challenge)` — creates a booking with `source=online`, status `requested` (or `confirmed` if auto-confirm), returns the ref and a one-time manage token (stored hashed).
  - `spa_public_view(ref, token)` / `spa_public_cancel(ref, token)` — the guest's own booking only; cancel allowed up to the notice the spa sets.
- Abuse limits: the existing proof-of-work challenge (`request_access` pattern, stronger bits), limits per spa per day and per email per day, max party size online 4, no free-text notes online. Refused when the module is off or online booking is off.
- Staff see online requests in the Action Centre (`spa_online_request`, severity 2) until confirmed or declined.
- Confirmation is on screen only (booking ref + manage link to bookmark). Emails need an email provider: Phase 3.
- Hosting note: the Vercel Hobby plan is for owner testing only; a real public page needs a commercial plan before launch (LAUNCH_REMINDERS).

### 4.7 Security
- Every new table: RLS on, explicit policies using the set-based helpers, select-only grants to `authenticated`, nothing to `anon`; writes only through `spa_*` definer functions with `search_path = ''`.
- New SQL suite `spa_booking_test.sql` (cross-tenant, department scope, capacity/equipment/turnover/opening hours, vouchers, waitlist, purge) and `spa_online_test.sql` (anon sees only the public shape, slug off → nothing, limits, token checks, no other guests' data). `catalogue_test`, `table_grants_test`, existing spa suites stay green.
- `action_items_for` and `log_export` are re-copied from the latest migration (`20261218210100_recipe_costing_attention.sql` or later).

## 5. Build order (each step shippable)
1. Set-up additions + slot rule rewrite (capacity, equipment, turnover, opening hours) + availability.
2. Booking header, multi-guest/multi-treatment bookings, packages, payment recording, booking page.
3. Vouchers, waitlist, to-post-to-rooms list.
4. Guest data retention/erase, consultation export/erase buttons, reports and dashboard.
5. Phase 2: online settings, public page, anon functions, limits, Action Centre item.
Each step: SQL suite first, local harness, app, docs, push preview; live migrations only with owner approval at the time; demo sample data added, rebuilt only on request.

## 6. Left to the builder
Exact UI layout within DESIGN_SYSTEM.md, message wording (en-GB), booking ref alphabet, index choices, report chart forms, how the availability grid is drawn.

## 7. Builder check (21/12/2026): settled calls
A reviewer read this design as the builder. My calls on its questions (owner may overrule):
- **Opening hours:** a spa with no hours entered has no hours check (existing spas, the demo and live keep working). Several rows per weekday are allowed (split days). One-off closures go in `spa_closures` (location, date, reason ≤ 80).
- **Therapists without a published shift that day:** staff booking stays as today (no hours check). Public availability (Phase 2) only offers therapists with a published shift that day, so the page never offers someone who is not working. Utilisation uses shift minutes, falling back to opening hours when the spa has no shifts that day; the report says which.
- **Treatments needing a consultation:** may be offered online; the consultation is done on arrival, and the public page says "a short health questionnaire is completed on arrival". No health questions online.
- **Approval gates:** the plan covers Phase 1 in detail and Phase 2 as an outline. Owner approval at the end of Phase 1 (before Phase 2), and for each live migration as usual; steps 1–4 run without a stop between them.
- **Online requests (Phase 2):** held over to the Phase 2 design: whether a request holds the slot, and who picks the therapist and room.

### Owner answers (21/12/2026)
- **Vouchers: strict, manager can override.** An expired voucher is refused unless someone with `spa.manage` overrides (logged). Cancelling a booking paid by voucher adds a reversing row to `spa_voucher_redemptions` (value back); a no-show keeps the redemption unless a manager restores it (logged). Issue and void need `spa.manage`; redeem needs `spa.book`. Vouchers scoped to "all" properties are visible to anyone with `spa.book` in the organisation; property vouchers follow location access.
- **Couples treatments: two therapists, price per person.** A `guests = 2` treatment creates two appointment rows (one per guest, each with its own therapist) in the same capacity-2+ room at the same time; `price_pence` is per person, so the booking total is twice the price.
- **VAT: prices include VAT, rate stored.** `spa_treatments` and `spa_packages` gain `vat_rate_bp` (basis points, default 2000 = 20%, 0–10000); appointments snapshot it with the price. Reports show gross and net.
- **Thermal and day-pass sessions: in Phase 1.** `spa_treatments` gains `needs_therapist` (default true). When false, appointments have no therapist (the check constraint and `spa_check_booking_parts` allow a null therapist only for such treatments), each guest counts one place against room capacity, and equipment rules still apply. Utilisation for these rooms is place-minutes booked ÷ capacity × open minutes.

## 8. Website integration (owner, 23/12/2026)
The owner asked that online spa booking integrates on each business's own website. Proposed design, for approval with `docs/superpowers/plans/2026-12-23-spa-online-booking.md`:
- The §4.6 guest screen is served twice: as a hosted page, and as a page that other sites may frame. Only website addresses the spa has listed may frame it; every other Taventra page still refuses framing.
- Three ways to add it: a script with a placeholder, a plain iframe, or a button linking to the hosted page (works wherever a link does).
- Light or dark, plus one accent colour with a contrast check. No cookies or tracking.
- Changes to §4.6: phone is required (nothing can be emailed yet); requests hold the slot; the system picks therapist and room; the private link carries the token after `#`.
- A real business's website may use it only once hosting allows commercial use.
