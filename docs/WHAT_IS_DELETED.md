# What Taventra Hub deletes by itself

Every automatic clean-up, read from the functions behind the scheduled jobs on 01/01/2027 [V]. `supabase/tests/clean_ups_listed_test.sql` compares the tables below with the code and fails when a clean-up is missing. Customers read the short version in Help, "How long records are kept". Demos are left out: an ended demo goes as a whole.

**The rule:** a business's own records stay until the business chooses otherwise. Anything else needs a reason here, and the owner's yes.

## 1. At a time the business chooses

| What | Counted from | Starts at | Shortest and longest | Job |
|---|---|---|---|---|
| Pay runs and the requests in them | the pay run | 72 months | 72 to 120 | `hr-retention` |
| Contracts, signed letters, goals, one-to-ones, feedback, development, benefits, staff documents | leaving | 72 months | 12 to 120 | `hr-retention` |
| Cases; plans for changes | closing. One case or plan can have a longer time of its own. A plan closes by itself when everybody who could open it has gone | 72 months | 6 to 120 | `hr-retention` |
| Tips records | the day they were paid | 36 months | 36 to 120 | `hr-retention` |
| Accident records | the day they were written down | 36 months | 36 to 120 | `hr-retention` |
| Checked right-to-work copies | leaving | 24 months | 24 to 120 | `hr-retention`, `staff-documents-sweep` |
| Questions to HR (a removed one goes the next night) | the last message | 24 months | 1 to 120 | `hr-retention` |
| A survey's written answers and its split by group. The totals stay | its end | 12 months | 1 to 120 | `hr-retention` |
| Applicants. Without a decision: at least 12 months after the last step | the decision | 7 months | 1 to 24 | `hr-retention` |
| Online event enquiries (a booking keeps its own details, and the report keeps the count) | the day it came | 12 months | 3 to 36 | `ev-enquiries-purge` |
| Name, contact details, notes and room of a spa guest (the visit stays), and blocked spa time | the visit | 24 months | 1 to 84 | `spa-consult-purge` |
| The description and notes of a refusal (the refusal stays) | the description: the day it happened; each note: the day it was written | 12 months | 3 to 72 | `fnb-retention` |
| A new starter's buddy, check-ins and notes | the end of the first 90 days (from joining, when no start date is entered), or leaving if that is sooner | 12 months: 365 days until a business chooses | 3 to 72 | `ns-purge` |
| Spa consultation answers and the decision note. A new time counts for answers given after it | the consultation | chosen when consultations are switched on | 1 to 120 | `spa-consult-purge` |

**Kept for longer:** a hold on a person ("Kept for longer" in HR set-up) keeps the HR records of that person, and since 20270205100030 also closed cases and plans that name them, and since 20270210100020 their check-ins as a new starter. Surveys aren't about one person, so a hold doesn't change them. Ended holds go after a year.

**Food safety records are never deleted at night.** The owner, or somebody else who may manage the business (`org.manage`), sets a time and presses the button.

## 2. At one time for everybody: the business can't change it

| What | When | Why |
|---|---|---|
| A deleted person: name, email, invitations (also those never accepted), messages to managers that name them, personal details, documents, HR records, the notes and photos about them, and their own comments on tasks and the rota. Section 4 says what stays without the name | 10 years after they were deleted, later if a hold is open or if they are invited back at that moment. **Somebody who has left but was never deleted stays** | Data protection: not for ever |
| Right-to-work papers a new starter sent and nobody has checked | 90 days, or when the person leaves; not sent: 1 day. From 14 days before, My work and the Action Centre remind people who may see them | Copies of passports |
| Who could follow somebody (successors) | The night after that person leaves | No use any more |
| Clock-in photos (the time stays) | 60 days | Photos of faces |
| Who owned a lost item (the item stays) | 90 days after it is closed | Details of guests |
| Event drafts, and proposals and contracts nobody accepted | 12 months after the event | Accepted versions and issued invoices stay |
| Enquiries marked as spam | 30 days | |
| Names on the spa waiting list (the count stays) | 30 days after the day | Details of guests |
| Thank-yous and activities | 365 days; who is coming, 28 days | Names of colleagues |
| Who answered a survey, and single answers; all results of a survey with too few answers | When the survey is counted | The promise made to the people who answer |
| Questions to the Manager Assistant with its answers, what it did and its suggestions | 90 days | Shown in its settings |
| Files for a partner company | Who was in them 12 months, the record of the file 6 years | |
| What came in from a partner company | 3 months after it is decided, 6 months at most; an applicant, the time for applicants | |
| Uploaded files that no record uses | 1 to 2 days | Left over from a cancelled upload |

