# Build hospitality finance around customers' ledgers

Taventra Hub should run the *management* side of hospitality finance and connect to the accounting package that keeps the legal books. That means daily revenue, department costs, budgets, cash forecast and profit down to **EBITDA** (earnings before interest, tax, depreciation and amortisation: roughly, what the business earns from trading before loans, corporation tax and the wearing-out of assets). The accounting package holds the **general ledger**, the official record of every transaction, and in every split-system example we found it stayed there. Hotels have a recognised layout for this, called USALI (the Uniform System of Accounts for the Lodging Industry). It is voluntary in the UK and copyrighted, so Taventra should build a "USALI-aligned layout" in its own words and not claim compliance. Restaurants and pubs use a different layout, so the same figures need to be shown in two ways. For connections, start with spreadsheet import, which works with every package including Sage 50, then build read-only links to Xero, QuickBooks Online and Sage Accounting, in that order. The first running cost found is Xero's AUD 35 a month, from the sixth connected business. Four things need answers before launch: the USALI licence and exact line list, an accountant's confirmation of several treatments, what Xero and Intuit allow with AI, and whether developer accounts can be opened without a registered company.

**How to read the evidence.** Most websites were blocked during the research, so each fact carries a mark:

| Mark | Meaning |
|---|---|
| **[read]** | The page itself was opened, through a page-reading tool. Mostly GOV.UK. |
| **[vendor copy]** | The software maker's own documentation, read through a third-party copy on 26/12/2026. Strong, but the copy's date is not shown. |
| **[summary]** | Only a search engine's summary was seen. Check before spending, signing or fixing it in the product. |
| **[judgement]** | Our recommendation or working assumption, not a sourced fact. |

## The standard structure runs from sales down to EBITDA

### Hotels charge costs to departments first, then to the building

