# Finance Part 2 Implementation Plan: payments, CAPEX and cash flow

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** approved by the owner on 27/12/2026, with deeper research first. That research (`docs/research/2026-12-27-finance-dashboards.md`) adds Stage 2A and the corrections marked **[R]**, approved by the owner on 27/12/2026 with the dashboards and the seven-entry menu.

**Goal:** A business can follow a big purchase from request to payback, record which bills are paid, and see 13 weeks of money coming in and going out.

**Architecture:** As Part 1. New tables live in schema `private` behind `public.fin_*` definer functions that check module, permission, two-step sign-in and property. SQL returns dated money movements; pure, tested TypeScript puts them into weeks, works out payback and draws the screens. Nothing moves money.

**Tech stack:** Postgres 17, Next.js 16 App Router, TypeScript strict, Zod, next-intl, Vitest. No new package and no paid service.

**Drawings:** `docs/superpowers/plans/2026-12-27-finance-part-2-drawings/` (CAPEX, one purchase, cash flow; example figures).

**Spec:** `docs/FINANCE_BUILD_REPORT.md` (Parts 4 and 5) and `docs/superpowers/specs/2026-12-26-finance-commercial-design.md`. Research: `docs/research/2026-12-26-hospitality-full-financial-system.md`.

## What changes in the approved order

The report put "Bills, suppliers and full wage cost" second, CAPEX fourth and cash flow fifth. The owner asked for the plan of CAPEX and cash flow next (27/12/2026). A cash forecast is wrong unless it knows which bills are paid, so this part also takes **recording payments** from the old Part 2.

| New order | Holds |
|---|---|
| **Part 2 (this plan)** | Recording payments, CAPEX, cash flow with a low-cash warning |
| Part 3 | Rest of bills: photo, check against the delivery, approval limits, bills not yet received, agency and payroll results |
| Part 4 | Daily close and gross profit |
| Part 5 | Rest-of-year forecast, "what if" for profit, calculators, remaining warnings |
| Parts 6 and 7 | Accounting links; sending drafts back |

**Left out here on purpose:** files attached to quotes (they arrive with bill photos), tax relief sums, leases, hire purchase as an asset, a full page comparing past forecasts (only the last one is shown), money moved between a business's companies, bank feeds.

## Global constraints

- All constraints of the Part 1 plan hold: whole pence, one source per figure, pay privacy (never fewer than 5 people), missing is never £0, `finance.*` + `aal2`, no amounts in audit, notifications or the Manager Assistant, British English, WCAG 2.2 AA, 360 px and desktop, light and dark.
- Taventra never pays anybody, never asks for bank sign-ins, never stores account numbers, never files a return and never decides VAT or tax treatment.
- Every choice below belongs to each business and is made in Finance set-up. Nothing is fixed for one business.
- A big purchase never reduces EBITDA. Its depreciation comes below EBITDA.
- A purchase is CAPEX or a repair, never both. One bill line has one answer.
- Nobody approves their own purchase. If nobody else can, the record says so.
- Orders count against the budget, not only bills and payments.
- Profit figures are without VAT. Cash flow includes VAT.
- For every week: opening balance + money in − money out = closing balance, to the penny.
- Uncertain money in is left out until somebody gives it a date; uncertain money out is put in early. The forecast must not look better than the facts.
- Nothing goes live, no push to the live branch and no scheduled job on live without the owner's yes.

## Who can do what

| Permission | Allows | Starts with |
|---|---|---|
| `finance.bills` (exists) | Record and undo payments | Owner, admin, general manager |
| `finance.capex` (new) | Ask for a purchase and follow it, for their properties | Owner, admin, general manager |
| `finance.approve_capex` (new) | Approve or refuse a purchase asked for by somebody else | Owner, admin |
| `finance.cash` (new) | See and set up the cash flow | Owner, admin |

**Cash flow opens only for somebody with `finance.cash`, access to the whole business and access to pay.** A bank balance and a forecast hold wages; if wages alone were hidden, a subtraction would give them back. People without it still see bills, due dates and purchases.

