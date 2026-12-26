# Trace every pound from sale to bank

**Taventra can show a manager the full path from sales to net profit, but today it holds only part of the figures.** Net takings, clocked wages, stock deliveries, event invoices and completed spa treatments can feed Finance now, with rules. Supplier bills, overheads, employer payroll costs, food and drink split, asset costs, loans, tax and bank balances are missing. So the app can estimate parts of gross profit and wage cost. It cannot yet produce a true EBITDA, net profit, cash flow or CAPEX figure. Your definitions are right: CAPEX buys something that lasts more than a year, and EBITDA margin is EBITDA ÷ revenue × 100, using sales without VAT. The first job is to give every figure one owner, so nothing counts twice. The second is to add bills, overheads and a proper CAPEX record.

## One-page summary

| Question | Short answer |
|---|---|
| How does the money flow? | Sales − stock used = gross profit. Take off department costs, shared costs, rates, insurance and rent to reach EBITDA. Then take off depreciation, interest and tax to reach net profit. |
| Is profit the same as cash? | No. CAPEX, loan repayments, tax payments and VAT move the bank at different times. |
| What does a general manager control? | Mostly sales down to GOP (gross operating profit). Owners, lenders and tax rules shape what comes below. |
| What works in the app now? | Takings, hours and pay rates, stock, events, spa and rooms sold. Most need a rule or fix. |
| What is missing? | Bills, overheads, payroll results, CAPEX amounts, loans, tax, bank balance and a finance budget. |
| Biggest accuracy risk | The same sale or cost arriving from two places. |
| Biggest privacy risk | A small department's wage total revealing one person's pay. |
| What changes in the draft design? | Add a CAPEX screen and asset list, a company record, privacy rules, loan figures and a simple "day complete" check. Bring basic bills and overheads into the first release. |
| Nearest dates | New tipping duty and proposed CAPEX tax change: 01/01/2027. Alcohol duty: 01/02/2027. Minimum wage: 01/04/2027. |

**Our recommendation:** build the shared rules, bills and monthly wage total before the attractive screens. Without them, the profit figure would look exact and be wrong.

**How to read the marks**

| Mark | Meaning |
|---|---|
| **[read]** | The page was opened, usually through a page-reading tool. |
| **[summary]** | Only a search summary was seen. Check it before relying on it. |
| **[ours]** | Our judgement, standard arithmetic or invented example. |
| **[app]** | Found in a read-only check of the app's code on 26/12/2026. The live system was not tested. |

This is planning information, not tax, legal or accounting advice. Nothing here says that Taventra complies with USALI, the hotel accounting layout.

## The profit ladder shows who controls what

All examples use one invented business, **Example Hotel**, for the year to 31/12/2026. It has 50 rooms, a restaurant and bar, and a small spa. It owns part of its property and rents the rest. Money excludes VAT unless stated. **We checked the worked examples with a script, and all the checks passed.** They are illustrations, not targets [ours].

| Line | £ | % of sales | Who mainly acts on it |
|---|---:|---:|---|
| **Sales** | **2,000,000** | **100.0%** | All departments |
| Stock used: food 150,000; drink 62,500; spa 10,000 | (222,500) | 11.1% | Chefs, bar and spa |
| **Gross profit** | **1,777,500** | **88.9%** | Department managers |
| Department wages | (640,000) | 32.0% | Department managers |
| Other department costs | (237,500) | 11.9% | Department managers |
| **Department profit** | **900,000** | **45.0%** | Department managers |
| Shared costs: administration, IT, marketing, repairs, energy | (380,000) | 19.0% | General manager |
| **GOP** | **520,000** | **26.0%** | General manager |
| Business rates and insurance | (70,000) | 3.5% | Owner |
| **EBITDAR** (EBITDA before rent) | **450,000** | **22.5%** | Owner and landlord |
| Rent | (180,000) | 9.0% | Owner |
| **EBITDA** after rent | **270,000** | **13.5%** | General manager and owner |
| Depreciation 90,000; amortisation 5,000 | (95,000) | 4.8% | Owner's past CAPEX |
| **Operating profit** | **175,000** | **8.8%** | Owner |
| Interest | (35,000) | 1.8% | Owner and lender |
| **Profit before tax** | **140,000** | **7.0%** | Owner |
| Corporation tax, estimated | (33,350) | 1.7% | Company and accountant |
| **Net profit** | **106,650** | **5.3%** | Owner |

After £40,000 of dividends, £66,650 stays in the business as retained profit.

### Department results explain the total

| Department | Sales | Stock used | Wages | Other costs | Department profit |
|---|---:|---:|---:|---:|---:|
| Rooms | 1,100,000 | 0 | 260,000 | 120,000 | 720,000 |
| Food and drink | 750,000 | 212,500 | 330,000 | 90,000 | 117,500 |
| Spa | 100,000 | 10,000 | 45,000 | 15,000 | 30,000 |
| Other, such as room hire | 50,000 | 0 | 5,000 | 12,500 | 32,500 |
| **Total** | **2,000,000** | **222,500** | **640,000** | **237,500** | **900,000** |

**A whole-hotel gross profit is a weak guide.** Rooms use almost no stock, so they push it up. Judge food and drink by gross profit. Judge rooms and spa by department profit [ours].

