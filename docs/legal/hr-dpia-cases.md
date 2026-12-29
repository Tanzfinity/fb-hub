# Speak up and cases: data protection impact assessment (template)

**For the business to complete and sign off.** Taventra provides the controls described here; it does not carry out, approve or certify your assessment. Speak up and Cases stay switched off until somebody with HR access, signed in with two steps, records the date of your own DPIA in HR set-up.

_Template version 1, 29/12/2026. Evidence tags: [V] checked in Taventra's code and tests, [A] assumption for your adviser to confirm. **Business to complete** marks what is yours to fill in._

---

## 1. About this assessment

| | |
|---|---|
| Business (controller) | **Business to complete** |
| Properties covered | **Business to complete** |
| Person responsible (not somebody who could be named in many cases) | **Business to complete** |
| Data protection officer or adviser consulted | **Business to complete** |
| Staff or their representatives asked for their view | **Business to complete** |
| Date of sign-off and review date | **Business to complete** |

Why a DPIA: a report can hold sex life, health, beliefs or alleged crimes, about people in a weak position at work. A leak could hurt somebody.

## 2. What is collected

| Data | Where it is kept | Category |
|---|---|---|
| The report, messages, notes, steps and dates | Closed store (`private.hr_case…` tables) [V] | May be **special category or criminal offence data** |
| Who it is about, who raised it, witnesses | Closed store [V] | As above |
| Files | Private storage, reached only through a check of the case; links last a short time [V] | As above |
| Who opened, changed or downloaded something, and when | The case's own log, seen only by its handlers [V] | Personal data about staff |
| A report without a name | The day only. No account, device or time in any database table [V: every table compared before and after a report] | The wording may still identify the writer. The database's own bookkeeping keeps the order of changes: only whoever runs the database can read it [V] |

The text is not encrypted separately inside the database: it relies on the closed tables, access checks and the hosting company's encryption of its disks [V for the design; A for the hosting company].

## 3. Why it is collected

- Purpose: to receive, look into and decide complaints and reports, and to show later what was done. **Business to complete** (any other purpose).
- Lawful basis (Article 6), condition for special category data (Article 9) and for criminal offence data (Article 10): **Business to complete**, with advice.
- Appropriate policy document, if needed: **Business to complete**.
- How staff are told: your staff privacy notice must explain Speak up and cases. **Business to complete**.

## 4. Who sees it

| Who | What they can see | Control in Taventra |
|---|---|---|
| The handlers listed on one case, with "Handle cases" and two-step sign-in | That case | Decided for each case [V: `hr_cases_test.sql`] |
| Anybody the case is about, whatever their role, owner included | Nothing. The answer is the same as for a case that doesn't exist | [V: `hr_cases_silence_test.sql`] |
| Other managers, owners, HR | Nothing, and no count, notice or log entry that shows a case exists | [V: same suite] |
| The person who raised it with their name | Their own report and its messages | [V: `hr_speak_up_test.sql`] |
| Somebody with a code | The one report the code belongs to | Only a fingerprint of the code is kept [V] |
| Taventra (processor) | No page or tool shows a case. People who run the database could technically read it | Data processing agreement. **Business to confirm** |

Business to list: who reads reports (at least two people), who handles cases, and the person outside. **Business to complete**.

## 5. How long it is kept

- The number of months in HR set-up after a case closes (starts at 6 years, never under 6 months [A]). A nightly job deletes it with its files [V]. Your period and reason: **Business to complete**.
- A handler can keep a case for a claim, with a reason; it is then not deleted until that ends [V].

## 6. Risks and controls

| Risk | Control in Taventra [V unless marked] | What remains, and your steps |
|---|---|---|
| The person named learns of the report | Shut out of everything; not offered as a reader; notices say only that there is something to read | A handler can tell them. A second account under another name or email is not recognised. **Business to complete** (one account a person; who is trusted to read) |
| A report without a name is traced | Day only; the reader sees it the next day | The wording, a small team, or the hosting company's technical logs. **Business to complete** |
| The only reader leaves or is named | The writer is told and chooses another reader | **Business to complete** (always two readers and somebody outside) |
| Somebody looks without need | A log for each case that handlers can't change | **Business to complete** (who checks) |
| Pictures of the screen, paper copies | None | **Business to complete** |
| A request for data reveals the writer or a witness | The case page tells handlers to take advice first; the person who answers requests is not told | **Business to complete** (your procedure, so a request reaches the handlers) |
| Somebody is treated badly for speaking up | None: the app can't see it | **Business to complete** |

## 7. Before you switch it on

- [ ] This assessment completed and signed off.
- [ ] Staff privacy notice, grievance, harassment and whistleblowing policies updated.
- [ ] At least two readers chosen, with two-step sign-in, and a person outside with a phone number.
- [ ] "Handle cases" given only to those who need it.
- [ ] Keeping time chosen.
- [ ] A way for data requests to reach case handlers without naming a case.

## 8. Sign-off

| | |
|---|---|
| Measures approved by | **Business to complete** |
| Remaining risks accepted by | **Business to complete** |
| Adviser's view | **Business to complete** |
| Date | **Business to complete** |
