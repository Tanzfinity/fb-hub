# Accident record: data protection impact assessment (template)

**For the business to complete and sign off.** Taventra provides the controls described here; it does not carry out, approve or certify your assessment. The accident record stays switched off until somebody with HR access, signed in with two steps, records the date of your own DPIA in HR set-up.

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

Why a DPIA: the record says how somebody was hurt. That is health data.

## 2. What is collected

| Data | Where it is kept | Category |
|---|---|---|
| Day, time, place, what happened, the injury, first aid, hospital | Protected store (`private.hr_accidents`) [V] | **Health data** |
| Name and job of the person hurt, including guests and visitors | Protected store [V] | With the above, health data |
| Days off, and what was decided about reporting to HSE | Protected store [V] | **Health data** |
| Earlier words after a correction | Protected store; not overwritten [V] | **Health data** |
| "What needs making safe?" | The ordinary issue, read by managers. The form asks for no names and nothing about the injury | Ordinary, if staff follow the hint |

## 3. Why it is collected

- Purpose: to keep the accident record an employer must keep, make the place safe, and decide about reporting. **Business to complete** (any other purpose).
- Lawful basis (Article 6) and condition for health data (Article 9): **Business to complete**, with advice.
- How staff and guests are told: **Business to complete** (staff and guest privacy notices).

## 4. Who sees it

| Who | What they can see | Control in Taventra |
|---|---|---|
| People with HR access and two-step sign-in, at their properties | The records | [V: `hr_accidents_test.sql`] |
| The person hurt, if they have an account | Their own record, not the reporting decision's working | [V] |
| The person who wrote it down | Can't open it again after sending | [V] |
| Managers of the issue | Only what needs making safe | [V] |
| The HR access log | Who opened or changed a record, and when; not whose record or what it says | [V] |

## 5. How long it is kept

The number of months in HR set-up, never less than 3 years after the entry [V]. A nightly job deletes it, unless a colleague's records are being kept for a claim [V]. The app can't keep a guest's or visitor's record longer in this way: export it in time [V]. Your period and reason: **Business to complete**. A child's claim can come much later: take advice [A].

## 6. Risks and controls

| Risk | Control in Taventra [V unless marked] | What remains, and your steps |
|---|---|---|
| Health details spread in the team | Kept out of the issue, notices and lists for managers | Somebody types them in the issue box. **Business to complete** (tell staff) |
| A report to HSE is late or missed | HR sees a date to decide by when what was written matches what usually has to be reported | The app sends nothing and doesn't decide. **Business to complete** (who checks, and how often) |
| The record is wrong | The person sees their own record; corrections keep the earlier words | **Business to complete** |
| Kept too long | Nightly deletion | **Business to complete** |

## 7. Before you switch it on

- [ ] This assessment completed and signed off.
- [ ] Privacy notices updated.
- [ ] Somebody named who decides about reporting to HSE, and a second for when they are away.
- [ ] HR access given only to those who need it, with two-step sign-in.
- [ ] Keeping time chosen.

## 8. Sign-off

| | |
|---|---|
| Measures approved by | **Business to complete** |
| Remaining risks accepted by | **Business to complete** |
| Adviser's view | **Business to complete** |
| Date | **Business to complete** |
