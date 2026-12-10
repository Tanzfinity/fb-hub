# HACCP plan builder and supplier approval: design

_10/12/2026 · Project 1 of 7 in the owner's "build these without waiting" list · Status: draft for owner approval_

Evidence tags: **[V]** read on the primary source · **[S]** primary source seen through search results (exact wording still to be read before the plan's copy is written) · **[A]** our assumption.

## 1. Intent and why

The owner is selling Taventra Hub to UK hospitality businesses. Food safety already records temperatures, deliveries, cleaning, incidents and corrective actions, and builds an inspection pack. What it lacks is:

- the written **food safety management plan** that the law requires every food business to keep, and
- a managed **supplier list** with approval, documents and review dates.

Both are the first things an environmental health officer asks for after the records. The owner chose the full 7-principle HACCP builder started from a catering template (option C), a **shared supplier list** in the core platform (A), **proper tables** for plans (A), and **warn, don't block** for deliveries from suppliers who are not approved.

The owner also asked (10/12/2026) that everything is researched against UK law, and that this project, and the whole platform, is **ready for the AI Core**.

## 2. What UK law requires (research, 10/12/2026)

| # | Requirement | Source | What it means for the design |
|---|---|---|---|
| L1 | Food businesses must put in place, implement and maintain a permanent procedure based on the HACCP principles. The article lists 7 elements: hazards, critical control points, critical limits, monitoring, corrective actions, verification, documents and records. | Reg. (EC) 852/2004 Art. 5, assimilated law in GB; still EU law in NI **[S]** ([legislation.gov.uk](https://www.legislation.gov.uk/eur/2004/852/article/5/adopted?view=plain); [FSA HACCP](https://www.food.gov.uk/business-guidance/hazard-analysis-and-critical-control-point-haccp)) | The builder is structured around exactly those 7 elements. |
| L2 | The procedure must be reviewed whenever the product, process or any step changes; FSA says review regularly. | Art. 5 review clause; FSA guidance **[S]** | Versions, a review date, and a "something changed: review the plan" action. |
| L3 | Businesses must give inspectors evidence of the plan, in proportion to their size. | Art. 5 **[S]** | Print/PDF, plus a place in the inspection pack. |
| L4 | Small businesses may use simplified guides (SFBB in England and Wales, CookSafe in Scotland, Safe Catering in NI). | Art. 5 flexibility; FSS temperature guidance **[S]** ([FSS](https://www.foodstandards.gov.scot/downloads/Guidance_on_temperature_control_legislation.pdf)) | A kitchen that already uses one of these packs can record that in the plan and still use the builder for its own steps. We never claim our template replaces them. |
| L5 | Prerequisites (cleaning, training, temperature control, pest control) must be in place for HACCP to work. | FSA guidance **[S]** | A "Prerequisites" section in the plan that links to the cleaning schedule, equipment and training records the app already has. |
| L6 | Chill holding: food that supports pathogen growth must not be kept above **8 °C** (England, Wales, NI). Hot holding: not below **63 °C**. Each has defences and tolerances (2 hours hot holding; brief transfer). | Food Safety and Hygiene (England) Regs 2013 Sch. 4; Food Hygiene (Wales) Regs 2006 Sch. 4; Food Hygiene Regs (NI) 2006 Sch. 4 **[V]** (read 10/12/2026; [England](https://www.legislation.gov.uk/uksi/2013/2996/schedule/4); [Wales](https://www.legislation.gov.uk/wsi/2006/31/schedule/4); [NI](https://www.legislation.gov.uk/nisr/2006/3/schedule/4/made)) | Template critical limits for cold storage and hot holding. FSA advises setting fridges at 5 °C or below **[S]** ([FSA chilling](https://www.food.gov.uk/business-guidance/chilling-food-correctly-in-your-business)). |
| L7 | Scotland: no fixed chill figure (food must be kept in a refrigerator or cool place); reheated food must reach at least **82 °C** unless that would spoil it; 63 °C hot holding. | Food Hygiene (Scotland) Regs 2006 Sch. 4; FSS Food Law Guide 2025 **[S]**; Sch. 4 and CookSafe (2021) **[V]** (read 10/12/2026; [legislation.gov.uk](https://www.legislation.gov.uk/ssi/2006/3/schedule/4/paragraph/3/made); [FSS Food Law Guide](https://www.foodstandards.gov.scot/sites/default/files/migration/downloads/Food_Law_Guide_-_8_May_2025.pdf)) | The template is chosen by the property's nation: Scottish properties get the 82 °C reheating limit; the others get the England/Wales/NI text. |
| L8 | Cooking: England, Wales and NI guidance is a core temperature of **70 °C for 2 minutes** (or 60 °C/45 min, 65 °C/10 min, 75 °C/30 s, 80 °C/6 s); reheat until steaming hot all the way through, once only. Scotland (CookSafe): **75 °C** or above (or 70 °C/2 min, 65 °C/10 min, 60 °C/45 min). | GOV.UK "Food hygiene for businesses: cooking" (FSA guidance; food.gov.uk now redirects there); FSS CookSafe manual, September 2021 **[V]** (read 10/12/2026; COMPLIANCE_CHECKLIST 4.14). Earlier draft assumed 75 °C for England **[A]**: corrected. | Template limits, editable, with the equivalent combinations in the critical-limit text. |
| L9 | Traceability: businesses must be able to identify who supplied them with any food, and keep that information available to the authorities ("one step back"). Caterers selling to the final consumer do not need records of those sales. | Reg. (EC) 178/2002 Art. 18 **[S]** ([legislation.gov.uk](https://www.legislation.gov.uk/eur/2002/178/article/18); [FSA general food law](https://www.food.gov.uk/business-guidance/general-food-law)) | Every delivery check names a supplier from the list (name and address), with the date and items. This is the legal reason for the supplier list. |
| L10 | No statute says "approve your suppliers", but the **due diligence defence** (Food Safety Act 1990 s.21) needs proof that the business "took all reasonable precautions and exercised all due diligence". Council guidance for caterers advises checking a supplier is registered, its hygiene rating, its food safety system and certification, and keeping invoices with batch codes or dates. UK listeria guidance for higher-risk settings suggests reassessing suppliers at least yearly. | FSA 1990 s.21 **[S]** ([legislation.gov.uk](https://www.legislation.gov.uk/ukpga/1990/16/section/21)); council SFBB pack **[S]**; UKHSA listeria guidance **[S]**; FSA food crime guidance **[S]** ([FSA](https://www.food.gov.uk/business-guidance/food-crime-guidance-for-businesses)) | Supplier approval records exactly those checks; default review 12 months; the app speaks of "evidence of your checks", never "legally approved". |

Wording rule (CLAUDE.md): the app never says a plan or supplier is compliant, safe or approved by an authority. It is the business's own record of its own checks.

## 3. Goals, non-goals, anti-goals

**Goals**
- A kitchen can write its HACCP plan per property in under an hour from the template, publish it, print it, and see it in the inspection pack.
- Each critical control point says how it is monitored, and where the app already holds those records it shows how monitoring went.
- One supplier list for the whole business, used by Food safety and Stock.
- Supplier approval with status, checks, documents (with expiry) and review dates; deliveries pick suppliers from the list and warn when one is not approved.
- Everything new is ready for the AI Core (section 7).

**Non-goals (this project)**
- Copying the FSA's SFBB, CookSafe or Safe Catering packs, or FSA's MyHACCP. We write our own template text.
- Supplier portals, supplier self-service questionnaires, emails to suppliers.
- Recipe-level HACCP or batch traceability of every ingredient.
- Turning on live AI answers.

**Anti-goals (failure even if it works)**
- Anything that reads as legal advice or a guarantee of safety.
- Blocking a delivery at the door.
- A second supplier list that kitchens with Stock must keep in step by hand.
- Supplier documents reachable without permission, or by public link.

## 4. Approaches (decided)

1. **Supplier list**
   - **A. One shared list in the core platform (chosen).** Stock's suppliers move into it.
   - B. A separate Food safety list linked to Stock's. Rejected: double entry.
2. **HACCP storage**
   - **A. Proper tables (chosen):** plan → version → step → hazard → control point.
   - B. Each version as one document. Rejected: links to records and per-CCP problem counts would be fragile.
3. **Unapproved supplier at delivery**
   - **Warn with a reason (chosen).**
   - Block. Rejected.
4. **HACCP format**
   - **Full 7-principle builder started from a catering template (chosen, option C).**

## 5. Design

### 5.1 Supplier list (core)
- `public.suppliers` in the core platform, with name, address (needed for traceability, L9), phone, email and contact name, plus the Stock ordering fields (account reference, order days, notes) and an archived flag.
- **Moving Stock's data:** existing Stock suppliers keep their ids. Stock's tables point at the new table, and Stock's screens and functions are rewired. The move gets its own SQL tests, and Stock's suite must stay green.
- **Who can see and change it:**
  - **Read:** members whose business has Food safety or Stock switched on.
  - **Add and edit basic details:** `food_safety.manage` or `stock.manage`.
  - **Approval fields:** `food_safety.manage` only.
  - Policies are set-based (SECURITY.md §1u).
- With only Stock on, the list behaves exactly as today. With only Food safety on, there are no ordering screens.

### 5.2 Supplier approval (Food safety)
- **Status:**
  - not yet assessed (the default for moved Stock suppliers);
  - approved;
  - approved with conditions (a condition text is required);
  - suspended (a reason is required).
- **Each status change is a new record.** The history is never edited, in line with the immutable-records rule. It shows who changed it and when.
- **Checks at approval:**
  - registered with the local authority (yes/no/unknown);
  - food hygiene rating and the date checked;
  - certification or scheme (free text plus expiry);
  - the supplier has a food safety system (yes/no);
  - the products or categories supplied;
  - notes.
- **Review date:** defaults to 12 months after approval (L10) and is editable.
- **Documents:** certificates, insurance and specifications, each with a type and an expiry date.
  - Stored in a private storage bucket, under paths that start with the business's id, opened only through short-lived signed links.
  - Read with the supplier; uploaded or removed with `food_safety.manage`.
- **Attention items in the Action Centre:**
  - review due within 30 days, or overdue;
  - a document expiring within 30 days, or expired;
  - a suspended supplier who still has deliveries.
- **Supplier page:** status history, documents, and delivery history from delivery checks (accepted, accepted with issue, rejected), with a rejection rate for the last 90 days.

### 5.3 Delivery checks change
- The supplier is picked from the list. Typing a new name adds a supplier as "not yet assessed".
- Existing deliveries keep their free-text name. A one-off match links each old delivery to the supplier of the same name where there is exactly one match, and leaves the rest alone.
- **The warning:** if the supplier is not approved, suspended, or has an expired document, the form shows a warning and asks for a reason (3–500 characters). It still records the delivery.
- Such deliveries show **red** in the Delivery checks report, count as problems, and show in the Action Centre.
- Offline delivery checks keep working: the list is cached with the page, and the warning rules run again on the server.

### 5.4 HACCP plan builder (Food safety)
- **One plan per property.**
  - Draft → publish. Publishing needs `food_safety.manage` and records the publisher's name.
  - A published version can't be changed. "Edit" copies it to a new draft (L1, L2, immutable rule).
- **Plan header:**
  - scope (food types, service style);
  - the HACCP team (names chosen from the business's people);
  - the simplified guide in use, if any (SFBB / CookSafe / Safe Catering / none, L4);
  - prerequisites, linked to cleaning schedule, equipment, training and pest control notes (L5).
- **Steps (the flow):** an ordered list of process steps. A simple step list is the flow diagram; it prints as a numbered flow. There is no drawing tool.
- **Hazards per step:**
  - type: microbiological, chemical, physical or allergen;
  - description;
  - control measure.
- **Critical control points:** a step can be marked a CCP and gets:
  - the critical limit (text plus optional number and unit);
  - monitoring: what, how and how often;
  - who is responsible (a role or person);
  - corrective action;
  - verification;
  - **record links** (optional): equipment (fridges and freezers), cleaning tasks, delivery checks.
- **Monitoring shown live:** for a linked CCP the plan page shows the last 7 and 30 days, from records the app already has:
  - readings taken against readings expected;
  - out-of-range readings;
  - missed cleaning;
  - rejected deliveries.
- **The catering template:**
  - Steps: delivery, chilled storage, frozen storage, dry storage, preparation, cooking, cooling, reheating, hot holding, chilled display, serving.
  - Each step comes with typical hazards and controls, and suggested CCPs with limits from L6–L8.
  - The template follows the property's nation, asked when starting from the template (England, Wales, Northern Ireland, Scotland), with a suggestion from the property's postcode. Properties store no nation today. Scotland gets the 82 °C reheating text; the others get the England/Wales/NI text (L7).
  - It is clearly marked "starting point: adapt to your kitchen", and every line is editable.
- **Review:**
  - Each published version has a review date, default 12 months.
  - The Action Centre shows "HACCP plan review due" 30 days ahead and when overdue.
  - Managers can press "Something changed" (a new dish, supplier, equipment or process). It records the change and puts "Review the HACCP plan" in the Action Centre (L2).
- **Output:**
  - On screen, Print, and Download (PDF, Excel, CSV) using the report framework, with red for overdue reviews and CCPs whose monitoring had problems.
  - The published version is included in the inspection pack.
- **New report:** "HACCP and suppliers". It shows plan status per property, CCP monitoring problems in the period, supplier statuses, expiring documents and deliveries from unapproved suppliers. It goes in the Food safety group of the Reports hub, with a `log_export` kind.

### 5.5 Permissions and modules
- Uses the existing `food_safety.record` (view plans, record deliveries) and `food_safety.manage` (write plans, approve suppliers). No new module.
- **Supplier reads** go through a new core rule: Food safety or Stock is on. It is checked through `module_enabled()`. There is no plan check in code.
- Any new permission key found to be needed goes in a migration, in `permissions.ts` and in the messages file.

## 6. Records, retention and privacy
- **Plans:** every published version is kept while the business uses the app. There is no automatic deletion **[A]**: no retention period is set in law. A kept version history is the evidence for L2 and L3.
- **Supplier records and delivery checks** follow the existing food-safety retention setting. Supplier documents follow it too, with a minimum of the document's expiry plus 12 months **[A]**.
- **Personal data:** supplier contact names, emails and phones (business contacts) and HACCP team member names. COMPLIANCE_CHECKLIST and the record of processing get these entries. AI tools never send contact details (section 7).

## 7. Ready for the AI Core
Following docs/AI_CORE.md and the business event spine (`src/core/events/types.ts`).

- **Business events,** written only by database triggers, carrying ids, codes, times and counts, never names or notes:
  - `haccp.version_published` (plan id, version number, step and CCP counts)
  - `haccp.review_triggered` (plan id, change kind)
  - `supplier.status_changed` (supplier id, from, to)
  - `supplier.document_expiring` (supplier id, document type, expiry date; from the daily sweep)
  - `delivery.unapproved_supplier` (delivery id, supplier id, supplier status)
- **Read-only AI tools,** Level 1 Recommend, each with module, permission, sensitivity and minimum level, run as the signed-in person under RLS:
  - `haccp_plan_status`: per property, published version, review date, CCP count, CCP monitoring problems in the last 7 days. Operational. `food_safety.record`.
  - `suppliers_attention`: suppliers not approved, suspended, review due, documents expiring, unapproved deliveries in 30 days. Supplier business names only, no contact details. Operational. `food_safety.manage`.
- **Structured fields over free text** (hazard type, CCP flag, limit value and unit, status codes), so a model can reason over them without reading notes.
- **Later (Level 2, disabled today):** draft hazards for a new step, or draft a supplier review, as `ai_proposals` that a person must accept. This project only makes sure the tables accept such drafts (a draft plan can be filled by a proposal). Nothing is built to write them.
- docs/AI_CORE.md tool table and event list updated.

**Platform-wide AI readiness.** The owner asked for the whole platform to be ready. That is wider than this project. Proposal: a separate **AI readiness sweep** project after this one. It checks every module against the same list: business events for key changes, a read-only tool for each module's "what needs attention", structured fields, masking of personal data, and DPIA entries. New projects bake readiness in from the start, as above.

## 8. Testing
- **SQL suite `haccp_suppliers_test.sql`:**
  - cross-tenant isolation;
  - anon has nothing;
  - record vs manage limits;
  - module off;
  - published versions immutable;
  - status history append-only;
  - supplier documents path rule;
  - events written by triggers only;
  - Stock data move keeps ids and links.
- **Existing suites:** Stock and food-safety suites stay green; `catalogue_test.sql` and `table_grants_test.sql` pass.
- **Vitest:** template by nation, warning rules for a delivery, CCP monitoring counts, report builder.
- **Browser:** plan builder, supplier page, delivery warning, report; 360 px and desktop, light and dark, 0 axe violations.
- **e2e:** draft → publish → new version, and delivery from a suspended supplier.

## 9. Left to the builder (the written plan)
- Exact table and column names, and index choices.
- Which existing food-safety storage bucket to reuse, or whether to add a new one.
- How the CCP monitoring counts are computed: an SQL function, set-based.
- Screen layouts within DESIGN_SYSTEM.md.
- Final template wording, written after reading the exact FSA cooking/cooling guidance (L8) and the four Schedules.

## 10. Calls I made (owner to check)
1. **Moved Stock suppliers start as "not yet assessed".** The app doesn't pretend they were approved.
2. **The default review period is 12 months** for plans and suppliers. Warnings come 30 days ahead.
3. **The template follows the property's nation,** chosen when starting from it and suggested from the postcode. Scotland gets 82 °C reheating.
4. **The flow diagram is a numbered step list**, not a drawing tool.
5. **The supplier list can be read** when Food safety or Stock is on. Approval is Food safety only.
6. **Plan versions are never deleted automatically.**
7. **Platform-wide AI readiness becomes its own project** after this one.