## Review focus

- A forecast month where some bills are in and the rest is only budgeted: only the difference is added (Task 7, K4).
- Bills older than the day a business starts recording payments: they must not all appear as late (Task 2, P2).
- A purchase paid in stages, over the approved amount, or cancelled after a deposit was paid (Task 3, C5 and C7).
- An item put to use in a month that is already closed (Task 4, D4).
- A wages payment seen by somebody without pay access, in a list, a total, a count or an error (Task 2, P7; Task 7, K9).

## Stages

| Stage | Tasks | Shown to the owner |
|---|---|---|
| 2A First screens **[R]** | 0A–0B | Pictures for general manager, operations manager and owner, on computer and phone |
| 2B Payments | 1–2 | Pictures of bills with paid, part paid and late, and the finance team's screen |
| 2C CAPEX | 3–5 | Pictures of the list, one purchase and the items owned |
| 2D Cash flow | 6–8 | Pictures of the 13 weeks and set-up; cash on the owner's screen |
| 2E Finish | 9–10 | Full checks, demo figures, independent review |

Migrations `20270112100010_fin_p2_setup.sql`, `…020_fin_payments.sql`, `…030_fin_purchases.sql`, `…040_fin_assets.sql`, `…050_fin_cash_setup.sql`, `…060_fin_cash_flow.sql`, `…070_fin_cash_alerts.sql`, `…080_demo_finance.sql`. One SQL suite for each of `010`–`070`, headed "Local database only". New app files sit in `src/modules/finance/`, pages in `src/app/app/[orgSlug]/finance/`.

---

### Task 0A: What the first screens are worked out from [R]

**Files:** migration `20270112100005_fin_views.sql`, `supabase/tests/fin_views_test.sql`; `src/modules/finance/month-so-far.ts`, `needs-you.ts`, `views.ts` and tests; `overview.ts`.

**Produces:**
- `fin_settings` gains `needs_you_from_pence bigint default 25000` and `site_profit_leaves_out text[]` (groups left out of "profit the manager controls", default `{property}`).
- `public.fin_so_far(p_org, p_location, p_month)`: sales and wages by property, area and day, with the last day that each source is complete. Wages only with `fin_sees_pay`, by month to date, and with the existing rule for fewer than 5 people; never by day for people without pay access.
- `budgetSoFar(budget, month, lastDay, weekdayShares)`: the business's own share of sales by weekday from the last 13 weeks, else equal days; the page says which. `expectedMonth(soFar, budget, lastDay)` = so far + budget of the days left. Costs that come once a month count at budget until their bill is in, then at the bill. Any property with missing days is named; without a budget there is no expected figure.
- `needsYou(...)`: tests EBITDA and every cost group of every property; largest pounds first; at most five; the parts of one shortfall are not listed twice as separate losses in a total.
- `hoursAndRate(plan, actual)`: hours = change in hours × planned rate; rate = change in rate × actual hours; the two add up to the difference to the penny.
- `firstView(can)` returns `month`, `week`, `business` or `work`, from permissions and property access, never from a role name; a business can set another per role, a person can switch.

- [ ] SQL suite: V1 property and business isolation; V2 without pay access no wages by day, area, rate or subtraction; V3 fewer than 5 people hidden; V4 a day without sales is missing, not £0; V5 `aal1` and anon refused.
- [ ] Vitest: V6 the November example lists shared costs £8,189 first and EBITDA £4,862 below; V7 the general manager drawing: budget £65,300 and differences 7,400, −7,310, −2,100, −790, −400 → £62,100; V8 400 × £14 → 430 × £14.50 gives £420 + £215 = £635; V9 a bill on the last day is not counted beside its budget; V10 first and last day of a month, February, and the change to summer time.
- [ ] Fail, implement, pass, commit.

### Task 0B: The first screens [R]

**Files:** `finance/page.tsx`, components `month-view.tsx`, `week-view.tsx`, `business-view.tsx`, `trend-chart.tsx`, `profit-changes.tsx`; section tabs; messages. The finance team's `work-view.tsx` comes with Task 2, cash cards with Task 8.

