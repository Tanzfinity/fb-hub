# Taventra Hub roadmap

What is left to do, ticked off as we go. The same list is on the shared checklist page; Claude keeps both in step. Updated 24/12/2026.

## Your decisions

- [x] Approve how the Operational Health score is worked out (You): approved as proposed 09/12/2026.
- [x] Answer the five housekeeping design questions (You): From the Housekeeping & Rooms design draft. (15/12/2026)
- [x] Decide how Spa & Wellness consultation data is stored (D-P4) (You): decided 15/12/2026, protected store on the HR & Pay pattern after a DPIA (see the Spa design doc). Wellness data is sensitive: consent and privacy controls first.
- [ ] Decide what to do with the training leftovers (D-P6) (You): A "training" certificate source and the rota's training-shift flag.
- [ ] Send your workplace's function sheet (You): So the Events function sheet can match it exactly.
- [x] Approve role workspaces and leave by contract (You): Approved by the owner 09/12/2026.
- [ ] Re-check Maintenance, Audits, Stock and Events (7A–7D) (You): Approved "for now"; you said you would come back to them.
- [ ] Re-check Assistant, security review and help guides (8A, 8B, 8D) (You)
- [ ] Approve the legal page drafts (8E) (You): Needed before any legal page goes on the website.
- [ ] Re-check rota R1–R6 and gaps G1–G6 (You)

## Product areas to build

