# Finance: one connected financial picture of the business

**Status:** draft for the owner's approval, 26/12/2026. Nothing is built.
**Research:** `docs/research/2026-12-26-hospitality-finance.md` (evidence marks and sources are there).
**Drawings:** five Sunrise screens with example figures: overview, profit and loss, cash flow, bills and expenses, accounting link.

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
| Profit and loss | Sales, department profit, shared costs, GOP, rent, rates and insurance, EBITDA; actual, budget, last year; hotel layout or restaurant layout (gross profit, labour, prime cost); by property and department; every figure opens its records |
| Budget and forecast | Yearly budget by month and department, by hand or spreadsheet; locked on approval; a separate forecast for the rest of the year |
| Cash flow | 13 weeks of money in and out, VAT included; money held for others; lowest point; planned payments; warning below the business's own minimum |
| Bills and expenses | Bills with photo, supplier, department and due date; checked against delivery; approval limits; regular costs such as rent |
| Daily close | Sales by department and payment type, cash counted, difference explained, second person signs, day locked |
| Accounting link | Connect or import; match accounts to lines and departments; choose who sends sales; last update and errors |

Takings, Labour & budgets, Pay, Stock, Recipe costing and Event invoices stay where they are and feed these screens.

## 5. Where each figure comes from

| Figure | Estimate during the month | Final |
|---|---|---|
| Sales | `sales_records` (typed, till or hotel system), event invoices, spa bookings: one chosen owner per property and stream | Accounting package |
| Stock used | Deliveries and waste; opening + deliveries − closing between approved stocktakes | Accounting package |
| Wages | Clocked hours × pay, plus employer National Insurance, pension and holiday, from dated rates | Accounting package |
| Other costs | Approved bills and regular costs | Accounting package |
| Bank balance | None | Accounting package, with its date |

Rules:
1. Each figure has one source at a time. Estimates and finals are never added together; every screen says which it shows.
2. Figures are without VAT, except cash flow and the amounts on bills.
3. Deposits are money held for others until the stay or event. Optional tips stay out of sales and profit. Mandatory service charge is a setting.
4. EBITDA is after rent by default, labelled as such.
5. An account that is not matched stays visible as "Not matched", so the total always agrees with the accounts.
6. A missing figure is named and the result is marked incomplete.
7. A closed month is locked. A later change makes a new version with a reason.

## 6. Who can see and do what

New permission keys, never role names in code. Defaults:

| | Owner | General manager, operations manager | Department manager | Team member |
|---|---|---|---|---|
| Whole-business finance (`finance.view`) | Yes | Yes, for the properties they can open | No | No |
| Own department's budget | Yes | Yes | If switched on | No |
| Add bills (`finance.bills`) | Yes | Yes | Own department | No |
| Approve bills and budgets (`finance.approve`) | Yes | Up to a set limit | No | No |
| Connect and match accounts (`finance.manage`) | Yes | If given | No | No |
| Daily close | Yes | Yes, and signs off | Own shift | Own shift, if given |

- `finance.view` needs two-step sign-in, like pay today. Nobody approves their own request.
- Wages show as totals. A department total is hidden, and said to be hidden, when it would reveal one person's pay to someone without pay access.
- The `finance` module needs a grant and a switch, like every module. Tables carry `organisation_id`, RLS and isolation tests. Every close, approval, matching change and export is logged.
- Tokens for accounting links are encrypted and only server functions read them. Taventra stores monthly totals by account and department plus open bills, not the full ledger.

## 7. Connecting accounting software

Order: spreadsheet import and export; Xero; QuickBooks Online; Sage Accounting; FreeAgent; Sage 200, Intacct or others when a customer needs them. Sage 50 uses the spreadsheet.

Each link reads only at first. Sending draft bills or a daily sales summary is a separate choice the business makes later, off by default. Bank balances are read from the accounting package; Taventra never asks for bank sign-ins.

Accounting figures stay out of the Manager Assistant until Xero and Intuit's terms on AI are cleared.

## 8. Releases

Each is shown to the owner before its database changes and publishing.

1. **Foundations and spreadsheet:** module, permissions, account lines, import and matching, budgets, profit and loss to EBITDA, overview.
2. **Bills and regular costs:** entry, photo, delivery check, approval, employer costs in wages.
3. **Cash flow and alerts.**
4. **Daily close and forecast.**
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
