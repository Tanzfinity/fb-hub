# Progress

_Last updated: 03/12/2026 · One-page summary of where Taventra Hub stands. Details: [CHANGELOG.md](../CHANGELOG.md) (every change, dated) and [PROJECT_PLAN.md](PROJECT_PLAN.md) (roadmap, approvals, completion reports)._

## 1. Where things stand

- **Product:** Taventra Hub (formerly F&B Hub), a modular operations workspace for UK hospitality teams.
- **Code:** private repository `Tanzfinity/fb-hub`, work on the branch `claude/fb-hub-product-spec-21oa66`. Next.js 16, TypeScript, Supabase.
- **Database:** Supabase project "Taventra Hub app (London)" (`ydqcnuypokrdcpplzaie`, eu-west-2, Free plan). The old Ireland project is paused.
- **Hosting:** Vercel Hobby (project `fb-hub`), for the owner's own testing only. Each push to the branch builds a new deployment; the latest (`a16c87f`) deployed successfully.
- **Spend:** £0 of the £100 budget (see [BUDGET.md](BUDGET.md)).
- **Phase:** Phases 0–5 are complete and approved, along with redesign Stages A–E, H and I. The rota board work (R1–R6), the rota board improvements and the fixes of 03/12/2026 were approved by the owner on 03/12/2026, who will check them all again and may come back with changes. The leave window was accepted by the owner on 03/12/2026 ("Perfect"). The known gaps G1–G6 were fixed on 03/12/2026 and await the owner's review. Phases 6–8 and the AI stages have not started.

## 2. What is built

| Area | What it does | Status |
|---|---|---|
| Foundation (Phase 1) | Sign-up, sign-in, password reset, organisations, properties, departments, roles and permissions, module switches, audit log, notifications | ✔ Approved 01/12/2026 |
| Onboarding and modules (Phase 2) | Business types, workspace setup, module catalogue, dashboard widgets, role editor, invitations | ✔ Approved 01/12/2026 |
| Daily operations (Phase 3) | Checklists (with temperatures and corrective actions, offline), tasks, procedures (SOPs) with versions and read confirmation, shift handovers, Action Centre | ✔ Approved 01/12/2026 |
| Team records (Phase 4) | Staff profiles, onboarding steps, certificates with expiry, skills matrix. The Training module was later removed at the owner's request | ✔ Approved 01/12/2026 |
| Redesign Stages A–E | New visual system, navigation and property selector, staff phone home, Report an issue, briefings, push notifications, manager overview, approvals inbox, department-level access, reports | ✔ Approved 01–02/12/2026 |
| Access and demo | Access by approval (Request access, /admin), private demo sandbox, landing page | ✔ 02/12/2026 |
| Platform admin | Businesses dashboard: search, modules, demos, suspend or reactivate, audit log | ✔ Approved 02/12/2026 |
| Rota, leave and time (Stage H) | Rota with open shifts, leave and availability, Working Time warnings, staffing levels, templates, swaps, leave balances, clocking by tablet or QR, breaks, timesheets, types of leave, bank holidays, payroll checks, rota against actual, reports, department rotas, training shifts | ✔ Approved 02–03/12/2026 |
| HR & Pay (Stage I) | Personal details (NI number encrypted), pay rates, payroll export, labour cost, HR access log, all behind two-step sign-in | ✔ Approved 02/12/2026 |
| Allergens (Phase 5a) | Suppliers, ingredients with the 14 allergens, dishes and sub-recipes, approval into fixed versions by the Head Chef only, change control, staff read confirmation, chart | ✔ Approved 03/12/2026 |
| Food safety records (Phase 5b) | Equipment temperatures, deliveries, cleaning schedules, food safety issues, printable records for an inspection | ✔ Approved 03/12/2026 |
| Food safety hardening (Phase 5c) | Offline temperatures and cleaning, photo evidence, checklist countersigning, how long records are kept (deleted by the owner, not automatically) | ✔ Approved 03/12/2026 |
| Rota board (R1–R6) | See §3 | ✔ Approved 03/12/2026 (owner will re-check) |
| Leave window | Two-step leave recording on the rota, the owner's leave types, sick leave without reasons, delete leave | ✔ Accepted by the owner 03/12/2026 |
| Hotel PMS: Guestline RezLynx (06/12/2026) | Settings → Integrations per property (practice figures or RezLynx details, rooms to sell, Sync now, disconnect); hourly sync through the `pms-sync` Edge Function, counts only; arrivals, departures, in house and occupancy on Today, the rota board and the week plan; public `/integrations` page with vendor logos; Help Centre guide "Connect RezLynx"; practice figures in every new /demo sandbox. Live mode is unproven until a hotel provides Guestline credentials | Built 06/12/2026, awaiting the owner's review |

