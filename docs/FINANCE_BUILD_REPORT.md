# How the Finance module will be built

Report for the owner, 26/12/2026. **Approved by the owner 26/12/2026**, with the two rules in section 7. Building starts on a side branch; nothing is live.

It is based on three research jobs finished today: business figures and CAPEX; how money moves through a hospitality business; and what Taventra already holds. Where this report and the earlier design differ, this report is newer.

## 1. Summary

- **What you get:** one Finance area where a general or operations manager sees sales, gross profit, department profit, GOP, EBITDA, net profit, budgets, CAPEX, cash and bills, for each property and for the whole business.
- **How it works:** Taventra gathers its own records, adds bills and costs it does not hold today, and checks the month against Xero, Sage or QuickBooks. Those packages keep the official accounts.
- **Biggest finding:** Taventra already holds sales, hours, stock, events, spa and repairs, but no supplier bills, rent, energy, insurance, loans or tax. EBITDA cannot be real until those go in, so they come early.
- **Biggest risks:** counting the same money twice, and showing one person's pay by accident. Both get their own rules and tests before any screen is drawn.
- **Order:** seven parts. Part 1 is bigger than in the earlier design, because profit needs costs from day one. You see and approve each one before it goes live.

## 2. The figures

All without VAT. Each profit figure shows **pounds and margin side by side**, and each shows its formula.

| Figure | Formula | Margin |
|---|---|---|
| Gross profit | Sales − stock used | ÷ sales × 100, shown for food, drink and shop goods |
| Department profit | Department sales − its stock, wages and own costs | ÷ department sales × 100 |
| GOP | All department profit − shared costs | ÷ sales × 100 |
| **EBITDA** | GOP − rent, rates and insurance | ÷ sales × 100 |
| EBITDA, from the bottom | Net profit + tax + interest + depreciation + amortisation | Must equal the line above |
| Profit before tax | EBITDA − depreciation − amortisation − interest | ÷ sales × 100 |
| Net profit | Profit before tax − tax | ÷ sales × 100 |
| CAPEX, from purchases | Everything bought, built or upgraded to use for more than a year | |
| CAPEX, from the accounts | Closing − opening net fixed assets + depreciation + book value of items sold | Must equal the line above, leaving out new leases and revaluations |
| Free cash flow | Cash from operations − CAPEX | |

Also: prime cost, wages %, RevPAR, TRevPAR, GOPPAR, spend per head, break-even sales, flow-through, payback, return on investment, debtors, creditors, net debt, loan cover, rent cover, CAPEX % of sales and like-for-like sales.

Three choices from the research:
- **Rent stays above EBITDA, and the label says so.** New UK accounting rules can move rent below it, which makes EBITDA look higher with no extra cash. Taventra uses "after rent" and never mixes the two.
- **Tax is for the company, not a property.** Property screens stop at profit before tax.
- **A missing cost says "missing", never £0,** and the profit is marked incomplete.

## 3. How each part of the business links in

| Part of Taventra | What it gives Finance | Today | What I will do |
|---|---|---|---|
| Takings | Sales by day | Works, but needs the Rota module, joins food with drink and refuses refund days | Free it from Rota, split food and drink, allow refund days |
| Clocking and pay | Wages by department | Estimate. Salaried staff who do not clock count as £0 | Add salaries monthly, employer National Insurance, pension and holiday pay |
| Leave and sickness | Holiday and sick pay | Works. Cover is already inside wages | Add sick pay only, never the cover again |
| Stock | Stock used, gross profit | Purchases work. Late entries can fall in the wrong month | Correct dates, value stock at month end, use approved full counts |
| Waste | "Of which waste" | Works | Show as part of stock used, never added on top |
| Suppliers | Who the bill is from | Names only | Add payment terms and usual cost line |
| **Bills and regular costs** | Rent, energy, insurance and the rest | **Missing** | New: bills, approvals, payments, monthly costs |
| Events | Event sales, deposits held, money owed | Works. A final invoice shows only what is left to pay | Add deposits back, count the sale when the event happens |
| Spa | Treatment sales, vouchers | Prices held, not what was paid | Count completed treatments only; record voucher price paid |
| Rooms and hotel system | Rooms sold | Counts only, no money. Kept since 20270205100010 (deleted after 400 days before) | Room sales from takings or import; keep monthly totals |
| Repairs | Repair costs | Works, but each cost is stored twice | Count once; let the contractor's bill replace it |
| Equipment list | Link to CAPEX | No price or life | New purchase record linked to the item |
| Guest refunds and gifts | Memo | Works | Show beside profit, never take off twice |
| Licences | Fee reminders | Date, no amount | Add the amount to cash flow |
| Rota budgets | Wage budget | Weekly, by property | Import once, then the approved budget sets the rota target |
| My work and notifications | Approvals and warnings | Works | Bills to approve, days not closed, overspend. No amounts in phone alerts |
| Reports | Excel, PDF and CSV | Works | Add a Finance group |