A hotel's **profit and loss statement** (P&L: income less costs over a period) works like a staircase. Each department shows its own profit first. Next come **undistributed costs**, which serve the whole hotel and belong to no single department, such as administration, marketing, maintenance and energy ([Blue Cloud CPA](https://bluecloudcpa.com/guides/hotel-bookkeeping-usali-chart-of-accounts)) [summary]. What remains is **GOP** (gross operating profit), the main measure of how well the hotel is run. Management fees, rent and insurance come off after that to reach EBITDA. The operator's version then sets aside a **replacement reserve**, money for renewing furniture and equipment ([Docyt](https://www.docyt.com/article/owners-statement-vs-operating-statement-usali/)) [summary].

| Step | What it contains | Sample figures |
|---|---|---|
| Department profit | Rooms, food and beverage, spa and other departments, each after its own wages and costs; plus miscellaneous income | 4,580,000 |
| Less undistributed costs | Administration, IT, sales and marketing, maintenance, energy/water/waste | (1,672,000) |
| **= GOP** | | **2,908,000** |
| Less management fees | Base fee and incentive fee | (304,000) |
| Less non-operating items | Rent, property taxes, insurance | (375,000) |
| **= EBITDA** | | **2,229,000** |
| Less replacement reserve | Future furniture and equipment | (342,000) |
| **= EBITDA after reserve** | | **1,887,000** |

*Sample from [Blue Cloud CPA](https://bluecloudcpa.com/guides/hotel-bookkeeping-usali-chart-of-accounts) [summary]; it shows the arithmetic and is not a target. The undistributed total is worked out from the other figures.*

The current version is the 12th revised edition, expected in use from 01/01/2026 ([HFTP](https://www.hftp.org/blog/usali-12th-increased-transparency)) [summary]. Two changes matter to the design. "Utilities" became **energy, water and waste**, and a new mandatory schedule reports hours worked by department, split between managers and other staff ([Withum](https://www.withum.com/resources/usali-12th-edition-aligning-hotel-accounting-with-modern-hospitality/)) [summary].

UK hotels are not legally required to use USALI, though franchise agreements, management contracts and lenders often ask for it ([Probal Global](https://www.probalglobal.com/blog/hotel-accounting-services)) [summary]. A common UK pattern is USALI for monthly management figures and **FRS 102**, the UK accounting standard, for the yearly legal accounts ([Antravia](https://antravia.co.uk/usali-vs-frs-102-understanding-hotel-accounting-under-uk-gaap-or-antravia-uk)) [summary].

### Restaurants and pubs judge the site before head office costs

UK pubs and restaurants show food ("dry") and drink ("wet") separately. Each has its own **gross profit**: sales less the cost of the food or drink sold. Labour and other operating costs follow, down to EBITDA ([Toast UK](https://pos.toasttab.com/uk/blog/on-the-line/restaurant-profit-and-loss-statement); [Stonegate](https://channel.stonegatepubpartners.co.uk/Documents/cost-guide-for-tenants.pdf)) [summary]. No single format is mandatory.

Our recommended ladder is net sales, gross profit, **prime cost** (cost of sales plus labour), controllable profit, site EBITDA, then group EBITDA after central costs [judgement]. "Controllable profit" means what remains after the costs a site manager can influence. It has no official UK definition, so the screen must state what is included.

Labels matter because companies differ. Punch reports outlet EBITDA before central costs ([Punch](https://www.punchpubs.com/wp-content/uploads/2025/12/Punch-Pubs-Group-FY25.pdf)), while Marston's profit per pub includes a share of them ([Marston's](https://www.marstonspubs.co.uk/media/HY26-Results-Presentation.pdf)) [summary].

**Rent needs one clear rule.** For accounting periods starting on or after 01/01/2026, FRS 102 puts most leases on the balance sheet. That raises reported EBITDA while the cash paid stays the same ([UKHospitality](https://www.ukhospitality.org.uk/an-exploration-into-the-changes-to-accounting-standards/)) [summary]. We recommend showing EBITDA **after rent** by default, because it matches the money leaving the bank, with an accountant-supplied adjustment for the legal accounts [judgement].

### A few rules keep every figure honest

All performance figures should use sales **without VAT**. The main hotel measures are occupancy (rooms sold ÷ rooms available), **ADR** (average daily rate: room revenue ÷ rooms sold) and **RevPAR** (revenue per available room) ([CoStar](https://www.costar.com/products/str-benchmark/resources/glossary)) [summary]. None of these measures profit, so **GOPPAR** (GOP ÷ available rooms) belongs beside them ([Cloudbeds](https://www.cloudbeds.com/articles/hotel-performance-metrics/)) [summary].

**Money received early is not yet revenue.** A deposit is a liability, meaning something still owed to the customer, until the stay or event happens ([eviivo](https://eviivo.com/blog/smarter-payments-invoicing-3-deferred-revenue/)) [summary]. VAT on a hotel deposit is nevertheless due when the money arrives, and stays due if the hotel keeps the deposit after a no-show ([VAT Notice 709/3](https://www.gov.uk/guidance/hotels-holiday-accommodation-and-vat-notice-7093)) [read]. For a fully taxed £1,200 event deposit, £200 is VAT and £1,000 is held until the event date, when it becomes revenue [judgement]. The system must therefore store the VAT date and the revenue date separately.

**Gift vouchers** split into two types. If the VAT treatment is known when the voucher is sold, VAT is due at sale; otherwise it is due on redemption ([GOV.UK](https://www.gov.uk/government/publications/changes-to-the-vat-treatment-of-vouchers/vat-treatment-of-vouchers-from-1-january-2019)) [read].

**Tips** split too. Genuine tips and optional service charges are outside VAT, while mandatory service charges carry it ([HMRC](https://www.gov.uk/government/publications/e24-tips-gratuities-service-charges-and-troncs/guidance-on-tips-gratuities-service-charges-and-troncs)) [read]. We recommend keeping voluntary tips out of sales, labour and profit altogether [judgement].

## The routine matters as much as the reports

### Each day is checked, approved and locked

The established products share one habit: the **daily close**. Sales arrive automatically, a person checks the day, and an approved summary goes to the ledger. Restaurant365, for example, has its labour, deposits and transactions reviewed before a permitted person approves the day, and that approval cannot be undone ([Restaurant365](https://docs.restaurant365.com/docs/daily-sales-approve-a-dss)) [summary]. A missing day is dangerous: one hotel that never closed its night silently vanished from a group report ([Docyt](https://www.docyt.com/article/night-audit-to-general-ledger-how-daily-revenue-should-post-across-a-hotel-portfolio-and-the-6-places-it-breaks/)) [summary]. Taventra should show "not closed" visibly for each property.

No UK source gave a standard timetable, so this calendar is our proposal, built around common practice [judgement]:

| When | What happens |
|---|---|
| Every shift | Count cash against the till, explain any difference, second person signs |
| Every day, by 10:00 | Yesterday and month to date against budget, forecast and last year |
| Every week | Four-week sales and labour forecast, key stock count, early profit estimate, cash forecast update |
| Month end, working days 1 to 8 | Count stock, match invoices, add accruals, review by department, comment on differences, lock |
| Working day 10 | Owner's report and updated forecast |
| August to December | Build next year's budget by department and month; approve and freeze it |

**Accruals** are costs already incurred but not yet billed, such as goods delivered without an invoice. **Prepayments** are the reverse: bills paid ahead, such as annual insurance, spread over the months they cover.

An approved budget should never change. Later expectations belong in a separate forecast, so the business can always see the original plan. This matches guidance to run a rolling forecast alongside the budget, with department heads owning their part ([Hospitality Net](https://www.hospitalitynet.org/whitepaper/4117726/a-blueprint-for-success-unraveling-the-complexities-of-budgeting-and-forecasting)) [summary].

### Cash needs its own weekly view

Profit does not show whether wages can be paid. The usual tool is a **13-week cash forecast**: opening bank balance, money in, money out and closing balance for each week ([Umbrex](https://umbrex.com/resources/private-equity-financial-models/13-week-cash-flow-model/)) [summary]. Unlike the P&L, it includes VAT, because VAT really moves through the bank [judgement].

Some dates can be filled in automatically. VAT returns and payments are usually due one month and 7 days after the period ends ([GOV.UK](https://www.gov.uk/submit-vat-return/deadlines)) [read]. Monthly payroll tax is due on the 22nd ([GOV.UK](https://www.gov.uk/pay-paye-tax)) [read]. English quarterly rent often follows 25 March, 24 June, 29 September and 25 December, but the lease decides ([Tees Law](https://teeslaw.com/articles/quarter-days-explained/)) [summary].

We recommend two extra lines [judgement]. **Free cash** takes off money held for others, such as tips, event deposits and VAT. A **profit-to-cash bridge** explains why EBITDA and the bank balance differ.

### True labour cost is well above the wage

For 2026/27, employers pay National Insurance at **15% above £5,000 a year** ([GOV.UK](https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027)) and at least 3% pension on earnings between £6,240 and £50,270 ([GOV.UK](https://www.gov.uk/workplace-pensions/what-you-your-employer-and-the-government-pay)) [read]. A full-time adult on the £12.71 minimum wage, working 40 hours a week, is paid £26,436.80 a year and costs about **£30,258**, or 14.5% more [judgement: our calculation from those rates]. These rates change each April, so they should be stored with dates.

**One deadline is close.** A revised tipping code replaces the current one on **01/01/2027**. Tips must be paid by the end of the month after the customer paid, records kept for three years, and a worker's request for records answered within four weeks ([Revised code](https://assets.publishing.service.gov.uk/media/6b2a4fad06c2d565b383bf4f/distributing-tips-fairly-revised-statutory-code-of-practice.pdf)) [read]. The transitional rules in the [2026 Regulations](https://www.legislation.gov.uk/uksi/2026/1311/made) were not opened.

### Managers see the whole picture; controls limit who acts

The general manager and operations manager should see revenue, costs, budgets, cash and EBITDA for every property they are responsible for. Seeing and approving are different rights. Good practice separates the people who request, approve, receive and pay ([Hospitality Net](https://www.hospitalitynet.org/opinion/4109536.html)) [summary]. It also matches purchase order, delivery and invoice before payment, known as a **three-way match** ([Hospitality Net](https://www.hospitalitynet.org/opinion/4099746.html)) [summary].

No UK source gave standard approval limits, so customers should set their own. The figures below are placeholders [judgement].

| Role | Sees | Does | Example limit |
|---|---|---|---|
| Head of department | Own department, no individual pay | Raises orders, receives goods, explains differences | £250 |
| Restaurant or duty manager | Shift takings | Cash-up and petty cash | Petty cash only |
| Operations manager | All departments, P&L to EBITDA, cash | Approves orders, submits budgets, forecasts | £2,000 |
| General manager | Whole property, budget, cash, money owed | Approves budgets and orders, signs off differences | £10,000 |
| Finance controller | All properties | Reconciles, closes the month, prepares payments | Cannot approve own work |
| Owner or director | Group and property comparison | Approves annual budget and major spending | Above general manager |
| External accountant | Read-only and exports | Year end and legal adjustments | None |

Nobody should approve their own request, and nobody should both change a supplier's bank details and approve the payment. Small sites that cannot separate these duties need a recorded reason and an owner review. Individual pay stays behind the existing pay permission, and a department total is hidden when it would reveal one person's pay [judgement].

## Taventra should copy the operations suites, not the ledgers

"Exactly the same as a hospitality financial system" can mean two different things. M3 and Aptech *are* hotel ledgers. Fourth, Access Procure Wizard and ProfitSword run daily finance and reporting around one. **Building a ledger would conflict with connecting to Xero and Sage**, because two systems would then claim to hold the official books. We recommend the second model [judgement].

There is a real opening here. Restaurant products often stop at an early estimate: Tenzo defines its "flash" profit as sales less labour and cost of goods, and says it leaves out other costs ([Tenzo](https://support.gotenzo.com/docs/hospitality-industry-terms/)) [summary]. Access Financials shows what fuller coverage looks like, with budgets against actuals, cash forecasting, consolidation and sales by site ([Access](https://www.theaccessgroup.com/en-gb/finance/sectors/hospitality/)) [read; vendor's own claim]. Tools around Xero already handle generic reporting and cash forecasts. What Taventra can add is the link between each figure and the department, shift or invoice behind it.

### Recommended contents, in build order

| Order | Area | What it gives the business |
|---|---|---|
| 1 | Daily revenue and close | Sales by department and payment type, cash differences, review, approve, lock |
| 2 | P&L to EBITDA | Hotel and restaurant layouts from the same figures, by department, property and group |
| 3 | Budget and forecast | Spreadsheet import, frozen budget, separate forecasts, comparison with last year |
| 4 | Labour cost | Rota and hours by department, replaced by payroll when it arrives |
| 5 | Supplier invoices | Order, delivery and invoice match, missing credits, approval limits |
| 6 | Stock and gross profit | Expected against actual, waste and staff food shown separately |
| 7 | Accounting link | Code matching, actuals in, approved summaries out, clear error list |
| 8 | Cash view | 13 weeks, tax dates, free cash, profit-to-cash bridge |
| 9 | Alerts | Over budget, falling margin, price rise, cash difference, day not closed |

*This order is [judgement]. No independent source defines a minimum set for UK independents. File import from area 7 should arrive early, because areas 2 and 3 need the figures it brings.*

The accounting package, payroll system or accountant should keep payroll and payroll tax, VAT returns, bank reconciliation, supplier payment runs, asset registers and legal accounts [judgement].

### Three design rules protect trust

**Every figure needs one owner.** The danger is counting the same money twice. If a hotel booking system and a till both post one charge to Xero, revenue doubles ([Preno](https://help.prenohq.com/en/articles/2156951-prevent-revenue-doubling-up-between-preno-and-lightspeed-kounta-pos)) [summary]. Setup should ask "who posts sales today?" and send nothing by default [judgement].

**Estimates and final figures must never be added together.** Restaurant365 posts estimated daily labour and replaces it with real payroll at period end ([Restaurant365](https://docs.restaurant365.com/docs/est-act-payroll-journal-entries)) [summary]. Taventra should label every profit figure "estimate" or "final", with the date it was updated.

**Unmatched items stay visible.** Fathom shows unassigned figures as "Unclassified Data" so they do not disappear ([Fathom](https://support.fathomhq.com/en/articles/4174321-unclassified-data)) [summary]. An "Unmapped" line lets the Taventra total always agree with the ledger. User reviews support this focus: complaints about established products centre on difficult setup, slow screens, invoice-scanning errors and contract terms ([G2 on Restaurant365](https://www.g2.com/products/restaurant365); [G2 on MarketMan](https://www.g2.com/products/marketman/reviews)) [summary].

The managers' home screens follow from this [judgement]. A general manager sees yesterday and month to date against budget and last year, then labour, margin, estimated profit and items needing attention. An operations manager covering several sites sees one row per property with traffic lights, then opens a site, a department and the entries behind it.

## Files first, then Xero, QuickBooks and Sage

### Most packages connect, but "Sage" is several products

An **API** is the official door one system offers another. The customer signs in at Xero or Sage, approves the connection, and Taventra never sees their password.

| Product | Can it connect? | What to know |
|---|---|---|
| **Xero** | Yes | P&L, balance sheet, bank summary and budgets, with department splits ([Xero reports](https://developer.xero.com/documentation/api/accounting/reports)) [vendor copy] |
| **QuickBooks Online** | Yes | P&L by class or department ([Intuit](https://developer.intuit.com/app/developer/qbo/docs/api/accounting/report-entities/profitandloss)); reports changed and deleted records for 30 days ([Intuit](https://developer.intuit.com/app/developer/qbo/docs/learn/explore-the-quickbooks-online-api/change-data-capture)) [vendor copy] |
| **Sage Accounting** | Yes | No P&L report was seen in the documentation, so it is probably built from account totals ([Sage API](https://developer.sage.com/accounting/apis/sagebusinesscloudaccounting/3.1.0/accounting)) [vendor copy] |
| **FreeAgent** | Yes | P&L totals, bills and bank balances; no department split seen ([FreeAgent](https://dev.freeagent.com/docs/profit_and_loss)) [vendor copy] |
| **Sage 200** | Yes, with limits | Customers must sign in again at least every 90 days ([Sage 200](https://developer.sage.com/200-uk/docs/latest/api/getting-started-with-the-api/authentication/token-lifetime.md)) [vendor copy] |
| **Sage Intacct** | Yes, gated | Needs a licence ([Sage Intacct](https://developer.sage.com/intacct/docs/1/sage-intacct-rest-api/get-started/try-it)) [vendor copy]; marketplace partners pay USD 2,500 a year ([Apideck](https://www.apideck.com/accounting-api-pricing)) [summary] |
| **Business Central** | Yes | Usage limits apply ([Microsoft](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/administration/operational-limits-online)) [summary]; its report access was not confirmed |
| **Sage 50 desktop** | Files only, in practice | No modern online API; a paid developer kit exists ([Sage community](https://developer-community.sage.com/topic/495-api-for-sage-50/)) [summary] |

### Read first, write later

The recommended order is [judgement]:

1. **File import and export.** Monthly account totals, budgets and unpaid bills, with column matching saved for each business. It needs no outside approval, and it builds the matching screen every later link uses.
2. **Xero**, read-only.
3. **QuickBooks Online**, read-only.
4. **Sage Accounting**, read-only.
5. **Sending drafts back** to those three: supplier bills, then a daily sales summary, for the accountant to approve. This needs separate permission from the customer.
6. **FreeAgent**, then Sage 200, Intacct or Business Central when a paying group asks.

Popularity supports the first three names: a survey with 200 UK respondents found Xero, QuickBooks and Sage most common ([Chift](https://www.chift.eu/blog/the-accounting-software-landscape-in-the-uk-a-2026-guide-for-saas-vendors)) [summary; vendor survey, not hospitality-specific]. Pilot customers should still be asked what they use before steps 3 and 4 are fixed.

A nightly update of monthly totals by account and department is enough for managers [judgement]. No package reviewed labels every interest, tax and depreciation account in a way Taventra can rely on, so **an accountant must confirm the matching before EBITDA is shown as final**.

Xero also allows only two active tracking categories, its labels for splitting figures ([Xero](https://developer.xero.com/documentation/api/accounting/types)) [vendor copy]. We suggest one for property and one for department.

### Early costs are small, but Xero has a hidden queue

| Xero level | Monthly price | Connected businesses | Condition |
|---|---|---|---|
| Starter | Free | 5 | None found |
| Core | AUD 35 | 50 | No certification |
| Plus | AUD 245 | 1,000 | Certification; needed for an App Store listing |
| Advanced | AUD 1,445 | 10,000 | Certification and security assessment |

*Prices from [Xero](https://developer.xero.com/pricing) [summary, possibly an older copy]; certification rules from [Xero](https://developer.xero.com/documentation/guides/remote-mcp/overview/) [vendor copy]. No official price in pounds was found.*

**Each Xero customer can hold only five uncertified apps in total** ([Xero](https://developer.xero.com/documentation/guides/oauth2/limits/)) [vendor copy]. A business already at five could not connect Taventra until Taventra is certified. Certification may therefore matter before the 50-connection limit does.

QuickBooks has a free level, after which calls are blocked, and requires a compliance questionnaire before live use ([Intuit](https://developer.intuit.com/app/developer/qbo/docs/get-started/partner-faq); [Intuit](https://developer.intuit.com/app/developer/qbo/docs/go-live/publish-app)) [vendor copy]. Sage Accounting has no test environment beyond 30-day trials ([Sage](https://developer.sage.com/accounting/docs/v1.0.0/guides/learning/key-concepts/best-practices)) [vendor copy].

Services that connect to many packages through one link look convenient but cost more at this size. For 10 businesses, Xero direct is AUD 35 a month. Codat's listed price works out at £250 ([Codat](https://www.codat.io/plans/)), though another source reports quote-only deals ([Vendr](https://www.vendr.com/marketplace/codat)). Merge is USD 650 ([Merge](https://www.merge.dev/pricing/unified)) [summary]. These services also place another company between Taventra and customers' financial data.

### Bank, privacy and AI limits shape the design

Taventra should show the "bank balance in your accounts as at [date]", read from the accounting package, and never ask for bank log-ins. Dashboards that gather several payment accounts are an FCA example of a regulated service ([FCA guidance](https://handbook.fca.org.uk/handbook/perg15)) [summary]. Our view is that reading the ledger falls outside that, but no FCA statement on accounting software was found, so it needs a short legal opinion [judgement].

For privacy, Taventra would normally process data on the customer's behalf, under a written contract ([ICO](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/accountability-and-governance/contracts-and-liabilities-between-controllers-and-processors-multi/what-needs-to-be-included-in-the-contract/)) [summary]. Account names can identify people; FreeAgent's own example includes "Salary and Bonuses: Bob Bobson" ([FreeAgent](https://dev.freeagent.com/docs/trial_balance)) [vendor copy]. Taventra should store totals only and merge any account named after a person [judgement].

On AI, Xero bans using its API data to train or enhance AI models ([Xero terms](https://developer.xero.com/xero-developer-platform-terms-conditions)). Intuit's terms, updated 12/11/2026 and enforceable for existing developers from 12/12/2026, ban it even for combined or transformed data ([Intuit terms](https://developer.intuit.com/app/developer/qbo/docs/legal-agreements/intuit-terms-of-service-for-intuit-developer-services)) [summary]. Whether an assistant may *answer a question* from a customer's own live figures was not confirmed. Until it is, imported accounting figures should stay out of the Taventra Assistant [judgement].

## Four questions must be settled before launch

| Open question | Why it matters | Who can answer | What can continue |
|---|---|---|---|
| **USALI licence and exact line list.** The manual was not opened. HFTP, its publisher, runs a licensing scheme for software ([Hotel Online](https://www.hotel-online.com/news/hftp-introduces-usali-stamp-licensing-program)) [summary]; terms and price were not found. | Copying its wording or claiming compliance carries legal risk. Sources also conflict on where card fees and service charges belong. | HFTP; the purchased manual | An own-worded "USALI-aligned layout" with adjustable lines |
| **Accountant's confirmation** of VAT on deposits and mixed packages, voucher types and unused vouchers, tips and service charge, and leases | Errors would distort revenue, VAT and EBITDA | A UK hospitality accountant | Screens and storage, with these treatments as settings |
| **Xero and Intuit AI clauses** | A breach could put the connection at risk | Each vendor in writing; legal advice | Everything except accounting data in the Assistant |
| **Developer registration without a registered company.** No vendor's rule was found. | Commercial terms may need a legal entity | Each vendor's developer support | File import, which needs no vendor account |

Smaller gaps remain. The FCA position above needs legal confirmation. No UK source was found for month-end deadlines, approval limits or the size of difference that needs explaining, so these must be customer settings. Event- and spa-specific finance, such as memberships and therapist commission, needs its own check. Product screens could not be viewed, so comparisons rest on written descriptions.

## Conclusion

The most valuable part of a hospitality finance system is not the EBITDA figure but the ability to trust it and trace it. A manager who can move from a poor month to one department, then to the late invoice or overstaffed week behind it, can act. The shift and delivery records sit in the operations system, not the ledger, so in our judgement this is where Taventra has the advantage.

This also reduces the risk of starting. File import, two P&L layouts, frozen budgets and the daily close need no vendor approval and no paid service, and they produce the matching rules every later connection depends on. The decision to make now is whether the owner accepts the central boundary: Taventra explains and controls the money, while the customer's accounting package keeps the official books.

## Added 26/12/2026: EBITDA, budgets and key figures

Search summaries unless marked read; most sites could not be opened from here.

- EBITDA is calculated from net profit or from operating profit, and the two can differ when net profit holds items outside operations [S] — [Corporate Finance Institute](https://corporatefinanceinstitute.com/resources/knowledge/finance/what-is-ebitda/), [Xero](https://www.xero.com/au/glossary/ebitda/).
- It is not defined by IFRS and businesses calculate it differently [S] — [IASB staff paper](https://www.ifrs.org/content/dam/ifrs/meetings/2021/october/iasb/ap21d-operating-profit-or-loss-before-depreciation-and-amortisation.pdf). It hides debt and big purchases [S].
- The FRC says measures such as adjusted EBITDA should not be given more weight than the official figures; its work covers listed companies [S] — [FRC](https://www.frc.org.uk/news/october-2021/frc-review-of-alternative-performance-measures-by).
- Hotels are commonly valued on sustainable EBITDA times a multiple [S] — [isurv](https://isurv.com/info/150/hotels/1080/getting_to_the_correct_value_%E2%80%93_profitability). Business rates for pubs use fair maintainable trade without VAT instead [V, read in part] — [GOV.UK](https://www.gov.uk/government/publications/valuation-of-public-houses-2026/valuation-of-public-houses-2026).
- Hotel budgets: gather data, set goals, forecast revenue, allocate costs, plan for the unexpected, review at least monthly; include big purchases and contingency [V, read] — [Mews](https://www.mews.com/en/blog/hotel-budget). Department managers prepare their own part; budgets start from last year or zero [S] — [NetSuite](https://www.netsuite.com/portal/resource/articles/financial-management/hotel-budgeting.shtml).
- Break-even sales = fixed costs ÷ share of sales left after variable costs [S] — [Toast](https://pos.toasttab.com/blog/on-the-line/how-to-calculate-break-even-point).
