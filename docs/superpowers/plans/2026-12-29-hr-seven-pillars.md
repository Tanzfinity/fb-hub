# HR: the 7 pillars. Design and Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** Approved by the owner on 29/12/2026, with the five recommendations under "Decisions for the owner" (the solicitor's price still needs approval). Being built on separate copies; nothing is live.

**Goal:** Everything missing or partial in the owner's "7 Pillars of HR" picture is in the app before launch, except training courses (out for good) and the work that belongs to other companies (running payroll, pensions, job adverts, health cover), for which the connection points are built.

**Architecture:** New HR tables are in `private` and reached only through `hr_*` / `pay_*` functions, as today (`private.hr_can`, two-step sign-in, access log). Cases have a stricter gate of their own, decided for each case. Signing copies the Events contracts pattern (fixed text, fingerprint, typed name). Approval copies the CAPEX pattern. HR partners use the integrations framework, which today can only read from another system: this plan adds sending.

**Tech stack:** Next.js 16, React 19, Tailwind 4, next-intl, Zod, Vitest, Supabase Postgres 17, private Storage, pg_cron and Edge Functions as used today. No new paid service or package.

**Drawings:** `2026-12-29-hr-seven-pillars-drawings/` (1 hiring; 2 one person; 3 speak up and a case; 4 pay bands and bonuses; 5 staff phone; 6 connections). Sunrise colours, soft 3D cards, no 3D objects.

**Built first by Stage 1 (another task, not planned here):** the menu moves, HR documents page with what is missing, right-to-work check record, reason for leaving and turnover figure, April 2027 minimum wage, revised tips code in the Library, the "not for complaints about people" line on Report an issue. Its final file names win over the ones below.

## What was found in the app first

| Found by reading the code | What this plan does |
|---|---|
| Everything reported in "Report an issue" is read by every manager of that place | A separate Speak up page and case store. Nothing goes through `incident_reports` |
| `private.hr_access_log` is read by anybody with `audit.view`, with names. A case in it would warn the person it is about | Cases have their own log, read only by the people who handle that case |
| Owners hold every permission, so a permission alone can't keep an owner out | A case checks "is this person named in it" before any permission |
| The provider contract has `push: true` as a flag, but no send method; a sync run makes one call and stores counts | Task 24 adds `send` and an outbox |
| `integration_providers.kind` and `integration_connections.kind` know `payroll` and `hr`, not pensions, job boards, applicants or health cover | Both lists are extended by a migration |
| `src/core/integrations/payroll/exporters.ts` refuses to invent a vendor layout without a sample file, and is not used by any page | Kept. The business chooses its own columns; a named layout is added when a sample has been tested |
| The payroll file is worked out each time and never kept, so a bonus could go in twice | A payroll file that is made is kept unchanged ("pay run") |
| Finance holds the tips total by day (`private.fin_day_other`, kind `tips`), no share per worker | The tips record can start from it, when both modules are on |
| First 90 days notes are never seen by the person | One-to-ones are new and shared. The old notes stay as they are |
| The Spa cannot switch consultations on until its DPIA date is recorded | Same gate for cases, accidents, surveys and applicants |
| Invitations are links copied by hand; email is a preview only | Every part below works without email (see the table) |

## Law this rests on (Great Britain)

Read 29/12/2026. **[V]** read on the official page through a page-reading tool, **[S]** search summary, **[A]** our judgement. The full list is in `docs/COMPLIANCE_CHECKLIST.md` after Task 26.

| Rule | Used for | Evidence |
|---|---|---|
| Dismissal claims after 6 months' service from 01/01/2027, no cap; tribunal claims within 6 months since 01/10/2026 | Service reminder; how long applicants' details are kept | [V] acas.org.uk/employment-rights-act-2025 |
| "All reasonable steps" against sexual harassment, third parties too, since 30/10/2026. Acas: more than one way to report, one not the person's manager, a way to report anonymously, anonymous surveys, records | Speak up, surveys | [V] Acas, same page and steps-for-employers-to-prevent-sexual-harassment |
| From 31/01/2027 clauses that stop workers reporting harassment or discrimination can't be enforced | Note on contract templates | [V] Acas, same page |
| Disciplinary and grievance order: facts, letter, meeting with a companion, decision in writing, appeal; "where practicable, different people should carry out the investigation and disciplinary hearing"; appeal by a manager not involved before | Case steps | [V] acas.org.uk, Code of Practice 1 |
| Statement of trade union rights: new workers with their written particulars from 01/01/2027; people employed on that day by 05/04/2027; then every year by 5 April. Standard wording, must not be changed. Electronic delivery allowed; or kept always available with a written notice of where | Task 3 | [V] gov.uk, informing-workers-of-their-right-to-join-a-trade-union. Regulations themselves not read |
| Tips: allocated fairly, paid by the end of the following month; record of all tips and each worker's amount, 3 years; a worker may ask once in 3 months, answer in 4 weeks; policy reviewed at least every 3 years with consultation and an anonymised summary. With an independent tronc the employer must not steer the shares | Task 13 | [V] revised code (from 01/01/2027) paras 30, 34–41, 47–51, 62–66; ERA 1996 s.27J |
| Accidents: over 3 days off is recorded, over 7 days is reported within 15 days, specified injuries "without delay" and by report within 10 days; somebody not at work, when taken from the scene to hospital; records 3 years | Task 7 | [V] RIDDOR 2013 regs 4, 5, 12, Sch. 1 |
| 20 or more redundancies in 90 days at one establishment: consult 30 days, 100 or more: 45 days; tell the Redundancy Payments Service. From April 2027 counted across the whole organisation as well. Award up to 180 days' pay | Task 22 | [V] gov.uk/staff-redundant/redundancy-consultations; Acas |
| Unsuccessful applicants' records: not longer than the time in which a claim can be brought, unless there is a clear reason | Task 17 | [S] ICO recruitment guidance (page blocked here) |
| Electronic signatures can be valid in England and Wales | Task 2 | [S] Law Commission, Law Com 386. Scotland not checked |

## Choices each business makes in HR set-up

One page, `/staff/hr-setup`. Everything that could surprise somebody starts off.

