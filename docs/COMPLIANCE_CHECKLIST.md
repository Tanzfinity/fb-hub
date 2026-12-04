# Taventra Hub — Compliance and launch checklist

_Started 02/12/2026. A living list of everything Taventra Hub must follow, so we can check it item by item before any customer pilot and again before launch._

- **How to use:** tick items as they are done, and add the date and where the evidence is. Do not tick anything from memory.
- **Not legal advice:** this list records what we found and decided. Before launch, a UK employment and data protection solicitor should check the legal items. That is a paid service and needs owner approval (see BUDGET.md).
- **Evidence tags:** **[V]** verified on a primary source (GOV.UK, legislation.gov.uk, ICO, the vendor's own page) on the date shown · **[S]** secondary source (law firm, Acas, vendor blog) · **[A]** our assumption, still to verify.
- **Status:** ☐ to do · ◐ in progress / partly done · ☑ done (with evidence).

---

## 1. Data protection (UK GDPR and Data Protection Act 2018)

| # | Item | Status | Evidence / notes |
|---|---|---|---|
| 1.1 | **Roles agreed.** Each customer business is the **controller** of its staff data; Taventra Hub is a **processor** for it. Taventra Hub is a controller only for its own account data (customer contacts, billing, access requests). | ◐ | SECURITY.md §3. |
| 1.2 | **Data Processing Agreement** (UK GDPR Art. 28 terms) for customers to accept before use. | ☐ | Needs a solicitor-checked template. |
| 1.3 | **ICO data protection fee** paid by Taventra Hub (as controller of its own customer data) before taking customers. Fees are tiered, £40–£2,900, and only controllers pay. | ☐ | **[V]** [ICO: data protection fee](https://ico.org.uk/for-organisations/data-protection-fee/data-protection-fee), 02/12/2026. A rise of 29.8% has been announced but we could not confirm it is in force **[S]** ([GOV.UK response](https://gov.uk/government/consultations/data-protection-fee-regime-proposed-changes/outcome/data-protection-fee-regime-government-response)). This is spend, so it needs owner approval. |
| 1.4 | **Privacy notice** for the Taventra Hub website and app, plus a **staff privacy notice template** customers can adapt (the ICO publishes an example). | ☐ | **[V]** [ICO staff privacy notice example](https://ico.org.uk/media/4030871/staff-privacy-notice.pdf). |
| 1.5 | **Record of processing activities** (what data, why, lawful basis, who sees it, how long kept) for each module. | ☐ | Draft from DATABASE_SCHEMA.md. |
| 1.6 | **DPIA** (data protection impact assessment) before a pilot, covering clock-in location (H2) and any HR, pay or document data (Stage I). | ☐ | Location data: SECURITY.md §1m. |
| 1.7 | **Lawful basis** recorded per purpose (mostly contract or legal obligation for employment records; legitimate interests for location at clock-in, with a balancing test). | ☐ | **[A]** To be confirmed in the DPIA. |
| 1.8 | **Special category data** (health, ethnicity, trade union membership, etc.). Avoid collecting it. If ever needed, record an Article 9 condition and keep an appropriate policy document. Consent is difficult in employment. | ☐ | **[V]** [ICO: keeping employment records](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/employment/keeping-employment-records/collecting-and-keeping-employment-records). The ICO notes this guidance is under review after the **Data (Use and Access) Act 2025** (in force from 19/06/2025), so re-check at pilot time. **03/12/2026 owner decision:** a "Statutory sick leave" type is now a default. It records only that the person was off (dates, hours), with no reason, notes or documents, and the screens say not to enter health details. **[A]** A record that someone was off sick is still likely to be health data, so before real staff data is used this needs a recorded Article 9 condition (likely the employment condition with an appropriate policy document) and the DPIA (1.6); check against current ICO guidance at pilot time. |
| 1.9 | **Retention schedule** per record type (see §3), with automatic deletion once the period ends. | ☐ | Automatic deletion needs a scheduled database job, and enabling one needs owner permission. |
| 1.10 | **Data subject requests:** export and erasure procedures, and a one-month response time. | ☐ | **[A]** Confirm the time limits against current ICO guidance. |
| 1.11 | **Personal data breach procedure:** report to the ICO within 72 hours where required; runbook written and tested. | ☐ | SECURITY.md §3. |
| 1.12 | **Where data is stored:** the database is in **London (eu-west-2)** and the app's servers run in London (lhr1). | ☑ | Moved 02/12/2026 (ARCHITECTURE.md decisions). Backups and logs of the paused Ireland project hold test data only. |
| 1.13 | **Sub-processors listed** in the privacy notice: Supabase (database, auth, storage), Vercel (hosting), push services (Google FCM, Apple and Mozilla push gateways for notifications). | ☐ | Check each vendor's DPA. |
| 1.14 | **Cookies:** only strictly necessary cookies (sign-in session, chosen property). No analytics or advertising cookies. If any are added, a consent banner is needed under PECR. | ◐ | **[A]** Re-check if analytics are ever added. |
| 1.15 | **Location at clock-in (H2):** recorded only at clock events, shown on screen each time, visible to the person and their time managers only, with no external map services. | ☑ | Built 02/12/2026; SECURITY.md §1m; `time_attendance_test.sql` 9/9. |
| 1.16 | **Rota staff tags (R4):** free-text planning labels on people, visible only to rota managers. Customers should not use them for special category or other sensitive data (health, religion, family circumstances). | ◐ | Built 03/12/2026; the settings page warns against sensitive tags and RLS limits who sees them (SECURITY.md §1x). **[A]** Mention tags in the staff privacy notice template (1.4) and the record of processing (1.5). |
| 1.17 | **Rota manager comments (R5):** free-text notes about a day or a person in a week, visible only to rota managers at that property and removable by their author. A person can ask to see comments about them (subject access). | ◐ | Built 03/12/2026; the page asks managers to keep comments about the work, not personal matters; RLS limits who sees them (SECURITY.md §1x, `rota_calendar_test.sql` 9/9). **[A]** Include comments in subject access request handling and the record of processing (1.5); no export of comments yet. |
| 1.18 | **Rota import and Excel export (R6):** spreadsheets with staff names and shift times. Imports are read in memory and not stored; exports are downloaded by rota managers only. Customers are responsible for where they keep downloaded files. | ◐ | Built 03/12/2026 (SECURITY.md §1x). **[A]** Mention exports in the customer guidance on handling downloaded staff data; no audit log entry is written for downloads yet. |
| 1.19 | **Timesheets created from the rota (R6):** time records made from published shifts are marked "From the published rota" and wait for a manager's approval, so pay is not based on them unchecked. | ◐ | Built 03/12/2026; never changes existing time (`rota_regular_test.sql` 8/8). **[A]** Customers should confirm hours with staff before payroll; record in the payroll guidance. |

## 2. Security (CLAUDE.md non-negotiables)

| # | Item | Status | Evidence / notes |
|---|---|---|---|
| 2.1 | RLS, explicit policies and explicit grants on every table; nothing to `anon` unless deliberately public (only invitations, access requests and the tablet clock). | ☑ | Test suites listed in CLAUDE.md; Supabase advisor reviewed 02/12/2026. |
| 2.2 | Cross-tenant isolation proven by tests for every module. | ☑ | 15 SQL suites (incl. `hr_pay_test.sql` 12/12). |
| 2.3 | `SECURITY DEFINER` functions use `search_path = ''` and fully qualified names. | ☑ | Code review on each migration. |
| 2.4 | Every server action follows: authenticate → organisation → membership/permission/module → Zod validation → act. | ☑ | `runAction()` / `run()`. |
| 2.5 | No secrets in the repository; no service-role key in the app. | ☑ | The VAPID private key is a Supabase secret only. |
| 2.6 | Storage buckets private, paths prefixed with the organisation, signed URLs only. | ☑ | Incident photos. Stage I documents must follow the same rule. |
| 2.7 | **Leaked-password protection** in Supabase Auth (the advisor recommends it). | ☐ | Owner setting in Supabase. |
| 2.8 | **Multi-factor authentication** for owners, admins and anyone who can see HR or pay data (Stage I). | ◐ | Built 02/12/2026: TOTP two-step sign-in, required (in the database) for anyone viewing other people's HR or pay data. Not yet required for all owners/admins. SECURITY.md §1o. |
| 2.9 | Dependency and security review before launch; penetration test before scale. | ☐ | A pen test is paid, so it needs budget approval. |
| 2.10 | Audit log of changes on key tables; approved records immutable. | ☑ | `audit_row_change` triggers; approved timesheets are locked. |
| 2.11 | Taventra Hub staff (platform admins) see business **metadata only**, never customer records; every admin action is logged; suspension blocks access without deleting data. | ☑ | `platform_admin_test.sql` 6/6; SECURITY.md §1n. Describe this access in the customer DPA (7.3). |

## 3. Employment and workforce rules (UK)

| # | Item | Status | Evidence / notes |
|---|---|---|---|
| 3.1 | **Working Time records:** keep records adequate to show compliance with the limits (48-hour average, night work, young workers) for **2 years** from when they were made. Opt-out agreements and a list of opted-out workers must be kept. | ◐ | **[V]** [Working Time Regulations 1998 reg. 9](https://legislation.gov.uk/uksi/1998/1833/regulation/9/data.pdf) and reg. 4(2). The rota keeps shifts and timesheets; opt-outs are recorded in Working Time settings. Retention not automated yet. |
| 3.2 | Working Time warnings (11 h daily rest, 20-minute break over 6 h, 24 h weekly rest, 48 h average) shown as **guidance, not legal advice**. | ☑ | H1; the disclaimer is on the rota page. |
| 3.3 | **Young workers** (under 18) have stricter limits. These need date of birth (Stage I) before we can check them. | ☐ | **[S]** [Acas: Working Time Regulations](https://acas.org.uk/working-time-rules). |
| 3.4 | **Annual leave:** statutory minimum 5.6 weeks; the business default in Taventra Hub is 28 days (full time, five days a week). | ◐ | **[V]** [GOV.UK holiday entitlement](https://www.gov.uk/holiday-entitlement-rights/calculate-leave-entitlement). |
| 3.5 | **Irregular-hours and part-year workers:** holiday builds up at **12.07% of hours worked** in each pay period, for leave years from 1 April 2024. Needs timesheet hours (now available from H2) and pay data. | ☐ | **[V]** [GOV.UK holiday reforms 2024](https://www.gov.uk/government/publications/simplifying-holiday-entitlement-and-holiday-pay-calculations/holiday-pay-and-entitlement-reforms-from-1-january-2024); **[S]** [Acas](https://www.acas.org.uk/irregular-hours-and-part-year-workers). |
| 3.6 | **Annual leave records** to be kept for **6 years from 6 April 2026**. | ☐ | **[S]** Brightmine summary only; verify against legislation.gov.uk before relying on it. |
| 3.7 | **Right to work:** copies kept for the length of employment **plus 2 years**, then deleted. | ☐ | **[V]** [GOV.UK: checking right to work](https://www.gov.uk/check-job-applicant-right-to-work). Stage I. |
| 3.8 | **PAYE records** kept for at least **3 years from the end of the tax year**. Taventra Hub will not run payroll; any payroll export must be kept by the customer. | ☐ | **[V]** [GOV.UK: PAYE keeping records](https://www.gov.uk/paye-for-employers/keeping-records). |
| 3.9 | **National Minimum Wage records** kept for **6 years** (pay periods from 1 April 2021). Relevant if pay rates and hours are stored. | ☐ | **[V]** [HMRC NMW manual NMWM12040](https://gov.uk/hmrc-internal-manuals/national-minimum-wage-manual/nmwm12040). |
| 3.10 | **Auto-enrolment pension records** (6 years; opt-out notices 4 years) belong to the payroll provider, not Taventra Hub. | ☐ | **[S]** LITRG; check with The Pensions Regulator. |
| 3.11 | Timesheets are "what was recorded"; corrections keep the original times; approval is by someone other than the worker. | ☑ | H2. |

## 4. Food safety and allergens (Phase 5)

| # | Item | Status | Evidence / notes |
|---|---|---|---|
| 4.1 | Never claim Taventra Hub guarantees food safety or legal compliance; wording reviewed on every page and in marketing. | ◐ | CLAUDE.md; reports and rota disclaimers. |
| 4.2 | Never auto-certify a dish as safe for an allergic customer; allergen changes need authorised human approval. | ☑ | **[V]** Phase 5a (03/12/2026): suggestions are only shown to managers; a dish reaches staff only through `allergen_approve()` (needs `allergens.approve`, held only by the Head Chef role since the owner decision of 03/12/2026, a ticked confirmation, and no "Not checked" ingredient). Any change marks the dish "Needs review". Proven by `allergens_test.sql` A5–A7 and A11 and `e2e/phase5a-allergens.spec.ts`. |
| 4.3 | Allergen labelling rules for prepacked for direct sale (PPDS) food and the 14 allergens reviewed with primary sources before Phase 5. | ◐ | **[V]** Reviewed 03/12/2026 for England, Wales and Northern Ireland: Annex II of Regulation 1169/2011 (legislation.gov.uk) and FSA guidance on GOV.UK (business guidance, 2025 non-prepacked best practice, technical guidance incl. PPDS, PAL). Facts, links and product rules in docs/ALLERGEN_SOURCES.md. Scotland (Food Standards Scotland) still to review — see 4.5. |
| 4.5 | Food Standards Scotland allergen guidance reviewed before selling to Scottish businesses. | ☑ | **[V]** Reviewed 03/12/2026: FSS "Managing allergens", "Allergen labelling" and PPDS pages; FSS technical guidance v2.0 (published 05/06/2023, applies to Scotland); CookSafe allergen house rules (Sept 2021); Food Information (Scotland) Regulations 2014 regs 5 and 5A (5A inserted by SSI 2021/70); Food Safety Act 1990 s15C (legislation.gov.uk). Same 14 allergens, rules on naming the cereal or nut, oral information with written signposting, risk-assessed "may contain" and PPDS rules as the FSA guidance; no product change needed. The "May contain" reason hint now names the supplier's label or the business's own cross-contact risk check (S11 ¶25, S16). Scotland-only: operators must tell FSS if they believe food information law is being broken (s15C), a duty on the business. **[V]** FSS consultation on stronger written allergen information for non-prepacked food (23/02–17/05/2026); outcome not found; re-check under 4.6. **[A]** No FSS equivalent of the FSA's 2025 best-practice guidance found. Details in ALLERGEN_SOURCES.md §1 (S9–S17) and §3. |
| 4.6 | Re-check allergen sources at each Phase 5 sub-stage and before launch; the UK–EU SPS Agreement (signed 20/11/2026, to apply from 01/03/2028 subject to procedures) may change the rules; so may the outcome of the Food Standards Scotland 2026 consultation on written allergen information. | ☐ | **[V]** GOV.UK allergen guidance notice and SPS page, read 03/12/2026 (ALLERGEN_SOURCES.md §1). FSS consultation (S15) read 03/12/2026; outcome not yet found. |
| 4.7 | Staff-facing allergen wording: never "safe", "allergen-free", "free from" or "gluten-free"; always "Contains / May contain, approved by [name] on [date]" and "always check with the kitchen". | ☑ | **[V]** Phase 5a (03/12/2026): lookup, dish page, chart and CSV use "Contains: … / May contain: …", "Approved by [name] on [date] (version n)" and "Always check with the kitchen or a manager before serving someone with an allergy. Do not guess." The chart legend says a dash is not a free-from claim. Checked by `e2e/phase5a-allergens.spec.ts`; `grep -i` of src/messages for "safe", "allergen-free", "free from", "gluten-free" finds no allergen wording. |
| 4.4 | Retention period for food safety records (temperature logs, checks) agreed per customer policy. | ◐ | **[V]** Phase 5c (03/12/2026): owners set a period (12–120 months or keep everything) and delete older records with their photos; deletions are audited. **[A]** No fixed legal retention period for these records was found on the FSA pages read; the business decides, ideally with its local authority. **Owner decision 03/12/2026:** no automatic deletion; owners delete older records themselves. |
| 4.8 | Temperature limits suggested in the product match official guidance and are labelled as defaults the business sets. | ☑ | **[V]** FSA "Food hygiene for businesses" (GOV.UK): fridge 5°C or below; chilled food 8°C or below (legal requirement in England, Wales and Northern Ireland, recommended in Scotland); hot holding "at or above 63°C". **[V]** Scotland, read 04/12/2026: Food Hygiene (Scotland) Regulations 2006 sch. 4 (legislation.gov.uk): food kept "in a refrigerator or refrigerating chamber or in a cool ventilated place" or "at a temperature above 63°C" (para. 2), and reheated food "raised to a temperature of not less than 82°C" (para. 3). FSS CookSafe House Rules: Temperature control (published 01/05/2016): "8°C or below", fridges "at 5°C or below", "-18°C or below", cooking "75°C or above", hot holding "above 63°C", reheating "not less than 82°C" (or e.g. "70°C for 2 minutes" where 82°C would spoil the food). The product's suggestions (fridge 5°C, display 8°C, freezer −18°C, hot holding 63°C) match; the hints now cite CookSafe for −18°C and say Scotland requires above 63°C. Limits are the business's own and editable. **[A]** The product has no dedicated cooking/reheating log; businesses record probe checks (e.g. 75°C cooking, 82°C reheating in Scotland) as temperature questions in Daily Operations checklists with their own limits. |
| 4.9 | Food safety records (temperatures, deliveries, cleaning) cannot be altered after saving and record who and when. | ☑ | **[V]** Phase 5b (03/12/2026): no update or delete grants; who and when set by triggers. `food_safety_test.sql` F3, F5. |
| 4.10 | The inspection records page gathers evidence only and never certifies compliance. | ☑ | **[V]** Phase 5b: the page says "It is not a certificate"; checked by `e2e/phase5b-food-safety.spec.ts`. Wording to be reviewed with 4.1. |
| 4.11 | Food safety issues do not collect guests' health or contact details. | ◐ | **[V]** Phase 5b: category only, with a hint not to record a guest's health or contact details. Free text can still contain them; customers' staff guidance and the DPIA should cover this. |
| 4.12 | Records made offline keep their true time, cannot be post-dated, and are not duplicated when sent. | ☑ | **[V]** Phase 5c: device time accepted only up to 72 hours old and not ahead of the server; client ids make replays safe. `food_safety_5c_test.sql` G1–G2; `e2e/phase5c-food-safety.spec.ts`. |
| 4.13 | Photo evidence is private to the business and visible only with the record it belongs to. | ☑ | **[V]** Phase 5c: private bucket, own-folder uploads, view only through a visible record, 10-minute signed links. `food_safety_5c_test.sql` G3–G4, G9. Photos may show people; staff guidance should say to photograph the item, not people. |

## 5. Handling HR, pay and other sensitive data (Stage I) — recommended approach

_Owner decisions are marked **Decision**._

| # | Item | Status | Notes |
|---|---|---|---|
| 5.1 | **Collect less** _(owner decision 02/12/2026: include)_: only what a hospitality employer needs to run the team. Do **not** store bank details (the payroll provider holds them). Do **not** store health, sickness notes or other special category data in the first version. | ◐ | Built 02/12/2026: no bank, health or special category fields exist in `private.staff_personal`. SECURITY.md §1o. 03/12/2026 (H3a): the default types of leave include no sickness type, and the screens ask managers to record only the type of absence, never the reason. 03/12/2026 (showcase demo): the demo's people and data are fictional, use `.test` addresses and include no reasons for absence. **03/12/2026 (owner decision):** the default leave types now include "Statutory sick leave", which records only that someone was off: it has no reason box (the window says not to record health details), no document uploads, and staff cannot request it themselves. Explained absence, TOIL and Unpaid leave ask for a reason with a "do not include health details" hint. **[A]** Re-tick once 1.8 (Article 9 condition and policy document) and the DPIA cover sickness absence records. |
| 5.2 | **Tiered access** _(owner decision 02/12/2026: include)_: a new permission for sensitive HR data (for example `hr.sensitive.view`), given only to Owner and Admin (and an optional HR role). Pay rates are visible to people with a payroll permission. Line managers keep seeing the rota and timesheets but **not** pay, date of birth or documents. People always see their own record. | ☑ | Built 02/12/2026 as `hr.view` (details) and `pay.manage` (pay); Owner, Admin and the new HR & Payroll role only. `hr_pay_test.sql` H3–H5. |
| 5.3 | **Separate tables** _(owner decision 02/12/2026: include, with 5.4 and 5.5)_ for sensitive fields (not columns on the staff profile), so ordinary staff queries can never return them. | ☑ | Built 02/12/2026: `private.staff_personal`, `private.pay_rates`; no grants, function access only. `hr_pay_test.sql` H1. |
| 5.4 | **Extra encryption** for the most sensitive identifiers (National Insurance number, if stored). The key is held in Supabase Vault and values are decrypted only inside an audited function. The database is already encrypted at rest (AES-256). | ☑ | Built 02/12/2026: NI encrypted with pgcrypto, key in Supabase Vault (`hr_field_key`), decrypted only in logged functions. SECURITY.md §1o. |
| 5.5 | **Access log:** every time someone views a sensitive field or opens an HR document, record who, what and when. Owners can review it. | ☑ | Built 02/12/2026: `private.hr_access_log`, Workforce → HR access log (needs `audit.view` + two-step sign-in). No values logged. Documents deferred. |
| 5.6 | **Documents** _(owner decision 02/12/2026: not in Stage I for now)_ (contracts, right-to-work copies): a private bucket, organisation-prefixed paths, signed URLs that expire in minutes, no public links, and automatic deletion when the retention period ends (for example right to work: employment + 2 years). | ☐ | Needs a scheduled job (owner permission). |
| 5.7 | **MFA required** for anyone with sensitive HR access. | ☑ | Built 02/12/2026: `private.hr_can()` requires an `aal2` session. `hr_pay_test.sql` H3; `e2e/stage-i.spec.ts`. |
| 5.8 | **UK-hosted database** before HR data is stored. | ☑ | Done 02/12/2026, at £0: a new Free-plan London project was built from the migrations and the Ireland one paused. **[V]** [Supabase regions](https://supabase.com/docs/guides/platform/regions), [billing](https://supabase.com/docs/guides/platform/billing-on-supabase). |
| 5.9 | **Date of birth** stored only for age-related rules (young-worker limits, minimum wage age bands); visible to HR, not line managers. | ☑ | Built 02/12/2026: DOB in `private.staff_personal`, visible to the person and `hr.view` only (not line managers). Age-band rules not built yet. |
| 5.10 | **Retention defaults** per record type (§3) configured per business, with automatic deletion and a deletion log. | ☐ | |
| 5.11 | **Birthdays (optional)**: shared only if the person chooses, day and month only (no year), visible to colleagues in the same organisation, removable by the person at any time. Lawful basis to confirm (consent is the likely basis because it is optional) and mention it in the staff privacy notice. **[A]** | ☐ | Built 03/12/2026 (H3c): `birthdays` table, set and removed only by the person; SECURITY.md §1q; `workforce_h3c_test.sql` W3. The privacy notice wording is for the owner to confirm. |
| 5.12 | **Attendance reports and automated decisions**: lateness and absence figures are shown to managers as prompts for a conversation, with fair-use wording, and never used to make decisions automatically (UK GDPR Article 22 limits solely automated decisions with significant effects). **[A]** Consider an equality check: patterns can relate to disability or caring responsibilities. | ☑ | Built 03/12/2026 (H3c): Workforce → Reports shows "Use with care" wording; no automatic action is taken. No reasons or health information are collected (5.1). |
| 5.13 | **Training shifts and pay**: time spent training is paid at the person's normal rate and recorded as training (who, when, department, hours, pay for people with pay access). No new personal data category; it is part of working-time and pay records. **[A]** Training time is working time and must be paid at least the National Minimum / Living Wage — check with the payroll provider; Taventra Hub only records it. | ☑ | Built 03/12/2026 (H4): training is paid at the same rate and shown apart from operational labour cost; payroll totals include it. |
| 5.11 | **Leavers:** when someone leaves, their account access ends at once; their records are kept only for the retention periods, then deleted. | ☐ | |
| 5.12 | **DPIA, privacy notice and DPA updated** for Stage I before any real HR data is entered. | ☐ | Links to 1.2, 1.4, 1.6. |

## 6. Accessibility and product quality

| # | Item | Status | Evidence / notes |
|---|---|---|---|
| 6.1 | WCAG 2.2 AA: contrast tokens, keyboard access (drag and drop has a keyboard alternative: the shift page), labels on every field, colour never the only signal (department colours also show the name). | ◐ | DESIGN_SYSTEM.md. A full audit is needed before launch. |
| 6.2 | British English, GBP, DD/MM/YYYY, 24-hour time, Europe/London everywhere. | ☑ | CLAUDE.md; reviewed each stage. |
| 6.3 | Lint, typecheck, unit, SQL and end-to-end tests pass on every change. | ☑ | CHANGELOG. |

## 7. Commercial and hosting

| # | Item | Status | Evidence / notes |
|---|---|---|---|
| 7.1 | **Vercel Hobby forbids commercial use:** move to Vercel Pro (or a verified alternative) before any customer pilot. | ☐ | ARCHITECTURE.md; paid, needs approval. |
| 7.2 | Supabase plan suitable for production (backups, point-in-time recovery, support). | ☐ | Paid, needs approval. |
| 7.3 | Customer **Terms of Service** and **Acceptable Use**; Taventra Hub **Privacy Policy**; **DPA**; cookie statement. | ☐ | Solicitor review recommended (paid). |
| 7.4 | Budget: £100 total; every spend recorded in BUDGET.md with owner approval. | ☑ | BUDGET.md. |
| 7.5 | Competitor features matched on function only: no copied screens, text, branding or data. | ☑ | Rota research from public pages only (CHANGELOG H1b, rota views). |

---

### Sources checked on 02/12/2026
- **ICO:**
  - [Data protection fee](https://ico.org.uk/for-organisations/data-protection-fee/data-protection-fee)
  - [Keeping employment records](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/employment/keeping-employment-records/collecting-and-keeping-employment-records)
  - [Staff privacy notice example](https://ico.org.uk/media/4030871/staff-privacy-notice.pdf)
- **GOV.UK:**
  - [Right to work checks](https://www.gov.uk/check-job-applicant-right-to-work)
  - [PAYE records](https://www.gov.uk/paye-for-employers/keeping-records)
  - [Holiday entitlement](https://www.gov.uk/holiday-entitlement-rights/calculate-leave-entitlement)
  - [Holiday reforms 2024](https://www.gov.uk/government/publications/simplifying-holiday-entitlement-and-holiday-pay-calculations/holiday-pay-and-entitlement-reforms-from-1-january-2024)
  - [HMRC NMW manual](https://gov.uk/hmrc-internal-manuals/national-minimum-wage-manual/nmwm12040)
- **Legislation:** [Working Time Regulations 1998, reg. 9](https://legislation.gov.uk/uksi/1998/1833/regulation/9/data.pdf)
- **Acas:** [Working time](https://acas.org.uk/working-time-rules), [Irregular hours and part-year workers](https://www.acas.org.uk/irregular-hours-and-part-year-workers)
- **Supabase:** [Security](https://www.supabase.com/security), [Vault](https://supabase.com/docs/guides/database/vault)