## 3. Recently delivered (approved 03/12/2026; owner will re-check the rota)

**Rota board, R1–R6 (03/12/2026, owner request):**
- **R1–R3:** a fixed-header grid; changes stay as drafts until you review and save them; drag to move, Shift-drag to copy; undo; checks before saving (each set to block, allow with a reason, warn or off); publish and revert; history of every change.
- **R4:** Spotlight, grouping by job title or shift group, staff tags, Stats view.
- **R5:** opening hours, time bands, events and leave blackout dates, weekly hours and cost budgets, daily covers and sales forecast, manager comments, locking a week.
- **R6:** Build week (copy last week or two weeks ago, regular shifts, suggest people for open shifts, import a spreadsheet), all with a preview first; Excel download; timesheets created from the published rota.

**Fixes (03/12/2026):**
- **Missing shifts:** in businesses with more than about 60 shifts a week, the rota board was missing shifts and saving some weeks failed. Supabase returns at most 1,000 rows per request; large queries now read every page. The same fix covers inspection records, payroll checks and the overtime report.
- **Rota key for staff:** team members' rota key no longer shows manager-only states.

**Rota board improvements (03/12/2026, owner request):** lighter and faster board, smooth drag to move or copy, "Day off" on empty cells, change a person's shifts to someone else from their name, "Add person", full screen and a closed-by-default stats panel for more room, and a Department filter that takes several departments at once. Vercel Functions pinned to London in `vercel.json`.

**Leave window (03/12/2026, owner request; accepted by the owner 03/12/2026):** "Record leave" on the rota opens a two-step window like the owner's previous system. Step 1: who, start date, a searchable list of leave types, and full day, part day or several days. Step 2 (Review and submit): the shifts the leave overlaps, with a choice to keep them, make them open shifts or delete them; hours per day and team; holiday entitlement and what is left ("Insufficient balance" when it goes below zero); payable hours; a reason (required for some types); approved or pending. It saves at once, and the leave can be deleted again from its badge on the rota (kept in history as cancelled, and the person is told). The default types are now the owner's list, including Statutory sick leave, which records only that someone was off (no reason, no documents). No document uploads.

## 4. Showcase demo