| Choice | Starts as |
|---|---|
| Who receives confidential reports (at least 2 people) and the person outside, by name and phone | Empty. Speak up says "Not set up yet" and shows the Acas help line and the outside person if typed |
| Reports without a name | On, once Speak up is on (decision 1) |
| Our DPIA is done, with its date: one each for cases, accidents, surveys, applicants | Not done. The part stays off |
| Vacancies need approval | On |
| Job page: on or off, text, pictures, what is asked | Off |
| Delete applicants' details after a decision | 7 months (1 to 24) [A] |
| Pay changes need a second person | Off, as today. Bonuses always do |
| Tips: we share them, or an independent tronc operator does; the way of sharing | Not chosen, no tips recorded |
| One-to-ones: how often to remind | No reminder |
| Service reminder, days before six months | 30, on |
| Key figures shown for each position | None |
| Thank-yous: seen by the person only, or the team | The person only |
| Survey: fewest answers before a result is shown | 5 (never lower) |
| Survey: written answers | Off |
| Help lines on the well-being page | Empty |
| How long each kind of record is kept | See "How long things are kept" |

## Who can do what

Four new permission keys. Everything about another person needs two-step sign-in. A person always sees their own without it.

| Permission | Lets a person | Starts with |
|---|---|---|
| `hr.view` | As today, plus letters, benefits, Ask HR, accident details, HR plan, successor notes | Owner, Admin, HR & Payroll |
| `pay.manage` | As today, plus bands, tips, benefit amounts, pay runs, asking for pay changes | Owner, Admin, HR & Payroll |
| `hr.approve` (new) | Approve vacancies, pay changes and bonuses, never one they asked for or their own | Owner, Admin |
| `hr.hire` (new) | Ask for vacancies, see and move applicants for their properties and departments, interview | Owner, Admin, HR & Payroll, General Manager, Department Manager, Head Chef |
| `staff.reviews` (new) | Goals, one-to-ones, key figures and development plans of the people they manage; ask for a bonus for them (no other pay is shown) | As `staff.new_starters` |
| `hr.cases` (new) | Be chosen to handle cases and change plans. Alone it opens nothing: each case lists who may open it | Owner, HR & Payroll |
| `integrations.manage` with `hr.view` or `pay.manage` | Connect an HR partner and choose what is sent | As today |

An interviewer without `hr.hire` can be given one interview: they see that applicant's answers and their own score sheet until the decision.

## Confidential reports and cases: the rules that must hold

1. **Named means shut out.** `private.hr_case_people` lists who a case is about. Every case function first refuses anybody on it, whatever their role, owner included, with the same answer as "no such case". Adding a handler later removes that handler at once.
2. **Somebody else handles it.** The report form leaves out the people named when it lists who can read it. If nobody is left, nothing is sent in the app, the form says so before anything is typed in "What happened?", and shows the person outside and the Acas help line.
3. **No sign of it.** No case number in order, no total, no entry in the HR access log, audit log, search, exports, Manager Assistant, Reports or My work of anybody else. A handler's notice says "Something new for you to read" and nothing more. A blocked action (for example deleting a person who is in a case) must not say why to somebody outside the case.
4. **Nobody can add themselves.** Only a handler adds a handler, from holders of `hr.cases`, and every opening, change and file download is in the case's own log.
5. **Reports without a name** keep no user, device or exact time (day only). The person gets a code once; only its hash is kept. The page says that wording can still give somebody away, and that the hosting company's technical logs exist for a time.
6. **What the app can't promise is written on the page:** a handler can tell somebody, and a person can ask the employer for their data. A subject access request about a case is flagged to its handlers, not to the person who normally answers. The solicitor decides the wording.
7. The person the case is about gets letters on paper or by hand from the handler (print), never through the app.
8. Taventra staff see no case, as for all customer records (checklist 2.11).

## Privacy

| Part | DPIA before real use | Why |
|---|---|---|
| Cases and Speak up | Yes, new | Sex life, health, beliefs or alleged crimes may be written; staff in a weak position |
| Accidents | Yes, new | Health data |
| Surveys | Yes, new (short) | Small teams can be recognised |
| Applicants | Yes, new | Public form, people outside the business |
| Key figures per person | Added to the HR DPIA (1.6) | Watching how people work |
| Goals, one-to-ones, tips, bonuses, benefits, signing | Added to the HR DPIA | Pay and employment records |

- Templates `docs/legal/hr-dpia-*.md` (four) are written like the Spa one; the business fills in and signs its own.
- `hr_pay` and `health` data stay refused by the AI Core. No new table is registered as a tool. No score, rank, match or suggestion about a person is worked out anywhere, by AI or by a sum.
- Never asked: race, religion, health, disability details, criminal record, trade union membership. The form says "Tell us if you need anything changed for the interview" and offers a phone number, not a box.
- Free text about people says: no health details unless this page is for them.

### How long things are kept

Shown in one list in HR set-up, deleted by one nightly job (`hr-retention`, spread as `cron_spread_test` requires). A business can keep things longer than the start, never shorter than the law line. A handler can hold a record for a claim, with a reason.

| Record | Starts as | Never less than |
|---|---|---|
| Applicants not hired | 7 months after the decision [A] | 1 month |
| Tips record | 3 years after the tip was paid | 3 years [V] |
| Accident record | 3 years after the entry | 3 years [V] |
| Right-to-work copy | Employment + 2 years, as today | 2 years [V] |
| Pay runs | 6 years | 6 years [V, minimum wage records, checklist 3.9] |
| Contracts and signed letters, goals, one-to-ones | Employment + 6 years [A] | 1 year [A] |
| Cases | 6 years after closing [A] | 6 months [A] |
| Survey answers | 12 months; the totals stay | None |

Every [A] here is a question for the solicitor.

## How each part works without email

| Part | Today, in the app | Better with email |
|---|---|---|
| Applicant applies | Page shows a private link to see the state of their application | The link and answers arrive by email |
| Interview or offer | The app writes the words; the manager copies them or phones | Sent |
| Hired | Invitation link copied by hand, as today | Sent |
| Contract to sign | Notice and My work, once the person has joined | Sent |
| Everything for staff | Notices, phone alerts and My work | Not needed |

## The menu

