# Changes in the HR plan: data protection impact assessment (template)

**For the business to complete and sign off.** Taventra provides the controls described here; it does not carry out, approve or certify your assessment. New plans for changes stay switched off until somebody with HR access, signed in with two steps, records the date of your own DPIA in HR set-up.

_Template version 1, 30/12/2026. Evidence tags: [V] checked in Taventra's code and tests, [A] assumption for your adviser to confirm. **Business to complete** marks what is yours to fill in._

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

Why a DPIA: a plan names people who may lose their job or have their terms changed, before they are told. A leak could hurt them, and show who was chosen and why.

## 2. What is collected

| Data | Where it is kept | Category |
|---|---|---|
| The kind of change, its name, dates, steps, notes and how many people it is about | Closed store (`private.hr_changes…` tables) [V] | Personal data where the notes name somebody. Notes could hold health or union membership: **tell the people who write them not to** |
| The people affected, by account or by a typed name | Closed store [V] | Personal data, very sensitive before they are told |
| Who opened or changed the plan, and when | The plan's own log, seen only by the people listed on it [V] | Personal data about staff |

The text is not encrypted separately inside the database: it relies on the closed tables, access checks and the hosting company's encryption of its disks [V for the design; A for the hosting company].

## 3. Why it is collected

- Purpose: to prepare a redundancy, transfer or other big change with the right people and in time. **Business to complete** (any other purpose).
- Lawful basis (Article 6), and a condition (Article 9) if notes hold special category data: **Business to complete**, with advice.
- How staff are told: your staff privacy notice must explain that plans like this are kept. **Business to complete**.

## 4. Who sees it

| Who | What they can see | Control in Taventra |
|---|---|---|
| The people listed on one plan, with "Handle cases" and two-step sign-in | That plan | Decided for each plan [V: `hr_changes_test.sql`] |
| Anybody the plan affects, whatever their role, owner included | Nothing. The answer is the same as for a plan that doesn't exist | [V: same suite] |
| Other managers, owners, HR | Nothing, and no count, notice or entry in the general log that shows a plan exists | [V: same suite] |
| Taventra (processor) | No page or tool shows a plan. People who run the database could technically read it | Data processing agreement. **Business to confirm** |

## 5. How long it is kept

- The number of months in HR set-up after a plan closes (starts at 6 years, never under 6 months [A]). A nightly job deletes it [V]. Your period and reason: **Business to complete**.
- A plan can be kept for a claim, with a reason; it is then not deleted until that ends [V].

## 6. Risks and controls

| Risk | Control in Taventra [V unless marked] | What remains, and your steps |
|---|---|---|
| Somebody affected learns of the plan before they are told | Shut out of everything; somebody named on a plan can't be added to it | Somebody listed can tell them. A second account under another name is not recognised. **Business to complete** |
| Somebody is chosen unfairly | None: the app counts days and does not judge a decision | **Business to complete** (fair selection, and legal advice) |
| Somebody looks without need | A log for each plan that the people listed can't change | **Business to complete** (who checks) |
| Pictures of the screen, paper copies, email outside the app | None | **Business to complete** |
| A request for data reveals the plan | The person who answers requests is not told by the app | **Business to complete** (your procedure) |

## 7. Before you switch it on

- [ ] This assessment completed and signed off.
- [ ] Staff privacy notice updated.
- [ ] "Handle cases" given only to those who need it.
- [ ] Keeping time chosen.
- [ ] A solicitor named who checks each plan.

## 8. Sign-off

| | |
|---|---|
| Measures approved by | **Business to complete** |
| Remaining risks accepted by | **Business to complete** |
| Adviser's view | **Business to complete** |
| Date | **Business to complete** |