- [ ] As the drawings in `2026-12-27-finance-dashboards-drawings/`, in the present Sunrise look. The week view reads the rota, bookings, events, waste and rooms out of use through their own permissions; a part that is not connected says so.
- [ ] Menu from ten entries to seven. Old addresses keep working. Remove "Where to go" and the empty "last year" columns; whole pounds on overviews; one wording for differences on every Finance page.
- [ ] Charts by the `dataviz` skill, each with its table. Every figure opens what it is made of.
- [ ] Browser: 360 px and desktop, light and dark, 0 axe violations; on a phone "Needs you" starts within the first screen and a half. Speed with five properties. Commit. **Review; pictures to the owner.**

### Task 1: Permissions and settings

**Files:** migration `…010`, `supabase/tests/fin_p2_setup_test.sql`; `src/core/permissions.ts`, messages, `src/modules/finance/setup.ts`, `schemas.ts`, `setup.test.ts`.

**Produces:** the three permissions with the defaults above. `private.fin_cash_can(p_org uuid) returns boolean` (`finance.cash` + whole business + `fin_sees_pay`). New columns on `fin_settings`: `payments_from date` (null = payments are not recorded), `assets_from date` (null = depreciation is typed as today), both the first day of a month and changeable only while no payment or item uses them. `fin_save_settings` accepts both.

- [ ] Suite: G1 defaults exactly as the table, for new and existing businesses; G2 `aal1`, anon and another business refused; G3 `finance.cash` without pay access, or with one property only → `fin_cash_can` false; G4 a day that is not the first of a month refused; G5 `payments_from` can't move once a payment exists; G6 a custom role is not changed.
- [ ] Run: fails. Implement. Run suite, `fin_setup_test`, `fin_module_test`, `catalogue_test`, `table_grants_test`: pass. Commit.

### Task 2: Recording payments

**Files:** migration `…020`, `supabase/tests/fin_payments_test.sql`; `payments.ts`, `payments.test.ts`; the Bills page and Overview "Coming up".

**Tables:** `private.fin_bill_payments(id, organisation_id, bill_id, paid_on, amount_pence > 0, method in ('bank','card','cash','direct_debit','credit','other'), reference, credit_bill_id null, recorded_by, recorded_at, reversed_at, reversed_by, reversed_reason)`. `fin_regular_costs` gains `vat_pence default 0`, `pay_day 1–31 default 1`, `pay_every in (1,3,6,12) default 1`, `pay_month 1–12 null` (needed when not monthly).

**Functions:** `fin_pay_bills(p_org, p_paid_on, p_method, p_reference, p_items jsonb)` with items `{bill_id, amount_pence, seen}`, at most 200, all or nothing; `fin_use_credit(p_org, p_credit, p_bill, p_amount)`; `fin_reverse_payment(p_org, p_id, p_reason)`; `private.fin_bill_left(b private.fin_bills) returns bigint`; `fin_bills` gains `paid_pence`, `left_pence`, `pay_state`.

**Rules:** a bill owes net + VAT. `pay_state` is `paid`, `part_paid`, `unpaid`, `late` or `before` (due, or if no due date dated, before `payments_from`: treated as settled unless somebody marks it unpaid with `fin_mark_unpaid(p_org, p_bill)`). A payment has no effect on profit and is allowed for a closed month. A payment can't be in the future.

- [ ] Suite: P1 £1,200 bill paid £500 then £700 → `part_paid` 70,000 left, then `paid`; a further £0.01 refused; P2 a bill due before `payments_from` is `before` and never `late`, and can be marked unpaid; P3 the same bill sent twice in one call, or with an old `seen`, saves nothing; P4 a £100 credit used on a £300 bill leaves £200, and the credit can't be used again; P5 undoing keeps the row and reason; P6 a bill with a payment can't be voided or changed in amount until the payment is undone; P7 without pay access a wages bill is not payable, listed or counted; P8 property and business isolation; P9 profit rows unchanged by a payment, also in a closed month; P10 rent of £9,000 every 3 months from March falls on 01/03, 01/06, 01/09, 01/12 while the profit still shows £3,000 a month.
- [ ] Vitest: `payTotals()` for the selected bills; words for each state.
- [ ] Screens: tick bills → "Mark as paid"; filters Unpaid, Late, Paid; Overview "Coming up" shows only what is still to pay, and drops the sentence that Taventra doesn't know. Browser checks. Commit.
- [ ] **Review; pictures to the owner.**