Gross profit also has more than one meaning. UK company accounts allow two layouts, and one has no gross profit line ([Company accounts rules](https://www.legislation.gov.uk/uksi/2008/409/schedule/1)) [read]. Never compare a manager's gross profit with a competitor's published figure without checking what each includes [ours].

Neither layout has an EBITDA line either [ours, from the layouts read]. The app must show its own definition beside the figure. We recommend **EBITDA after rent** as the normal view, because rent is money the business really pays [ours].

### EBITDA is not the bank balance

| Step | £ |
|---|---:|
| EBITDA | 270,000 |
| Less tax paid | (30,000) |
| Less extra money tied up in stock, debts and bills | (10,000) |
| **Operating cash flow** | **230,000** |
| Less CAPEX to keep the hotel in order | (60,000) |
| Less interest | (35,000) |
| **Free cash flow** | **135,000** |
| Less loan repayments | (50,000) |
| Less growth CAPEX | (35,000) |
| Less dividends | (40,000) |
| **Increase in bank balance** | **10,000** |

The bank rose from £110,000 to £120,000. Yet EBITDA was £270,000 and net profit was £106,650. All three figures are right. They answer different questions [ours].

Some of the £120,000 is not free to spend. Guest deposits are £40,000, and £35,000 is owed for VAT and payroll tax. That leaves **£45,000 of free cash**, before supplier bills and corporation tax [ours].

### Every sale has several dates

A sale can be earned, taxed, paid and banked on four different days. Take a £1,200 event deposit that includes 20% VAT. £200 is VAT. £1,000 is held for the customer until the event [ours].

Hotel deposit VAT belongs to the return for the period when the money arrived. It stays due on a kept deposit ([HMRC Notice 709/3](https://www.gov.uk/guidance/hotels-holiday-accommodation-and-vat-notice-7093)) [read]. The app must therefore store the sale date, VAT date, payment date and bank date separately [ours].

Packages need a fair split too. A £240 dinner, bed and breakfast package is £200 without VAT. If the normal net prices are £180, £50 and £20, the split is £144 rooms, £40 dinner and £16 breakfast [ours].

## The working year runs from today's till to final accounts

No standard UK timetable was found. This rhythm is our proposal, and each business should set its own days [ours].

| When | What people do | What the manager decides |
|---|---|---|
| **Every shift** | Count cash without seeing the expected amount; explain differences; second person signs | Look into differences, refunds and open tables |
| **Every day** | Close sales, compare with budget and last year, check labour and unsettled payments | Change staffing, rates or bookings; chase missing days |
| **Every week** | Look four weeks ahead at sales and labour, 13 weeks at cash; check key stock, prices and overdue debts | Change rota, buying, menu or payment dates |
| **Month end, days 1 to 8** | Count stock, add missing costs, replace estimated wages, check balances, review and lock | Explain differences and agree actions |
| **By day 10** | Issue the final pack and update the forecast | Hold the monthly performance meeting |
| **Every quarter** | Check VAT, loans, contracts, CAPEX and the full-year outlook | Delay, speed up or refinance spending |
| **August to December** | Build and approve next year's budget | Agree targets; freeze the approved version |
| **Year end** | Give stock, assets, debts and cut-off records to the accountant | Compare management profit with final accounts |

Two month-end words matter. An **accrual** is a cost already used but not yet billed. For example, £1,000 received, less £100 returned and £700 invoiced, leaves £200 to add. A **prepayment** is paid early and spread. A £12,000 insurance bill costs £1,000 a month [ours].

### Budget, forecast and actual must stay separate

The **budget** is the approved promise. The **forecast** is the latest expectation. The **actual** is what happened. A new forecast must never overwrite the budget [ours].

A useful budget starts with drivers: rooms available, share sold and rate; covers and spend; treatments; events. Then add hours, pay, stock, overheads and CAPEX. Phase it by season and trading days, not by dividing the year by 12 [ours].

A 2027 budget needs old wage rates for January to March and new rates from 01/04/2027. If 37,500 hours were paid at the adult minimum, the 50p rise adds £18,750 before employer costs [ours].

### Tax belongs on the company calendar

| Item | Usual timing | Effect |
|---|---|---|
| VAT | Usually one month and 7 days after the period ([GOV.UK](https://www.gov.uk/submit-vat-return)) [read] | Cash, not a sales or profit line when recoverable |
| Payroll tax | 22nd of the next tax month if paid electronically ([GOV.UK](https://www.gov.uk/pay-paye-tax)) [read] | Employer National Insurance is a cost; staff deductions are money owed |
| Corporation tax | 9 months and 1 day after the period, for taxable profits up to £1.5m ([GOV.UK](https://www.gov.uk/pay-corporation-tax)) [read] | Below EBITDA; cash later |
| Company accounts | 9 months after year end; different for first accounts ([GOV.UK](https://www.gov.uk/prepare-file-annual-accounts-for-limited-company)) [read] | Filing |
| Company tax return | 12 months after the period (same page) [read] | Filing |

For Example Hotel's year to 31/12/2026, corporation tax would fall due on 01/10/2027 and accounts on 30/09/2027 [ours].

Corporation tax is 19% on profits up to £50,000 and 25% above £250,000. Relief applies between them, and related companies share the limits ([GOV.UK](https://www.gov.uk/corporation-tax-rates)) [read]. For £140,000 of taxable profit, the estimate is £35,000 − £1,650 = **£33,350**. This assumes one company with no related companies, and taxable profit equal to accounting profit, which is rarely exact [ours].

**Tax must stay at company level.** A property does not pay corporation tax. Sole traders and partners pay income tax instead [ours].

## Exact formulas stop managers arguing

In this table, "sales" always means sales without VAT. Every formula and example is standard arithmetic or our invented case [ours]. Hotel room formulas also match the [CoStar glossary](https://www.costar.com/products/str-benchmark/resources/glossary) [summary].

### Profit figures

| Figure | Exact formula | Example Hotel | What it needs | Most common mistake |
|---|---|---|---|---|
| Stock used | Opening stock + purchases ± transfers − supplier credits − closing stock | One month's food: 12,000 + 14,500 − 1,000 credits − 13,000 = £12,500 | Two full counts, deliveries, credits | Adding waste again |
| Gross profit | Sales − stock used | 2,000,000 − 222,500 = £1,777,500 | Sales, stock | Using purchases without a count |
| Gross profit margin | Gross profit ÷ sales × 100 | Food 70%; drink 75% | Food and drink split | Using sales with VAT |
| Dish margin | (Net price − ingredient cost) ÷ net price × 100 | £18 menu price = £15 net; (15 − 4.50) ÷ 15 = 70% | Recipe, VAT rate | Confusing margin with markup |
| Dish price | Ingredient cost ÷ (1 − target margin) × (1 + VAT rate) | 4.50 ÷ 0.30 × 1.20 = £18 | Target, cost, VAT | Adding 70% to cost |
| Prime cost % | (Food and drink used + their wages) ÷ their sales × 100 | (212,500 + 330,000) ÷ 750,000 = 72.3% | Stock, wages | Mixing hotel wages with restaurant sales |
| Department profit | Department sales − its stock − wages − other direct costs | Rooms: £720,000 | Department on every record | Adding head-office costs |
| GOP | Department profits − shared costs | 900,000 − 380,000 = £520,000 | Bills, overheads | Taking rent off |
| EBITDA | GOP − rent − rates − insurance − management fees | 520,000 − 180,000 − 70,000 = £270,000 | Property costs | Not saying before or after rent |
| EBITDA from the bottom | Net profit + tax + interest + depreciation + amortisation | 106,650 + 33,350 + 35,000 + 90,000 + 5,000 = £270,000 | Matched accounts | Missing one-off or lease items |
| **EBITDA margin** | EBITDA ÷ sales × 100 | 270,000 ÷ 2,000,000 = **13.5%** | Both on the same basis | Showing 0% when there are no sales |
| Operating profit | EBITDA − depreciation − amortisation | £175,000 | Asset records | Leaving out losses on sold assets |
| Profit before tax | Operating profit − interest paid + interest received | £140,000 | Loan interest | Treating loan repayments as cost |
| Net profit | Profit before tax − tax | £106,650 | Company tax | Showing it as a property's result |
| Net profit margin | Net profit ÷ sales × 100 | 5.3% | Net profit, sales | Calling it EBITDA margin |

### Operating figures

| Figure | Exact formula | Example Hotel | What it needs | Most common mistake |
|---|---|---|---|---|
| Occupancy | Rooms sold ÷ rooms available × 100 | 11,000 ÷ 18,250 = 60.3% | Dated room count | Using today's room count for past years |
| ADR, average room rate | Room sales ÷ rooms sold | 1,100,000 ÷ 11,000 = £100 | Room money | Leaving breakfast in room sales |
| RevPAR | Room sales ÷ rooms available | £60.27 | Same | Dividing by rooms sold |
| TRevPAR | All hotel sales ÷ rooms available | £109.59 | All sales | Including VAT or tips |
| GOPPAR | GOP ÷ rooms available | £28.49 | Complete costs | Showing it with costs missing |
| Spend per cover | Food and drink sales ÷ covers | 750,000 ÷ 30,000 = £25 | Covers | Counting event guests but not event sales |
| Wage % | Wages ÷ sales × 100 | (640,000 + 130,000 shared) ÷ 2,000,000 = 38.5% | Full employer cost | Using basic pay only |
| Sales per labour hour | Sales ÷ hours worked | 2,000,000 ÷ 50,000 = £40 | Hours, including salaried staff | Using planned hours |
| Spa room use | Treatment hours sold ÷ hours available × 100 | 1,500 ÷ 3,000 = 50% | Room hours | Counting cancelled treatments |
| Event profit | Event sales − stock − staff − other direct costs | 3,000 − 800 − 700 − 100 = £1,400 | Costs by event | Using the quote as sales |
| Like-for-like sales | (This year − last year) ÷ last year × 100, same sites and weeks | (2,000,000 − 1,940,000) ÷ 1,940,000 = 3.1% | Opening and closure dates | Including new sites |
| Flow-through | Change in GOP ÷ change in sales × 100 | 27,000 ÷ 60,000 = 45% | Two like periods | Using it when sales barely move |
| Break-even sales | Fixed costs ÷ (1 − variable costs ÷ sales) | 1,160,000 ÷ 0.65 = £1,784,615 before tax | Fixed or variable label | Treating all wages as variable |

For break-even, Example Hotel has £700,000 of variable costs. The other £1,160,000 includes depreciation and interest. Last year's GOP was £493,000 [ours].

### Cash, CAPEX and owner figures

| Figure | Exact formula | Example Hotel | What it needs | Most common mistake |
|---|---|---|---|---|
| Free cash flow | EBITDA − tax paid ± working capital change − upkeep CAPEX − interest | £135,000 | Bank and accounts | Using tax charged, not paid |
| Working capital | Stock + customer debts + prepayments − suppliers − accruals − deposits − VAT and payroll tax | In £000: 22 + 60 + 15 − 95 − 30 − 40 − 35 = −103 | Month-end balances | Treating a negative as always bad |
| Days customers take to pay | Customer debts ÷ credit sales × 365 | 60,000 ÷ 800,000 = 27 days | Credit sales | Dividing by all sales |
| Days to pay suppliers | Supplier debts ÷ credit purchases × 365 | 95,000 ÷ 600,000 = 58 days | Bills, due dates | Praising a rise caused by cash trouble |
| Net debt | Loans + overdraft + hire purchase − cash | 600,000 + 50,000 − 120,000 = £530,000 | Loan balances | Mixing with and without leases |
| Net debt to EBITDA | Net debt ÷ EBITDA | 1.96 times | Same rent basis | Leases in one half only |
| Debt service cover | (EBITDA − tax paid − upkeep CAPEX) ÷ (interest + repayments) | 180,000 ÷ 85,000 = 2.12 times | Loan wording | Ignoring the lender's own formula |
| Loan headroom | Cash available − lender's limit × debt service | At 1.40 times: £61,000 | Limit, test date | Saying "compliant" |
| Rent cover | EBITDAR ÷ rent | 450,000 ÷ 180,000 = 2.5 times | Rent marked separately | Using EBITDA after rent |
| ROCE | Operating profit ÷ (total assets − debts due within a year) × 100 | 175,000 ÷ 1,500,000 = 11.7% | Balance sheet | Comparing old and new asset values |
| CAPEX % of sales | CAPEX ÷ sales × 100 | 95,000 ÷ 2,000,000 = 4.75% | Asset spending | Adding repairs or repayments |
| Straight-line depreciation | (Cost − expected sale value) ÷ years used | (12,000 − 1,200) ÷ 8 = £1,350 a year | Life, start date | Starting on payment date |
| Payback | Project cost ÷ yearly extra net cash | 120,000 ÷ 30,000 = 4 years | Business case | Using extra sales, not extra cash |

ROCE means return on capital employed. It compares operating profit with the long-term money in the business.

**Show "not available" when the data is missing or the bottom number is zero.** Negative EBITDA also makes debt ratios meaningless. Never turn either case into 0% [ours].

## CAPEX leaves the bank now and profit later

CAPEX buys, builds or meaningfully improves something used for more than one year. Your definition is correct. The cost goes on the balance sheet, then reaches profit over its useful life. For intangible items such as bought software, this is called amortisation.

Take a new £12,000 oven, with £1,200 expected sale value after eight years [ours]:

| Where you look | Effect |
|---|---|
| Bank | £12,000 leaves now, plus £2,400 VAT until any recovery |
| EBITDA | No direct cost |
| Profit | £1,350 depreciation each year, or £112.50 a month |
| Balance sheet after two years | £9,300 book value |
| If then sold for £7,000 | £2,300 loss, shown outside EBITDA |

This is why a business can report strong EBITDA and still run short of cash.

### Choose CAPEX or repair before approving

HMRC normally treats restoring something as a repair. Improving it, or replacing the whole asset, is normally capital. A mixed job can be split if the invoice supports it. Without a split, HMRC's guidance treats it all as capital ([HMRC toolkit](https://www.gov.uk/guidance/capital-v-revenue-expenditure-toolkit/acquisition-improvement-and-alteration-of-assets)) [read].

| Spending | Likely choice [ours] | Reason |
|---|---|---|
| New oven, delivery and installation | CAPEX | New asset and cost of making it ready |
| Oven door seal | Repair | Keeps the oven working |
| Replace the whole boiler | CAPEX | Whole system replaced |
| Repaint bedrooms like for like | Repair | Restores them, even if costly |
| New bathrooms and layout | Mostly CAPEX | Improvement; split out redecoration |
| 20 televisions at £300 | CAPEX as one £6,000 group | Small items can form one purchase |
| Monthly software | Running cost | No lasting asset bought |
| Training and pre-opening wages | Running cost | Track in the project, not as an asset |

Heating, lifts, electrics and similar systems have a special test. If the spend is more than 50% of replacement cost, all of it is capital (same HMRC toolkit) [read].

No official minimum amount was found. Each business should set one and allow similar items to be grouped [ours]. Large repairs must not be labelled CAPEX just to improve EBITDA.

### Follow one path from request to payback

| Stage | What the app records | Rule |
|---|---|---|
| 1. Request | Need, options, quotes, full cost, closure time | Include repair, lease and do nothing |
| 2. Review | Safety, upkeep, brand, saving or growth | Safety work does not need payback |
| 3. Approval | Amount, funding, approver | Nobody approves their own request |
| 4. Order | Money promised but not billed | Budget approval is not permission to order |
| 5. Bill and payment | Invoice date and payment date | Link both to the project |
| 6. In use | Start date, life and expected sale value | Depreciation starts here |
| 7. Review | Extra cash at 6 and 12 months | Compare with the original case |

Suppose Example Hotel plans a **£120,000 refurbishment of 10 bedrooms** in 2027. This is separate from its £95,000 of 2026 CAPEX. It expects £30,000 of extra net cash for seven years [ours].

| Test | Expected | If cash is 30% lower |
|---|---:|---:|
| Yearly extra cash | £30,000 | £21,000 |
| Payback | 4.0 years | 5.7 years |
| Value today, after a 10% yearly return target | +£26,053 | −£17,763 |
| Yearly return over the life | 16.3% | 5.3% |

The project looks good only if the extra cash is real. If the work just stops sales falling, call it upkeep, not growth. Always show the weaker case.

Orders matter as much as invoices. If £70,000 is billed, £35,000 is on order and £22,000 is still needed, the final cost is **£127,000**. That is £7,000 over. Looking only at bills would wrongly show £50,000 left [ours].

Some hotels set aside a **replacement reserve**. One UK hotel source says 3% to 5% of revenue is common ([HOSPA](https://www.hospa.org/post/interpreting-and-auditing-hotel-accounts-in-2016-part-7)) [summary; 2016]. At an example 4%, Example Hotel sets aside £80,000. Starting with £60,000 and spending £95,000 leaves £45,000 [ours]. The reserve is not depreciation. Never deduct both as the same cost.

### Tax relief follows different rules

For equipment, depreciation does not reduce corporation tax directly. **Capital allowances** may do so instead. Bought software can follow different rules [ours]. These rules were found on 26/12/2026:

| Rule | Position | Status |
|---|---|---|
| Annual Investment Allowance | 100% relief up to £1m a year on most equipment; not cars ([GOV.UK](https://www.gov.uk/capital-allowances/annual-investment-allowance)) [read] | In force |
| Full expensing | 100% for companies buying new equipment; not cars ([GOV.UK](https://www.gov.uk/capital-allowances/first-year-allowances)) [read] | In force |
| Special rate first-year allowance | 50% on new special-rate items; companies only (same page) [read] | In force |
| Main first-year allowance | 40% from 01/01/2026 (same page) [read] | In force |
| Yearly allowance on the remaining balance | Main rate 14% from 01/04/2026 for companies and 06/04/2026 for income tax; special rate 6% ([GOV.UK](https://www.gov.uk/work-out-capital-allowances/rates-and-pools)) [read] | In force |
| Buildings allowance | 3% a year, with conditions ([GOV.UK](https://www.gov.uk/guidance/claiming-capital-allowances-for-structures-and-buildings)) [read] | In force |
| **Main first-year allowance to rise to 50%** | For spending from 01/01/2027 ([HMRC paper](https://www.gov.uk/government/publications/reduce-the-main-rate-writing-down-allowance-and-increase-the-main-rate-first-year-allowance/capital-allowances-reduce-the-main-rate-writing-down-allowance-and-increase-the-main-rate-first-year-allowance)) [read] | **Proposed, not yet law** |
| **Main yearly allowance to fall to 12%** | Periods beginning from 01/04/2027 for companies; 06/04/2027 for income tax (same paper) [read] | **Proposed, not yet law** |

If the full £12,000 oven qualifies for 100% relief, the tax saved is £3,180 at Example Hotel's 26.5% rate on its next pound of profit. It would be £2,280 at 19% or £3,000 at 25% [ours]. The proposed 50% rate may matter less to small companies that already get 100% relief. Do not delay a needed purchase for it without asking the accountant.

Hire purchase and loans split into interest, which reduces profit, and repayments, which reduce cash. The app must not call repayments CAPEX or an expense [ours].

## The app can link only part of this today

"Works now" means the record exists and can feed an **estimate** with the stated rule. It does not mean that a Finance screen already uses it. Facts below come from the code review [app]; proposed fixes are ours.

| Part of the app | What it should give Finance | Status | What must happen |
|---|---|---|---|
| Takings | Daily net sales by area | **Needs a fix** | Work without Rota; split food and drink; allow refund days; stop two systems adding together |
| Hotel system link | Rooms sold and available | **Works now, with a rule** | Exclude practice data; keep dated room numbers and a monthly copy, as old days are deleted after 400 days |
| Room sales from the hotel system | Rooms sales, ADR and RevPAR | **Missing** | Bring in money, or use rooms takings |
| Housekeeping | Cost per room | **Missing** | Record linen and laundry bills; no cost exists there |
| Food and drink service | Covers and service context | **Missing money** | Use Takings for sales; do not invent a value |
| Recipes | Dish margin and expected cost | **Works now** | Actual versus expected needs dish sales from the till |
| Stock and stocktakes | Stock used and stock value | **Needs a fix** | Use two full, approved counts; keep value by date and more precise unit cost |
| Waste | Reason for lower margin | **Works now** | Show as "of which", never as another cost |
| Suppliers | Supplier name on a bill | **Needs a fix** | Add payment terms and usual cost line |
| Food safety deliveries | Proof goods arrived | **Needs a fix** | Link to the stock delivery and bill |
| Supplier bills and purchase orders | Costs, money owed and payments | **Missing** | Build them; this is the largest gap |
| Rent, energy, insurance, marketing | Costs down to EBITDA | **Missing** | Add bills and regular monthly costs |
| Events | Net sales, deposits and debts | **Needs a fix** | Add deposit, interim and final bills, less credits; count sales when the event happens |
| Spa treatments | Completed treatment sales | **Needs a new total** | Use completed lines only; flag missing prices; exclude bookings and no-shows |
| Spa vouchers and payments | Money held and cash | **Missing detail** | Store price paid, free or sold, payment date and refund |
| Rota | Planned wages and hours | **Works now, with a rule** | Exclude drafts; keep plan apart from actual |
| Rota budgets and forecasts | Starting point for next year | **Needs a fix** | Confirm VAT and employer costs; add months and departments |
| Clocked time | Estimated hourly wages | **Works now, with a rule** | Use approved time and the department worked |
| Pay and salaries | Full wage cost | **Needs a fix** | Add salary ÷ 12, National Insurance, pension and holiday; flag missing rates |
| Payroll results | Final wages | **Missing** | Import department totals after the pay run |
| Leave and sickness | Holiday and sick pay | **Needs a fix** | Add holiday owed; do not add cover twice |
| Agency workers | Agency cost | **Missing** | Use bills; replace estimated hours |
| Maintenance repairs | Repair estimate | **Works now, with a rule** | Count each repair once; replace with the bill |
| Equipment list | Asset name, purchase date, warranty | **Needs a fix** | Link to a CAPEX record with cost, life and sale details |
| CAPEX and depreciation | Investment, book value, payback | **Missing** | Build requests through to review |
| Guest recovery | Cost of putting problems right | **Works as a note** | Keep out of profit; much is already in sales or stock |
| Compliance and licences | Fee reminder and cash forecast | **Needs a fix** | Add the amount; dates already exist |
| Tasks, checks and audits | No direct money | **No link needed** | Link only an actual bill or repair |
| Accounting packages | Final costs, loans, tax and bank | **Missing** | Start with a spreadsheet, then read-only links |
| Reports and Action Centre | Finance reports and reminders | **Needs a fix** | Add finance types; keep amounts out of phone alerts |

### Calculate each month in the same order

| Step | Rule |
|---|---|
| 1. Check the days | Every property is marked complete, not complete or closed for business |
| 2. Choose one source | One owner for each sales area, property and period; exclude practice data |
| 3. Remove VAT and money held | Use net sales; keep deposits, sold vouchers and optional tips apart |
| 4. Put sales in the right month | Stay, meal, event or treatment date; not payment date |
| 5. Work out stock | Two full approved counts; otherwise say "purchases estimate" |
| 6. Work out wages | Approved hours + salaries + employer costs + holiday + agency; replace with payroll |
| 7. Add bills and overheads | Use the month the goods or service were used; add accruals |
| 8. Build the ladder | Department profit, GOP, EBITDA, then company lines to net profit |
| 9. Check both EBITDA routes | Top-down and bottom-up must agree, using the same rent basis |
| 10. Name the gaps and lock | A missing cost says "missing", never £0; later changes need a new version and reason |

Use three labels: **Estimate**, **Provisional** and **Final**. A month becomes final only when its accounts are matched and balances checked [ours].

## Double counting and pay leaks need hard rules

These are the most likely ways to make profit look better or worse than it is.

| Trap | Safe rule [ours] |
|---|---|
| Event appears on the till and as an invoice | One sales owner for events |
| Spa sale is typed, booked and charged to a room | Count it once; the room charge is only a payment method |
| Two systems send food sales | Choose one; do not add them |
| Final event invoice used as the full sale | Add deposit and interim bills, then subtract credits |
| Deposit or voucher counted when sold and used | Hold it until the service, then count it |
| Delivery, food safety check and bill all counted | One purchase; the bill replaces the estimate |
| Waste added to stock used | It is already inside stock used |
| Sickness cover added to wages | Cover is already in worked hours |
| Agency hours and agency bill both counted | The bill replaces the estimate |
| Repair record and contractor bill both counted | The bill replaces the estimate |
| Same oven in repairs and CAPEX | One choice for each bill line |
| Estimated payroll and real payroll added | Real payroll replaces it |
| Accounting import added to app figures | One source per line each month |
| Optional tips counted as sales | Keep them as money held for staff |
| Sales between two companies in one group | Remove both sides from the group total |

### Totals can still reveal a salary

If a department has one paid person, its wage total is that person's pay. With two people, either one can work out the other. The same leak can come from taking other departments away from the property total, or comparing the months before and after someone joins [app; reasoning ours].

**Hiding only the wage line is not enough.** A reader could take visible costs and profit away from sales. So the app should [ours]:

| Protection | Proposed rule |
|---|---|
| Small teams | Hide below a minimum; start at five people, never below three |
| Subtraction | Hide a second department, or combine departments; hide linked profit too |
| Timing | Show monthly wage totals, not daily small-team costs |
| Drill-down | Only people with pay access can open individual pay |
| Sickness | Put sick pay inside wages, as a small total can reveal health information |
| Small properties | Apply the same rule to the whole property |
| Records and alerts | Hide pay from activity logs, exports, alerts and the Assistant unless access allows it |

The review also noticed that two existing labour cost calculations may not check property access themselves. This was not tested. It needs a separate security review before Finance uses them [app].

## Dated law changes belong in settings

Rates must be stored with a start date, end date and nation. Do not type them into the code or old budgets. The business rates items below cover England only.

| Date | Change | Status |
|---|---|---|
| 01/01/2026 | Accounting periods starting from this date put most leases on the balance sheet under the main UK standard ([HMRC](https://www.gov.uk/hmrc-internal-manuals/business-leasing-manual/blm10010)) [summary] | In force |
| 06/04/2026 | Sick pay from day one, with no lower earnings limit ([Acas](https://www.acas.org.uk/employment-rights-act-2025)) [read] | In force |
| 29/07/2026 | VAT Capital Goods Scheme threshold for property rises to £600,000; computers removed ([HMRC](https://www.gov.uk/government/publications/revenue-and-customs-brief-7-2026-changes-to-the-vat-capital-goods-scheme/changes-to-the-vat-capital-goods-scheme)) [read] | In force |
| 25/06/2026 to 01/09/2026 | 5% VAT on qualifying children's meals and some tickets ([HMRC](https://www.gov.uk/government/publications/revenue-and-customs-brief-5-2026-temporary-reduced-rate-of-vat-for-childrens-meals-tickets-and-family-attractions/temporary-reduced-rate-of-vat-for-childrens-meals-tickets-and-family-attractions)) [read] | Ended; still affects last year's figures |
| 01/01/2027 | Employers must consult on tipping policies and review them at least every three years ([Acas](https://www.acas.org.uk/employment-rights-act-2025)) [read] | Starts then |
| 01/02/2027 | Alcohol duty rises 4.55% ([HMRC](https://www.gov.uk/government/publications/changes-to-alcohol-duty-rates-from-1-february-2027/alcohol-duty-uprating-and-small-producer-relief-changes)) [read] | Published change |
| 01/04/2027 | Minimum wage: £13.21 for 21 and over; £11.27 for 18 to 20; £8.31 for under 18 and apprentices ([Budget 2026](https://www.gov.uk/government/publications/budget-2026-document/budget-2026-html)) [read] | Announced |
| 01/04/2027 | Small-property rates relief limit rises to £18,000 for qualifying hospitality, tapering to £21,000 (Budget 2026) [read] | Announced; England |
| 2027/28 and 2028/29 | Relief for qualifying pubs and music venues rises from 15% to 35%; the largest music venues stay at 15%; restaurants excluded ([GOV.UK](https://www.gov.uk/guidance/business-rates-pubs-and-live-music-venues-relief-local-authority-guidance)) [read] | Published guidance; England |
| 01/04/2027 | Overseas services: suppliers must charge UK VAT to unregistered buyers ([HMRC](https://www.gov.uk/government/publications/reverse-charge-on-supplies-received-from-abroad/reform-of-the-business-to-business-reverse-charge-for-supplies-of-services-from-overseas)) [read] | Planned; confirm final law |
| 01/04/2029 | VAT invoices must be electronic (Budget 2026) [read] | Announced; design not complete |
| No date | Guaranteed hours, shift notice and cancelled-shift pay ([Acas](https://www.acas.org.uk/employment-rights-act-2025)) [read] | No start date |
| No earlier than 2027 | Tighter limits on late payment ([GOV.UK](https://www.gov.uk/government/news/largest-crackdown-on-late-payments-in-over-25-years-as-landmark-bill-enters-parliament)) [read; timing summary only] | Not yet law |

Hospitality VAT was 20% in HMRC's latest hotel example, dated 17/12/2026 [read]. A search of Budget 2026 found no general hospitality VAT cut [summary].

### Lease rules can raise EBITDA without adding cash

Under the new lease rules, rent can become depreciation and interest. Suppose Example Hotel's £180,000 rent has five years left and uses a 6% rate [ours]:

| | Before the change | After the change |
|---|---:|---:|
| EBITDA | £270,000 | £450,000 |
| Profit before tax | £140,000 | £122,861 |
| Cash paid for rent | £180,000 | £180,000 |

EBITDA rises by 67%, yet cash does not change. Never put these two versions in one trend. The smallest companies may use another standard, so the accountant must confirm which rules apply.

## New evidence changes the draft design

The main direction still holds: the accounting package keeps the official books, and Taventra explains and forecasts. These parts should change [ours].

| Draft design now | What we learned | Recommended change |
|---|---|---|
| Leaves the asset register to the accounting package | CAPEX, depreciation and payback need asset cost and life | Add a **management asset list**. The accountant keeps the official register and tax claims |
| Big purchases sit in budgets and a payback calculator | A purchase must be tracked from request to review | Add a full CAPEX screen, approval right and project tracker |
| Bills arrive in release 2 | GOP and EBITDA are impossible without overheads | Put simple bills and regular costs in release 1; keep matching and photos for later |
| Employer costs arrive in release 2 | Early wages would be too low | Move the safe monthly wage total to release 1 |
| Daily close arrives in release 4 | A missing day can hide in a monthly total | Add "day complete" in release 1; build cash count later |
| Wages use clocked hours × pay | Salaried people can show no cost | Use salary ÷ 12 plus approved hourly time |
| The stock estimate uses deliveries and waste | Waste is already inside stock used | Use deliveries as the estimate; show waste only as an explanation |
| Stock used is worked out between approved stocktakes | A count can cover only part of the stock | Require two **full** approved counts |
| Tax appears for the "whole business" | One business can hold several companies | Add a company record, year end, accounting standard and related-company count |
| EBITDA adds back five items | Lease rules, interest received and asset sales can break the check | Add named matching items and before/after-lease labels |
| Department wages may be hidden | Profit can still reveal the hidden figure | Hide linked totals and prevent subtraction |
| Key figures stop short of loans | Owners need cash after debt and loan headroom | Add free cash flow, net debt, debt cover, rent cover, like-for-like sales and CAPEX % |
| Existing screens simply feed Finance | Takings needs Rota and lacks a food and drink split | Fix these links first; let Finance run without every module |

### Revised build order

| Order | Build | Why now |
|---|---|---|
| 1 | Finance lines, company record, one source per figure, takings fixes, bills and regular costs, safe wage total, spreadsheet import, month totals and "day complete" | These make EBITDA possible |
| 2 | Profit ladder, budgets and approval, main key figures | Managers can plan and compare |
| 3 | CAPEX requests, orders, asset list, depreciation and payback | This completes the path below EBITDA |
| 4 | Cash forecast, money held, debts, loans and alerts | Profit is linked to the bank |
| 5 | Full daily close, delivery matching, stock value, forecast and "what if" | Better speed and control |
| 6 | Read-only accounting links, then optional draft sending | Less typing and stronger final figures |

This makes release 1 larger, but it avoids releasing an EBITDA figure that misses major costs. Budgets can be tested alongside it, as they do not need live links.

## People must settle what software cannot

### Each business sets its own rules

No reliable standard was found for approval limits, stock differences, month-end days or warning levels. Offer clear blank settings or labelled examples, not "industry standards" [ours].

| Area | What the business chooses |
|---|---|
| Time | Financial year, trading-day cut-off, month-end days |
| Sales | One source for each area; package split; how event covers are counted |
| Profit | Hotel or restaurant layout; rent view; what counts as stock cost; shared costs |
| CAPEX | Minimum amount, asset lives, approval limits, payback target, contingency |
| Approvals | Who requests, approves and pays; what a sole owner records |
| Privacy | Minimum team size, never below the built-in floor |
| Warnings | Both £ and % limits; minimum bank balance |
| Lender | Exact loan formula, limit and test dates |
| Comparison | Closed sites, refurbishments, moving holidays and 53rd weeks |

### An accountant must confirm these points

| Question | Why it matters |
|---|---|
| Which accounting standard and lease treatment each company uses | Can change EBITDA and debt |
| What belongs in stock cost, and how staff meals and free items are treated | Changes gross profit |
| Kept deposits, sold vouchers, unused vouchers, packages and prepaid courses | Changes sales and VAT dates |
| Service charge, tips, booking agents and overseas services | Changes sales, VAT and National Insurance |
| Holiday owed and employer cost rules | Changes wage cost |
| CAPEX or repair, asset lives and sale proceeds | Changes profit and tax |
| Allowance claims, corporation tax and related companies | Changes the tax estimate |
| Charges between companies, including shared staff | May carry VAT |
| Matching of every account before a month is "Final" | Prevents false EBITDA |

Only the lender can confirm a loan test. Only HFTP, which publishes USALI, can settle its licence and wording. Accounting link terms, AI use and bank-balance display still need the checks named in the draft design.

### What remains uncertain

Several hospitality and accounting sites were blocked. Most process steps, control ideas and asset lives are therefore our judgement. We found no reliable current UK figure for ideal rent cover, business sale multiples, actual hotel CAPEX or loan limits in pubs. The app should not suggest any as normal. The code review did not check live data, speed or whether every database change is live.

## Conclusion

EBITDA is useful only when the reader can see what sits beside it. A strong EBITDA may hide a tired building, a heavy loan or guest money already in the bank. Put EBITDA, CAPEX and free cash together on the owner's first screen.

The next decision is not another formula. It is whether to approve the larger first release: one source for each figure, basic bills, safe wages and complete days. That choice gives every later screen something trustworthy to show.

## Appendix: names for the developer

| Plain name | Existing record or calculation [app] |
|---|---|
| Takings | `sales_records`; `sales_daily` |
| Room counts | `pms_daily_figures`; `pms_connections.rooms_to_sell` |
| Stock | `st_items`; `st_movements`; `report_stock` |
| Events | `ev_invoices`; `ev_invoice_payments`; do not use `report_events` for sales |
| Spa | `spa_appointments`; `spa_vouchers`; do not use `spa_booking_summary` for sales |
| Time and wages | `time_entries`; `private.pay_rates`; `labour_cost_breakdown`; monthly salary rule in `payroll_export` |
| Property access to review | `labour_cost`; `labour_cost_actual` |
| Repairs and equipment | `mt_job_costs`, only where `note_id is null` and the job is fixed; `mt_assets` |
| Weekly wage budget | `rota_budgets`; `rota_forecasts` |
| Never store money here | `metrics_daily` |
| New records needed | Finance lines, companies, bills, payments, regular costs, month totals, budgets, CAPEX items, loans |

*Prepared 26/12/2026. Recheck proposed laws and dated rates before use.*