- **What it is:** "Oakmere House Hotel & Brasserie", a fictional hotel and brasserie with 70 people. It covers rotas, tasks, checklists, procedures, incidents, briefings, allergens, food safety records, countersigned checklists, the R4–R6 rota planning data, maintenance jobs, audits, stock, events with function sheets, and the Assistant in practice mode.
- **Sign-in:** `demo@fbhub.test`. The password is never stored in the repository; the owner keeps it.
- **Last rebuilt:** 22/12/2026 (owner request, after the live checks passed).
- **Earlier rebuild:** 16/12/2026 (owner request, after the Spa launch; the build now includes the Spa step, 9 appointments and 4 treatments). Run once as a one-off pg_cron job (`demo-rebuild-once`), because the rebuild takes about 21 seconds and a direct SQL call through the MCP times out at 60 seconds under load and rolls back; the job was removed straight after and the cron spread check passed (3/3). Earlier rebuild: 06/12/2026 (owner request, Events function sheets). Step 23, `private.demo_event_sheets` (it runs after step 21 and before step 22; if the events data it relies on has changed, it is skipped with a warning and the rest of the rebuild carries on), adds four extra booking fields (Cake, Wine pairing, Entertainment, Arrival and parking) with 12 answers, three templates (Wedding package, Corporate day delegate, Afternoon tea), a confirmed "Calder Engineering away day" built from a template by a Duty Manager, seven lines added by sheet writers (Duty Manager, Sous Chef, Brasserie Supervisor) with the priced lines left as set, six readers (Kitchen, Bar, Restaurant and the Brasserie kitchen, plus the Restaurant Manager by name), newly issued versions with "Extra details" on the Harper and Singh wedding, the away day and the Patel celebration, and three email/PDF share records. The builder also gives the demo's Owner role every remaining permission, such as `events.menu` (53/53; it already granted `allergens.manage` and `allergens.approve`; demo only, owner decision). **Menu: re-upload after each rebuild.** A file cannot be stored from SQL, so after a rebuild sign in as the demo login, open the Harper and Singh wedding, upload the fictional "Oakmere wedding menu" PDF on the Menu card, then issue a new version ("Wedding menu attached (version 1).") so the issued sheet shows the menu. The PDF is made with `scripts/demo/make-wedding-menu.py` (`python3 scripts/demo/make-wedding-menu.py "Oakmere wedding menu.pdf"`; needs reportlab; one A4 page, marked as fictional). Done after the 06/12/2026 rebuild (issued version 4) and again on 17/12/2026 after the 16/12/2026 rebuild (issued version 4, "Wedding menu attached (version 1).").
- **Earlier rebuild:** 04/12/2026 (owner request, after the gaps work). It now also has statutory sick leave for the next two days with that person's shifts left open, a three-hour part-day appointment, a TOIL day a manager entered as pending, and three rota and timesheet downloads on Workforce reports (step 15, `private.demo_new_features`). **Phase 6 step added and demo rebuilt (04/12/2026, owner request):** step 16, `private.demo_phase6`, moves the business's start date back to its first record so Reports can compare periods, and has the general manager take one Action Centre item, give one to the demo login and snooze one until tomorrow morning. **Checklist history added and demo rebuilt (04/12/2026, owner request):** `private.demo_checklist_history` gives every daily checklist 27 days of history (mostly done, a few late or missed, improving over the month), so Reports go back to 07/11/2026. **People dates added and demo rebuilt (04/12/2026, owner request):** step 17, `private.demo_people_dates`, shows two people who have left (kept, no access), one leaving on their last day in 12 days, and one deleted person on the Deleted people page.
- **Hotel PMS (06/12/2026):** builder step 24, `private.demo_pms`, gives Oakmere House a practice connection with 48 rooms to sell and 14 days of practice figures. It has not been run: the Oakmere demo shows hotel figures only after the owner asks for a rebuild. New /demo sandboxes get the same practice figures for their hotel straight away.
- **When it is rebuilt:** only when the owner asks (`select private.build_showcase_demo();`). Visitors can change the demo, and their changes stay until the next rebuild.
- **HR & Pay is on in the demo, with example records** (29/12/2026). Its management pages need two-step sign-in, so a visitor with the shared sign-in sees the staff pages under Me. Don't turn on two-step sign-in for the shared sign-in: everybody else would be locked out until the demo is rebuilt.

## 5. Tests (all passing on 03/12/2026)

- **Database:** 28 SQL suites (security and behaviour, listed in CLAUDE.md); new `export_audit_test.sql` 6/6.
- **Unit:** 150 tests.
- **End-to-end:** 20 browser specs (new: `rota-timesheets`) on fresh test businesses. The platform-admin spec runs only when the test owner is temporarily made a platform admin.
- **How to run the end-to-end specs:**
  - **Leftover test businesses:** the specs leave their test businesses behind, so delete them between batches. A full run in one go hits the five-business limit.
  - **Leftover two-step sign-in:** if `stage-i` fails partway through, it leaves two-step sign-in switched on for the owner test account. Remove it before running the specs again.

## 6. Known gaps (built features)