### Task 3: Asking for, approving and following a purchase

**Files:** migration `…030`, `supabase/tests/fin_purchases_test.sql`; `purchases.ts`, `purchases.test.ts`, `purchase-actions.ts`.

**Tables:**
- `private.fin_purchases(id, organisation_id, location_id null = whole business, company_id, name, area, reason, kind in ('safety','upkeep','saving','growth'), stage, needed_by date null, cost_pence net, vat_pence, contingency_pence default 0, yearly_benefit_pence null, life_months null, budget_item_id null → fin_budget_capital, repair_answers jsonb, repair_choice_reason, approved_pence null, approved_by, approved_at, approved_alone, asked_by, revision bigint, created_at, closed_at, close_reason)`; `stage in ('draft','asked','approved','refused','ordered','in_use','closed','cancelled')`.
- `private.fin_purchase_quotes(id, purchase_id, supplier_name, net_pence, note, chosen)`, at most 10.
- `private.fin_purchase_orders(id, purchase_id, supplier_name, net_pence, vat_pence, ordered_on, pay_on date null, cancelled_at)`; an order in stages is several rows.
- `private.fin_purchase_steps(id, purchase_id, step, by_person, at, reason, amount_pence null)`, never changed.
- `private.fin_purchase_reviews(id, purchase_id, months in (6,12), benefit_pence, note, by_person, at)`.
- `fin_bills` gains `purchase_id` and `order_id`. A bill with a purchase is always `is_capital`.

**Functions:** `fin_save_purchase(p_org, p jsonb) returns uuid`; `fin_move_purchase(p_org, p_id, p_to, p_reason, p_seen)`; `fin_save_order`, `fin_cancel_order`; `fin_link_bill(p_org, p_bill, p_purchase, p_order)`; `fin_save_review`; `fin_purchases(p_org, p_location, p_year)`; `fin_purchase(p_org, p_id)`; `private.fin_purchase_cost(p_id) returns (ordered, billed, paid, still_needed, expected_final)`.

**Rules:**
- Approval fixes `approved_pence` = cost + contingency. Orders above it are refused until it is approved again.
- `expected_final` = bills + orders not yet billed + what is still needed. **[R]** Still needed starts as cost less orders and bills, never below 0; a person can type another amount, saved with name and date (`fin_purchases` gains `still_needed_pence`, `still_needed_by`, `still_needed_at`), so an overrun shows before it is ordered. It is 0 once the purchase is in use.
- Spending on the budget = `expected_final` of purchases in `approved`, `ordered`, `in_use` and `closed`, against `fin_budget_capital` of the approved budget. Purchases still being asked for are shown apart.
- Payback = cost ÷ yearly benefit, one decimal. Yearly return = benefit ÷ cost × 100. Both are also shown with the benefit 30% lower. "Safety" and "upkeep" need no payback.
- The repair question: *Does it put back what was there? Does it make it better? Is the whole thing replaced? For heating, lifts and electrics: is it more than half of the cost of a new one?* It suggests; the person chooses and the reason is saved. Below the business's own smallest CAPEX amount it says so and does not stop them. A note says the accountant decides the tax treatment.