## 4. Rules that protect the figures

**Never count money twice**
1. One system owns each type of sale at each property. If the till and Events both report a wedding, only the chosen one counts.
2. A bill replaces the estimate it belongs to: a delivery, a repair or agency hours.
3. Deposits and unused vouchers are money held for guests, not sales, until the stay, event or treatment.
4. A purchase is either CAPEX or a repair, never both.
5. Practice data never enters Finance.

**Protect pay**
1. Finance needs its own permission and two-step sign-in.
2. Wages show by month and by group. If a group is too small, its wages are hidden. So is any other figure that would reveal them, including that department's profit.
3. The database applies these rules, not only the screen.

**Protect the records**
1. A month goes through three steps: open, provisional, locked. Reopening needs a reason and an approver.
2. Every change, approval and export is recorded. Nobody approves their own bill, purchase or budget. Where one owner runs everything alone, the record says so.
3. Taventra reminds and estimates for tax. It never files a return or decides VAT.
4. Signs of possible fraud say "needs review" and never accuse anyone.

## 5. The seven parts

### Part 1: Profit and loss, and next year's budget
- Finance menu, permissions, cost lines and the "who owns this sale" settings.
- Links to takings, wages, events, spa, stock and repairs, with the fixes in section 3 that they need.
- **Simple bills and regular monthly costs** typed in, plus employer wage costs. Without these, EBITDA would look exact but be wrong.
- **"Day complete" check,** so a missing day of sales always shows. The full cash-up comes in Part 3.
- **Company record.** One business can hold several companies, and tax belongs to the company.
- Spreadsheet import from any accounting package, with matching.
- Profit and loss from sales to net profit; key figures; overview.
- **Budgets:** start from this year, a spreadsheet or zero; set rates, covers, pay rises and costs by month; departments fill in their part; compare drafts; approve and lock.
- **Finished when** a full example month adds up from both directions and matches a hand-worked answer to the penny.

### Part 2: Bills, suppliers and full wage cost
- Full bills: photo, checked against the delivery, credit notes, approval limits, payments.
- Approved orders and deliveries not yet billed, so managers see cost before the bill comes.
- Agency bills, and payroll results that replace the wage estimate.
- **Finished when** no bill can be entered twice, paid twice or approved by the person who added it.

### Part 3: Daily close and gross profit
- Sales by payment type, cash counted, differences explained, second person signs, day locked.
- Month-end stock value; food and drink gross profit; deposits and vouchers held.
- **Finished when** daily closes add up exactly to the month.

### Part 4: CAPEX
- **Request:** what, why, cost, quotes, and money saved or earned.
- **Worth it?** payback and return on investment, worked out for the manager.
- **Follow it:** requested, approved, ordered, invoiced, paid, in use, closed. Money ordered counts against the budget, not only money paid.
- **List of what the business owns:** cost, supplier, years of use, depreciation, value today, sold or scrapped.
- **Repair or CAPEX?** a guided question, with the reason saved.
- **Look back** after 6 and 12 months: did it pay back as promised?
- Tax rules are stored with their dates. The accountant decides the tax treatment.
- **Finished when** CAPEX from purchases equals CAPEX from the accounts in the test business.

### Part 5: Cash flow, forecast and warnings
- 13 weeks of money in and out: wages, VAT, rent, loans, CAPEX, event balances.
- Forecast for the rest of the year, separate from the budget. "What if" and calculators.
- Warnings for low cash, overspend, late bills and missing closes.
- **Finished when** the opening balance plus all movements equals the closing balance every week.

### Part 6: Accounting links
- Xero first, reading only, tested with its demo company. Then QuickBooks and Sage Accounting. Sage 50 uses the spreadsheet.
- **Finished when** an account that is not matched always shows, and a repeated update changes nothing.

