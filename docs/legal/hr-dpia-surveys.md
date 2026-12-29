# Staff surveys without names: data protection impact assessment (template)

**For the business to complete and sign off.** Taventra provides the controls described here; it does not carry out, approve or certify your assessment. Surveys stay switched off until somebody with HR access, signed in with two steps, records the date of your own DPIA in HR set-up.

_Template version 1, 29/12/2026. Evidence tags: [V] checked in Taventra's code and tests, [A] assumption for your adviser to confirm._

---

## 1. About this assessment

| | |
|---|---|
| Business (controller) | **Business to complete** |
| Properties covered | **Business to complete** |
| Person responsible | **Business to complete** |
| Data protection officer or adviser consulted | **Business to complete** |
| Were staff asked what they think | **Business to complete** |
| Date of sign-off and review date | **Business to complete** |

Why a DPIA: the employer asks its own staff for opinions, and staff rely on not being recognised. Whether the answers are still personal data depends on whether anybody could lead one back to a person: treat them as personal data until your adviser says otherwise [A].

## 2. What is collected

| Data | Where it is kept | How long |
|---|---|---|
| Who was asked, and whether they answered. No time | Protected store (`private.hr_survey_done`) [V] | "Whether they answered" until the survey is over; the list until 14 days later [V] |
| Answers: one row for each survey, holding the numbers of each choice | Protected store (`private.hr_survey_answers`) [V] | Totals are kept; numbers for each group until your keeping time [V] |
| Written answers, if you switch them on, in mixed order | The same row [V] | Until your keeping time [V] |
| Who sent, ended or took back a survey | HR access log [V] | As the log |

There is no row, number or time for one person's answers [V: `hr_surveys_test.sql` compares every table before and after one answer].

## 3. Why it is collected

- Purpose: to learn how work is for a group, not for a person. **Business to complete** (any other purpose).
- Lawful basis (Article 6): **Business to complete**, with advice.
- The app tells HR not to ask about health, religion, politics or a union. If you do, Article 9 applies: **Business to complete**.
- How staff are told: the survey page says what is kept and what can't be promised [V]. Your privacy notice: **Business to complete**.

## 4. Who sees it

| Who | What they can see | Control in Taventra |
|---|---|---|
| HR with two-step sign-in, for surveys of their properties | While it runs: how many had answered by the last night. From the day after the last day: totals, groups and written answers | [V] |
| Managers without HR access | Nothing | [V] |
| The person | The questions; afterwards only that they answered | [V] |
| People with direct access to the database (Taventra and its hosting provider) | The tables above | See the risks. **Business to complete** (contract with Taventra) |

## 5. Risks and controls

| Risk | Control in Taventra [V unless marked] | What remains, and your steps |
|---|---|---|
| Few answers show who said what | No results under 5 answers (you can choose more); fewer than that are deleted unread. A survey can't be sent to fewer people | If everybody answers the same, everybody's answer is known |
| One group taken from the total, or one survey from another | One way of grouping, chosen by the app; a group that is too small is joined with the next smallest. Nobody is asked twice within 14 days. People who can read results are not asked | HR can still know things from elsewhere |
| Watching the count while somebody answers | Counted once a night; no results before the end, also when it is ended early | |
| The order or time gives somebody away | No time is kept; written answers are mixed again with every answer | **Business to complete**: don't stand beside people while they answer |
| Somebody is recognised by their words | Written answers start off; the page warns | Read them for what they say, not for who. **Business to complete** |
| Made-up accounts are asked, so that only one real person is left | Creating people is logged | The app can't tell a made-up account from a real one. **Business to complete** (who may invite people) |
| Somebody who runs the database, or keeps its backups, compares it before and after an answer | Few people can; the app has no such page; the survey page says so | This can't be prevented by the app. [A] Ask Taventra who has this access and how long backups are kept |
| Technical records of the hosting companies show who used the page, and when | Not shown to the employer in the app; the page says so | [A] |
| People feel they have to answer | No reminders and no list of who hasn't | **Business to complete** (say it is a choice) |

## 6. Before you switch it on

- [ ] This assessment completed and signed off.
- [ ] Privacy notice updated.
- [ ] Decided whether written answers stay off.
- [ ] Decided what happens with the results, and when staff hear about them.
- [ ] Keeping time chosen.

## 7. Sign-off

| | |
|---|---|
| Measures approved by | **Business to complete** |
| Remaining risks accepted by | **Business to complete** |
| Adviser's view | **Business to complete** |
| Date | **Business to complete** |