Four columns, no page further away than today. Names in bold are new. A person sees only what they may open; ordinary staff see none of the bold ones.

| Rota and time | Team | Growing and listening | Pay and plans |
|---|---|---|---|
| Rota | Staff | **Goals and reviews** | Pay and payroll |
| Week plan | **Hiring** | Skills matrix | **Pay bands and bonuses** |
| Rota set-up | New starters | Qualifications | **Tips** |
| Shift notice | Onboarding steps | **Surveys and activities** | **Benefits** |
| Clock in and out | Contracts and hours | **Cases** | Sickness cost |
| My requests | HR documents | | **HR plan** |
| Timesheets | Joiners and leavers | | HR access log |
| Team requests | | | **HR set-up** |
| Leave and absence | | | |
| Absence report | | | |

- 30 entries at most (21 after Stage 1, 9 new), one click each. Rota and Time become one column so that "Growing and listening" has room.
- Everything else is a tab inside: Vacancies, Job page, Results in Hiring; Career paths and Successors in Goals and reviews; Letters to sign and Union statement in HR documents; Trends, Headcount and Changes in HR plan. HR connections is opened from HR set-up and from Settings, Integrations.
- Accidents stay in Safety & Compliance with Issues. HR audits and policies stay in Audits and SOPs.
- **Staff** find theirs in Me: For me (goals, thank-yous, activities, my tips, my benefits, letters to sign), Well-being, Speak up, Ask HR. Speak up is also linked from Report an issue. It is never on the shared tablet or kiosk.
- Cases shows in the menu to every holder of `hr.cases`, whether or not a case exists, so the menu gives nothing away.

## Left out on purpose

