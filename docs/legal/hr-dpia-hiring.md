# Hiring: data protection impact assessment (template)

**For the business to complete and sign off.** Taventra provides the controls described here; it does not carry out, approve or certify your assessment. Hiring stays switched off until somebody with HR access, signed in with two steps, records the date of your own DPIA in HR set-up.

_Template version 1, 29/12/2026. Evidence tags: [V] checked in Taventra's code and tests, [A] assumption for your adviser to confirm._

---

## 1. About this assessment

| | |
|---|---|
| Business (controller) | **Business to complete** |
| Properties covered | **Business to complete** |
| Person responsible | **Business to complete** |
| Data protection officer or adviser consulted | **Business to complete** |
| Date of sign-off and review date | **Business to complete** |

Why a DPIA: people who don't work for you send personal details through a public page, and what is written about them decides whether they get a job.

## 2. What is collected

| Data | Where it is kept | Category |
|---|---|---|
| Name, email, phone, first possible day, answers to your questions | Protected store (`private.hr_applicants`, `private.hr_applications`) [V] | Ordinary, unless the person writes something sensitive |
| "Can you work in the UK?" (their own answer, not a check) | Protected store [V] | Ordinary; can hint at nationality |
| A CV or letter (PDF, optional) | Private file store; no public address [V] | Can hold **anything**, including health or a picture |
| How they heard about the job, with the name of a colleague or website if given | Protected store [V] | Ordinary |
| Interview scores and notes, the decision and its reason | Protected store [V] | Opinion about a person; they can ask to see it |
| Offer: pay and first day | Protected store [V] | Ordinary |
| New starter's papers for the right-to-work check | Private file store [V] | Identity documents |

The form asks people not to send their age, health, religion, family or bank details. It never asks for a date of birth.

## 3. Why it is collected

- Purpose: to choose somebody for a job and to be able to explain the choice. **Business to complete** (any other purpose).
- Lawful basis (Article 6), and a condition if sensitive details arrive (Article 9): **Business to complete**, with advice.
- Keeping details for other jobs: only when the applicant ticks it, for 12 months, and they can take it back with their link [V].
- How applicants are told: the job form and your own privacy notice. **Business to complete** (address of the notice).

## 4. Who sees it

| Who | What they can see | Control in Taventra |
|---|---|---|
| People who may hire, with two-step sign-in, at their places and departments | Applicants, files, notes, offers | [V: `hr_applicants_test.sql`] |
| Somebody asked to interview | Only that applicant's answers, and their own score sheet until they give it | [V] |
| People with HR access | A new starter's papers | [V: `hr_hired_test.sql`] |
| The applicant, with their link | Where their first application stands. Not notes or scores | [V: `hr_apply_test.sql`] |
| A colleague who applied | Nothing about that vacancy, unless nobody else could hire for it | [V] |
| The HR access log | Who opened a file or changed something, and when; not what it says | [V] |

## 5. How long it is kept

The number of months in HR set-up, counted from the decision or, without one, from the end of the vacancy. The form tells the applicant the number; making it longer later doesn't change what they were told [V]. Somebody never decided is deleted after at least 12 months without a step [V]. A nightly job deletes details and files, unless they are being kept for a claim. Numbers without names stay. Papers of a new starter that nobody checked are deleted after 90 days [V]. Your period and reason: **Business to complete**; ask about the time limits for claims to a tribunal [A].

## 6. Risks and controls

| Risk | Control in Taventra [V unless marked] | What remains, and your steps |
|---|---|---|
| Unfair treatment | No ready-made question about a protected matter, a warning on your own questions, the same score sheet for everybody, others' scores hidden until you give yours | People decide. **Business to complete** (training, adjustments for disabled applicants) |
| A computer decides | Nothing is added up, ordered, filtered or refused by the app | Don't use another tool to do it without a new assessment |
| Strangers misuse the public page | A check for each sending, limits for each day, the same answer for unknown pages | A flood can fill the day's limit. **Business to complete** (a phone number on the page) |
| A harmful file | PDF only, checked by its content; kept private | Files are **not** scanned for viruses. **Business to complete** (protection on your computers) |
| Somebody else gets the link | The link shows only the stage, never notes; only a fingerprint of it is stored | **Business to complete** |
| Notes that shouldn't be written | A line at every note says that the applicant can ask to see it | **Business to complete** (tell interviewers) |
| Kept too long | Nightly deletion | Copies you printed or saved elsewhere. **Business to complete** |

## 7. Before you switch it on

- [ ] This assessment completed and signed off.
- [ ] Your privacy notice covers applicants, and its address is on the job page.
- [ ] Your own questions read by somebody who knows equality law.
- [ ] People who hire and interview told what they may ask and write.
- [ ] Somebody named who checks the right to work of everybody, in the same way, before the first day.
- [ ] Keeping time chosen.

## 8. Sign-off

| | |
|---|---|
| Measures approved by | **Business to complete** |
| Remaining risks accepted by | **Business to complete** |
| Adviser's view | **Business to complete** |
| Date | **Business to complete** |