- [ ] Suite: C1 a person can't approve their own; the only possible approver can and `approved_alone` is true; C2 limited to property A: nothing of B or of the whole business; C3 every stage move that is not listed is refused, and an old `p_seen` saves nothing; C4 cost £120,000 with bills £70,000, orders not billed £35,000, → still needed £15,000, expected final £120,000; after somebody types £22,000 → £127,000, over by £7,000; C5 ordering over the approved amount refused, allowed after a new approval; C6 a linked bill never enters the profit, and moving a bill between repair and CAPEX in a closed month is refused; C7 cancelling with £2,000 paid keeps the £2,000 in money out and asks for a reason; C8 steps can't be changed or deleted, also by the owner; C9 isolation, no amounts in the audit.
- [ ] Vitest `purchases.test.ts`: £26,500 with £7,000 a year → 3.8 years and 26.4%; 30% lower → 5.4 years and 18.5%; no benefit → `null`, never 0; `suggestCapexOrRepair(answers)` for the eight examples in the research table.
- [ ] Fail, implement, pass, commit.

### Task 4: What the business owns, and depreciation

**Files:** migration `…040`, `supabase/tests/fin_assets_test.sql`; `assets.ts`, `statement.ts`, `profit-loss.ts` and their tests.

**Table:** `private.fin_assets(id, organisation_id, location_id null, company_id, purchase_id null, equipment_id null → fs_equipment, name, area, bought_on, in_use_from, cost_pence, end_value_pence default 0, life_months 1–600, written_down_pence default 0, intangible boolean, sold_on, sold_pence, gone_reason in ('sold','scrapped','lost'), replaced_by, created_by, created_at)`.

**Functions:** `fin_save_asset`, `fin_remove_asset(p_org, p_id, p_on, p_sold_pence, p_reason)`, `fin_assets(p_org, p_location)`, `private.fin_asset_month(a private.fin_assets, p_month date) returns bigint`, `fin_capex_check(p_org, p_company, p_year)`, `fin_save_capex_check(...)`.

**Rules:**
- Same amount each month: (cost − end value − already written down) ÷ months left, shared with `private.fin_spread()` so the months add back exactly. It starts in the month the item is put to use and stops in the month it goes.
- From `assets_from`, `depreciation` (and `amortisation` for software) comes from this list. A typed cost on that line is refused from then on, with the reason. A month with accounts still uses the accounts.
- An item put to use in a closed month: what is due for closed months goes into the first open month and is named there. No closed month changes.
- Selling: money received − value left goes to a new line `asset_sales`, below EBITDA, signed.
- **Agreeing with the accounts:** a manager types opening value, closing value, depreciation and value of items sold from the accounts. Closing − opening + depreciation + sold must equal purchases; the screen shows the difference and names leases and revaluations as usual reasons.
- Items that need no list: a business can leave `assets_from` empty and carry on typing depreciation.

- [ ] Suite: D1 oven £12,000, end value £1,200, 96 months → 11,250 pence each month and £9,300 left after 24 months; D2 £1,000 over 36 months adds back to exactly 100,000 pence; D3 sold for £7,000 at £9,300 → −£2,300 on `asset_sales`, EBITDA unchanged; D4 in use from a closed month → catch-up in the first open month, closed rows byte-identical; D5 typed depreciation refused from `assets_from`, and typed + list never both counted; D6 check: opening £500,000, closing £505,000, depreciation £90,000, sold £0 → £95,000, difference £0 with purchases of £95,000; D7 isolation and property limits.
- [ ] Vitest: net profit down from sales equals EBITDA up from net profit with `asset_sales` in both.
- [ ] Fail, implement, pass; run every `fin_*` suite. Commit.

### Task 5: CAPEX screens

**Files:** `finance/capex/page.tsx`, `finance/capex/[id]/page.tsx`, `finance/capex/items/page.tsx`, `download/route.ts`, components `purchase-form.tsx`, `purchase-steps.tsx`, `payback.tsx`, `asset-list.tsx`.

