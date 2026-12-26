# Finance: one connected financial picture of the business

**Status:** approved by the owner 26/12/2026 with `docs/FINANCE_BUILD_REPORT.md`, which wins where the two differ. Being built on a side branch; nothing is live.
**Research:** `docs/research/2026-12-26-hospitality-finance.md` (evidence marks and sources are there).
**Drawings:** seven Sunrise screens with example figures: overview, profit and loss, budget 2027, key figures, cash flow, bills and expenses, accounting link.

## 1. Why

The owner wants general and operations managers to see the whole business financially: revenue, expenses, budgets, cash flow and EBITDA, with everything connected and any accounting package able to link in (26/12/2026).

**It has worked when** a manager sees this month's estimated EBITDA in one place, presses a figure to find the bill, shift or sale behind it, and the final month agrees with the accounting package.

## 2. Limits

- The accounting package keeps the official books. Taventra manages, explains and forecasts. No general ledger, VAT returns, payroll, bank reconciliation, supplier payment runs, asset register or statutory accounts.
- The hotel layout is "USALI-aligned", in our own words. No claim to follow or comply with USALI until the manual and licence have been checked.
- **It has failed if** money is counted twice, an estimate is shown as final, a missing cost is shown as £0, or one person's pay can be worked out by someone without pay access.

## 3. Approaches

| | What it means | Trade-off |
|---|---|---|
| **A. Management finance around the customer's accounts (recommended)** | Taventra adds up its own records and reads the rest from Xero, Sage, QuickBooks or a file | Fits the request to connect any package; EBITDA is only final once accounts are matched |
| B. A full accounting system | Taventra becomes the ledger | Competes with the packages it should connect to; VAT, audit and bank duties; very large |
| C. Reports only | Show what the accounting package says | Quick, but late, and cannot explain a figure or control spending |

## 4. Screens

A new **Finance** menu between HR & Payroll and Safety & Compliance.

| Screen | What it does |
|---|---|
| Overview | Sales, EBITDA, wages, food and drink margin and bank balance; profit so far against budget; a row per property; what needs attention; what is coming up |
| Profit and loss | Sales, department profit, shared costs, GOP, rent, rates and insurance, EBITDA, then down to net profit; actual, budget, last year; hotel layout or restaurant layout (gross profit, labour, prime cost); by property and department; every figure opens its records |
| Budgets | Next year's budget by month and department, with drafts and approval; a separate forecast for the rest of the year (4b) |
| Key figures | What a general manager calculates, "what if" and calculators (4c) |
| Cash flow | 13 weeks of money in and out, VAT included; money held for others; lowest point; planned payments; warning below the business's own minimum |
| Bills and expenses | Bills with photo, supplier, department and due date; checked against delivery; approval limits; regular costs such as rent |
| Daily close | Sales by department and payment type, cash counted, difference explained, second person signs, day locked |
| Accounting link | Connect or import; match accounts to lines and departments; choose who sends sales; last update and errors |

Takings, Labour & budgets, Pay, Stock, Recipe costing and Event invoices stay where they are and feed these screens.

### 4a. EBITDA and the full profit and loss (owner, 26/12/2026)

EBITDA is earnings before interest, tax, depreciation and amortisation. Two routes must give the same answer when the month is final:

- down from sales: sales − stock used − wages − department costs − shared costs − rent, rates and insurance;
- up from the accounts: net profit + tax + interest + depreciation + amortisation.

If they differ, the screen shows the difference and does not mark the month final. Below EBITDA the profit and loss carries on to depreciation and amortisation, interest, profit before tax, corporation tax (labelled an estimate) and net profit. Those lines come from the accounting package or are typed as monthly amounts. Tax belongs to a company, not a property, so it shows for the whole business only.

EBITDA is not a defined accounting measure, so the definition used is written on the screen. It is not cash: loan repayments, tax and big purchases sit outside it, so the bank position and big purchases are shown near it. **Adjusted EBITDA** is a separate line: each one-off item has a name, amount, reason and the person who added it. The plain figure always stays visible.

### 4b. Budgets

A general manager can make a budget for next year:

1. Start from last year, this year's actual and forecast, an earlier budget, a spreadsheet or zero.
2. Set what drives sales by month: rooms available, share sold and room rate; covers and spend per head; events; treatments. Sales are worked out from these, or typed.
3. Set costs: wages from staffing, pay rises and employer costs with their start dates; stock as a share of sales; other costs fixed or as a share of sales; price rises.
4. Send each department its part. Department managers fill in their own lines and mark them ready.
5. List big purchases separately: outside EBITDA, inside cash flow.
6. Keep several drafts and compare them, such as cautious, expected and hopeful.
7. Send for approval. The approved budget is locked; a change makes a new version with a reason. The forecast is separate and never overwrites it.

General managers get `finance.budget` (make and edit) by default. The owner approves the yearly budget; nobody approves their own. Where the owner is the only manager, the approval is recorded as made by the author.

### 4c. Key figures

Worked out from the same records, each with its formula, budget and last year. A business chooses which to show.

| Area | Figures |
|---|---|
| Rooms | Share of rooms sold, average room rate, RevPAR, TRevPAR, GOPPAR, cost per room sold |
| Food & Beverage | Covers, spend per head, food margin, drink margin, prime cost, waste, dish margin |
| Events and spa | Profit per event, sales per guest, treatment room use, sales per treatment hour |
| People | Wages as a share of sales, sales per hour worked, overtime, agency cost, cost of sickness |
| Whole business | GOP, EBITDA and net profit as a share of sales, flow-through, break-even sales, energy per room or cover, days to pay suppliers |

A figure is left out, with the reason, when its records are missing. Flow-through shows "n/a" when sales barely changed.