### Part 7: Sending drafts back, if you want it
- Draft bills and daily sales sent to the accounts for the accountant to approve. Off unless a business switches it on.

## 6. How I will build each part

1. **Plan:** a step-by-step plan for the part.
2. **Tests first:** worked examples by hand, then a test that fails, then the code. Money is kept in whole pence, with one written rounding rule.
3. **Database:** built and tested on a local copy. Tests prove one business can never see another, and a manager only sees their own properties.
4. **Speed:** monthly totals are stored, not worked out on every visit, because your live database is small.
5. **Screens:** the Sunrise look, on phone and computer, light and dark, with accessibility checks.
6. **Independent check:** a separate reviewer tries to break the money, the privacy and the permissions. Today's check of the staff feature shows why this matters.
7. **Example data:** a complete made-up business whose figures all agree, used for tests. The demo is updated only when you ask.
8. **Help guide, changelog and data protection records** are updated with each part.
9. **Your approval,** then the database changes, then publishing.

Plugins used: Superpowers (plans, tests first, checking), Frontend Design, Playwright (browser checks), Context7 (current documentation), Security Guidance and Supabase.

## 7. What each business chooses when it switches Finance on

Taventra is used by many businesses, so none of this is fixed in the product. A short set-up asks each business, and an owner or finance manager can change it later in Settings.

| Set-up question | Choices | Starts as |
|---|---|---|
| Where do you keep your accounts? | Xero, QuickBooks, Sage, other software, an accountant, a spreadsheet, or nothing yet | No choice made |
| How should figures come in? | Connect the software, upload a spreadsheet, or type them in | Type them in |
| When does your financial year start? | Any month | 1 January |
| When does your trading day end? | Any time | 05:00 |
| Which system counts event and spa sales? | Taventra, the till or the hotel system, for each property | Taventra |
| What is the smallest purchase you count as CAPEX? | Any amount, agreed with their accountant | Empty until they set it |
| Who can approve bills, and up to how much? | By person and amount | Owner only |

Every choice gives the same Finance screens. A business with no accounting software can use all of Finance by typing or uploading. Direct links to Xero, QuickBooks and Sage arrive in Part 6; until then those businesses upload a spreadsheet.

**Two rules are the same for every business:**

- **Pay privacy:** wages for a group of fewer than 5 paid people are hidden. 5 is the lowest. A finance manager can raise the number; only somebody who can see pay can bring it back down.
- **Finance works on its own:** a business can have it without Rota, Stock or HR & Pay. Missing parts say "not connected".

## 8. What others must confirm

- **A hospitality accountant,** before a real business relies on the figures: what counts as stock used, holiday pay owed, unused vouchers, kept deposits, VAT on packages, leases, years of use, and charges between companies.
- **The hotel layout standard (USALI)** is copyrighted. We use our own words and never claim to comply.
- **Xero, Intuit and Sage:** registration before your company is registered, and their rules on AI. Accounting figures stay out of the Manager Assistant until that is clear.
- **Hosting** must allow commercial use before any real business uses Finance.

## 9. Changes in the law to build in

| Date | Change |
|---|---|
| 01/01/2027 | First-year tax allowance planned to rise from 40% to 50%. Announced, not yet law |
| 01/01/2027 | Employers must consult staff on tipping policies |
| 01/04/2027 | Minimum wage for people aged 21 and over becomes £13.21. A 2027 budget needs both rates |
| 01/04/2027 | More business rates relief for pubs, live music venues and small hospitality properties in England |
| April 2027 | Main yearly tax allowance planned to fall from 14% to 12%. Announced, not yet law |
| 01/04/2029 | VAT invoices must be electronic |

These came from GOV.UK pages the research agents read. I will check each again before it is built in.

## 10. Cost and limits

- **Cost to build:** no paid service is needed for Parts 1 to 5.
- **Xero:** search results say the first 5 connections are free, then about AUD 35 a month for up to 50. To be confirmed on Xero's own page before Part 6, and nothing is bought without your yes.
- **Evidence:** tax and employment facts come from GOV.UK. Many hospitality and accounting sites could not be opened, so working practices rest on search summaries and judgement.
- **Not checked yet:** how much data real businesses hold, and how fast these pages will be on the live database. Speed is tested in Part 1.
