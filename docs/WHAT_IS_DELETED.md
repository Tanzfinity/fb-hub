# What Taventra Hub deletes by itself

Every automatic clean-up, read from the functions behind the scheduled jobs on 01/01/2027 [V]. `supabase/tests/clean_ups_listed_test.sql` compares the tables below with the code and fails when a clean-up is missing. Customers read the short version in Help, "How long records are kept". Demos are left out: an ended demo goes as a whole.

**The rule:** a business's own records stay until the business chooses otherwise. Anything else needs a reason here, and the owner's yes.

## 1. At a time the business chooses

| What | Starts at | Shortest and longest | Job |
|---|---|---|---|
| Pay runs and the requests in them | 72 months | 72 to 120 | `hr-retention` |
| Contracts, signed letters, goals, one-to-ones, feedback, development, successors, benefits, staff documents | 72 months after the person leaves | 12 to 120 | `hr-retention` |
| Cases; plans for changes | 72 months after closing | 6 to 120 | `hr-retention` |
| Tips records; accident records | 36 months | 36 to 120 | `hr-retention` |
| Right-to-work copies | 24 months after the person leaves | 24 to 120 | `hr-retention`, `staff-documents-sweep` |
| Questions to HR | 24 months | 1 to 120 | `hr-retention` |
| Survey answers (totals) | 12 months | 1 to 120 | `hr-retention` |
| Applicants | 7 months | 1 to 24 | `hr-retention` |
| Online event enquiries (a booking keeps its own details) | 12 months | 3 to 36 | `ev-enquiries-purge` |
| Names and contact details of spa guests (the visit stays), and blocked spa time | 24 months | 1 to 84 | `spa-consult-purge` |
| Spa consultation answers and the decision note | chosen when consultations are switched on | 1 to 120 | `spa-consult-purge` |

A hold on one person's HR records stops the HR lines above for that person. Food safety records are never deleted at night: somebody with `food_safety.manage` sets a time and presses the button.

## 2. At one time for everybody: the business can't change it

| What | When | Why |
|---|---|---|
| A deleted person, with their rota, time and pay records in that business | 10 years after they were deleted, later if a hold is open | Data protection: not for ever |
| **Refusals log and the 86 list** | 12 months | Descriptions of guests |
| **A new starter's plan and check-ins** | About 15 months after the start, or 12 after leaving; at once if the start date is empty | Notes about a person |
| Clock-in photos (the time stays) | 60 days | Photos of faces |
| Who owned a lost item (the item stays) | 90 days after it is closed | Details of guests |
| Event drafts, and proposals and contracts nobody accepted | 12 months after the event | Accepted versions and issued invoices stay |
| Enquiries marked as spam | 30 days | |
| Names on the spa waiting list | 30 days after the day | Details of guests |
| Thank-yous and activities | 365 days; who is coming, 28 days | Names of colleagues |
| Who answered a survey, and single answers | When the survey is counted | The promise made to the people who answer |
| Questions to the Manager Assistant | 90 days | Shown in its settings |
| Files for a partner company | Who was in them 12 months, the record of the file 6 years | |
| What came in from a partner company | 3 months after it is decided, 6 months at most | |

**Open question for the owner (01/01/2027):** the two lines in bold. A licensing review can ask for older refusals, and a claim can need a new starter's check-ins. Recommended: let each business choose, starting at the same 12 months.

## 3. The app's own notes, and figures it works out again

Nothing a person typed: sign-ins to other systems and sync logs (`integrations-purge`, `pms-purge`, `pms-sync`), finished background work (`purge-jobs`), faults (`purge-app-faults`), assistant run logs (`purge-ai-core`, `close-stale-ai-runs`), checks of official sources (`reg-monitor-purge`), weather older than 14 days (`weather-sync`), sent shift reminders (`shift-notices`), wrong reference numbers typed for a report (`hr-case-morning`), the state of alerts that are over (`action-escalations`), free spa times worked out for the website (`spa-consult-purge`), figures that are worked out again at once (`fin-cash-check`, `metrics-nightly`, `metrics-jobs`), rows moved to their month (`business-events-partitions`), the list of files already deleted (`staff-documents-sweep`).

## 4. What is never deleted by itself

Rotas and timesheets, checklists, tasks, handovers, SOPs, allergens, food safety, maintenance, audits, stock, events, issued invoices and payments, bills, daily closes, finance, budgets, hotel figures (since 20270205100010; they were deleted after 400 days before), licences, and the audit log.

A real business, a property and a person's place in a business can't be deleted at all, by a mistake in our code either: SECURITY.md, "Nothing is deleted by accident".

## 5. Adding a clean-up

1. Ask who chooses the time. A business's own record needs a setting, or the owner's yes.
2. Check whether a law says how long to keep it.
3. Add it here, to `clean_ups_listed_test.sql` and to the Help guide.