**Amount and margin, always both** (owner, 26/12/2026). Gross profit, GOP, EBITDA and net profit each keep their own name and show the amount in pounds, with the margin as a separate figure beside it: gross profit margin, GOP margin, **EBITDA margin = EBITDA ÷ sales × 100**, net profit margin. The margin never replaces the amount. All use sales without VAT; with no sales a margin shows "n/a", never 0%.

**What if** changes rate, covers, wages or prices and shows the effect on EBITDA; nothing is saved unless the manager puts it in a budget draft or forecast. **Calculators:** payback on a purchase, price of an event, staff hours a sales forecast can carry, dish price.

## 5. Where each figure comes from

| Figure | Estimate during the month | Final |
|---|---|---|
| Sales | `sales_records` (typed by day, till or hotel system), event invoices, spa bookings, or one amount typed for the month in Finance: one chosen owner per property and stream | Accounting package |
| Stock purchases (called stock used only once there is a month-end count) | Deliveries less credit notes; later, opening + deliveries − closing between approved stocktakes | Accounting package |
| Wages | Clocked hours × pay, plus employer National Insurance, pension and holiday, from dated rates | Accounting package |
| Other costs | Approved bills and regular costs | Accounting package |
| Bank balance | None | Accounting package, with its date |

Rules:
1. Each figure has one source at a time. Estimates and finals are never added together; every screen says which it shows. A choice has a first day. When two sources have a figure and nobody has chosen, the figure asks for a choice.
2. Figures are without VAT, except cash flow and the amounts on bills.
3. Deposits are money held for others until the stay or event. Optional tips stay out of sales and profit. Mandatory service charge is a setting.
4. EBITDA is after rent by default, labelled as such.
5. An account that is not matched stays visible as "Not matched", so the total always agrees with the accounts.
6. A missing figure is named and the result is marked incomplete. A cost of the whole business covers a property only when the business says so. Net profit needs depreciation, interest and tax, entered or marked as none.
7. A closed month is locked. A later change makes a new version with a reason. Days without takings, for each type of sales on the weekdays it is normally sold, are confirmed when locking. A month with anything missing, not connected or still to choose cannot be locked. A cost the business holds for a property does not stop it: the property's profit says it is before that cost.

## 6. Who can see and do what

New permission keys, never role names in code. Defaults:

| | Owner | General manager, operations manager | Department manager | Team member |
|---|---|---|---|---|
| Whole-business finance (`finance.view`) | Yes | Yes, for the properties they can open | No | No |
| Own department's budget | Yes | Yes | If switched on | No |
| Add bills (`finance.bills`) | Yes | Yes | Own department | No |
| Make and edit budgets (`finance.budget`) | Yes | Yes | Own department, when asked | No |
| Approve bills (`finance.approve`) | Yes | Up to a set limit | No | No |
| Approve the yearly budget (`finance.approve_budget`) | Yes | If given | No | No |
| Connect and match accounts (`finance.manage`) | Yes | If given | No | No |
| Daily close | Yes | Yes, and signs off | Own shift | Own shift, if given |

- `finance.view` needs two-step sign-in, like pay today. Nobody approves their own request.
- Wages show as totals to people with "See wage totals" (`finance.wage_totals`; owner, 26/12/2026) once somebody who can see pay has closed the month, as a stored release that no later change moves. Reopening the month hides them from these readers for good. Wages in a budget show only to people who can see pay. Only an owner has it, and only somebody with full owner access can give it. The page where it is given warns that totals compared over time can give one person's pay away. A total of fewer than five paid people is hidden, with the reason, and so is every total it could be worked out from. Without the permission, and without pay access, wages and every figure that holds them are hidden.
- The `finance` module needs a grant and a switch, like every module. Tables carry `organisation_id`, RLS and isolation tests. Every close, approval, matching change and export is logged.
- Tokens for accounting links are encrypted and only server functions read them. Taventra stores monthly totals by account and department plus open bills, not the full ledger.

## 7. Connecting accounting software

Order: spreadsheet import and export; Xero; QuickBooks Online; Sage Accounting; FreeAgent; Sage 200, Intacct or others when a customer needs them. Sage 50 uses the spreadsheet.

Each link reads only at first. Sending draft bills or a daily sales summary is a separate choice the business makes later, off by default. Bank balances are read from the accounting package; Taventra never asks for bank sign-ins.

Accounting figures stay out of the Manager Assistant until Xero and Intuit's terms on AI are cleared.

## 8. Releases

Each is shown to the owner before its database changes and publishing.

1. **Foundations, profit and loss, budgets:** module, permissions, account lines, spreadsheet import and matching, profit and loss to net profit, making and approving next year's budget, overview, main key figures.
2. **Bills and regular costs:** entry, photo, delivery check, approval, employer costs in wages.
3. **Cash flow and alerts.**
4. **Daily close, forecast, "what if", calculators and the remaining key figures.**
5. **Xero, reading only,** first with its demo company. Then QuickBooks and Sage.
6. **Sending drafts back,** if wanted.

## 9. Still to settle

| Question | Who | Holds up |
|---|---|---|
| VAT on deposits and vouchers, service charge, tips, leases | A hospitality accountant | Calling figures final for a real business |
| USALI licence and wording | HFTP | Any claim to follow USALI |
| Developer registration before the company is registered; AI terms | Xero, Intuit, Sage | Release 5 for real customers |
| Showing bank balances from the ledger is outside FCA rules (our reading) | A solicitor | Release 5 for real customers |
| Approval limits, month-end days, warning levels | Each business, in settings | Nothing |

Real businesses cannot use any of this until hosting allows commercial use.