- [ ] List as the drawing: budget, promised, paid, over or left; purchases by stage; one filter row for property and year. One purchase: steps, cost so far, is it worth it, quotes, orders, bills, history. Items owned: cost, value today, years left.
- [ ] **[R]** The approver sees: budget of the year, already promised, this request, other requests waiting, left if approved, and "There is no budget for this" in words. The purchase keeps today's figure, how the benefit was worked out and who looks back after 6 and 12 months. For people with `finance.cash`: the lowest week if approved.
- [ ] Approvals appear in My work with a link and no amount. Set-up gains "Record payments from" and "Keep a list of what you own from".
- [ ] "Bought in the budget" can start a purchase with name, month, area and amount filled in.
- [ ] Excel, CSV and PDF of the list and the items, logged by `log_export`.
- [ ] Browser: 360 px and desktop, light and dark, 0 axe violations, no sideways scroll. Commit.
- [ ] **Review; pictures to the owner.**

### Task 6: Cash flow set-up

**Files:** migration `…050`, `supabase/tests/fin_cash_setup_test.sql`; `cash-setup.ts`, tests; `finance/cash-flow/setup/page.tsx`.

**Tables (one set for each company):**
- `private.fin_cash_settings(company_id pk, organisation_id, lowest_pence null, card_days 0–14 default 2, supplier_days 0–120 default 30, pay_every in ('month','four_weeks','two_weeks','week'), pay_day, pay_start date, hmrc_share_bp null, vat_scheme in ('none','standard','cash','other') null, vat_quarter 1–3 null, vat_every in (1,3) default 3, sales_vat_bp jsonb, sales_from in ('budget','recent'), updated_by, updated_at)`. `sales_vat_bp` starts at 2000 for each kind of sale, and the page asks for it to be checked. **[R]** It also gains `vat_paid_by` and `hmrc_paid_by in ('direct_debit','transfer')`, `hmrc_every in ('month','quarter') default 'month'`, `tips_owed_pence`, `tips_on date`.
- `private.fin_cash_ticks(company_id, item_key, due_on, left_bank boolean, by_person, at)` **[R]**: the answer to "Has this left the bank?".
- `private.fin_cash_copies(company_id, made_on, weeks jsonb)` **[R]**: one copy a week, for "We expected £x, you entered £y".
- `private.fin_bank_accounts(id, company_id, organisation_id, name, overdraft_pence default 0, archived_at)`: a name only, never a number.
- `private.fin_bank_balances(id, account_id, on_day, amount_pence signed, entered_by, entered_at)`; the newest entry of a day counts, none is changed.
- `private.fin_cash_plans(id, company_id, organisation_id, name, kind in ('loan','company_tax','owner','new_money','vat_return','other'), money_in boolean, amount_pence, first_on, repeats in ('once','week','month','quarter','year'), last_on null, vat_period date null, ended_at)`.
- `private.fin_expected_on(invoice_id pk, organisation_id, on_day)`: when a late event invoice is expected.

- [ ] Suite: B1 only `fin_cash_can`; B2 another company of the same business stays apart; B3 a balance in the future refused, a second one for a day replaces the first and both rows stay; B4 `other` or no scheme → no VAT estimate is made; B5 quarter and scheme needed together; B6 a loan is one plan with its whole payment, and the page says that interest in the profit is typed apart; B7 isolation; no amounts in audit.
- [ ] **[R]** Five questions first (balance, sales, wages and pay day, rent and loans, next VAT) give a first forecast; the rest is "Make this more exact".
- [ ] Set-up is one page of short questions with a "not yet" for each; an unanswered one is named on the cash flow page. Fail, implement, pass, commit.

### Task 7: The 13 weeks

**Files:** migration `…060`, `supabase/tests/fin_cash_flow_test.sql`; `cash-flow.ts`, `cash-flow.test.ts`.

**Function:** `fin_cash_moves(p_org uuid, p_company uuid, p_from date) returns table(on_day date, part text, what text, pence bigint, sure text, source_kind text, source_id uuid)`. `sure` is `known` (a bill, invoice or plan), `expected` (worked out from hours, VAT or a monthly cost) or `budget`. A second function `fin_cash_gaps(p_org, p_company)` returns what is not known, by name.

**Where each amount comes from:**

