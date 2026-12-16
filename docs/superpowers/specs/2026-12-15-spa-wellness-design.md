# Spa & Wellness v0 (design)

_Date: 15/12/2026 · Status: **approved 15/12/2026; built 16/12/2026; applied to the live database 16/12/2026** · Mock-up: design canvas boards Spa 1–3 (claude.ai artifact 8hzKd9empeVmLyvWn9vv8T, version 84) · Evidence tags: [V] verified in this repository, [S] stated by a source, [A] assumption or Claude's call._

## 1. Intent

Spa & Wellness is a first-class domain of the product (owner, 08/12/2026), and today it is absent: the menu has a "Spa" group shown as "Soon" [V] (`SOON_GROUPS` in `src/components/app-shell/nav-model.ts`), and the integrations framework has a practice spa booking connector (`mock_spa_booking`) that brings in slots, length, treatment code and status only [V] (`src/core/integrations/fixtures/mock-data.ts`).

v0 gives a hotel or day spa one diary for treatments, therapists and rooms; records the guest's consent to treatment; and keeps the guest's consultation answers (health information) in a protected store that only the right people can open, with every opening logged. It also takes bookings from an outside spa booking system when one is connected.

**Goals**
- Staff book, move and cancel appointments by therapist and treatment room, with clash checks, using therapists' hours from the rota.
- A simple consent record per appointment: who ticked it, which form version, when.
- A protected consultation: the guest's answers and the therapist's decision, readable only with a new permission and a two-step sign-in, each opening logged.
- Bookings from an outside spa booking system appear in the same diary, read-only.

**Non-goals (v0)**: guest-facing booking pages, online payments, packages and vouchers, retail stock, commission or therapist pay, writing back to the outside booking system, guest self-entry of consultation answers on their own device, and any training content (permanent scope rule).

**Anti-goals**: health answers anywhere outside the protected store (reports, exports, notifications, the Manager Assistant, the event log, integration payloads, server logs); the product saying a treatment is "safe" or deciding for the therapist; consultations switched on before the business has signed off its data protection impact assessment (DPIA).

## 2. Owner decisions (15/12/2026)

1. **Health and consultation answers:** a protected store now (HR & Pay pattern), after a DPIA.
2. **Diary:** our own diary, and able to take data from an outside spa booking system.
3. **Booking:** staff only. No guest pages, no payments.
4. **Consent:** a simple record (tick, form version, who and when). No signature, no health answers.
5. **Menu:** Spa gets its own area button in the header (a ninth area), not a part of Rooms.

## 3. What exists to reuse [V]

| Engine | Where | Reuse |
| --- | --- | --- |
| Module entitlement | `module_enabled()`, `requireModule()`, `subscription_entitlements` | New module key `spa`; grants written only by `admin_*` functions |
| Locations and departments | `locations`, `departments` | Treatments and rooms belong to a property; spa staff are scoped by a Spa department |
| Rota and leave | `shifts`, leave records | A therapist's bookable hours are their shifts that day; leave blocks booking |
| HR & Pay protected pattern | `private.hr_can()` (module + permission + `private.session_is_aal2()`), `private.hr_access_log`, Vault key with `pgp_sym_encrypt` for the NI number (`20261202220801_hr_pay.sql`) | The consultation store copies this pattern: private tables, `spa_*` functions only, aal2, encrypted answers, append-only access log |
| Integrations framework | `integration_connections`, `integration_sync_runs`, `integration_external_refs` (unique per connection, external type and id), provider kind `spa_booking`, `mock_spa_booking` | External appointments are imported through the framework and linked with `integration_external_refs` (`entity_type = 'spa_appointment'`) |
| Action Centre | `private.action_items_for` | New kinds: consent missing before start, consultation not decided before start, clash, unmapped treatment code |
| Header areas | `HeaderAreaKey`, `HEADER_AREA_ORDER`, `HEADER_AREA_COLOURS` (`src/components/app-shell/header-areas.ts`) | Add `spa` as the ninth area with its own colour; the "Soon" Spa group becomes real once the module is on |
| Immutable versions | SOP versions, checklist template versions | Consent form and consultation form versions are immutable once published |

## 4. Data model (proposed)