- [x] Glass area tiles, choosable header backgrounds and new sign-in page, part 1 (Claude): Done 09/12/2026.
- [x] Header background part 2: save the choice to the person's account and upload your own photo (Claude): done 09/12/2026.
- [x] Spa & Wellness v0 (Claude): After the storage decision (D-P4). Design approved 15/12/2026 (`docs/superpowers/specs/2026-12-15-spa-wellness-design.md`); plan approved 15/12/2026 (`docs/superpowers/plans/2026-12-15-spa-wellness-v0.md`). Built 16/12/2026; migrations applied to the live database 16/12/2026 (owner approval), live suites green; e2e and browser checks passed 16/12/2026. Done 16/12/2026.
- [x] Spa booking system, Phase 1: staff bookings (Claude, live 22/12/2026): Design approved 21/12/2026 (`docs/superpowers/specs/2026-12-21-spa-booking-design.md`); plan `docs/superpowers/plans/2026-12-21-spa-booking.md`. Opening hours and closures, room capacity, equipment, turnover, prices with VAT, packages, multi-guest and couples bookings, thermal sessions, gift vouchers, waitlist, room-charge list, guest data retention and reports. `spa_booking_test.sql` 51/51.
- [x] Spa booking system, Phase 2: public online booking (Claude): live 23/12/2026, off until a spa switches it on. On each business's own website, no sign-in and no card payment. Plan `docs/superpowers/plans/2026-12-23-spa-online-booking.md`.
- [ ] Spa online payments (Claude, then you): card guarantee, deposit or full payment through each business's own Stripe account. Plan `docs/superpowers/plans/2026-12-23-spa-online-payments.md`, approved 23/12/2026; being built in Stripe test mode on a separate branch. Needs you later: a Stripe account and test keys.
- [ ] Housekeeping: finish and switch on (Claude): v0 is built and switched off; finish after your answers. Finish built and applied to the live database 15/12/2026; switch it on per business when wanted.
- [x] Operational Health score (Claude): built, tested and added to the live database 09/12/2026.
- [x] Operational Health speed (Claude): fixed by Action Centre speed part 2 (09/12/2026); on live the score now takes 70–300 ms on a new connection and about 25 ms after, down from about 0.5 s. No further change needed.
- [x] Action Centre speed, part 1 (Claude): permissions and modules worked out once per load; on the live database 09/12/2026. No visible change on live in one timing; the rest of the cost is in the table rules.
- [x] Action Centre speed, part 2 (Claude): the eight access-rule helpers keep their query plans (PL/pgSQL); on the live database 09/12/2026. Action Centre on live about 170 → 80 ms for repeat calls, 730 → 210–240 ms for the first call.
- [x] Redesign rounds 3 and 4 (Claude): domain menu, glass sidebar, glossy buttons, full width, customisable Overview, Restaurant, Kitchen and Bar & drinks pages; built 11/12/2026 on `claude/mint-redesign`, not deployed.
- [x] Area dashboards Phase 1 (Claude): each area opens its own dashboard, sections as tabs, sidebar lists areas only; built 11/12/2026 on `claude/mint-redesign`, not deployed.
- [x] Area dashboards Phase 2 (Claude): figures per area, Overview cards by area, Intelligence dashboard, area filter in the Action Centre; built 11/12/2026 on `claude/mint-redesign`, not deployed.
- [x] Calmer colours across the app, Option A (Claude): done 12/12/2026; cards, tabs, pills and icon holders in white, grey and navy; menu, rota and urgent red unchanged.
- [x] Easier to use, Phase A1 (Claude): done 17/12/2026. Seven header areas (Events on its own, Regulatory inside Safety & Compliance), Overview and Today as home tabs, up to six personal pins, recent pages in the jump box; demo Events department (green on the rota). Plan `docs/superpowers/plans/2026-12-17-phase-a-easy-to-use.md`.
- [x] Easier to use, Phase A2: one search for records, settings and help (Claude) — done 17/12/2026
- [x] Easier to use, Phase A3: "+ New" button and breadcrumbs (Claude) — done 17/12/2026
- [x] Easier to use, Phase A4: My work, one inbox (Claude) — done 17/12/2026
- [x] Easier to use, Phase A5: help on every page, setup steps, clearer empty pages, notification settings (Claude) — done 17/12/2026 (migrations applied live 17/12/2026)
- [x] Sunrise look and simpler menus: live 24/12/2026. Design `docs/superpowers/specs/2026-12-23-sunrise-simpler-app-design.md`, plan `docs/superpowers/plans/2026-12-23-sunrise-simpler-app.md`.
- [x] Menus and modules put in order (Claude): done 29/12/2026, live.
- [x] Each business chooses its colours (Claude): done 29/12/2026, live. Design `docs/superpowers/specs/2026-12-29-business-colours-design.md`.
- [x] Sunrise colours on the landing page: live 24/12/2026.
- [x] Sunrise colours on the other public pages (sign-in, help, legal, integrations, demo), the admin pages, spa guest booking and the clock-in tablet: live 24/12/2026.
- [x] Sunrise on the rota grid, the spa diary and the nine Home pictures: live 24/12/2026.
- [x] Spa treatments kept per property when "Who does what" is saved, and clearer Events list on phones: live 24/12/2026.
- [ ] Approve the redesign branch for production (You): Review `claude/mint-redesign`, then say whether to merge and deploy.
- [x] Staff phone app: its own layout, different from the manager's (Claude): added 12/12/2026 at your request. Done 18/12/2026: tabs Today, Rota, Checklists, Me; slim header; Who's on today (boards ST1–ST5).
- [x] Manager phone app, minimal (Claude): added 18/12/2026 at your request; "very important things only". Boards MP1–MP5 approved and built (18/12/2026).
- [x] ~~Move the phone Overview "Customise" button~~ (Claude): no longer needed 18/12/2026; the minimal manager phone app (boards MP1–MP5) removed it.
- [x] Prep list, 86 board and Refusals log for Food & Beverage (Claude): built and live 11/12/2026 (Daily Operations; migrations `20261213002100`–`002600`).
- [ ] Front Office & Guest beyond the hotel figures (Claude)
- [ ] Finance & Commercial (Claude): Part 1 (set-up, sales, bills, accounts from a spreadsheet, profit and loss, budgets, overview and key figures) **live 27/12/2026**, off until a business switches it on. Part 2 (first screens, payments, CAPEX, what the business owns, cash flow) is **live 27/12/2026** too. Part 3 (daily close, gross profit, money held) is **live 29/12/2026**. Next: Part 4 (bills from a photo, delivery check, approval limits) and Part 5 (Xero, then QuickBooks and Sage; plan for Xero approved 31/12/2026; **written and tested with a practice Xero 02/01/2027, not live**: what is left is the go-live list in ACTIVATION.md §9 and the trial with Xero's own demo company). The parts after it are not started.
- [x] Finance Part 4, bills: photo, orders, delivery check, credits, approval by amount (Claude): done, live 30/12/2026. Left: the accountant's answers (COMPLIANCE_CHECKLIST).
- [ ] Guest Intelligence (Claude)
- [x] Regulatory Intelligence (Claude): Information only, never presented as legal advice. R1 (dashboard, Library and Feed screens, item reader, decisions and obligations, licences register with reminders, Action Centre, Console) built 11/12/2026, database applied to live 11/12/2026; R2 (monitoring: Edge Function, queue, sources and first Library batch) built 11/12/2026 and live 11/12/2026 (11 sources passing, 33 Library documents, monitor on, first scheduled runs clean; `reg-monitor` version 3 with the keyword-rule fix deployed 11/12/2026). Done 11/12/2026.
- [x] (11/12/2026) Regulatory Intelligence R3: AI analysis (Claude): Practice analysis and Assistant (Copilot) tools first; live AI analysis only after you approve an AI provider and budget. Written plan for your approval first.
- [x] (11/12/2026) Regulatory Intelligence: second batch of sources and Library (Claude): The six remaining categories (environment, data protection, accessibility, consumer, industry guidance, other) and the gaps from batch one: Food Standards Scotland, HSENI, Welsh and Scottish Government sites, and the Wales, Scotland and Northern Ireland food rules. Each source checked and each Library document approved by you.
- [ ] Group & Enterprise tools for multi-property groups (Claude)
- [ ] Intelligence & Business Strategy (Claude)
- [ ] Switch on live AI answers (Both): After the AI budget and key (paid list).
- [ ] Connect real integration providers (Both): Each needs a partner agreement, credentials and a DPA.

- [x] Console: demos given only by the owner, own workspace or a copy of Oakmere (Claude): done, live 30/12/2026.
- [x] Try both kinds of demo once on the real system, before giving one away (Claude). Done 30/12/2026, except the Console's own buttons, which need the owner's two-step sign-in.
- [x] Put the Finance fix for new demo copies live (`20270122010010`), before giving a copy away. Done 30/12/2026.
- [x] Put the faster Finance overview and the calmer My work of a new business live (`20270123010010`, `20270123010020`). Done 30/12/2026.
- [x] Put the lighter access checks for My work live (`20270124010000`). Done 31/12/2026.
- [ ] Automatic emails: needs a domain and a Scaleway account (owner). Order: password reset and sign-up, a sending queue with a test mode, staff invitations, demo links, spa confirmations, rota notices, invoices.
- [ ] Switch off anonymous sign-ins after the last visitor demo has run out (You).
- [ ] Taventra Console (/admin): first build (Claude): On hold, agreed 10/12/2026; plan page https://claude.ai/artifact/6vuxQ8ccV2695tTqiinC4A. "Request a demo" replaces "Try the demo" (new form fields); personal demo links and free trials of the business's own workspace, each 3–14 days, trials pause at the end with nothing deleted; morning view; lead notes and follow-ups; business details page with trial controls; record of Console changes. Written plan for approval before building.
- [ ] Taventra Console: later ideas (Claude): Sales pipeline, lead sources, account health (counts only), plan prices and payments recorded by hand, banner message, form on/off, limits settings, support tools; automatic emails and card payments need paid services.
- [ ] Turn on two-step sign-in for the Console account (You): Before selling.

## Deferred features

- [x] HR: staff documents (Claude): done 10/12/2026: right-to-work copies, contracts and other documents on the person's profile, HR managers only (two-step sign-in), logged; automatic deletion at the end of retention; "check again" reminders (live 10/12/2026: migrations applied, `storage-purge` Edge Function deployed).
- [x] HR: onboarding steps, contracts and hours, HR documents, joiners and leavers and shift notice in the HR menu; right-to-work check details, reason for leaving, staff turnover (Claude): done 29/12/2026, live 30/12/2026.
- [x] HR: everything from the seven pillars review (Claude): plan `docs/superpowers/plans/2026-12-29-hr-seven-pillars.md`, approved 29/12/2026. Live 30/12/2026: letters and statements, cases and Speak up, accidents, goals and one-to-ones, payroll files, bonuses, **tips** and benefits, surveys and Ask HR, hiring, connections to other companies, HR plan and changes, help guides, demo records.
- [ ] HR partners: choose and sign a first payroll, pension or job advert company (You). Files work without one.
- [x] HR: minimum-wage age checks (Claude): payroll export blocked when an hourly rate is below the minimum for the person's age; warnings when the date of birth or apprenticeship start is missing; on the live database 09/12/2026.
- [x] Rota: young-worker checks, day timeline with split shifts, quick break editing (Claude): under-18 checks from age bands (no dates of birth shown), day view with one row per person and add-another-shift, phone agenda, timesheet break stepper; on the live database 09/12/2026.
- [x] Clock-in tablet: PIN pad, system PINs and photos (Claude): number pad only until a PIN is entered; 4-digit PINs issued by the system with no duplicates, managers can show or reissue them; photo at clock in, breaks and clock out, "No photo" flagged on timesheets; photos deleted after 60 days; on the live database and demo 09/12/2026.
- [ ] Timesheets: day, week and month views per person, approval with the approver's name (Both): on hold until you send a screenshot of how you want it. Agreed 10/12/2026: day / week / month view of each staff member's timesheet; an Approve button per person; pressing Approve first shows "You are approving as {your name}" to confirm (option b), then each line shows "Approved by {name} · date time" ("Approved automatically" for auto-approvals). Who approved and when is already saved by the database.
- [x] Rota: shift reminders (Claude): Needs a scheduled job. Done 10/12/2026.
- [x] Rota: holiday pay for irregular hours (Claude): done 10/12/2026 (52-week average rate in the payroll export; live).
- [x] Budgets: salaried staff costed by the hour; salary in the payroll export (Claude): done 10/12/2026 (live).
- [x] ~~Leave: document uploads~~ (owner decision 10/12/2026): not building. Staff must not upload leave notes or sick notes.
- [x] Allergens: staff "Allergy check" (Claude): done 18/12/2026 (option A, owner approved). Staff tick the customer's allergens (kept only in the page address, nothing stored) and see approved dishes as Contains (with the part and ingredient), May contain, Not confirmed – ask the kitchen (under review or never approved) and "No [allergen] recorded in the approved information, as approved by [name] on [date]". Never "safe" or "free from"; no customer-facing material. No database change.
- [x] Allergens: staff menus (Claude): done 18/12/2026. Managers name lists of dishes (Lunch, Room service…) so staff can narrow the Allergy check to one menu. Migration `20261218100000_allergen_menus` applied to live with owner approval (live: allergen_menus 8/8, catalogue 8/8, table_grants 3/3). Later options: allergy note to the kitchen (health data, needs DPIA); event dietary list checked against event dishes.
- [ ] Allergens: allergy note to the kitchen (option B) (Both): a server writes the customer's allergens on an order note for the kitchen. Health data about a customer, so it needs a DPIA and your decision before any build.
- [x] Allergens: event dietary list checked against event dishes (option C) (Claude, done 18/12/2026, against a staff menu picked on the sheet): guests' dietary needs on an event checked against the event's menu dishes, using the approved allergen records only.
- [x] People: staff import from a spreadsheet (Claude): done 18/12/2026 (CSV or .xlsx, check every row, then send invitation links). Migration `20261218120000_staff_import` applied to live with owner approval (live: staff_import 8/8, catalogue 8/8, table_grants 3/3).
- [x] Approvals: bulk approve (Claude, done 18/12/2026): approve several waiting requests at once, each still checked as if approved one by one.
- [x] Food safety: HACCP plan builder (Claude): done 10/12/2026 (built and tested; live database updated 10/12/2026).
- [x] Food safety: supplier approval (Claude): done 10/12/2026 (built and tested; live database updated 10/12/2026).
- [x] AI readiness sweep (Claude): done 10/12/2026: ten more read-only AI tools, sixteen more business events, DPIA draft; nothing switched on (built and tested; live database updated 10/12/2026).
- [ ] Food safety: probe and sensor integrations (Both): Paid hardware.
- [ ] Stock: till link and purchase orders (Claude)
- [x] Events: online enquiries, contracts, invoices, calendar view (Claude): design approved 25/12/2026, `docs/superpowers/specs/2026-12-25-events-sales-design.md`; four releases. Release 1 (calendar and holds) is live 25/12/2026; release 2 (online enquiries) is live 25/12/2026; release 3 (proposals and contracts) is live 25/12/2026; release 4 (invoices and payment records) is live 25/12/2026. No real business may use the public form, links or invoices until hosting allows commercial use.
- [ ] Photo retention periods for maintenance and audits (Claude)
- [ ] Paging for businesses with over 1,000 people (Claude)

## New ideas (competitor report, 18/12/2026)

See docs/superpowers/specs/2026-12-18-competitor-gap-report.md.

- [x] Takings entry and true labour % of sales (Claude, done 18/12/2026): a quick end-of-day entry of takings and covers per site, so rota, timesheets and reports show labour against real sales without a till link.
- [x] Short-notice shift change tracker (Employment Rights Act 2025) (Claude): from rota history, notice given for each change, changes inside the notice window, 12-week hours report for guaranteed-hours offers. Manager decides; only after the final rules and start date are confirmed. Done 18/12/2026: Rota → Shift notice (rules-agnostic; your own notice window; no payments worked out).
- [x] Sickness cost from day one (Claude, done 18/12/2026): Statutory Sick Pay days and estimated cost per month and site, plus the cost of covering the shift.
- [x] Food waste log (Claude, done 18/12/2026): quick waste entry from the kitchen phone, costed from stock prices, weekly top-5 wasted list.
- [x] First 90 days: keeping new starters (Claude): buddy, manager check-ins at day 7/30/60/90, warning signs from rota data, early-leaver counts. Not training. Personal data check first. Done 18/12/2026.
- [x] Martyn's Law readiness pack (Claude): for venues where 200 or more people may be present (expected spring 2027): capacity check, procedures as SOPs, drills as checklists, reminders. Never says a venue complies. Done 18/12/2026 (standard duty only).
- [x] (18/12/2026) Recipe costing and gross profit per dish (Claude): cost per dish from stock prices and GP %.
- [x] Guest complaint and recovery log (Claude, live 22/12/2026): complaints and requests, the recovery given and its cause; weekly patterns. Feeds Guest Intelligence.
- [ ] Staff app in other languages (Both): translations of the staff screens; needs checked translations.
- [x] Weekly owner summary (Claude, 19/12/2026): Reports → Performance summary (labour %, labour cost, sick days, sickness cost, waste, complaints, missed checks; week, month or year against the period before and last year) and the Overview "Last week" card. The email copy waits until emails exist.

## Paid services

- [ ] Vercel Pro (hosting that allows commercial use) (You): Hobby is personal and non-commercial only.
- [x] Data safety, stage 1 (Claude): live 01/01/2027.
- [x] Eight small ideas, check-in keeping time and right-to-work reminder (Claude): live 02/01/2027.
- [ ] Data safety, stages 2 to 4 (Claude): locked copy, practised restore, "Download everything". Before any real business enters data; needs the choice between A and B, and a Scaleway account.
- [ ] Supabase Pro and a bigger database (You): Backups, no pausing; today's slowdowns come from the free instance.
- [ ] Email provider for invitations and password resets (You)
- [ ] Domain (You)
- [ ] ICO data protection fee (You): £52 a year (£47 by direct debit).
- [ ] Legal review (You): Terms, privacy policy, DPA, cookies, allergen and food safety wording.
- [ ] Penetration test (You): Before scale.
- [ ] AI budget and API key (You): Only if you want live AI answers.

## Settings and company details

- [ ] Supabase sign-in emails still say "F&B Hub" (You): Authentication → Emails, every template.
- [ ] Leaked-password protection (You): Pro plan, or approve the free in-app check.
- [ ] pg_net extension in the public schema (You): Security advisor warning to review.
- [ ] Company email, phone, company number and ICO number on the website (Both): In src/legal/company.ts.
- [ ] Decide whether to delete the old paused Ireland project (You): Before about 02/03/2027.
- [ ] Vendor logo permissions or partner status (You)
- [ ] Guestline interface and test credentials for RezLynx (You)

## Legal and compliance

- [ ] DPA and sub-processor list (Both)
- [ ] Privacy notice and staff privacy notice template (Both)
- [ ] Record of processing (Both)
- [ ] Finish the DPIAs (Both): Clock-in location and clock-in photos, HR and pay, sickness; sign off the AI Core draft (docs/DPIA_AI_CORE.md) before any live AI.
- [ ] Retention schedule with automatic deletion (Both): Needs a scheduled job and your permission.
- [ ] Data subject request procedure (Both)
- [ ] Breach runbook, tested (Both)
- [x] Young-worker checks and irregular-hours holiday (12.07%) (Claude) — built 09–10/12/2026 (young-worker rota checks; 12.07% accrual and holiday pay by average pay per hour); confirmed 15/12/2026. Left for the owner: a payroll professional to check the assumptions in COMPLIANCE_CHECKLIST 17.3.
- [ ] Add the April 2027 minimum wage rates by migration once the government confirms them, before 01/04/2027 (Claude)
- [x] Record the Met Office terms in the compliance checklist (Claude): done 12/12/2026; credit line and no-redistribution rules checked against the terms (Version 13, 15/08/2024).
- [ ] Send the Met Office free plan's call limits (You): the plan page is blocked from here; a screenshot of your plan page or order confirmation lets me tick the last Met Office item.
- [ ] Re-check allergen sources and safety wording (Both): The product never claims to guarantee safety or compliance.
- [ ] Full WCAG 2.2 AA audit with screen readers (Both): NVDA, VoiceOver, TalkBack; keyboard review of rota drag and drop.

## Department dashboards follow-ups (22/12/2026)

- [x] (22/12/2026) Approve and publish the department dashboards and spa diary board (You)
- [x] Limit who can read colleagues' email addresses (Claude, after your approval): release 1 live 23/12/2026; release 2 is built and tested 29/12/2026, live 30/12/2026 (`20270115100010`); plan in `docs/superpowers/plans/2026-12-22-staff-emails-privacy.md`.
- [ ] Choose a department on each existing checklist (You): until then every department is told about it.
- [ ] Drop the empty `mt_jobs.cost_pence` column (Claude): one release after the department dashboards are live.
- [ ] Require the "what I saw" check on every spa move and status change (Claude): one release after the spa diary board is live, once old open tabs are gone.
- [x] Fix uploads of allergen spec sheets and supplier documents (Claude, after your approval): live 22/12/2026 (`20261223260020`).
- [x] Say "could not load" on the last pages that still show empty or zero (Claude): deliveries, food-safety equipment, the allergen dish, ingredient and supplier lists, the allergen dashboard card, and shifts without a timesheet. Done 23/12/2026, live.
- [x] Spa diary: edit a block, and blocks that run past midnight (Claude): today a block is removed and added again. Done 23/12/2026, live.
- [x] Give fridges and other equipment a department (Claude): until then kitchen, restaurant and bar are all told about a reading out of range. Done 23/12/2026, live.
- [x] Make the general Overview open when the Action Centre is slow (Claude): it still waits (Overview 14 to 35 seconds, Action Centre 24 to 28 seconds on 22/12/2026); department dashboards load it last, on its own. Partly eased (live 22/12/2026: about a third less database work per page on the local copy); a lighter Action Centre search is live 22/12/2026 (`20261223250000`: 25 to 45% less work for staff and most managers, about 10% for owners and general managers); the rest for owners needs a larger database. Done 23/12/2026, live.

## Testing and launch

- [ ] Signed-in browser checks of the latest pages on live (Claude)
- [ ] Load test with several managers at once (Claude)
- [ ] Full security scan with the Claude Security plugin (Claude): postponed by the owner 27/12/2026 until more of Taventra Hub is finished. Uses dozens of agents, so ask first.
- [x] (19/12/2026) Show "could not load", not "Page not found", when the database is slow (Claude): `getWorkspace` treats a failed database call as "not found". Seen once on 18/12/2026 while the live database was timing out. Changes core code, so it needs your approval.
- [ ] Fresh test database project (Both): The Ireland one is 234 migrations behind.
- [ ] 8–12 customer interviews (You)
- [ ] Rebuild the Oakmere demo before customer demos (Claude): Only when you ask.
- [x] Delete leftover e2e test businesses (Claude): done 09/12/2026
- [ ] Pilot and launch (8F) (Both): When you say it's time.