| Money | Rule |
|---|---|
| Start | Newest balance of every account. More than 7 days old: the page asks for a new one. An account without a balance: no forecast, with the reason |
| Rooms, food and drink, spa and other sales | The approved budget of each property for the month, shared equally over its days, plus VAT, `card_days` later. `recent` **[R]**: the same weeks of last year × (last 8 weeks ÷ the same 8 weeks last year). Without last year: average of the last 8 full weeks, with the warning "This does not know your quiet season". Neither: named as missing |
| Events | What is left on each invoice, on its due date. A late invoice counts only from the day somebody expects it. A confirmed event's quoted total less its invoices comes on the event day. Budgeted event sales are never added |
| Bills | What is left to pay, on the due date; late ones this week. No due date: bill date + `supplier_days` |
| Monthly costs | On their own pay day, with VAT |
| Costs not billed yet | Budget for the line, area, property and month, less bills and monthly costs already there, never below £0; paid at month end + `supplier_days` |
| Wages | Typed wage bills if they are there, else worked-out wages of the month, else the budget. `hmrc_share_bp` leaves on the 22nd after the tax month (6th to 5th) of the pay day, the rest on the pay day. No share set: all on the pay day |
| VAT | Below |
| Purchases | Orders not billed on `pay_on`; approved but not ordered in the month it is needed. Linked bills only as bills |
| Loans, company tax, owner's money | Plans only. Depreciation, interest and tax in the profit never enter |
| Weekend or bank holiday | Money out moves to the working day before, money in to the one after |

**Between the balance and today [R].** Every payment and receipt recorded after the balance's day still counts, on its own day. For the same day the person is asked whether the balance already includes it. Each new balance lists what was due since the last one (wages, rent, VAT, HMRC, loans, monthly costs) and asks "Has this left the bank?"; what has not, stays in this week. Nothing leaves the forecast only because its day has passed.

**VAT and HMRC by Direct Debit [R]** leave after the due date (VAT: 3 working days after); by transfer on the working day before.

**VAT estimate:** sales × each rate + event invoice VAT − VAT on bills, for each period; due one month and 7 days after it ends. `standard` uses bill and sale dates, `cash` uses payment dates. Forecast costs use the VAT share of that line's own bills in the last 12 months; with none, 0. A period with money back is shown and not added until a plan of kind `vat_return` says so. A `vat_return` plan replaces the estimate of its period. The label is "VAT, estimate. Check with your accountant."

**Produces in TypeScript:** `cashWeeks(start: bigint, moves: CashMove[], from: Date, opts: { salesDownBp: number }): CashWeek[]` with `{ start, open, in, out, close, parts, lowest }`; `lowestPoint(weeks)`; `heldForOthers(...)`: event deposits of events still to come, unused voucher balances, VAT and payroll tax already owed; `freeCash = balance − held`. The totals show *money from running the business*, *less big purchases*, *= free cash flow*, then loans and owner's money. **[R]** The page leads with `canSpend = lowest over the weeks of (close − guest deposits and vouchers held that week) − minimum`, never with "free to use". `whatIf(...)` answers, without saving: sales lower by x%, event money 2 weeks later, costs higher by x%, one purchase moved, added or removed. Each week says how much is known and how much is estimated.

- [ ] Suite, one hand-worked company: K1 every row of the table once, to the penny; K2 quarter October to December, sales £10,000 at 20%, VAT on bills £600 → £1,400 out in the week of 05/02/2027 (07/02 is a Sunday), and by Direct Debit on 10/02/2027; K3 wages of October £30,000 with 25% → £22,500 on 28/10 and £7,500 on 20/11 (22/11/2026 is a Sunday); K4 food budget £4,000 with bills of £2,500 → £1,500 more, with bills of £4,300 → £0 more; K5 a part-paid bill counts only what is left; K6 a wedding with deposit paid, balance invoiced and a budget for events counts the balance once; K7 a big purchase as order, then bill, then paid is never there twice; K8 a cancelled event, void bill, ended cost, practice sales → absent; K9 no `fin_cash_can` → refused, with nothing about pay in the message; K10 two companies: business-wide budget costs are not guessed into one, but named as a gap; K11 five properties, a year of data: under 1 s on this machine; **[R]** K12 balance £50,000 on Monday, a £5,000 bill paid on Wednesday → still £5,000 out, and gone after a new balance; K13 rent due yesterday and not ticked stays in this week; K14 with last year's figures January does not take over December's sales; K15 the drawing: lowest £66,000, guests £4,000, minimum £60,000 → £2,000; K16 `hmrc_every = quarter`.
- [ ] Vitest: for 200 made-up weeks sets, `open + in − out = close` and each `open` is the last `close`; `salesDownBp` 1000 lowers only sales and their VAT; a move on Sunday night in summer time falls in the right London week.
- [ ] Fail, implement, pass, commit.

