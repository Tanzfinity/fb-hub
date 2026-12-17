# Taventra Hub audit and proposal (17/12/2026)

Owner asked on 17/12/2026: audit the whole app, say what is missing and what to add, explain how to build it, and propose how to make the app easier to use and move around in.

This is a proposal only. Nothing in it gets built until the owner approves it. Each part then goes through the usual steps: a design, a written plan, tests written first, the local database harness, owner approval for anything on live, browser checks, docs and a push to both branches.

Evidence tags: **[V]** checked in the code or docs on 17/12/2026; **[A]** my judgement or assumption. No competitor or market claims are made.

---

## 1. Where the app stands

- **Built and live [V]:**
  - Core: businesses, properties, roles and permissions, invitations, module switches and plans, workspaces.
  - Daily operations: checklists (offline), tasks, handovers, issues, SOP library, briefings, Today, Action Centre, approvals, notifications and push.
  - F&B: Restaurant, Kitchen and Bar pages; prep list, 86 board and refusals; allergens with approval control; Events with function sheets; Stock; suppliers.
  - People: staff directory, rota (R1–R6), time and attendance (with the clock-in tablet), leave, HR and pay (two-step sign-in), staff documents and minimum-wage checks.
  - Safety: food safety and HACCP, audits, maintenance, Regulatory Intelligence.
  - Rooms and Spa: Housekeeping (built, switched off by default) and Spa & Wellness v0.
  - Other: Reports (about 24 downloadable reports), Operational Health, the Assistant in practice mode, PMS connector (practice), Taventra Console basics, 25 help guides.
- **Size [V]:** 184 pages; 41 menu pages in 9 header areas, plus pinned pages, the Regulatory button and the Manager Assistant.
- **Health [V]:** 2,948 unit tests and more than 80 SQL suites pass. Live security checks pass with only the accepted warnings.

The app covers 6 of the 11 domains in the vision (F&B, Housekeeping and Rooms, Spa, People, Safety and Compliance, part of Engineering through Maintenance). Not started: Front Office and Guest (only hotel figures from the PMS), Finance and Commercial (only labour cost and pay), Guest Intelligence, Group and Enterprise, and Intelligence and Strategy (only reports and Operational Health) [V, docs/ROADMAP.md].

---

## 2. What is missing

### 2a. Gaps in what already exists (small to medium, high value)

| # | Gap | Evidence | Why it matters |
|---|---|---|---|
| G1 | **Search finds only tasks, SOPs, checklists and people.** It does not find events, maintenance jobs, issues, stock items, suppliers, spa appointments, rooms, reports, settings or help guides. | [V] `search/page.tsx` queries 3 tables plus the team | People cannot find things by name, so they have to know where each one lives. |
| G2 | **No notification settings for each person.** Only Regulatory has preferences. Everyone gets every in-app and push notification. | [V] only `reg_notification_prefs` | Notification overload makes people turn off push and miss the urgent ones. |
| G3 | **No way to add staff from a spreadsheet.** People are invited one by one. | [V] no import found | Setting up a 70-person business is the first big hurdle for a new customer. |
| G4 | **No help guides for newer areas:** Spa, Housekeeping, HACCP and suppliers, the clock-in tablet, Restaurant/Kitchen/Bar pages, workspaces and header backgrounds. | [V] 25 guides in `src/help/guides.ts` | New customers will meet these screens without help. |
| G5 | **"Getting started" has 4 steps** (business, property, team, modules) and nothing for each module (first checklist, first rota, first temperature check). | [V] `setup-steps.ts`, messages `setup*` | After the four steps, a new manager is left to explore alone. |
| G6 | **Breadcrumbs on only 2 pages** (report detail, help). Detail pages several levels deep rely on the browser Back button. | [V] | People get lost on deep pages (event → function sheet → version). |
| G7 | **No emails at all:** invitations are links to copy, and there are no password-reset or digest emails from the app. | [V] roadmap "Email provider" (paid list) | This is needed before any real customer. It needs a provider and spend approval. |
| G8 | **No bulk actions** (for example, approve several leave requests or timesheets at once). | [A] seen in the flows, not exhaustively checked | Saves managers time every week. |

### 2b. Unfinished or paused items (already on the roadmap)