- Training courses and an LMS. Certificates, required qualifications and SOPs already exist.
- Running payroll, paying anybody, pension joining, placing adverts, health cover: other companies.
- Advice on shares, pensions or insurance: the app keeps that a benefit exists and who joined.
- Pay compared by sex, race or age: Taventra doesn't hold those and won't ask. An equal pay check needs a professional.
- Reading CVs automatically, matching, ranking, "fit" or "risk" scores.
- A chat between staff. Replies to a briefing and Ask HR are answered threads.
- Bank details: still not stored (owner's decision, checklist 5.1).

## Global Constraints

- British English, whole pence, DD/MM/YYYY, Europe/London. Missing is never £0.
- Every new table: `private`, RLS on, no grants, functions with `search_path = ''`. Files: private buckets, `{org}/...`, short signed links. `private.storage_purge_queue` learns each new bucket.
- Pay groups under 5 people are hidden, and so is a second group that would give the first away by taking one from the other.
- Nobody approves their own vacancy request, pay change, bonus or one they asked for.
- No amount, reason, name of a case or personal detail in a notice, phone alert, audit entry, search or the Manager Assistant.
- Templates say "A starting point. Have a solicitor check it before you use it." No page says "compliant" or "legal".
- Core never imports from HR. HR reads Finance, Rota, SOPs or Audits only when that module is on, and works without them.
- Migrations: 20270117SSnn00 onwards, SS = stage; one concern each, rollback in `docs/rollback`.

## Review Focus

1. A person named in a case, holding every permission, trying each function, page, file, export, count and notice.
2. The only person with a key: sole owner named in a report, sole approver of a bonus.
3. A bonus or tip paid twice, or lost, when a payroll file is made again.
4. Recognising a person: survey of 6 where 5 answer, pay group that falls from 5 to 4, department results.
5. The public job page: spam, big or harmful files, one business seeing another's applicants, a closed vacancy.
6. A signed contract that changes afterwards, or was signed by somebody else on a shared phone.

## Stages

Each can be published alone, and ends with an independent review, pictures and the owner's yes. Size: S one migration and page, M two or three, L more. At most 4 agents at once.

| Stage | Tasks | Size | The owner sees |
|---|---|---|---|
| A Papers | 1–4 | M | HR set-up; contracts signed in the app; union statement; HR policies and HR audit to start from |
| B Safe to speak | 5–7 | L | Speak up, cases, accident record |
| C Growing | 8–10 | M | Goals, one-to-ones, improvement plan, service reminder, development plans, career paths |
| D Pay | 11–14 | L | Pay runs kept, bands, bonuses, tips shares, benefits |
| E Hiring | 15–18 | L | Vacancies, job page, applicants, interviews, "Hired" starts everything |
| F Listening | 19–20 | M | Thank-yous, surveys, activities, well-being, Ask HR, replies |
| G HR plan | 21–22 | M | HR goals, trends, headcount in the budget, changes |
| H Connections | 23–25 | L | What is sent, practice partner, files both ways |
| I Finish | 26–27 | M | Demo, help, reviews |

A is first because the union statement is due for new workers from 01/01/2027, B because the harassment duty already applies. Until B is live, businesses need another way to report.

---

## Stage A: Papers

### Task 1: HR set-up, retention and the DPIA gate

**Files:** Create `supabase/migrations/20270117010100_hr_setup.sql`, `…010200_hr_retention.sql`, `…010300_hr_permissions.sql`, `supabase/tests/hr_setup_test.sql`, `src/app/app/[orgSlug]/staff/hr-setup/page.tsx`, `src/modules/hr/setup/`. Modify `src/core/permissions.ts`, messages (`permissionGroups`), `menu-map.ts`.

**Produces:** `private.hr_settings` (one row a business, `dpia jsonb` with who and when for each part), `private.hr_retention` (`kind`, `months`), `private.hr_holds`; `hr_setup(p_org) → jsonb`; `hr_save_setup(p_org, p_seen, p_payload)`; `private.hr_part_on(p_org, p_part) → boolean`; `private.hr_purge()`.

- [ ] Failing suite: S1 `hr.view` and two-step; S2 a part can't be switched on without its DPIA date; S3 fewer months than the law line is refused, naming the line; S4 purge removes only what is over, keeps held records, queues files; S5 other business, `anon`, module off; S6 the four keys go to the right starting roles, and no existing custom role gains one.
- [ ] Fail, write, pass. Menu columns as above, with the menu tests. Commit.

### Task 2: Letters and contracts to sign

**Files:** Create `…010400_hr_letters.sql`, `supabase/tests/hr_letters_test.sql`, `src/modules/hr/letters/`, `staff/hr-documents/letters/page.tsx`, `me/letters/[id]/page.tsx`.

**Produces:** `private.hr_letter_templates` (versions), `private.hr_letters` (`membership_id`, `kind` in `contract, change, offer, other`, `content jsonb`, `fingerprint`, `state` in `draft, sent, signed, refused, replaced`, `signed_name`, `signed_at`, `signed_for_by`); `hr_send_letter`, `hr_my_letters`, `hr_sign_letter(p_id, p_seen_fingerprint, p_name)`, `hr_unsigned(p_org)`.

**Rules:** The page to fill in lists the written-statement items [V, gov.uk written statement: probation and benefits included] and says which are empty; it doesn't stop anybody. Signing asks for the password again on a phone not used in the last 10 minutes. A signed letter never changes; a change is a new letter. "I have a question" goes to Ask HR, or to the sender until Stage F. A contract signed on paper is still a file, as today.

- [ ] Failing suite: L1 only the person signs their own, never a manager for them; L2 a different fingerprint is refused; L3 signed content can't change or be deleted before its time; L4 two presses make one signature; L5 the missing-contract list counts a signed letter or a file, and leaves out leavers; L6 no pay in the notice, audit or log; L7 two-step for others, own without; L8 other business.
- [ ] Drawing 5 (right). Print view for both sides. Commit.

### Task 3: Union statement

**Files:** Create `…010500_hr_statements.sql`, `supabase/tests/hr_statements_test.sql`, `staff/hr-documents/union/page.tsx`.

**Produces:** `private.hr_statements` (official text, version, source address, from when; platform data) and `private.hr_statement_given` (`membership_id`, `version`, `how` in `app, paper, post`, `given_on`, `opened_at`); `hr_give_statement`, `hr_statement_list(p_org)`.

**Rules:** The government's words exactly as published; the business can only add what the guidance allows (unions it recognises, up to two contacts each). It goes with a new contract. Existing people: "Not given yet" list with 05/04/2027. Given is not the same as read, and the screen shows both. Unions a person belongs to are never asked.

- [ ] Failing suite: U1 the text can't be changed by a business; U2 a new contract gives it in the same step; U3 the yearly list starts again on 6 April; U4 paper needs a date; U5 a changed union list asks to give it again within a month; U6 staff see only their own.
- [ ] A person copies the published statement in and a second checks it word by word. Commit.

### Task 4: Policy starter pack and HR audit

**Files:** Create `…010600_hr_policy_pack.sql`, `src/modules/hr/policy-pack/*.ts`, `docs/legal/hr-policies/*.md`. Modify `src/modules/audits/constants.ts` (category `people`) with its database check, the SOP list.

- [ ] Eleven short drafts: harassment, bullying, disciplinary, grievance, whistleblowing, equality, sickness, holiday, health and safety, data protection for staff, tips. "Add to our SOPs" makes ordinary **drafts** through the existing functions, so approval, versions and read lists work as today. Never published by itself, never twice.
- [ ] HR audit template (about 25 questions, each with its source). A "No" can make an action, as in other audits.
- [ ] Tests: drafts only; running twice adds nothing; no policy contains "compliant" or "guarantee". Browser checks (360 and 1280 px, light, dark, axe 0). **Review; pictures to the owner.**

## Stage B: Safe to speak

### Task 5: Cases, the closed store

**Files:** Create `…020100_hr_cases.sql`, `…020200_hr_case_files.sql`, `supabase/tests/hr_cases_test.sql`, `supabase/tests/hr_cases_silence_test.sql`.

**Produces:** `private.hr_cases` (`kind` in `harassment, grievance, disciplinary, whistleblowing, other`, `location_id`, `state`), `hr_case_people` (`role` in `about, raised_by, witness`), `hr_case_handlers`, `hr_case_steps`, `hr_case_notes`, `hr_case_files`, `hr_case_log`; `private.hr_can_open_case(p_case) → boolean` (handler, holds `hr.cases`, two-step, **not** `about`); bucket `hr-case-files`.

- [ ] Failing suite: C1 an owner named in a case is refused by every function and gets no row, count or file; C2 naming a handler removes them at once and is refused only if it would leave nobody, saying "Choose somebody else first"; C3 `hr.cases` alone opens nothing; C4 nobody adds themselves; C5 a different person is suggested for the hearing and the appeal, and the record says so when the same one is chosen; C6 every opening and download is logged in the case log only; C7 a closed case is read-only.
- [ ] Silence suite: a fixture with one case about the owner; then the HR access log, audit log, search, export, My work, Action Centre, counts, menu, "Delete this person", role changes and the Manager Assistant's tools give that owner the same bytes as without the case.
- [ ] Commit only when a second reviewer has tried to break C1.

### Task 6: Speak up and the case file

**Files:** Create `…020300_hr_speak_up.sql`, `supabase/tests/hr_speak_up_test.sql`, `me/speak-up/page.tsx`, `staff/cases/page.tsx`, `staff/cases/[id]/page.tsx`, `src/modules/hr/cases/`.

**Produces:** `hr_speak_up_readers(p_org, p_about uuid[]) → jsonb`; `hr_speak_up(p_org, p_payload, p_client_id)`; `hr_my_reports(p_org)`; `hr_report_by_code(p_code)`; `hr_case_message(…)`.

- [ ] Failing suite: R1 any member can send, whatever their role; R2 people named are not offered as readers, and nobody left gives the outside person and stores nothing; R3 without a name no user, device or time of day is stored anywhere, the audit log included; R4 a code opens one report, tries are limited; R5 two sends of one form make one; R6 the reporter sees only messages and the state, no notes or handlers' names beyond the reader they chose; R7 off until two readers and the DPIA date are set.
- [ ] Drawing 3. Default steps follow the Acas order, each business can change them. The draft isn't kept on the phone; "Leave this page quickly" goes to Rota. Dates show as reminders to handlers only. Commit.

### Task 7: Accident record

**Files:** Create `…020400_hr_accidents.sql`, `supabase/tests/hr_accidents_test.sql`, `src/modules/hr/accidents/`. Modify the issue form (type "Accident or injury") and `issues/page.tsx`.

**Produces:** `private.hr_accidents` (`incident_id`, when, where, what happened, person at work or not, name, job, injury, `days_off` in `none, to_3, over_3, over_7, not_known`, `report_choice`, `reported_on`, `reported_how`, `reference`); `hr_accident_prompts(p) → text[]`.

**Rules:** The place and "an accident happened" stay in Issues; name and injury go only to the private record, read by `hr.view` holders, the person who wrote it until sent, and the injured person. The prompt lists what the answers match ("Off for more than 7 days: usually reported within 15 days") with the HSE link. A person ticks "Reported", "We decided it isn't reportable, because…" or "Asking for advice". The app never sends or decides.

- [ ] Failing suite: A1 all details asked by RIDDOR Sch. 1 paras 5–11 and 18–21; A2 issue managers get no name or injury; A3 dates: 7 and 8 days off, the day itself not counted; 15 days from the accident; A4 a visitor taken to hospital prompts; A5 kept 3 years at least; A6 a change keeps the old words.
- [ ] Commit. **Review with a red-team pass on Stage B; pictures to the owner.**

## Stage C: Growing

### Task 8: Goals, one-to-ones, feedback

**Files:** Create `…030100_hr_goals.sql`, `…030200_hr_meetings.sql`, `supabase/tests/hr_goals_test.sql`, `hr_meetings_test.sql`, `src/modules/staff/growing/`, the "Goals and reviews" tab on `staff/[membershipId]`, `staff/goals/page.tsx`, `me/for-me/page.tsx`.

**Produces:** `private.hr_goals` (`level` in `person, team, business`, `supports_goal_id`, `state` in words, no percent), `private.hr_meetings` (`kind` in `one_to_one, review, improvement`, both sides' notes, append-only), `private.hr_feedback`.

**Rules:** People managed come from `private.rls_manageable_members('staff.reviews')`. What is written is seen by both; the page says so above the box. An improvement plan is a review with goals, help offered and dates, seen by the person, the manager and HR only, and never in a list of others.

- [ ] Failing suite: G1 a manager reaches only people they manage, never themselves; G2 the person sees all of it and can add, not change the other side's words; G3 a new manager sees goals and reviews, the old one no longer does; G4 a team goal shows no other person; G5 improvement plans don't show in counts to colleagues; G6 two-step, other business. Commit.

### Task 9: Key figures and the six-month reminder

**Files:** Create `…030300_hr_key_figures.sql`, `supabase/tests/hr_key_figures_test.sql`, `src/modules/staff/growing/figures.ts`.

- [ ] A short list to choose from for each position, only from records the app has: checks done on time, procedures read, certificates in date, issues closed on time, bookings served (Spa), rooms finished (Housekeeping). Shown as "22 of 26", with the days it covers. Left out: lateness, sickness, speed, sales. No order of people, no colour for good or bad.
- [ ] Reminder: in My work of the person's managers, "Leah Morgan reaches six months on 03/02/2027. Have you talked about how it is going?" Uses `memberships.starts_on`. It suggests no outcome.
- [ ] Tests: K1 the person and the manager get the same figures; K2 no records is "No records", never 0; K3 off for a position that hasn't chosen; K4 six months from 31/08 is 28/02 (29/02 in a leap year); K5 no reminder for leavers or without a start date. Commit.

### Task 10: Development plans, career paths, successors

**Files:** Create `…030400_hr_development.sql`, `supabase/tests/hr_development_test.sql`, `staff/goals/paths/page.tsx`, `staff/goals/successors/page.tsx`.

**Produces:** `private.hr_position_skills` (target level per position), `hr_position_paths` (from, to), `hr_development` (`wants_position`, steps, dates), `hr_successors` (`position_id`, `location_id`, `membership_id`, `note`).

**Rules:** Levels are today's three (Learning, Competent, Can train others) and stay in the Skills matrix: a plan never changes one. Only the person says what they would like to be. Successor notes: `hr.view` only; the box says "This person can ask for a copy of what you write".

- [ ] Failing suite: D1 one level list with the matrix; D2 a path can't go in a circle; D3 the person and their manager see the plan, a colleague doesn't; D4 successors never reach line managers or the person's page; D5 a deleted position keeps old plans readable.
- [ ] Drawing 2. Browser checks. Commit. **Review; pictures to the owner.**

## Stage D: Pay

### Task 11: Pay runs and payroll file layouts

**Files:** Create `…040100_pay_runs.sql`, `supabase/tests/pay_runs_test.sql`, `src/modules/hr/pay-run.ts` and test. Modify `staff/pay/`, `src/core/integrations/payroll/exporters.ts`.

**Produces:** `private.pay_runs` (`from`, `to`, `made_by`, `rows jsonb`, `replaces_id`) and `private.pay_run_items` (`run_id`, `source` in `bonus, tips`, `source_id`, unique while not replaced); `pay_make_run`, `pay_runs`, `pay_run_file`; exporter `chosenColumnsExporter(layout)` and `private.pay_file_layouts`.

**Rules:** Making the file keeps it. Making it again replaces the run and takes the same bonuses and tips, so none is lost or doubled. A layout is a list of headings and their order, saved once, with "Copy the headings from a file" (reads headings only). Names shown: "Our own columns", and Sage 50 Payroll or BrightPay only after a sample from that product has been imported there and checked. Xero Payroll had no native hours file in our research [S]: the screen says a connection or a third-party tool is needed.

- [ ] Failing suite: W1 the stored run never changes when hours or rates do, and says "Hours changed since"; W2 the same bonus can't be in two runs; W3 replace moves items; W4 today's blocks (minimum wage, unapproved hours) still stop it; W5 `payroll_checks_test` and `payroll_export` figures unchanged; W6 formulas in names are made harmless; W7 two people at once make one run. Commit.

### Task 12: Bands, bonuses, pay changes, comparison

**Files:** Create `…040200_pay_bands.sql`, `…040300_pay_requests.sql`, `supabase/tests/pay_bands_test.sql`, `pay_requests_test.sql`, `staff/pay/bands/page.tsx`, `src/modules/hr/pay-groups.ts` and test.

**Produces:** `private.pay_bands` (`position_id`, `location_id` or all, `pay_type`, `min_pence`, `max_pence`, `from`), `private.pay_market` (`pence`, `source`, `seen_on`), `private.pay_requests` (`kind` in `bonus, rate`, `pence`, `reason`, steps, `asked_by`, `decided_by`); `pay_ask`, `pay_decide(p_id, p_seen, p_decision, p_note)`.

- [ ] Vitest with drawing 4: £150.00 + £200.00 + £250.00 = £600.00, of which £350.00 can be approved; tips £820.00 + £640.00 + £380.00 = £1,840.00. Middle of 5 and of 6; a group of 4 is hidden; a hidden group can't be worked out from the total.
- [ ] Failing suite: B1 not your own and not one you asked for; B2 changing the amount asks again; B3 no second person with `hr.approve`: it waits and says who could be given the permission (decision 2); B4 an approved rate goes through `pay_set_rate`, minimum wage check included; B5 a line manager sees only bonuses they asked for; B6 a market figure without a source is refused; B7 outside the band is a note, never a block; B8 no amount in notices. Commit.

### Task 13: Tips

**Files:** Create `…040400_pay_tips.sql`, `supabase/tests/pay_tips_test.sql`, `src/modules/hr/tips.ts` and test, `staff/tips/page.tsx`, `me/tips/page.tsx`.

**Produces:** `private.tip_periods` (`location_id`, `month`, `pence`, `source`), `private.tip_shares` (`membership_id` or agency worker's name, `pence`), `private.tip_policies` (SOP version, consulted from and to, summary, review by), `private.tip_requests`; TypeScript `shareTips(total, people, way): { shares, left: 0n }`.

**Rules:** Two set-ups. **We share:** by hours, equally, or by points for each position; the sum is a proposal, a person corrects it with a reason and confirms. **Independent tronc:** only the operator's results are typed or uploaded; Taventra proposes nothing. Odd pennies go one each in a fixed order, so shares always add up. Tips never count towards the minimum wage check.

- [ ] Failing suite: T1 every penny shared; T2 paid-by date is the end of the next month (23/06 gives 31/07); T3 a month can't be confirmed with money left; T4 a worker sees the total and their own share, nobody else's; T5 one request in 3 months, answer due in 4 weeks; T6 kept 3 years from the day the tip was paid, leavers included; T7 policy reminder before 3 years, with the consultation and summary; T8 with Finance on, a total that differs from the daily close is shown, not changed; T9 an agency worker is included. Commit.

### Task 14: Benefits

**Files:** Create `…040500_hr_benefits.sql`, `supabase/tests/hr_benefits_test.sql`, `staff/benefits/page.tsx`, `me/benefits/page.tsx`.

- [ ] `private.hr_benefits` (kind, provider, what, who it is for, link) and `hr_benefit_members` (`state` in `offered, joined, left, declined`, dates; amounts only for `pay.manage`). Health cover keeps joined or not, never a condition or claim. Shares: number and date as a record. Pension: scheme and the date somebody joined; the page says that the pension provider and payroll decide who must join.
- [ ] Failing suite: E1 own only for staff; E2 amounts hidden from `hr.view`; E3 a note box doesn't exist for health cover; E4 other business.
- [ ] Drawing 4. Browser checks. Commit. **Review of money and privacy; pictures to the owner.**

## Stage E: Hiring

### Task 15: Vacancies

**Files:** Create `…050100_hr_vacancies.sql`, `supabase/tests/hr_vacancies_test.sql`, `src/modules/hr/hiring/`, `staff/hiring/page.tsx`.

**Produces:** `private.hr_vacancies` (`position_id`, `location_id`, `department_id`, `places`, hours, pay from and to, `why` in `new, replaces`, `state` in `asked, sent_back, open, filled, closed`, `authors`), `hr_ask_vacancy`, `hr_decide_vacancy`.

- [ ] Failing suite: V1 a department manager only for their departments; V2 not your own request; V3 more places needs approval again; V4 filled when all places are; V5 pay shown on the job page only if chosen; V6 who is being replaced is never public. Commit.

### Task 16: Job page and application form

**Files:** Create `…050200_hr_job_page.sql`, `…050300_hr_apply.sql`, `supabase/tests/hr_apply_test.sql`, `src/app/jobs/[slug]/`, `src/app/jobs/application/page.tsx`, `supabase/functions/applicant-file/`, `src/modules/hr/hiring/page-text.ts`.

**Produces:** `job_public_page(p_slug)`, `job_public_apply(…, p_challenge, p_signature, p_solution)`, `job_public_status(p_token)`: the only `anon` functions, added to the list in `catalogue_test`; `private.app_settings` `jobs_public` (absent means demo businesses only).

**Rules:** Off for each business until switched on, and for every real business until `jobs_public` is `on`, which waits for hosting that allows commercial use and a limit for each visitor. Asked: name, phone or email, right to work yes or no (no papers), start date, up to 5 own questions, where they heard, one PDF up to 5 MB. The file goes through the Edge Function after the form check, is stored privately, and is downloaded, never opened inside the app. It isn't scanned for viruses, and the download says so.

- [ ] Failing suite: J1 off means the same answer as no such page; J2 closed vacancy or business; J3 the form check is spent once; J4 the same person twice for one vacancy makes one, with the later answers; J5 nothing about others by guessing a link; J6 `anon` reads no table or file; J7 a renamed file that isn't a PDF is refused; J8 the privacy text and the months kept are shown before sending. Commit. Deploying the function waits for the owner.

### Task 17: Applicants, interviews, offers

**Files:** Create `…050400_hr_applicants.sql`, `supabase/tests/hr_applicants_test.sql`, `staff/hiring/[applicant]/page.tsx`.

**Produces:** `private.hr_applicants` (`vacancy_id`, `stage` in `new, shortlist, interview, offer, hired, not_this_time, withdrew`, `source`), `hr_applicant_steps`, `hr_interviews`, `hr_scores` (one sheet a person).

- [ ] Failing suite: H1 property and department limits; H2 another's scores only after giving yours; H3 no total, average or order by score exists in any answer; H4 an interviewer without `hr.hire` sees one applicant until the decision; H5 "Not this time" needs a short reason, seen by `hr.hire` only; H6 deleted with file, scores and steps after the months chosen, counts kept without names; H7 shortening the time applies to people already in, lengthening doesn't; H8 "Keep me in mind" is the applicant's own choice, with its own end; H9 a member of staff who applies can't open the hiring page of that vacancy.
- [ ] Drawing 1. Moving works with keyboard and a menu, not only by dragging. Commit.

### Task 18: Hired, and where people came from

**Files:** Create `…050500_hr_hired.sql`, `supabase/tests/hr_hired_test.sql`. Modify the invitation functions, onboarding, `src/modules/staff/new-starters.ts`.

- [ ] "Hired" in one step: an invitation with position, place and first day; the new-starter form (own details and starter questions through `hr_save_personal`; right-to-work papers uploaded by the person, checked by a person as in Stage 1); onboarding steps; the contract as a draft; the union statement with it. Nothing is sent until a manager presses Send.
- [ ] Sources: job page, job board, told by staff, college or school (with its name), agency, walked in, other. Results: applicants and hires by source, days to fill. Under 5, counts only.
- [ ] Failing suite: N1 a double press makes one invitation; N2 it stops cleanly when the plan's number of people is full; N3 taking back an offer removes the unused invitation and the draft; N4 only details the new starter gave go over, never scores or notes; N5 the uploaded paper is unseen by the hiring manager without `hr.view`. Commit. **Review; pictures to the owner.**

## Stage F: Listening

### Task 19: Surveys

**Files:** Create `…060100_hr_surveys.sql`, `supabase/tests/hr_surveys_test.sql`, `staff/surveys/page.tsx`, `me/survey/[id]/page.tsx`.

**Produces:** `private.hr_surveys` (up to 5 questions, who, until), `hr_survey_done` (person, no time), `hr_survey_answers` (no person, no time, random id), `hr_survey_results`.

- [ ] Failing suite: Y1 no table, log or audit entry joins a person to an answer, order of rows included; Y2 results only after the end date and with 5 answers or more; Y3 a group is hidden under 5, and so is the next smallest when it would give the first away; Y4 a survey sent to fewer than 5 is refused; Y5 written answers off, and shown in mixed order when on; Y6 questions can't change after the first answer; Y7 managers see how many answered, not who. Commit.

### Task 20: Thank-yous, activities, well-being, Ask HR, replies

**Files:** Create `…060200_hr_thanks_activities.sql`, `…060300_hr_questions.sql`, `…060400_briefing_replies.sql`, `supabase/tests/hr_listening_test.sql`, `me/well-being/page.tsx`, `me/ask-hr/page.tsx`. Modify `briefings/[briefingId]`.

- [ ] Failing suite: Z1 the person thanked can hide or delete it; no totals or "most thanked"; Z2 activities show how many are coming, names only to people coming; Z3 no log or count of who opened Well-being; Z4 Ask HR is read by `hr.view` holders and the person, and a complaint can be moved to Speak up by the person, not by HR; Z5 a briefing reply is read by its publisher and the sender only; Z6 each can be switched off.
- [ ] Drawing 5 (left, middle). Browser checks. Commit. **Review; pictures to the owner.**

## Stage G: HR plan

### Task 21: HR goals, trends, headcount

**Files:** Create `…070100_hr_plan.sql`, `…070200_hr_headcount.sql`, `supabase/tests/hr_plan_test.sql`, `staff/hr-plan/page.tsx`, `src/modules/hr/headcount.ts` and test. Modify the Finance budget's wage line ("Use the headcount plan").

- [ ] HR goals are the business goals of Task 8 with `area = people`. Trends for 13 months: turnover (Stage 1's definition), reasons for leaving, absence, contracted and worked hours, days to fill, staff cost for `pay.manage`. Every figure says what it covers; reasons under 5 are shown together.
- [ ] Headcount: positions by month, places planned, in post and open, and the hours. Cost from the middle of the band plus the employer costs Finance already uses. Into a budget only by somebody who may see pay and edit that budget, as a draft; wage lines stay hidden from others as today.
- [ ] Failing suite: P1 no band means "No pay band", not £0; P2 approved vacancies count once; P3 the budget keeps its number when the plan changes, and says so; P4 cost hidden under 5 people; P5 without Finance the page works. Commit.

### Task 22: Changes

**Files:** Create `…070300_hr_changes.sql`, `supabase/tests/hr_changes_test.sql`, `src/modules/hr/changes.ts` and test, `staff/hr-plan/changes/page.tsx`.

- [ ] `private.hr_changes` (`kind` in `redundancy, new_structure, transfer, hours_or_terms, moving, other`), steps with dates, how many people. It opens only to the people listed on it, with the case rules 3 and 4.
- [ ] For redundancy it shows 30 or 45 days from the start of consultation and the notice to the Redundancy Payments Service, with the source and "Have a solicitor check the count and dates". It never says a dismissal can go ahead.
- [ ] Tests: X1 19, 20, 99 and 100 people; X2 from the April 2027 rule the question asks for the whole organisation too (exact day not published: a dated setting); X3 a person affected can't open it by any role; X4 `hr_cases_silence_test` with a change plan. Commit. **Review; pictures to the owner.**

## Stage H: Connections

### Task 23: One common shape

**Files:** Create `src/core/integrations/hr/shape.ts` and test, `docs/integrations/HR_PARTNER_FORMAT.md`, `…080100_hr_partner_kinds.sql`, `…080200_hr_partner_fields.sql`, `supabase/tests/hr_partners_test.sql`.

| Kind | Goes out | Comes in |
|---|---|---|
| `payroll` | Person, payroll number, starter and leaver dates, pay run lines (hours, holiday, bonus, tips) | Received or refused for each person; "pay slip is ready" (date only) |
| `pension` | Person, date of birth, start date, earnings of the period | Joined, left, opted out, with dates |
| `job_board` | Approved vacancy: title, text, place, pay if public, link | Advert is live or ended; applicants |
| `applicant_system` | Approved vacancy | Applicant and stage |
| `health_scheme` | People who chose to join, start and end | Accepted or ended, never a reason |

- [ ] Every field has a key, a plain name, a class (`needed, ordinary, sensitive`) and starts off unless needed. `private.hr_partner_fields` keeps who allowed what and when; changing it needs `integrations.manage`, `hr.view` or `pay.manage`, and two-step. National Insurance, address, birth date and sick days are `sensitive` and allowed one by one. A bank field doesn't exist.
- [ ] The kinds are added to both checks, `INTEGRATION_KINDS`, labels and mocks (`mock_pension`, `mock_job_board`, `mock_applicant_system`, `mock_health_scheme`), all switched off like today's.
- [ ] Failing suite: F1 a field not allowed never leaves, also if the code asks for it; F2 a new version of the shape sends nothing new until allowed; F3 a person with only `integrations.manage` sees the connection, not the people. Commit.

### Task 24: Sending, coming in, trying again

**Files:** Create `…080300_hr_partner_outbox.sql`, `…080400_hr_partner_inbox.sql`, `supabase/tests/hr_partner_send_test.sql`, `src/core/integrations/hr/send.ts` and test. Modify `types.ts` (`send?(ctx, batch): Promise<SendResult>`), `registry.ts`, `runner.ts`, `supabase/functions/integrations-sync/index.ts`.

**Produces:** `private.hr_partner_outbox` (`connection_id`, `subject_kind`, `subject_id`, `what`, `state`, `attempt`, `answer_code`; no values), `private.hr_partner_inbox` (waits for a person to accept), `hr_partner_batch(p_run)` for the server role only.

**Rules:** The values are read at the moment of sending and never stored or logged. Each batch has a key, so a second try can't pay twice. Retries use today's queue and 5 tries. What comes in changes nothing by itself: a person accepts it, except "received or refused". Practice connections send only made-up people from the fixture, never the business's staff, and say Practice everywhere. The platform switch, provider switch and `INTEGRATIONS_*` flags stay the gate.

- [ ] Failing suite: O1 stop halfway, then try again: each line once; O2 one person refused, the rest go; O3 disconnect cancels what waits and deletes the credential; O4 a field taken back between queue and send isn't sent; O5 log, run and error texts hold no value (searched for each fixture value); O6 an applicant coming in follows Task 17's deletion; O7 a practice provider with real staff is refused by the database; O8 a real provider can't be switched on by a business. Commit.

### Task 25: The page and files both ways

**Files:** Create `settings/integrations/hr/page.tsx`, `src/modules/hr/partner-files.ts` and test. Modify `connections-section.tsx`, `docs/ACTIVATION.md`.

- [ ] Drawing 6. "Make a file" and "Bring in a file" use the same shape and the same allowed fields, as CSV and JSON, with a published layout, a version number and an example. A file coming in is shown first (new, changed, not understood), then accepted. Limits: 5 MB, 5,000 rows.
- [ ] Disconnect says what stops, what the partner still holds and that the business must ask them to delete it.
- [ ] Tests: file out and in gives the same records; wrong version, wrong business, repeated rows, spreadsheet formulas. Browser checks. Commit. **Review; pictures to the owner.**

**What can't be real until a partner signs:** any live connection; the partner's own field names, sign-in and limits; proof that a pay file loads; placing an advert; pension or health cover joining. Each one also needs a data processing agreement, a place in the sub-processor list and a security review first (checklist 14.4). No partner is chosen or approached in this plan.

## Stage I: Finish

### Task 26: Demo, help and records

- [ ] Oakmere: 3 vacancies, 14 applicants, goals, a survey with 12 answers, tips for a month that match Finance, 2 contracts to sign. The case is about a made-up person and is opened only from the demo's HR account. Rebuild only when the owner asks.
- [ ] Help guides, one for each new page and one "Speaking up" for staff. CHANGELOG, DATABASE_SCHEMA, ARCHITECTURE decisions, SECURITY (a section for cases), ROADMAP and the shared checklist, COMPLIANCE_CHECKLIST with the law table above, LAUNCH_REMINDERS (DPIAs, `jobs_public`, sample payroll files, partners).

### Task 27: Checks and reviews

- [ ] All SQL suites on 17 and 16, `catalogue_test`, `table_grants_test`, format, lint, typecheck, tests, build. Hiring with 2,000 applicants and Goals with 300 people under 1 second locally.
- [ ] Browser as owner, HR, general manager, department manager, staff, and an owner named in a case: 360 and 1280 px, light and dark, axe 0, no sideways scroll.
- [ ] Three independent reviews: cases and silence; money (runs, bonuses, tips); public page and partners. Each finding gets a test that failed first.
- [ ] Present to the owner. Ask before the live database changes, each Edge Function, publishing and the demo rebuild.

## Finished when

1. All 43 items of the HR check are Have, a connection point, or decided against, each with a page or a line that says why.
2. A person named in a case, holding every permission, can't tell that it exists from anything in the app.
3. No bonus or tip is paid twice or lost, and every tip penny has an owner.
4. No answer to a survey and no pay of a small group can be led back to a person.
5. Nothing about a person is decided, scored or ranked by the app.
6. A business that connects nobody can still do everything with files.
7. No page that exists today is further away than it is now.

## Decisions for the owner

| # | Question | Recommendation |
|---|---|---|
| 1 | May staff report without giving their name? | Yes. Acas suggests it. Each business can switch it off |
| 2 | A business where only one person may approve pay: can that person approve a bonus for somebody else alone, marked "Approved alone"? | No at first, as you asked for a second person. Small pubs may ask for it; it is one setting later |
| 3 | Do cases, accidents, surveys and applicants stay locked until the business records its own DPIA date? | Yes, like Spa consultations |
| 4 | Order: papers and safe reporting before hiring? | Yes: those duties apply now or from 01/01/2027 |
| 5 | Pay a solicitor to check the policy pack, contract template, case pages and keeping times before real businesses use them? | Yes, as one job, with your approval of the price first |

## What a solicitor should confirm before a real business relies on it

The 11 policies and the contract template; signing by typed name, Scotland included; the promise made on Speak up, and data requests about a case; keeping times marked [A]; whether opening the union statement in the app counts as given; the reportable-accident wording; redundancy counts and dates; the four DPIA templates and the Article 9 and 10 grounds.

## What an accountant or payroll professional should confirm

Bonuses and tips in the payroll file and their tax and National Insurance, with and without a tronc; benefits that are taxed; employer costs in the headcount plan; one real import into Sage 50 Payroll and BrightPay.