Fixed on 03/12/2026 (G1–G6, owner approved the plan; awaiting the owner's review — see CHANGELOG):
- ~~Rota templates wrote drafts straight to the database~~ — now through Build week and Review and save.
- ~~No touch drag on the rota~~ — press and hold half a second, then drag; second finger copies.
- ~~Department managers' Build week refused at save~~ — other departments are skipped in the preview.
- ~~Downloads not audited~~ — rota, timesheet and payroll downloads are in the audit log and on Workforce reports.
- ~~No end-to-end test for timesheets from the rota~~ — `e2e/rota-timesheets.spec.ts`.
- ~~Scotland allergen guidance not reviewed~~ — reviewed; same rules as the FSA; checklist 4.5 ticked. FSS's 2026 consultation outcome still to re-check (4.6).

Still open:
- **Old name in places:** Supabase Auth email templates and sender name may still use the old product name. These are external settings, not changed without permission.
- ~~Food Standards Scotland temperature guidance not reviewed~~ — reviewed 04/12/2026; suggestions match; hints now say Scotland requires hot food above 63°C (checklist 4.8 ticked).
- ~~No department-manager test for Build week~~ — added to `stage-h4`.

## 7. Deferred or not started

- **AI stages F–G** (Manager Copilot, staff SOP assistant, automation levels): waiting for an AI budget decision.
- **Phase 6:** approved 04/12/2026; email notifications deferred until an email provider is chosen.
- **Help Centre** (owner request 04/12/2026): public `/help` with three sample guides built for the owner to review the style; the remaining guides (about 30, key steps only) follow once approved. A PDF version is left for later. Completed on 25/12/2026: 52 guides, covering every page.
- **Phase 7:** 7A Equipment & maintenance approved 04/12/2026 (owner will re-check it); 7B Audits & inspections approved 04/12/2026 (owner will re-check it); 7C Stock (basic, no till link) approved 04/12/2026 (owner will re-check it before launch); 7D Events & banqueting approved 04/12/2026 (owner will re-check it before launch; demo fully rebuilt); 7E integrations researched (docs/INTEGRATIONS_RESEARCH.md).
- **Phase 8:** started 04/12/2026. 8A Assistant (AI Stages F–G: SOP questions, Manager Copilot, automation levels) built in practice mode with no AI service; the live AI connection is written but off (no AI account, key or spend). Approved 04/12/2026 (owner will re-check it). 8B security and performance review done 05/12/2026 (SECURITY.md §1ab), approved 05/12/2026 (owner will re-check it). 8C mobile and accessibility done 05/12/2026 (DESIGN_SYSTEM.md §8.1), approved 05/12/2026. 8D help guides and test scripts done 05/12/2026 (Help Centre 22 guides; docs/UAT_TEST_SCRIPTS.md), approved 05/12/2026 (owner will come back to it). 8E legal drafts done 05/12/2026 (research report and 13 drafts in docs/legal/; awaiting owner approval, then solicitor review, before anything is added to the website). Next, 8F pilot readiness.
- **Phase 8:** pilot and launch preparation (security and performance testing, legal, pilot onboarding).
- **Better reports** (owner request 04/12/2026): clearer, more useful reports than today's basic ones; overlaps with Phase 6.
- **HR:** staff documents (deferred by the owner), tips, minimum-wage age checks.
- **Rota:** shift reminders (need a scheduled job), holiday pay for irregular hours.
- **Leave:** document uploads for leave (left out at the owner's request), different hours or team for each day of one leave.
- **Allergens:** customer allergen requirements, menus and PPDS labels, free-from claims.
- **Food safety:** probe and sensor integrations (paid hardware), HACCP plan builder, supplier approval.

## 8. Decisions and costs before a customer pilot

| Item | Why | Indicative cost |
|---|---|---|
| Hosting that allows commercial use (Vercel Pro or an alternative) | Vercel Hobby terms are personal and non-commercial only | ~US$20 per user per month for Vercel Pro |
| Supabase Pro | Backups and no pausing before real customer data | ~US$25 per month |
| Email sender for invitations and password resets | Supabase's built-in sender is for testing only | Free tiers exist; terms to check |
| Legal review | Terms, privacy notice, data processing agreement, allergen and food safety wording | Likely more than the budget |
| Domain | Customer-facing address | ~£10–£15 per year |
| AI budget | Needed before Stages F–G | Not set |
| Customer interviews | 8–12 operator conversations to check priorities | £0 |

None of these has been bought or switched on. Every spend needs the owner's approval and is recorded in [BUDGET.md](BUDGET.md).

## 9. Where to find details

- [CHANGELOG.md](../CHANGELOG.md): every change, newest first.
- [PROJECT_PLAN.md](PROJECT_PLAN.md): roadmap, approvals, completion reports, risks.
- [ARCHITECTURE.md](ARCHITECTURE.md), [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) (including the migration log) and [SECURITY.md](SECURITY.md).
- [COMPLIANCE_CHECKLIST.md](COMPLIANCE_CHECKLIST.md): legal and data-protection items with evidence.
- [LAUNCH_REMINDERS.md](LAUNCH_REMINDERS.md): everything left behind (owner settings such as the Supabase email templates, paid decisions, legal items, deferred features), to review when the project is finished.
- [BUDGET.md](BUDGET.md): costs and approvals.