Every table: `organisation_id`, RLS on with explicit grants, set-based `private.rls_*` helpers (department scoping through `private.rls_rewrite()`), audit triggers, module key `spa`, and a SQL suite `spa_test.sql` (cross-tenant isolation, role limits, anon has nothing, no direct writes where functions own them).

**Public schema (ordinary data)**

| Table | Purpose | Key columns |
| --- | --- | --- |
| `spa_settings` | One row per property | `location_id` PK, `consult_enabled` (boolean, default false), `consult_retention_months` (int, null until set), `dpia_signed_off_at`, `dpia_signed_off_by`, `consult_idle_minutes` (default 10) |
| `spa_rooms` | Treatment rooms and areas | `location_id`, `name`, `kind` (`treatment`, `nail_bar`, `thermal`, `other`), `archived_at` |
| `spa_treatments` | The menu of treatments | `location_id`, `name`, `minutes`, `needs_consultation` (boolean), `external_code` (booking system's treatment code, unique per property, nullable), `archived_at` |
| `spa_therapist_treatments` | Who may do which treatment | `membership_id`, `treatment_id` |
| `spa_appointments` | The diary | `location_id`, `treatment_id`, `therapist_id` (membership, nullable for imports), `room_id` (nullable for imports), `starts_at`, `ends_at`, `status` (`booked`, `checked_in`, `completed`, `cancelled`, `no_show`), `guest_name`, `guest_stay_ref` (room number or "day guest", text), `source` (`manual`, `integration`), `connection_id` (nullable), `clash` (boolean, set by the clash check), `created_by` |
| `spa_appointment_events` | Append-only history (who, what, from → to, when) | `appointment_id`, `kind`, `from_value`, `to_value`, `actor_id`, `at` |
| `spa_consent_form_versions` | The business's consent wording, versioned | `location_id`, `version`, `title`, `body`, `published_at`, `published_by` (immutable once published) |
| `spa_consents` | The consent record (append-only) | `appointment_id`, `form_version_id`, `given` (true; a withdrawal is a new row with false), `recorded_by`, `recorded_at` |
| `spa_consult_form_versions` | The consultation questions, versioned | `location_id`, `version`, `questions` (jsonb: id, text, answer type yes/no/text), `published_at`, `published_by` (immutable once published). The questions are not personal data |

**Private schema (protected; reached only through `spa_*` functions)**

| Table | Purpose | Key columns |
| --- | --- | --- |
| `private.spa_consultations` | One per appointment | `appointment_id` PK, `organisation_id`, `form_version_id`, `answers_enc` (bytea, encrypted with a spa Vault key), `decision` (`go_ahead`, `go_ahead_with_changes`, `do_not_treat`, null until decided), `decision_note_enc` (bytea), `entered_by`, `entered_at`, `decided_by`, `decided_at`, `purge_after` (date, from the retention setting) |
| `private.spa_access_log` | Append-only: every read, entry, decision and purge | `organisation_id`, `appointment_id`, `actor_id`, `action` (`entered`, `opened`, `decided`, `purged`, `exported`, `erased`), `at`. Never holds answers |

Status without answers: `spa_consult_status(appointment)` returns only `not_started` / `entered` / `decided` and the decision kind's label ("therapist to decide", "decided"), callable with `spa.view`. That is what the diary, the phone and "What others see" show.

Clash checks [A]: a booking made in Taventra is refused when it overlaps another live appointment in the same room or for the same therapist, falls outside the therapist's shift, or lands on their leave. Imported bookings are never refused (the outside system is the record); an overlap marks both appointments `clash = true` and raises an Action Centre item. This is a function check, not an exclusion constraint, because imports must be stored even when they clash.

## 5. The protected consultation store

Copies the HR & Pay pattern [V], with these rules:

- **Access:** `private.spa_can(org, 'spa.consult')` = module member of `spa` + permission + `private.session_is_aal2()`. Every `spa_consult_*` function is `security definer`, `set search_path = ''`, fully qualified, and checks this first. No grants on the private tables.
- **Gate:** every `spa_consult_*` write refuses unless the property's `spa_settings.consult_enabled` is true, which can only be set when `dpia_signed_off_at` and `consult_retention_months` are both set (by someone with `spa.manage` and aal2). The sign-off is a record of the business's own decision, not a certification by Taventra.
- **Encryption at rest:** answers and the decision note are encrypted with a separate spa key in Vault (not the HR key), so a leak of one key does not open the other [A].
- **Logging:** each `opened`, `entered`, `decided`, `purged`, `exported`, `erased` writes one row to `private.spa_access_log`. People with `audit.view` and aal2 read the log through a function. Nobody can change or delete it.
- **Idle close:** the consultation panel closes after `consult_idle_minutes` without input (default 10) and must be opened again (logged again). This is a screen rule; the database rule is aal2 per call.
- **Retention:** a daily job purges answers and notes past `purge_after` (sets them to null, keeps the status and who/when, logs `purged`). The length comes from the DPIA; there is no product default [A].
- **Data subject rights:** `spa_consult_export(appointment)` gives the guest's answers for a subject access request (logged `exported`); `spa_consult_erase(appointment)` clears them on request (logged `erased`), keeping only that it happened.
- **Never elsewhere:** answers are not in `business_events`, reports, exports other than the logged export above, notifications, the Manager Assistant's tools, integration payloads or server logs. Server actions pass answers straight to the function and never log the request body.
- **Decision:** the therapist chooses go ahead, go ahead with changes or do not treat, with a private note. The screen says "Taventra keeps the answers; the therapist decides". Nothing in the product marks a treatment as safe.

## 6. Workflow

1. **Set-up** (`spa.manage`): rooms, treatments (minutes, needs consultation, booking-system code), which therapists do which treatments, consent form, consultation questions (a starter set the business must review and publish [A]), DPIA sign-off and retention.
2. **Book** (`spa.book`): pick treatment, therapist, room and time; clash and shift checks; guest name and room number or "day guest".
3. **Before the treatment:** the therapist (or reception) ticks consent against the current form version. For treatments that need a consultation, the therapist opens the protected consultation (two-step sign-in), enters the guest's answers and records a decision.
4. **On the day:** check in, complete, no-show or cancel; each change goes into `spa_appointment_events`.
5. **Action Centre:** consent missing, or consultation not decided, 15 minutes before start [A]; room or therapist clash; imported treatment code with no matching treatment.

## 7. Permissions (new keys: migration + `src/core/permissions.ts` + messages label)

| Key | What it allows | Default roles [A] |
| --- | --- | --- |
| `spa.view` | See the diary, statuses, the Spa dashboard | Owner, Admin, General Manager, Manager, Duty Manager, Spa department staff |
| `spa.book` | Book, move, cancel, check in, record consent | Owner, Admin, General Manager, Manager, Duty Manager, Reception, Spa department staff |
| `spa.manage` | Set-up, forms, DPIA sign-off and retention, switch consultations on | Owner, Admin, General Manager |
| `spa.consult` | Enter, open and decide consultations (with aal2) | Nobody by default: the business ticks it for therapists in Settings → Roles |

`spa.consult` starts with nobody so a business decides who sees health data on purpose [A].

## 8. Outside spa booking systems

- Through the existing integrations framework, provider kind `spa_booking`; the practice connector `mock_spa_booking` is used until a real system is researched and agreed (ACTIVATION.md §11: not researched, partnership likely) [V].
- An SQL import function takes an allow-list only: external id, date, start, minutes, treatment code, status, and optionally therapist and room references. Any other field is dropped before storage, so health or consultation data from a provider can never be stored [A].
- Each record is linked with `integration_external_refs` (`entity_type = 'spa_appointment'`), so nothing is imported twice; a status change updates the appointment and logs an event.
- Treatment codes map through `spa_treatments.external_code`; an unknown code still imports, flagged "needs mapping".
- Imported appointments are read-only in the diary (dashed), except that staff may assign a therapist and room locally when the provider sends none [A]. Writing back to the provider is not in v0.
- Consent and consultations are always recorded in Taventra, for imported and local bookings alike.

## 9. Menu and pages

- A ninth header area **Spa** (owner, 15/12/2026), with its own colour [A: a calm green, chosen in the build with a contrast check], after Rooms: Spa dashboard, Diary, Treatments, Spa setup. The "Soon" Spa group in the nav model becomes these pages when the module is on.
- **Diary** (board Spa 1): day and week, by therapist or by room; rota hours and leave; local and imported bookings; clashes in red; "Needs you" panel; key; booking-system card.
- **Appointment** (board Spa 2): details, consent card, protected consultation panel, who opened it, what others see, the DPIA notice while consultations are off.
- **Phone** (board Spa 3): "My spa day" for a therapist, with "Open consultation" on the next appointment. It lives in the Spa area and in phone More; bottom-bar placement follows the existing role-aware rules [A].
- **Spa dashboard:** today's appointments, utilisation by therapist and room, items needing action; counts only.

## 10. Personal data and compliance

- **Special category data:** consultation answers are health data under UK GDPR Article 9 [S: ICO guidance on special category data]. The lawful basis and the Article 9 condition (likely explicit consent for treatment-related health questions [A]) are for the business to decide in its DPIA; Taventra provides the controls.
- **DPIA:** I will draft a DPIA template for the business (what is collected, why, who sees it, how long it is kept, risks and controls, with the controls from §5 filled in). The business completes and signs it off. Consultations stay off until then (§5 gate). Whether a DPIA is legally mandatory for a given spa depends on scale and risk [S: ICO DPIA guidance; A for any single business]; we require it regardless (owner decision 1).
- **Ordinary personal data:** guest name and stay reference on appointments; kept per the business's normal records retention [A].
- **Processor role:** Taventra acts as the business's processor; the data processing terms and the privacy notice need a section for spa health data before launch (LAUNCH_REMINDERS) [A].
- **COMPLIANCE_CHECKLIST.md:** new items for the spa data map, DPIA template, retention, subject access and erasure, the access log and aal2 check, each ticked only with evidence.
- No new vendors and no cost. A real booking system later is a new vendor needing owner approval.

## 11. AI and metrics

The Manager Assistant and the event log get counts and statuses only: appointments booked, cancelled, no-shows, utilisation by therapist and room, consents missing. Never consultation answers or decisions' notes, and no guest names [A]. Suggestions (for example "Room 2 is double-booked at 14:00") are suggestions; people decide.

## 12. Approaches considered

| Approach | Trade-off | Outcome |
| --- | --- | --- |
| **A. Protected store in this database, HR & Pay pattern** (private tables, definer functions, aal2, separate Vault key, append-only access log, retention purge) | Proven here; no new vendor or cost; needs MFA for therapists | **Chosen** (owner decision 1) |
| B. Separate database or vendor just for health data | Stronger separation, but a new vendor, cost and a second data processor to assess | Rejected for v0 (budget, no paid services) |
| C. No health answers stored; status only, form stays on paper | Least risk, least useful | Rejected by the owner |
| D. Ordinary tables with RLS only | Simple, but health data readable by anyone with spa access, no aal2, no log | Rejected (special category data) |

## 13. Build plan (for approval, in slices)

1. Module key `spa`, permissions, public tables, booking functions with clash and rota checks, SQL suite `spa_test.sql` (failing first); set-up pages.
2. Header area `spa`, Diary (day/week, by therapist/room), appointment page with consent, phone "My spa day".
3. Protected store: private tables, spa Vault key, `spa_consult_*` functions, access log, gate, retention purge job, export and erase; suite `spa_consult_test.sql` (failing first: no aal2 refused, no permission refused, gate off refused, cross-tenant refused, log written on every read, answers never in events).
4. Booking-system import through the framework with the allow-list, mapping screen, practice connector.
5. Action Centre kinds, Spa dashboard, reports (counts only), docs, DPIA template, compliance items, browser checks.

Live migrations, any new cron job and the Vault key each need the owner's approval at the time.

## 14. Left to the builder

Exact screen copy (en-GB messages), the Spa area colour (with a contrast check), the starter consultation questions (marked for the business to review), and the order of fields on forms.

## 15. Questions for the owner

1. **Who gets `spa.consult` by default:** nobody (the business ticks it per role), as proposed in §7?
2. **Reminder time:** raise "consent missing" and "consultation not decided" 15 minutes before the start?
3. **Therapists without MFA:** a therapist must set up two-step sign-in before opening any consultation. Is that acceptable for spa staff (they would need a phone authenticator app)?
