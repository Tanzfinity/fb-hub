# Competitor gap report and new ideas

_Written 18/12/2026. It builds on docs/COMPETITOR_ANALYSIS.md (01/12/2026) and the app audit of 17/12/2026 (docs/superpowers/specs/2026-12-17-app-audit-and-proposal.md). It does not repeat them._

Evidence tags: **[V]** verified primary source · **[S]** secondary or vendor-authored source · **[A]** our assumption. Most competitor facts come from vendor pages and review sites, so they are **[S]** at best. We have not used any competitor product. Missing from a public page does not mean missing from the product.

---

## 1. Where Taventra Hub stands today

Built and in use: rota (versions, checks, budgets, forecast, swaps, open shifts, regular schedules, leave, sickness), clock in (kiosk, PINs, photos), timesheets, payroll checks and export, minimum wage checks, HR records with two-step sign-in, checklists, temperatures, cleaning, deliveries, HACCP, suppliers, inspection pack, allergens with approval control, Allergy check, staff menus, event dietary check, SOPs, handovers, tasks, incidents, briefings, maintenance, audits, stock, events and function sheets, F&B (refusals, 86 list), spa, housekeeping (switched off), PMS link, Regulatory Intelligence, Operational Health, Action Centre, approvals with bulk approve, inbox, search, reports hub, Manager Assistant (practice mode), staff phone layout, staff import.

Gaps from the 17/12 audit that are now closed: search, notification settings, staff import, help per page, setup progress, breadcrumbs, bulk approve. **Still open from that audit: G7 (no emails are sent).**

## 2. What competitors have that we do not

Ranked by how often an operator would notice it.

| # | Missing | Who has it | Why it matters | Size |
|---|---|---|---|---|
| M1 | **Real sales in the app.** Labour against sales uses forecast sales only. Till links are listed as "planned". | Nory, Tenzo, 7shifts, Fourth, Toast [S] | Labour % of real sales is the number owners look at most. Nory builds rotas from its sales forecast and claims 10–25% lower labour cost (vendor claim, not checked) [S]. | M (manual takings) / L (each till) |
| M2 | **Emails** (invitations, password resets, digests) | Everyone [A] | People cannot be invited without an email; this blocks selling. Needs your email provider (paid list). | S once the provider exists |
| M3 | **Tips and tronc** | Workforce.com (share by points and hours, into payroll) [S]; not confirmed for Planday, Rotaready or Fourth | The Employment (Allocation of Tips) Act 2023 needs a written policy and records [A — check wording before building]. Already on ROADMAP as "HR: tips". | M |
| M4 | **Recipe costing and gross profit per dish** | Fourth, Apicbase, Nory (inventory) [S] | We have stock unit costs and allergen dishes but no cost per dish. Food costs are the biggest worry for half of restaurant owners in one survey [S, vendor survey]. | M |
| M5 | **Purchase orders and supplier ordering** | Fourth, MAPAL (Inpulse), Apicbase [S] | Already on ROADMAP ("Stock: till link and purchase orders"). | M |
| M6 | **Events enquiries, contracts, invoices, calendar** | Tripleseat and similar event tools [A — not researched this round] | Already on ROADMAP. | L |
| M7 | **Probe and fridge sensors** | Checkit, Navitas [S] | Paid hardware; already on ROADMAP. | L, paid |
| M8 | **Guest requests and complaints** | hotelkit, Optii (guest requests and work orders) [S] | We have F&B refusals and incidents but nowhere to log a guest complaint or request and follow it up. | S–M |
| M9 | **Staff app in other languages** | SafetyCulture (AI translation) [V, from 01/12 analysis] | Many kitchen teams are multilingual [A]. All our text is en-GB only. | M per language (translation, not code) |
| M10 | **Hiring** (job adverts, applicants) | Harri, Fourth [S] | Deliberately left out so far; mention only so it is a conscious choice. | XL — recommend not now |

