# Product Opportunities

_Last updated: 01/12/2026 · Evidence tags as in MARKET_RESEARCH.md_

Each opportunity follows the required structure. "Complexity" is relative engineering effort for this team (S/M/L/XL). "Commercial potential" is a judgement **[A]** until validated.

---

## O1. Connected change loop (SOP → people → training → proof)

- **Problem:** When a procedure changes, managers cannot reliably tell who needs to know, whether they read it, or prove it later.
- **Target customer:** Restaurants, pubs and small groups (1–10 sites); hotels with several departments.
- **Evidence:** High turnover (≈67% per a vendor-commissioned report **[S]**); records emphasised by FHRS **[V]**; vendors selling training for brand consistency **[S]**. Direct evidence of SMB pain on SOP versioning is **not yet gathered [A]**.
- **Existing solutions:** MAPAL (Flow Learning + Compliance), SafetyCulture (training + inspections, "SOP detection"), Fourth learning. Mostly mid/enterprise or not hospitality-specific.
- **Taventra Hub difference:** One built-in workflow: draft → approve → publish version → auto-target affected roles/locations → assign micro-lesson/quiz → acknowledgement → outstanding list in Action Centre → immutable audit trail. Packaged for a 1-site operator in minutes.
- **Complexity:** M (versioning, targeting rules, acknowledgements). L with full LMS.
- **Commercial potential:** High — it is the clearest "connected, not stored" story.
- **Phase:** **MVP** (SOP + acknowledgement in Phase 3; linked training in Phase 4).

## O2. Allergen & recipe change control

- **Problem:** Ingredient/supplier/recipe changes silently invalidate allergen information held by front-of-house staff.
- **Target customer:** Restaurants, cafés making food in-house, caterers, hotel F&B.
- **Evidence:** Regulatory weight (PPDS law; FSA 2025 non-prepacked guidance) **[V]**; strong vendor activity (Fourth, Kafoodle, Nutritics, Paddl) confirms demand **[S]**.
- **Existing solutions:** Ingredient→recipe allergen recalculation exists (Fourth **[V]**, specialists **[S]**).
- **Taventra Hub difference:** Not a better calculator — a **controlled change process**: recalculated *suggested* allergens flagged, mandatory authorised review, previous approved version retained, FOH staff notified and acknowledgement recorded, export of the *approved* matrix only. Never certifies a dish as safe.
- **Complexity:** L (data model, versioning, liability-sensitive UX, legal review of wording).
- **Commercial potential:** High for restaurants; also highest liability.
- **Phase:** **Phase 5** (after core loop is proven). Not in first pilot build.

## O3. Manager Action Centre

- **Problem:** Managers juggle paper, WhatsApp and several apps to find what is overdue.
- **Target customer:** All; strongest for GMs and multi-site managers.
- **Evidence:** Visibility is a common vendor promise; Trail's site score indicates demand **[V]**. Preference for actions over charts is **[A]**.
- **Existing solutions:** Trail scores/alerts; Fourth/MAPAL analytics.
- **Taventra Hub difference:** A single prioritised list across modules (overdue safety checks first, then corrective actions, acknowledgements, expiring training, unresolved maintenance, unacknowledged handovers), each item deep-linking to the fix. Module-agnostic "action provider" architecture so each module contributes items.
- **Complexity:** M (lite version from Phase 3 data), L for full prioritisation/escalation.
- **Commercial potential:** High — it is the daily reason managers open the app.
- **Phase:** **MVP-lite** in Phase 3 (built on checklists/SOPs), full in Phase 6.

## O4. Structured shift handovers

- **Problem:** Important issues get lost between shifts in informal messages.
- **Target customer:** Restaurants, hotels (multi-department), pubs.
- **Evidence:** No dedicated SMB product found in research **[A]**; must be validated in interviews.
- **Existing solutions:** Generic notes, checklist templates (SafetyCulture), messaging apps.
- **Taventra Hub difference:** Handover = structured items (incident, maintenance, stock, guest, task) that can be converted into tasks/maintenance tickets, carry over until resolved, and require incoming-manager acknowledgement.
- **Complexity:** S–M.
- **Commercial potential:** Medium; strong retention driver (daily use) **[A]**.
- **Phase:** **MVP** (recommend pulling forward into Phase 3).

## O5. Hospitality-fair pricing model

- **Problem:** Per-seat pricing penalises high-turnover, part-time-heavy teams.
- **Target customer:** Independents, small groups.
- **Evidence:** G2 summary of SafetyCulture per-seat complaints (23 reviews) **[S]**.
- **Existing solutions:** Trail (site-based), SafetyCulture free tier (≤10 users).
- **Taventra Hub difference:** Per-site pricing, unlimited staff accounts, modules as add-ons, packages by business type. Requires entitlement system from day one (Part 8).
- **Complexity:** S (architecture) — billing itself deferred.
- **Commercial potential:** High as a sales lever, not unique.
- **Phase:** **Architecture in Phase 1–2**; pricing decision before pilot.

## O6. Offline that never loses or penalises work

- **Problem:** Basements, cellars, walk-ins and kitchens have poor signal.
- **Evidence:** Trail added offline recently and documents that unsynced offline work may count as missed **[V]**.
- **Existing solutions:** SafetyCulture offline inspections **[V]**, Trail offline web app.
- **Taventra Hub difference:** Device completion time recorded and trusted for scoring (with server receipt time also kept), idempotent sync, visible "waiting to sync" state. A quality edge, not a headline differentiator.
- **Complexity:** M–L.
- **Phase:** Checklist/temperature offline in **Phase 3–5**; broader later.

## O7. Business-type templates and fast setup

- **Problem:** Small operators lack time to configure software.
- **Evidence:** Onboarding friction is a common SaaS adoption barrier **[A]**.
- **Existing solutions:** Template libraries (SafetyCulture, Trail).
- **Taventra Hub difference:** Multi-select business type → recommended modules, starter checklists, SOP skeletons and dashboard in under 15 minutes. Starter content written by us must be reviewed and carry clear "template, adapt to your business" wording.
- **Complexity:** M (content effort > code effort).
- **Phase:** **Phase 2**.

## O8. Multilingual SOPs and training

- **Evidence:** Workforce composition **[V]**; competitor already offers AI translation **[V]**.
- **Taventra Hub difference:** Per-employee language preference; human-entered translations with "translation outdated" flags when the source version changes (ties into O1). Machine translation only with approval and cost controls.
- **Complexity:** M.
- **Phase:** Architecture in Phase 1 (i18n framework, locale columns); content translation **later phase**.

## Deferred / not pursued as differentiators

| Area | Reason |
|---|---|
| Stock & inventory | Crowded; POS-linked vendors advantaged. Basic module in Phase 7. |
| Rota/scheduling & payroll | Crowded (Fourth, Deputy, Planday, RotaCloud **[S]**); out of scope. Integrate later. |
| Demand forecasting, POS integration | Explicitly out of MVP scope. |
| AI features | Paid APIs not permitted within budget; revisit with approval. |
