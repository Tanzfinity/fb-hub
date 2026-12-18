# DPIA draft: sickness absence records and the SSP estimate

**Status:** draft for the owner, 09/12/2026. Not reviewed by a solicitor or data protection adviser. Nothing in it is signed off, and it does not make the product compliant. Each customer business (the employer) is the controller for its staff's data and needs its own DPIA; this draft describes what Taventra Hub does so that they, and we as processor, can complete it.

Evidence tags: **[V]** verified in code or tests, **[S]** from a cited source, **[A]** assumption or decision not yet checked.

## 1. Why a DPIA

- A record that someone was off sick, even with no reason, is data concerning health: special category data under UK GDPR Article 9. **[S]** ICO, [Special category data](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/lawful-basis/special-category-data/) and [Keeping employment records](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/employment/keeping-employment-records/collecting-and-keeping-employment-records). The ICO notes its employment guidance is under review after the Data (Use and Access) Act 2025: re-check at pilot time.
- Staff can now report themselves sick from their phone, managers see the type of leave (owner decision M5, 09/12/2026), and the payroll export works out an SSP estimate. Processing health data of employees, who are in an unequal position to the employer, at scale across businesses is the kind of processing for which the ICO expects a DPIA. **[A]** Our reading; confirm with an adviser.

## 2. What is processed

| Data | Where | Who can see it |
|---|---|---|
| That a person is or was off sick: leave type, first and last day, hours, status (open, approved), who recorded it, history of date changes (`dates_changed`) | `rota_leave` and its history | The person; rota managers who can manage them (their department or the whole property), under RLS. **[V]** `leave_contracts_test.sql` LC9–LC11, `workspace_level_test.sql` WL5–WL6 |
| The leave type's name (for example "Statutory sick leave", "Maternity leave") on the rota, day, range and print views and the leave window | Rota screens | Same people as above (M5). **[V]** `src/modules/rota/leave-label.test.ts` |
| Absence report (counts and dates of sickness and unauthorised absence; no score, no Bradford factor) | `absence_report` | Rota managers for people they manage, never themselves. **[V]** LC15 |
| Sick days, SSP days and an SSP estimate in pounds | Payroll export and CSV | `pay.manage` with an `aal2` (two-factor) session only. **[V]** LC14 |
| Sickness cost: per month and site, people off sick, sick days, SSP estimate and the cost of covering their shifts (totals, no names) | `sickness_cost()`, Staff → Pay → Sickness cost | `pay.manage` with an `aal2` session, sites they can access only. **[V]** `sickness_cost_test.sql` C7–C10 |
| Notifications that a person reported sick | `notifications` | Managers who can manage them; titles say "leave", not the type. **[V]** Stream L/C tests |

**Not collected:** reasons, symptoms, diagnoses, fit notes, documents or free-text notes on a sick report. `report_sick` takes no reason or note, and `set_sick_return` changes only the last day. **[V]** SECURITY.md (sick reports), LC9–LC10.

**Not sent to AI:** the AI Core refuses the `health` and `hr_pay` data classes in code and SQL, and is not live. **[V]** `ai_core_test.sql`, `ai_staff_tools_test.sql`.

## 3. Purpose and lawful basis (for the employer)

- **Purposes:** knowing who is not available to work, arranging cover, paying statutory sick pay correctly, keeping the records an employer must keep.
- **Article 6:** legal obligation (SSP records) and contract (managing the employment). **[A]**
- **Article 9:** employment, social security and social protection: Article 9(2)(b) with DPA 2018 Schedule 1 paragraph 1. This needs an **appropriate policy document**. **[S]** [DPA 2018 Schedule 1](https://www.legislation.gov.uk/ukpga/2018/12/schedule/1). **[A]** Not written; each employer needs one, and we could offer a template once reviewed.
- Consent is not relied on (hard to give freely in employment). **[S]** ICO employment guidance above.

## 4. Necessity and proportionality

- Only dates, hours and the type are kept; there is no reason field. **[V]**
- Staff can only report themselves sick and say "I'm back"; they cannot edit a confirmed record. Managers can correct dates, and every change is logged. **[V]**
- The SSP estimate is shown only to people with pay access and two-factor sign-in, and is labelled "Estimate — your payroll provider confirms". **[V]**
- **Open question (M5):** managers see the exact type, including sickness and maternity. The owner chose this for clarity on the rota. A narrower option ("Absence" for department leads, type only for HR) would reduce exposure. Record the reasoning here once the owner and an adviser have considered it. **[A]**

## 5. Risks

| Risk | Likelihood / severity | Measures in place | Remaining |
|---|---|---|---|
| A colleague without a need learns someone is sick or pregnant | Possible / significant | RLS: only the person and managers who can manage them; type hidden from notification titles; print view needs the same access | Line managers see the type (M5); people standing next to a printed rota. Medium |
| Health details typed into free text (other leave types' reasons, notes) | Likely / significant | Sick reports have no text field; other reasons carry a "do not include health details" hint | Free text cannot be policed. Medium |
| Records kept longer than needed | Likely / moderate | None yet | **No retention period set** (COMPLIANCE 1.9, 17.2). High until set |
| Absence data used for unfair decisions | Possible / significant | No scoring or ranking; report limited to managers | Employer policy matters. Medium |
| Wrong SSP paid because of the estimate | Possible / moderate | Labelled as an estimate; `ssp_notes` lists what is not modelled; rates are dated data | Rates and rules not checked by a payroll professional (17.4). Medium |
| Breach of the database | Unlikely / significant | Supabase in London, RLS on every table, no service-role key in the app, pay figures need `aal2` | Standard processor risk. Low |
| Data sent to an AI provider | Unlikely / significant | Health class refused in code and SQL; AI not live | Low |

## 6. Actions before real staff data

1. Owner, ideally with a solicitor or adviser, confirms the lawful basis and Article 9 condition (sections 3 and 4) and the M5 decision.
2. Write an appropriate policy document template for customers.
3. Set a retention period for sickness and absence records and build deletion (COMPLIANCE 1.9, 17.2).
4. Update the staff privacy notice template: sickness records, that managers see the leave type, the SSP estimate, retention.
5. Have the SSP rules and rates checked against GOV.UK and by a payroll professional (17.4).
6. Re-check ICO employment guidance after the Data (Use and Access) Act 2025 changes.
7. Sign off this DPIA (owner), and record the date in COMPLIANCE_CHECKLIST 1.6 and 17.1.

## 7. Sign-off

| Role | Name | Date | Decision |
|---|---|---|---|
| Owner | | | |
| Adviser (optional) | | | |