- Staff phone app with its own layout (designed and approved first).
- Timesheet day, week and month views with "Approved by" (waiting for your screenshot).
- Allergens "Allergy check" for staff (option A: staff tick allergens, nothing stored, never customer-facing). This is waiting for your yes to option A.
- Housekeeping: switch on per business.
- Events: enquiries, contracts, invoices and a calendar view. Event menus as dish lists, so dietary needs can be checked against them.
- Stock: purchase orders and a till link.
- HR: tips.
- Photo retention periods for Maintenance and Audits.
- Lists paged for businesses with more than 1,000 people.
- Move the phone "Customise" button.
- Training leftovers decision (D-P6).
- Taventra Console first build (on hold until the rest of the SaaS is finished).

### 2c. New domains from the vision (not started)

I suggest a small first version of each, built on data the app already has, so each is useful on day one [A]:

| Domain | First version (v0) | Builds on |
|---|---|---|
| **Finance & Commercial** | Daily takings entered by hand or imported from a till CSV. Labour % of sales per day and week (rota and timesheets ÷ takings). Simple budget against actual. Cash-up sheet with differences flagged in the Action Centre. | Labour cost, rota budgets, Reports |
| **Front Office & Guest** | Arrivals, departures and in-house lists from the PMS. Guest requests and complaints log for reception, with owner and status. Front desk shift log in Handovers. | PMS connector, Handovers, Action Centre |
| **Guest Intelligence** | Guest feedback log (source, score, category, linked department) with trends in Reports. No guest profiles in v0, to keep personal data low; a DPIA entry before any profile. | Issues, Reports |
| **Group & Enterprise** | Group view comparing properties (health score, labour %, overdue checks). Publish an SOP, checklist or audit template to every property at once. Group roles across properties. | Workspaces, property comparison report, templates |
| **Intelligence & Strategy** | A weekly summary of what changed and what needs attention, written by the Assistant in practice mode now, with live AI later. The Assistant may only recommend; people decide. | Operational Health, Reports, Assistant |

### 2d. Needed before selling (owner items, already listed)

Hosting that allows commercial use, a bigger database, an email provider, a domain, the ICO fee, legal review and approval of the legal pages, DPIAs, retention schedule, a penetration test, and two-step sign-in for the Console account. All are in docs/ROADMAP.md under "Paid services" and "Legal and compliance". Each needs your approval and any spend recorded in docs/BUDGET.md.

---

## 3. Making the app easier to use and move around in

### What makes it hard today [V unless marked]

1. **Too many front doors to the day.** Overview, Today and Briefings all answer "what's happening today?". The Overview dashboard and the 9 area dashboards add more places to look.
2. **Four inboxes.** The Action Centre, Approvals, Requests and Notifications (plus the "Needs you" card) all hold "things waiting for me". People have to check each one.
3. **9 header areas, some very thin.** Finance has 2 pages (Labour, Pay), Rooms has 2, Briefing has 3. Regulatory sits apart from the Safety area as its own button.
4. **Fixed pins.** The pinned pages are always Overview, Today, Approvals and Rota, whatever the person's job. A head chef cannot pin Kitchen or Food safety.
5. **Search and the jump box are separate.** The jump box finds pages; search finds 4 kinds of record. There is no keyboard shortcut to open them.
6. **Creating something means finding its page first.** There is no single "+ New" for a task, issue, leave request, fault or temperature check.
7. **Help is in a separate Help Centre.** No page links to its own guide.

### Proposal