### Task 8: Cash flow screen and the low-cash warning

**Files:** `finance/cash-flow/page.tsx`, `download/route.ts`, components `cash-chart.tsx`, `cash-table.tsx`, `held-card.tsx`; migration `…070`, `supabase/tests/fin_cash_alerts_test.sql`.

- [ ] As the cash flow drawing: balance and its date, held for others, free cash, lowest week, the business's own minimum; a line with the minimum marked; 13 weeks by part; every amount opens its bill, invoice or plan; "What if sales are lower" (nothing saved); what is not known yet, by name. The table also stands in for the chart. On a phone: one card for each week. Use the `dataviz` skill for the chart.
- [ ] Overview gains "Bank balance" and "Big purchases" beside EBITDA, for people who may see them.
- [ ] Warning: `private.fin_cash_check()` once a night for every company (**[R]** below its minimum, or without one below £0 or the overdraft limit), with a balance no older than 14 days. A first week below the minimum, or an earlier one than last time, sends "Cash may go below your minimum in the week of 08/02/2027" to people with `fin_cash_can` rights: no amount, never twice for the same week. One new scheduled job at a free minute (`cron_spread_test`).
- [ ] Suite: W1 one notification, then none; W2 nobody without the rights; W3 an old balance sends "Enter your bank balance" once a week at most; W4 module off → nothing; W5 no amount in the text.
- [ ] Browser checks as Task 5. Commit. **Review; pictures to the owner.**

### Task 9: Example business and the demo

**Files:** `docs/FINANCE_EXAMPLE_MONTH.md`, local seed, migration `…080`, `supabase/tests/access_demo_test.sql`.

- [ ] Extend the hand-worked example with payments, two purchases, five items and 13 weeks. The sheet is worked out by hand first and must match to the penny.
- [ ] Add Finance (Part 1 figures already in the demo, and Part 2) to the demo builder, so that a later rebuild keeps them. The rebuild itself waits for the owner.
- [ ] Commit.

### Task 10: Finish

- [ ] Help guides "Record what you have paid", "Plan a big purchase", "Read your cash flow"; CHANGELOG and migration log ("not live yet"); ARCHITECTURE decision (new order, who opens cash flow, forecast stays cautious); SECURITY; COMPLIANCE_CHECKLIST §32 (bank balances, retention, VAT estimate wording); ROADMAP and the shared checklist.
- [ ] Read GOV.UK again for the VAT due date and the PAYE date before their tests are final.
- [ ] All SQL suites on 17 and 16, `format:check`, `lint`, `typecheck`, `test`, `build`, in parallel groups; speed with five properties; browser pass of every Finance page.
- [ ] Two independent reviews of the whole branch: money (counted twice, rounding, dates) and privacy (pay, property, business). Fix the findings with a test that failed first.
- [ ] Present to the owner. Ask before the live database changes, the nightly job, the demo and publishing.

## Finished when

1. No bill can be paid twice or paid over its amount.
2. Nobody can approve their own purchase without the record saying so.
3. Purchases from Taventra equal CAPEX from the accounts in the example business.
4. Every week of the 13 adds up, and no amount is there twice.
5. Nobody without pay access can learn a wage from payments, purchases or cash flow.

## What an accountant should confirm before a real business relies on it

VAT on deposits, vouchers and packages; years of use and end values; what counts as CAPEX; loan interest; the VAT scheme and dates of each company.