**Answered by the owner (01/01/2027):** each business chooses how long check-ins of new starters are kept (section 1), and people who may see them are reminded before unchecked right-to-work papers go (the row above).

## 3. The app's own notes, and figures it works out again

Notes of the system: sign-ins to other systems and sync logs (`integrations-purge`, `pms-purge`, `pms-sync`), finished background work (`purge-jobs`), faults (`purge-app-faults`), keys of assistant runs (`close-stale-ai-runs`), checks of official sources (`reg-monitor-purge`), weather older than 14 days (`weather-sync`), sent shift reminders (`shift-notices`), wrong reference numbers typed for a report (`hr-case-morning`), the state of alerts that are over, with the owner and the note of a snooze (`action-escalations`), free spa times worked out for the website (`spa-consult-purge`), sign-ins to accounting software that nobody finished, with their keys (`fin-link-tidy`: 30 minutes after coming back, 1 day at most), figures that are worked out again at once (`fin-cash-check`, `metrics-nightly`, `metrics-jobs`), rows moved to their month (`business-events-partitions`), the list of files already deleted (`staff-documents-sweep`).

**Disconnecting accounting software**, or choosing another split, deletes at once what was read and not used (`private.fin_link_reads`). Disconnecting, or keeping bills in Taventra Hub again, also deletes the bills that were read (`private.fin_link_bills`); a bill that is no longer in Xero, or is paid and dated more than six months back, goes at the next reading. Of a bill that is then only in Xero, its id there, day, total and a mark of the supplier stay (`private.fin_link_left`), without the supplier's name, the number or the account, so that the profit can say which months are without it; they go with the company or the business. Bank balances stay. Figures in use are accounts like those of a spreadsheet and stay. What is known about bills that were sent (`private.fin_link_sends`, `private.fin_link_payments`) also stays, so that none goes twice after connecting again; it goes with the bill. Switching sending off deletes what was waiting and had not set off; disconnecting also deletes the questions that were open, with the bills of Xero that they showed. Nothing is deleted in Xero by disconnecting.

## 4. What is never deleted by itself

Rotas and timesheets, checklists, tasks, handovers, SOPs, allergens, food safety, maintenance, audits, stock, events, issued invoices and payments, bills, daily closes, finance, budgets, hotel figures (since 20270205100010; they were deleted after 400 days before), licences, refusals, the 86 list, and the audit log.

**The figures of reports stay for as long as the business uses Taventra Hub** (owner, 01/01/2027; `reports_stay_test.sql`). When something a report counts has to lose its name, the count stays:

- **A person erased after 10 years** becomes "Former colleague". Their shifts, hours, approved leave, pay rates, role, department, property, start and end dates, shares of tips, spa appointments and "read" ticks stay under a new number that leads to nobody. Their name, contact details, payroll number, job title, notes, photos and documents are gone, and so are leave requests that were refused or never answered. The month of birth stays only for somebody who was under 21 (an apprentice: under 25) on their first day, because the wage cost of those years depends on it. The first day is the earliest of the start date, joining, the first shift, the first clock-in and the first pay rate.
- **In the records of others** (what they approved, signed, wrote, handled or were given) their name becomes "Former colleague" and their number the new one, or nothing. This is the same for somebody who still works in another business on Taventra Hub; the other business doesn't change. In the audit log it stays what was changed and when, but not that it was them: who did it is emptied.
- **Two records keep the name on purpose**, because an approved or issued record doesn't change: who approved an allergen sheet, and the sheets of events as they were issued (the coordinator on them). No number in them, or in the audit log about them, leads to the colleague without a name.
- **Words in a sentence stay.** When a colleague typed the name in a note, a task or a handover, nobody can find that safely by machine. A name of one word (a pet name) is changed only where the person's own number stands next to it: it may also be an ingredient. A name that a colleague here also has stays where no number says whose it is. Somebody who wants such words removed has to ask the business.
- **Event enquiries and the spa waiting list** leave a number per month or day, without the guest.

Without a name is not the same as anonymous: in a small team, a colleague can still guess whose hours they were. Who may see hours and pay doesn't change.

A real business, a property, a department and a person's place in a business can't be deleted at all, by a mistake in our code either: SECURITY.md, "Nothing is deleted by accident".

## 5. Adding a clean-up

1. Ask who chooses the time. A business's own record needs a setting, or the owner's yes.
2. Check whether a law says how long to keep it.
3. Add it here, to `clean_ups_listed_test.sql` and to the Help guide.