| # | Change | What the person sees | Behaviour change? |
|---|---|---|---|
| U1 | **One search, Ctrl/Cmd + K** | One box (header and phone) finds pages, records (G1's missing kinds), settings and help guides, and offers actions ("Add a shift", "Report an issue"). Results respect permissions and modules. | Yes: new search sources |
| U2 | **"+ New" button** | One button in the header and phone bar with the 6–8 things people create most, filtered by permission. It opens the existing forms. | Yes: new entry point, same forms |
| U3 | **One inbox: "My work"** | One page with three tabs: *Needs me* (approvals, my actions, requests to decide), *Waiting on others* (my requests and items I raised) and *Updates* (notifications). One count in the header in place of several. The existing pages stay as deep links. | Yes: new page, counts merged |
| U4 | **Home = Overview with a Today tab** | Overview becomes the single home page; Today becomes its tab. Briefings stays a feed reached from the home page. The phone keeps the same tabs. | Yes: Today moves |
| U5 | **6 header areas in place of 9** | Home · Operations · F&B · Rooms & Spa (shown if either module is on) · People & Pay (Rota, Time, Leave, Staff, Labour, Pay) · Safety & Compliance (Food safety, HACCP, Audits, Maintenance, Regulatory) · Reports. Area colours are kept. The Finance area comes back when the Finance domain is built. | Mostly layout; Regulatory joins the Safety menu |
| U6 | **Pins chosen by each person** | Each person pins up to 6 pages, with defaults by role. "Recently visited" (last 5) appears in the jump box. | Yes: saved preference |
| U7 | **Breadcrumbs and back links** | Every detail page shows where it sits (Events › Harper and Singh wedding › Function sheet) with a back link. | Layout only |
| U8 | **Help on every page** | A "?" in the page header opens that page's guide in a side panel. Write the missing guides (G4). Getting started (G5) gets a short checklist for each switched-on module. | Yes: new links and guides |
| U9 | **Notification settings** (G2) | On *Me*: per type, choose in-app / push / off, plus quiet hours. Urgent food-safety and safety alerts cannot be switched off. | Yes |
| U10 | **Plain-language and empty-state pass** | Every empty page says what it is for and has one "Do this first" button. Labels and button wording are checked for consistency. | Wording and layout |
| U11 | **Staff phone layout** (already approved in principle) | Staff see only their day: My shifts, Clock, my checklists, Requests, Briefings, Help. | Yes, designed first |

U1–U3 give the biggest gain for the effort [A]. Every row marked "Yes" changes behaviour, so under your 12/12/2026 rule each one needs your approval before it is built. This proposal is that request.

---

## 4. How we build it

Same process for every item: **design (short) → your approval → written plan → tests first → build → local harness and checks → your approval for anything on the live database → browser checks (360 px and desktop, light and dark, 0 accessibility problems) → docs and roadmap ticked → push to both branches.** No subagents; I do everything. Live database work stays light: one migration batch at a time.

### Recommended order

**Phase A: Easy to use (U1–U10 and G1, G2, G4–G6)**, split into 5 small releases so each can be tried on its own:
1. A1: Search everywhere and Ctrl/Cmd + K (U1, G1). One SQL search function with RLS, so the page makes one call. Plus a test suite.
2. A2: "+ New" and breadcrumbs (U2, U7, G6). App only, no database change.
3. A3: My work inbox (U3). It reuses the existing count functions and the once-a-minute counts we built today, so it adds no load.
4. A4: Home and header tidy (U4, U5, U6). Pins saved to the person's account (one small migration). Layout first, behaviour changes as listed.
5. A5: Help and setup (U8, U10, G4, G5) and notification settings (U9, G2; one migration plus send-push respecting the settings).

**Phase B: Finish what is half-done:** the staff phone layout (U11), Allergy check (option A), staff import from a spreadsheet (G3), bulk approve (G8), Housekeeping switch-on, then timesheet views once your screenshot arrives.

**Phase C: New domains, one v0 at a time:** Finance & Commercial first, because labour % of sales is the figure hospitality managers ask for most [A]. Then Front Office & Guest, then Guest feedback, then Group tools, then the weekly summary. Each v0 is a new module behind `module_enabled()`, with its own permissions, SQL suite (cross-tenant isolation, role limits, nothing for anon), demo step, help guide and report.

**Phase D: Launch essentials (mostly yours):** paid services, legal sign-off, emails (G7), the Console, then pilot (8F) when you say.

### Sizes (rough, my estimate [A])

- Small (1 session): A2, U7, U10 wording pass, bulk approve.
- Medium (2–3 sessions): A1, A3, A4, A5, staff import, Allergy check.
- Large (4+ sessions): staff phone layout, each new-domain v0.

Each item gets its own plan for your approval before any code, so you can stop, reorder or drop items at any point.

---

## 5. Decisions needed from you

1. Do you approve Phase A as described (it changes behaviour in the places marked "Yes")? Or do you want only some of U1–U11?
2. U5: are you happy to go from 9 header areas to 6 (Finance folded into "People & Pay" until the Finance domain exists)?
3. Phase C order: Finance first, or a different domain first?
4. Allergy check: yes to option A?
