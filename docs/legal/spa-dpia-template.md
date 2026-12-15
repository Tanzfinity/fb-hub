# Spa consultations: data protection impact assessment (template)

**For the business to complete and sign off.** Taventra provides the controls described here; it does not carry out, approve or certify your assessment. Consultations stay switched off in Taventra until someone with the "Manage the spa" permission, signed in with two-step sign-in, records that your business has signed off its own DPIA and chosen how long answers are kept.

_Template version 1, 16/12/2026. Evidence tags: [V] checked in Taventra's code, [S] from a named source, [A] assumption to confirm. Sections marked **Business to complete** are yours to fill in._

---

## 1. About this assessment

| | |
|---|---|
| Business (controller) | **Business to complete** |
| Spa(s) covered | **Business to complete** (each property where consultations will be switched on) |
| Person responsible | **Business to complete** |
| Data protection officer or adviser consulted | **Business to complete** |
| Date of sign-off | **Business to complete** |
| Review date | **Business to complete** (we suggest within 12 months, or sooner if the questions or the way you use consultations change) |

Why a DPIA: consultation answers are health data, a special category of personal data under UK GDPR Article 9 [S: ICO guidance on special category data]. Whether a DPIA is legally required for your spa depends on your scale and risk [S: ICO DPIA guidance]; Taventra asks every business to complete one before switching consultations on.

## 2. What is collected

| Data | Where it is kept | Category |
|---|---|---|
| Guest's name and room number or stay reference on the booking | Spa diary (`spa_appointments`) | Ordinary personal data |
| Consent to treatment: given or withdrawn, the form version, who recorded it and when | Consent record (`spa_consents`), never changed; a withdrawal is a new record | Ordinary personal data |
| Answers to your consultation questions | Protected store, encrypted (`private.spa_consultations`) [V] | **Health data (Article 9)** |
| The therapist's decision (go ahead, go ahead with changes, do not treat) and their private note | Protected store; the note is encrypted [V] | **Health data (Article 9)** |
| Who entered, opened, decided, exported, erased or purged each consultation, and when (never the answers) | Access log (`private.spa_access_log`), cannot be changed [V] | Ordinary personal data about staff |

Your consultation questions: **Business to complete** (attach the list you publish in Spa set-up; ask only what the therapist needs to decide whether and how to treat).

Bookings imported from an outside booking system bring only the booking's reference, date, time, length, treatment code, status and, if sent, therapist and room names. Any other field (notes, health, contact details) is dropped before anything is stored [V: `spa_import` allow-list, `spa_test.sql` I3].

## 3. Why it is collected (purpose and lawful basis)

- Purpose: so the therapist can decide whether a treatment is suitable and record that decision. **Business to complete** (add any other purpose; do not use the answers for marketing).
- Lawful basis under Article 6: **Business to complete**.
- Condition under Article 9: **Business to complete** (for treatment-related health questions this is often explicit consent [A]; take advice).
- Appropriate policy document, if your Article 9 condition needs one: **Business to complete**.
- How guests are told: your guest privacy notice must explain spa consultations. **Business to complete** (link or attach it).

## 4. Who sees it

| Who | What they can see | Control in Taventra |
|---|---|---|
| Staff with the "Open health consultations" permission (`spa.consult`), signed in with two-step sign-in | Enter, open and decide the consultations for bookings at their properties and in the Spa department | Nobody has this permission until the business gives it to a role [V: `spa_test.sql` S1]. Every call checks the permission and a two-step sign-in (aal2) [V: `spa_consult_test.sql`]. |
| Other spa staff (view, book, manage) | Only whether a consultation is needed, not started, entered or decided: never the answers | Status only [V: `spa_consult_status`]. |
| People with "View the audit log" and two-step sign-in | The access log (who did what, when; never the answers) | `spa_consult_log` [V]. |
| Reports, Action Centre, notifications, the Manager Assistant, the business event log, integrations | Nothing from consultations | Answers are never written to these [V: `spa_test.sql` A2 and I3; report reads only counts, `spa-rows.test.ts`]. |
| Taventra (processor) staff | No routine access; answers are encrypted at rest | Data processing agreement. **Business to confirm** the agreement covers spa health data (see section 7). |

Business to list: the roles you will give `spa.consult` to, and why each needs it. **Business to complete**.

## 5. How long it is kept

- Answers and the decision note: the number of months you set when switching consultations on (1 to 120). On the date reached, a daily job deletes them and keeps only the decision and who made it [V: `private.spa_consult_purge`, cron `spa-consult-purge` daily at 04:33 UTC]. Your period: **Business to complete**, with your reason.
- Bookings, consent records and the access log: kept with your normal business records. **Business to complete** (your retention period).
- Erasure on request: someone with `spa.consult` can clear a guest's answers and note at once; the log keeps only that it happened [V: `spa_consult_erase`].

## 6. Risks and controls

| Risk to the guest | Control in Taventra [V unless marked] | Remaining risk and your extra steps |
|---|---|---|
| Someone without a need sees health answers | Separate permission given to nobody by default; two-step sign-in on every call; limited by property and Spa department; no direct database access to the store | **Business to complete** (who gets the permission; leavers removed promptly) |
| An answer is left open on a shared screen | The consultation panel closes after the idle time you set (default 10 minutes) and must be opened again, which is logged | **Business to complete** (screen position, locking devices) |
| Answers leak through other features | Never in reports, notifications, the Action Centre, the Manager Assistant, the event log, integration payloads or error messages; server actions never log the request | **Business to complete** (staff must not copy answers into notes, messages or emails) |
| A database copy or backup is read | Answers and notes are encrypted with a separate spa key in Supabase Vault, not the HR key | Hosting provider's controls; **Business to complete** |
| Answers kept longer than needed | Retention period required before switching on; daily automatic deletion | **Business to complete** |
| No record of who looked | Append-only access log, readable with audit permission and two-step sign-in | **Business to complete** (who reviews the log, how often) |
| Guest cannot get or remove their answers | Export for a subject access request and erase on request, both logged | **Business to complete** (your request procedure and time limits) |
| An outside booking system sends health or contact details | Import allow-list drops every field not needed for the diary | **Business to complete** (the booking system's own terms) |
| Treatment goes ahead when it should not | The therapist decides and records it; Taventra keeps the answers and never marks a treatment as safe | **Business to complete** (training, escalation to a manager) |

## 7. Before you switch consultations on

- [ ] This assessment completed and signed off by the business.
- [ ] Guest privacy notice updated for spa consultations.
- [ ] Data processing terms with Taventra cover spa health data (Taventra is adding a section; see Taventra's launch checklist [A]).
- [ ] `spa.consult` given only to the roles listed in section 4.
- [ ] Those staff have two-step sign-in set up.
- [ ] Retention period chosen (section 5).
- [ ] Consultation questions published in Spa set-up and checked against section 2.

## 8. Sign-off

| | |
|---|---|
| Measures approved by | **Business to complete** |
| Residual risks accepted by | **Business to complete** |
| DPO or adviser's view | **Business to complete** |
| Date | **Business to complete** |

When signed off, record it in Taventra: Spa → Set-up → Consultations, tick the DPIA statement, set the retention period and switch consultations on. That records your business's own decision; Taventra does not certify it.
