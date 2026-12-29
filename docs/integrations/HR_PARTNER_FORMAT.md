# File layout for HR partners, version 1

One layout for every company of a kind. The same columns are used in files (CSV, JSON) and by a provider in `src/core/integrations/providers`. The page "HR connections → File layout" shows it with examples. `src/modules/hr/partners/files.ts` writes and reads it; `shape.test.ts` compares it with the database's own list (`private.hr_partner_shape`), and `files.test.ts` compares it with this page.

**No real company uses this layout yet.** None was chosen, contacted or tested. A company's own import may need other names: that is its provider's work.

## Rules

- There is no column for a bank account, and none may be added.
- A column leaves only when the business allowed it. A column that isn't allowed isn't in the file at all.
- Up to 5 MB and 5,000 rows. UTF-8 (Windows-1252 is also read, because Excel saves it).
- Money is whole pence, time is whole minutes, days are `YYYY-MM-DD`.
- A cell that a spreadsheet would run as a formula starts with an apostrophe in our CSV. It is taken off when the file comes back.
- `person_ref` and `vacancy_ref` are our numbers. Send them back unchanged: nothing is matched by name.

## CSV

Line 1 names the header columns, line 2 holds their values, line 3 names the columns, and the rows follow.

| Header column | Value |
| --- | --- |
| `layout` | `taventra-hr` |
| `version` | `1`. Another version is refused |
| `kind` | one of the kinds below |
| `direction` | `out` from Taventra Hub, `in` in an answer |
| `business` | our number for the business. A file for another business is refused |
| `batch` | our number for what was sent. Needed in an answer from payroll, else it may be empty |
| `from`, `to` | the days it is about, if any |

## JSON

One object with the same header names, `fields` (a list of columns) and `rows` (a list of objects).

## An answer

Received and refused are written at once. Everything else waits until a person accepts it. A row that is there twice, or that came before, is said and changes nothing. A column that isn't in the layout is not read.

## Payroll (`payroll`)

**Goes out**

| Column | What it is | How it is written | Sent |
| --- | --- | --- | --- |
| `person_ref` | Our number for the person | Words | always |
| `name` | Name | Words | always |
| `payroll_number` | Payroll number | Words | always |
| `start_on` | First day | Day, 2026-12-31 | if allowed |
| `end_on` | Last day | Day, 2026-12-31 | if allowed |
| `worked_minutes` | Hours worked | Whole minutes | if allowed |
| `holiday_minutes` | Holiday hours | Whole minutes | if allowed |
| `bonus_pence` | Bonuses | Whole pence, £12.50 is 1250 | if allowed |
| `tips_pence` | Tips | Whole pence, £12.50 is 1250 | if allowed |
| `sick_days` | Days off sick | Whole days | personal, if allowed |
| `ni_number` | National Insurance number | Words | personal, if allowed |
| `home_address` | Home address | Words | personal, if allowed |
| `birth_on` | Date of birth | Day, 2026-12-31 | personal, if allowed |

**Comes in**

| Column | What it is | How it is written | Sent |
| --- | --- | --- | --- |
| `person_ref` | Our number for the person | Words | always |
| `result` | Received or refused | `received`, `refused` | always |
| `reason` | Why it was refused | `no_payroll_number`, `unknown_person`, `missing_detail`, `not_accepted`, `other` | always |
| `pay_slip_on` | Pay slip is ready: the day only, no amounts | Day, 2026-12-31 | if allowed |

## Pension (`pension`)

**Goes out**

| Column | What it is | How it is written | Sent |
| --- | --- | --- | --- |
| `person_ref` | Our number for the person | Words | always |
| `name` | Name | Words | always |
| `start_on` | First day | Day, 2026-12-31 | if allowed |
| `pay_pence` | Pay | Whole pence, £12.50 is 1250 | if allowed |
| `holiday_pay_pence` | Holiday pay | Whole pence, £12.50 is 1250 | if allowed |
| `bonus_pence` | Bonuses | Whole pence, £12.50 is 1250 | if allowed |
| `birth_on` | Date of birth | Day, 2026-12-31 | personal, if allowed |

**Comes in**

| Column | What it is | How it is written | Sent |
| --- | --- | --- | --- |
| `person_ref` | Our number for the person | Words | always |
| `state` | Joined or left | `joined`, `left`, `opted_out` | always |
| `state_on` | From which day | Day, 2026-12-31 | always |

## Job adverts (`job_board`)

**Goes out**

| Column | What it is | How it is written | Sent |
| --- | --- | --- | --- |
| `vacancy_ref` | Our number for the vacancy | Words | always |
| `title` | Job | Words | always |
| `about` | What the job is | Words | always |
| `place` | Property | Words | always |
| `hours` | Hours | Words | if allowed |
| `pay` | Pay, if you show it | Words | if allowed |
| `link` | Your job page, if it is open | Words | if allowed |

**Comes in**

| Column | What it is | How it is written | Sent |
| --- | --- | --- | --- |
| `vacancy_ref` | Our number for the vacancy | Words | always |
| `applicant_ref` | Their number for the applicant | Words | if allowed |
| `name` | Name | Words | if allowed |
| `email` | Email | Words | if allowed |
| `phone` | Phone | Words | if allowed |
| `advert_state` | Advert on show or ended | `live`, `ended` | if allowed |
| `advert_on` | Advert: from which day | Day, 2026-12-31 | if allowed |

## Applicants (`applicant_system`)

**Goes out**

| Column | What it is | How it is written | Sent |
| --- | --- | --- | --- |
| `vacancy_ref` | Our number for the vacancy | Words | always |
| `title` | Job | Words | always |
| `about` | What the job is | Words | always |
| `place` | Property | Words | always |
| `hours` | Hours | Words | if allowed |
| `pay` | Pay, if you show it | Words | if allowed |
| `link` | Your job page, if it is open | Words | if allowed |

**Comes in**

| Column | What it is | How it is written | Sent |
| --- | --- | --- | --- |
| `vacancy_ref` | Our number for the vacancy | Words | always |
| `applicant_ref` | Their number for the applicant | Words | if allowed |
| `name` | Name | Words | if allowed |
| `email` | Email | Words | if allowed |
| `phone` | Phone | Words | if allowed |
| `stage` | New, shortlist or interview | `new`, `shortlist`, `interview` | if allowed |

## Health cover (`health_scheme`)

**Goes out**

| Column | What it is | How it is written | Sent |
| --- | --- | --- | --- |
| `person_ref` | Our number for the person | Words | always |
| `name` | Name | Words | always |
| `joined_on` | Day they joined | Day, 2026-12-31 | always |
| `left_on` | Day they left | Day, 2026-12-31 | always |

**Comes in**

| Column | What it is | How it is written | Sent |
| --- | --- | --- | --- |
| `person_ref` | Our number for the person | Words | always |
| `state` | Joined or left | `accepted`, `ended` | always |
| `state_on` | From which day | Day, 2026-12-31 | always |