What we do **not** need to copy: a training/LMS product (out of scope by your decision), POS or payments (Toast's business), and per-seat pricing.

## 3. What Taventra Hub already has that others do not show

Careful: "not found on their public pages" is all we can say [A].

1. **Allergen change control joined up end to end**: recipe change → mandatory human approval → staff Allergy check → staff menus → event dietary list checked line by line. Fourth recalculates allergens automatically [S]; the human approval loop and the event check are not shown by anyone we found [A].
2. **Regulatory Intelligence**: licences, deadlines and law changes tracked inside the operations tool. Competitors publish guides (Fourth, MAPAL articles on the Employment Rights Act) [S] rather than tracking them per business [A].
3. **One workspace across rota, HR, food safety, F&B, events, spa, housekeeping, maintenance and the PMS.** Access Group sells this as several products under "Evo" [S]; their own survey says staff lose at least an hour a day switching between systems [S, vendor survey].
4. **Operational Health and the Action Centre**: one list of what needs a manager now, across modules. Trail has site scores for checklists only [S].
5. **Rota with published versions and history**: every published change is kept. This becomes a big advantage for the Employment Rights Act ideas below.
6. **Payroll checks before export**, including minimum wage and apprentice rates.

## 4. Real problems and new ideas (the "others don't have this" list)

Each idea solves a named, current hospitality problem. Ordered by value for effort.

### N1. Short-notice shift change tracker (Employment Rights Act 2025)
- **Problem:** Zero-hours and low-hours workers are getting rights to reasonable notice of shifts and **pay when a shift is cancelled, cut or moved at short notice**, plus a right to be offered guaranteed hours based on a reference period (likely 12 weeks). Sources disagree on the start date (October 2026 or 2027) [S: Acas, law firms]. Must confirm against the final regulations before building.
- **Idea:** Because the rota keeps every published version, Taventra can work out for each change how much notice was given, flag changes inside the notice window, list "compensation may be due" for the manager to decide, and produce a 12-week hours report per person for guaranteed-hours offers. The manager decides; the app only shows the facts.
- **Why others don't:** they publish guides about it [S]; no feature found [A].
- **Size:** M. Uses existing rota history. No new personal data beyond hours.

### N2. Takings entry and true labour % (no till needed)
- **Problem:** labour is the top cost pressure (CBI) and employer NICs went up [S]. Small sites without a supported till cannot see labour % of real sales.
- **Idea:** a 30-second end-of-day form: takings and covers per site (optional cash-up lines). The rota, timesheets and the report hub then show **actual labour % of sales**, yesterday's figure on the Overview, and a warning when a week runs over target. Till links fill the same table later (M1).
- **Why it beats others:** Nory and Tenzo depend on a POS link [S]; this works on day one.
- **Size:** S–M. One table, one form, report changes. Money stored as pence.

### N3. First 90 days: keeping new starters
- **Problem:** one report says only 1 in 4 new hospitality staff stay past 90 days, and training costs rose about 70% in ten years [S, vendor-commissioned research].
- **Idea:** a new-starter path (not training): a buddy, check-ins at day 7, 30, 60 and 90 for the manager, warning signs pulled from existing data (fewer hours than they asked for, many late changes to their shifts, no days off), and an early-leaver count per site and manager. It shows patterns; it never scores or judges a person.
- **Why others don't:** onboarding in competitors means documents and courses [S]; a retention watch from rota data was not found [A].
- **Size:** M. Personal data review needed (it is about people) — add to COMPLIANCE_CHECKLIST.

### N4. Sickness cost from day one
- **Problem:** Statutory Sick Pay is now paid from the first day of sickness (April 2026) [S].
- **Idea:** we already record sickness. Show SSP days and estimated cost per month and per site, and the cover cost (who filled the shift and at what rate). Managers see the real cost of short-notice absence.
- **Size:** S. HR/pay rules (two-step sign-in, `pay.manage`) stay as they are.

### N5. Martyn's Law readiness for larger venues
- **Problem:** Martyn's Law is expected to apply from spring 2027; the standard tier covers premises where 200–799 people may be present [S: ProtectUK, law firms]. Many pubs, hotels and event spaces will be in scope.
- **Idea:** a Regulatory Intelligence entry plus a ready set: a capacity check, written procedures (evacuation, invacuation, lockdown, communication) as SOPs, practice drills recorded through checklists, and reminders. We never say a venue "complies".
- **Size:** S (content and seed data on existing modules). Needs the official guidance read first.

### N6. Food waste log linked to stock and menu
- **Problem:** WRAP estimated about £10,000 of food waste per outlet per year [S, 2013 figure — dated].
- **Idea:** a quick waste entry (item, amount, reason: spoiled, over-produced, returned) from the kitchen phone, costed from stock unit costs, with a weekly "top 5 wasted" list and a link to the forecast covers so prep can be cut on quiet days.
- **Size:** S–M. Stock already has units and costs.

### N7. Guest complaint and recovery log
- **Problem:** guest complaints are handled by word of mouth and lost between shifts [A].
- **Idea:** log a complaint (table/room, what, cause: dish, service, room, noise), the recovery given (with £ value), and link the cause to existing records (a maintenance job, a dish, a shift). Weekly pattern view. Feeds the "Guest Intelligence" domain on the roadmap.
- **Size:** S–M. Guest names optional and kept short-lived.

### N8. Weekly owner summary
- From the 17/12 proposal: a Monday summary of the week (labour %, sickness, waste, complaints, overdue checks). Practice mode now; email once M2 exists. Manager Assistant explains, never decides.

## 5. Recommended order

1. **N2 takings and true labour %** — quickest money win, and a base for M1 and N8.
2. **N1 short-notice shift tracker** — strongest "nobody else has this", but only after the final rules and start date are confirmed.
3. **M3 tips and tronc** — already on the roadmap and a legal duty.
4. **N4 sickness cost** and **N6 waste log** — small, use existing data.
5. **N3 first 90 days** — after a personal data check.
6. **N5 Martyn's Law pack** — before April 2027.
7. M4 recipe costing, N7 complaints, M8 guest requests, then the bigger items (M5, M6, M9).

M2 (emails) needs your email provider decision; nothing else here needs money.

## Sources

- Nory: [Restaurant Technology News, June 2026](https://restauranttechnologynews.com/2026/06/nory-brings-agentic-ai-to-restaurant-forecasting-labor-optimization-inventory-management-and-profitability/), [Nory scheduling AI](https://www.nory.ai/blog/restaurant-scheduling-ai), [G2 reviews](https://www.g2.com/products/nory-nory/reviews)
- Tenzo: [Lightspeed partner page](https://www.lightspeedhq.com/uk/partners/tenzo), [Toast partner page](https://pos.toasttab.com/partners/directory/tenzo)
- Workforce tools: [Workforce.com UK guide (competitor-authored)](https://workforce.com/uk/buyers-guides/best-workforce-management-software-for-restaurants-and-hospitality-in-the-uk-2026), [Access hospitality people suite](https://www.theaccessgroup.com/en-gb/hospitality/hospitality-people-suite/features/), [Connecteam on Harri](https://connecteam.com/reviews/harri/), [7shifts on Capterra](https://www.capterra.co.uk/software/123038/7shifts-restaurant-scheduling)
- Trail / Access Evo: [Trail Evo](https://www.theaccessgroup.com/en-gb/products/trail-evo/), [Access Evo launch](https://www.breakingtravelnews.com/news/article/access-hospitality-launches-access-evo-an-ai-intelligence-layer-for-hotels/)
- Hotels: [Optii vs hotelkit (HotelTechReport)](https://hoteltechreport.com/compare/optii-service-vs-hotelkit-collaboration), [Optii on Mews](https://www.mews.com/en/products/marketplace/optii)
- Sector pressures: [CBI hospitality costs deep dive](https://www.cbi.org.uk/media/bkdl4v2b/business-costs-hospitality-cbi-deep-dive.pdf), [Morning Advertiser on 90-day churn](https://www.morningadvertiser.co.uk/Article/2026/05/29/only-1-in-4-staff-remain-in-work-after-90-days-training-costs-up-70/), [Access Group on forecasting](https://www.theaccessgroup.com/en-gb/hospitality/resources/inefficient-processes-are-costing-hospitality-businesses/), [AJG outlook H2 2026](https://www.ajg.com/uk/news-and-insights/uk-hospitality-and-leisure-outlook-h2-2026/)
- Employment Rights Act: [Acas](https://www.acas.org.uk/node/1979), [Pinsent Masons timeline](https://www.pinsentmasons.com/out-law/guides/employment-rights-bill-timeline-2026-beyond), [Penningtons on hospitality](https://www.penningtonslaw.com/insights/employment-rights-act-2025-a-transformative-shift-for-hospitality/), [Fourth article](https://uk.fourth.com/article/the-employment-rights-act-september-2026)
- Martyn's Law: [ProtectUK standard tier](https://www.protectuk.police.uk/standard-tier), [Travers Smith](https://www.traverssmith.com/knowledge/knowledge-container/martyns-law-prepare-now-for-implementation-in-spring-2027/), [Mishcon](https://www.mishcon.com/news/martyns-law-what-you-need-to-know)
- Food waste: [WRAP true cost of waste](https://wrap.org.uk/content/true-cost-waste-hospitality-and-food-service), [WRAP overview](https://www.wrap.org.uk/content/overview-waste-hospitality-and-food-service-sector)
