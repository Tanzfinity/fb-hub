# Finance Part 3: Daily close, gross profit and money held. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** Waiting for the owner's approval. Nothing is built.

**Goal:** Each property can close its day (what was sold, how it was paid, cash counted, a second person signs), see real food and drink gross profit from two stock counts, and see the money it holds for guests.

**Architecture:** The day reads the same takings function as the month (`private.fin_takings`), so the two add up. New tables are in `private`, reached only through `public.fin_*` functions. Stock used becomes start + bought − end when both ends of the month were counted, else it stays the estimate it is today. Database functions decide who sees what; plain TypeScript adds up and draws.

**Tech stack:** Next.js 16, React 19, Tailwind 4, next-intl, Zod, Vitest, Supabase Postgres 17. No new paid service, package or scheduled job.

**Drawings:** `2026-12-27-finance-part-3-drawings/` (1 count a till, phone; 2 daily close; 3 gross profit).

**Spec:** `docs/superpowers/specs/2026-12-26-finance-commercial-design.md` §6 and §8, with `docs/research/2026-12-26-hospitality-full-financial-system.md`.

## The order has changed

The Part 2 plan put the rest of Bills third and this fourth. The owner chose this one next (27/12/2026). Bills (photo, delivery check, approval limits) is now Part 4; Xero, then QuickBooks and Sage, is Part 5.

## What was found in the app first

| Found by reading the code and local database | What this plan does |
|---|---|
| Takings can only be typed with the Rota module on | Finance gets its own way in to the **same** daily records. Never a second set |
| Takings are kept without VAT; tills and card machines show amounts with VAT | The day keeps the VAT amount beside each sale. VAT is never guessed from a rate |
| Food and drink are one sales figure | The day, or the month, can split it. Without a split only the two together have a margin |
| "Stock used" is what was delivered | Becomes start + bought − returned ± moved − end when counted |
| Item cost is kept in whole pence, so 1 g or 1 ml can be 0p | A more exact cost is added beside it |
| Goods sent back to a supplier have no reason of their own | New reason `supplier_return` |
| Whoever counts stock can also sign it off | Stock is not changed. Finance says "Counted and signed by one person" |
| A spa voucher keeps its value but not what was paid, when, or whether it was free | Three new fields. Old vouchers say "not recorded" |
| Spa sales are rounded once a month, not per treatment | Rounded for each treatment, so days add up to the month. Open months can move by pennies; closed months do not |

## Choices each business makes in Set-up

Nothing here is decided for a business by Taventra. Every choice has a starting value and one sentence of help.

| Choice | Starts as |
|---|---|
| Use daily close, for each property, from a date | Off |
| Tills or desks to count, each with its float | None |
| A different person must sign | On. When off, the day says "Closed by one person" |
| Hide the till report while somebody counts | On |
| Difference that needs a reason | Any difference |
| Payment types besides cash and card | Bank transfer, vouchers, guest accounts, other |
| How near the month end a stock count may be | 1 day (0 to 7) |

## Left out on purpose

Receipt and bill photos (Part 4). A new till or card machine link: the existing links' sales are used. Sharing out tips. Expected gross profit from recipes. Splitting the budget between food and drink. Any suggestion about a person's pay because of a cash difference.

## Global Constraints

- British English, whole pence, DD/MM/YYYY, 24-hour, Europe/London. A day follows the property's own end of day (`day_ends_at`).
- Missing is never £0. A figure from one count, a part count or an item with no cost is an estimate and says why.
- A cash difference never changes sales. HMRC: the takings record is of supplies, "not simply cash on hand" [V, VAT Notice 727 §4.5].
- Closed days are never edited. A change makes a new version with who, when and why. A business must "generally" keep VAT records for at least 6 years [V, VAT Notice 700/21 §2.4]: nothing deletes a closed day.
- Tips left freely, deposits and sold vouchers are never sales. The tips rules change on 01/01/2027: read the new code before writing any help about it.
- Stock value uses the last cost known at the count, the same way every time. HMRC accepts "the lower of cost or net realisable value" and asks for a consistent method [V, BIM33115]. The screen says an accountant decides the value for the accounts.
- Works without Rota, Stock, Events, Spa or HR & Pay; a missing part says "Not connected".
- Every table: RLS on, no direct grants, `organisation_id`, isolation tests. Every function: `security definer`, `set search_path = ''`, refuses `anon`.
- Migrations are new files `20270113100010`–`…090`; nothing live is edited. No live change, publish or demo rebuild without the owner's yes.

## Who can do what

| | Permission | Starts with | Two-step sign-in |
|---|---|---|---|
| Count a till and hand it in | `finance.count_till` (new) | Owner, admin, general manager, manager; others if given | **No**: a bar team counts on a phone. They see only their own count, never sales |
| See the day, add sales and payments | `finance.bills` | As today | Yes |
| Sign, close or send back a day | `finance.close_day` (new) | Owner, admin, general manager | Yes |
| Reopen a closed day, change Set-up | `finance.manage` | As today | Yes |
| See days, gross profit, money held | `finance.view` | As today | Yes |

All are for the properties the person can open. Nobody signs a day in which they counted a till, or that they handed in, unless the business switched that off. Differences show by till and day; there is no list or ranking of people.

## Review Focus

1. A connected till sends late sales for a closed day: the closed copy stays, the day says "Changed after closing", and the month cannot be locked until somebody checks it.
2. Two people sign, or sign and edit, at the same moment: one wins, the other is told.
3. The night the clocks change, and sales after midnight: each sale is in one day only.
4. The same money twice: a voucher sold and used, a deposit and its event, milk paid from the till and then entered as a bill.
5. A delivery dated before, but typed after, the count that ended the month.

## Stages

| Stage | Tasks | The owner sees |
|---|---|---|
| 3A | 1–4 | Set-up, counting a till, closing a day |
| 3B | 5–7 | Gross profit, by food and by drink |
| 3C | 8 | Money held |
| 3D | 9–10 | Example month, reviews, everything ready to publish |

An independent review and pictures end each stage. At most 4 agents work at once.

---

## Stage 3A: Daily close

### Task 1: Set-up and permissions

**Files:** Create `supabase/migrations/20270113100010_finance_close_setup.sql`, `supabase/tests/fin_close_setup_test.sql`, `src/app/app/[orgSlug]/finance/setup/daily-close/page.tsx`. Modify `src/core/permissions.ts`, `src/messages/en-GB.json`, `src/core/nav-model.ts`.

**Produces:** tables `private.fin_close_settings` (one row a property: `from_day`, `second_person`, `hide_report`, `reason_over_pence`, `count_window_days`, `pay_types text[]`) and `private.fin_tills` (`name`, `float_pence`, `archived_at`); functions `fin_close_setup(p_org, p_location) → jsonb`, `fin_save_close_setup(p_org, p_location, p_payload jsonb)`, `fin_save_till(p_org, p_location, p_id, p_name, p_float_pence, p_archived)`, `private.fin_closes_days(p_location, p_day) → boolean`.

- [ ] Failing suite: S1 another business sees and changes nothing; S2 a person of property A cannot set property B; S3 `finance.bills` alone cannot save; S4 no two-step sign-in is refused; S5 module off is refused; S6 a till that was counted can be archived, not deleted; S7 a `from_day` in a locked month is refused; S8 `anon` and direct table reads are refused.
- [ ] Run it, see it fail; write the migration and page; run it, see `8/8`; commit.

### Task 2: Counting a till

**Files:** Create `…020_finance_till_counts.sql`, `supabase/tests/fin_till_counts_test.sql`, `src/modules/finance/till-count.ts` and `.test.ts`, `src/app/app/[orgSlug]/finance/count/page.tsx`, `src/modules/finance/components/till-count-form.tsx`.

**Produces:** `private.fin_till_counts` (`till_id`, `day`, `version`, `notes jsonb`, `coins_pence`, `float_pence`, `card_pence`, `reason`, `client_id`, `counted_by`, `handed_in_at`) and `private.fin_paid_out` (`count_id`, `what`, `pence`, `bill_id`); `fin_my_tills(p_org) → jsonb`; `fin_hand_in_count(p_org, p_till, p_day, p_client_id uuid, p_payload jsonb) → uuid`; TypeScript `countTotal({ notes, coins, float }): { counted: bigint; takings: bigint }`.

- [ ] Vitest: 2 × £50, 31 × £20, 24 × £10, 9 × £5 and £46.50 = £1,051.50; with a £200 float £851.50 is takings; an empty box is not zero, and the form asks.
- [ ] Failing suite: C1 a counter without two-step sign-in can hand in, and gets back nothing about sales or other tills; C2 the same `client_id` twice makes one count; C3 a second count makes version 2 and keeps the first; C4 a closed day refuses; C5 another property's till is refused; C6 a day in the future is refused, and 01:30 belongs to the day before when the day ends at 05:00; C7 a paid-out amount without words is refused; C8 a hidden till report is not in any answer to the counter.
- [ ] Fail, write, pass; phone at 360 px with a number keyboard and a count kept on the phone if the signal goes; commit.

### Task 3: The day

**Files:** Create `…030_finance_days.sql`, `supabase/tests/fin_days_test.sql`, `src/modules/finance/day-close.ts` and `.test.ts`.

**Produces:** `private.fin_days` (`location_id`, `day`, `version`, `status` in `draft, handed_in, closed, reopened`, `figures jsonb`, `submitted_by`, `signed_by`, `reason`), `private.fin_day_sales` (`stream`, `vat_pence`, `food_pence`, `drink_pence`), `private.fin_day_payments` (`kind`, `reported_pence`), `private.fin_day_other` (`kind` in `tips, vouchers_sold, deposits, guest_accounts_paid, other`; `pence`, `invoice_payment_id`), `private.fin_bankings` (`banked_on`, `pence`, `reference`). Functions `fin_day(p_org, p_location, p_day)`, `fin_save_day(…, p_payload, p_version)`, `fin_hand_in_day`, `fin_send_back_day(…, p_reason)`, `fin_close_day(…, p_version)`, `fin_reopen_day(…, p_reason)`, `fin_close_month(p_org, p_location, p_month)`, `fin_save_banking`. TypeScript `dayTotals(day): { toAccountFor, reported, reportDifference, cashDifference, toBank, unknown: string[] }`.

**Rules:**
- To account for = sales with VAT + tips + vouchers sold + deposits + old guest accounts paid. It is compared with the payment types on the till reports.
- Cash difference = counted − float + paid out − cash on the till report. Card difference = card machine − card on the till report.
- Sales come from `private.fin_takings`, or from `events` and `spa` where the business chose those. Typing sales here writes the same `sales_records` row as Takings (`source = 'manual'`); a connected till's day cannot be typed over.
- Event payments recorded in Events are offered, not copied: linking one twice is refused.
- Closing needs: every usual sale in, every till counted, the food and drink split adding up if given, a reason for each difference over the limit, and somebody who may sign. It saves everything it showed.
- After closing, typed takings for that day are refused with the reason. Sales from a connected till are still stored; the day becomes "Changed after closing".
- A paid-out amount can become a bill once, already paid in cash, through the existing bill and payment functions.

- [ ] Vitest with the drawing's day: £13,020 + £310 + £150 + £1,200 = £14,680; payments £11,940 + £1,870 + £90 + £780 = £14,680; report difference £0; cash £1,815 + £45 − £1,870 = £10 short; to bank £1,815. For 200 made-up days the two sides always add up, and an unknown part gives an unknown total.
- [ ] Failing suite: D1 the drawing's day to the penny; D2 the counter, the person who handed in, and a person without `finance.close_day` cannot sign; D3 with `second_person` off the same person can, and the record says one person; D4 a missing sale, a till not counted or a difference with no reason each stop it, by name; D5 a late till sale leaves the closed copy alone and marks the day; D6 two signers at once make one close; D7 an old `p_version` is refused; D8 reopening needs `finance.manage` and a reason and keeps version 1; D9 a day in a locked month cannot be reopened; D10 both clock-change nights; D11 one paid-out amount makes one bill; D12 one event payment is linked once; D13 without Rota a day can be typed and the month reads it; D14 another business and another property see nothing; D15 the audit log says who and which day, with no amounts.
- [ ] Fail, write, pass; commit.

### Task 4: Daily close screens, and days that add up to the month

**Files:** Create `…040_finance_days_month.sql`, `supabase/tests/fin_days_month_test.sql`, `finance/daily-close/page.tsx`, `finance/daily-close/[location]/[day]/page.tsx`, components `day-sheet.tsx`, `day-sign.tsx`, `month-of-days.tsx`. Modify `private.fin_booked_sales` and `private.fin_work_out_month` (new versions), the To do screen, Close the month.

- [ ] Failing suite: M1 thirty closed days equal the month's sales, by type, to the penny, for takings, events and spa; M2 three treatments of £33.33 with VAT add up the same by day and by month; M3 closing a month lists the days not closed and asks, as it does for missing takings; M4 a day "Changed after closing" stops the month being locked; M5 a property without daily close works as before; M6 months already locked do not change.
- [ ] Build the drawing: one clear button for the next step, the month as a list of days (closed, waiting, not started, changed). To do shows "2 days to sign" and "£3,420 not banked". Under "Cash and bills" the order is To do, Daily close, Bills, Cash flow, Money held.
- [ ] Notice "Friday 13/11 is ready to sign" to people who may sign there: no amount, once a day at most, through `private.notify()`.
- [ ] Browser: 360 px and 1280 px, light and dark, keyboard only, 0 axe violations, no sideways scrolling. Commit. **Review; pictures to the owner.**

---

## Stage 3B: Gross profit

### Task 5: Stock changes

**Files:** Create `…050_stock_exact_cost.sql`, `supabase/tests/stock_cost_test.sql`. Modify the delivery, item and waste forms.

**Produces:** `st_items.unit_cost_exact numeric(14,4)` and `st_movements.unit_cost_exact` (pence, filled from the whole-pence cost for every old row); whole pence is always `round(unit_cost_exact)`, so today's reports stay the same. Adjustment reason `supplier_return` (less stock only). Waste reasons `staff_meal` and `free_item`, shown apart and never in waste totals.

- [ ] Failing suite: X1 £4.00 for 1,000 g keeps 0.4p and 500 g is worth £2.00; X2 every existing stock figure is the same before and after; X3 a return lowers stock and "bought", not waste; X4 staff meals and free items are not in `st_waste_week` or `report_stock` waste; X5 a person who may only count still cannot change a cost.
- [ ] Fail, write, pass; run `stock_test`, `waste_week_test`, `recipe_costing_test`, `fnb_test`; commit.

### Task 6: Stock used

**Files:** Create `…060_finance_stock_used.sql`, `supabase/tests/fin_stock_used_test.sql`.

**Produces:** `private.fin_stock_ends(p_org, p_location, p_line, p_on date) → (pence, state, counted_on, signed_alone)`; table `private.fin_stock_values` (typed end-of-month value for a business without Stock: `location_id`, `line`, `on_day`, `pence`, `entered_by`); table `private.fin_food_split` (`location_id`, `month`, `food_pence`, `drink_pence`) for months without daily close; `fin_gross_profit(p_org, p_location, p_month) → jsonb`; a new version of `private.fin_module_rows`.

**Rules:**
- An end is **counted** when every category of the line has a submitted and signed count, nothing left out and every cost known, within the business's days of the month end. A food-only count is enough for food. Deliveries, returns, moves and waste between the month end and the count are taken back out by date.
- Both ends counted: used = start + bought − returned ± moved between properties − end, status `ok`. Otherwise what was bought, status `estimate`, and which count is missing.
- One month's end is the next month's start: the same number, never two.
- "Bought" follows the business's own source: Stock deliveries or bills. Never both.
- Waste, staff meals and free items are shown as part of stock used and never taken off again.
- A locked month keeps its numbers. A delivery typed later for that month is listed as "arrived after closing".

- [ ] Failing suite: U1 food £9,400 + £33,900 − £400 − £8,900 = £34,000 and drink £14,200 + £14,300 − £13,000 = £15,500; U2 no start count gives an estimate of £33,500 and says which count is missing; U3 a count with one item left out, or one not signed, is an estimate; U4 a count on 01/12 with a £600 delivery that morning gives the value on 30/11; U5 a delivery typed late but dated in time is in the right month; U6 three months in a row equal first start + everything bought − last end; U7 bills as the source, with typed values and no Stock module; U8 an item without a cost makes an estimate, never £0; U9 goods moved from A to B lower A and raise B by the same amount, and the whole business does not change; U10 a locked month does not move; U11 other business and property see nothing.
- [ ] Fail, write, pass; run every `fin_*` suite in parallel groups; commit.

### Task 7: Gross profit screen

**Files:** Create `src/modules/finance/gross-profit.ts` and `.test.ts`, `finance/gross-profit/page.tsx`, `download/route.ts`. Modify `key-figures.ts`, `profit-loss.ts`, the overview.

- [ ] Vitest: £118,000 − £34,000 = £84,000, 71.2%; £62,000 − £15,500 = £46,500, 75.0%; together £130,500, 72.5%. No split of sales: only "together" has a margin. No sales: no margin, not 0%.
- [ ] Build the drawing, opened from the gross profit line of Profit and loss and from Key figures. A "Counted" or "Estimate" label goes everywhere the figure is used. Add "Count your stock before 30/11" to To do in the last 5 days of a month where a business uses counts.
- [ ] Browser checks as Task 4; commit. **Review; pictures to the owner.**

---

## Stage 3C: Money held

### Task 8: Deposits, vouchers and tips held

**Files:** Create `…070_finance_money_held.sql`, `supabase/tests/fin_money_held_test.sql`, `src/modules/finance/money-held.ts` and `.test.ts`, `finance/money-held/page.tsx`. Modify `spa_issue_voucher` and its form, `private.fin_cash_vouchers`.

**Produces:** `spa_vouchers.paid_pence`, `paid_on`, `paid_by` (all may be empty; `paid_pence = 0` means free); `private.fin_held_typed` (`location_id`, `kind` in `room_deposits, vouchers_other, tips, other`, `on_day`, `pence`) for money in systems that are not connected; `fin_money_held(p_org, p_location, p_month) → jsonb`.

**Rules:** For each kind: held at the start + received − used − given back − ran out = held at the end. Event deposits count until the event's day, then the sale counts. A free voucher holds nothing. An old voucher with nothing recorded shows its value and "Price paid not recorded". A voucher that ran out leaves "held" and is listed for the accountant; it never becomes a sale by itself. Totals only: no guest names or voucher codes.

- [ ] Failing suite: H1 deposits of £1,200 for an event on 12/12 are held on 30/11, and gone on 12/12 when the sale counts once; H2 a £150 voucher, £60 used, leaves £90; H3 a free £50 voucher holds £0; H4 a voucher that ran out is listed and is not a sale; H5 a refund is "given back"; H6 every kind adds up over three months; H7 cash flow's "held for others" is the same total on the same day; H8 no name or code in any answer; H9 Spa or Events off says "Not connected"; H10 other business and property see nothing; H11 issuing a voucher works as before when Finance is off.
- [ ] Build the page: one row a kind, with its source and date. Browser checks as Task 4; commit. **Review; pictures to the owner.**

---

## Stage 3D: Finish

### Task 9: Example month, demo and faster checks

- [ ] Extend `docs/FINANCE_EXAMPLE_MONTH.md` with 30 days, both counts and money held, worked out by hand first; a suite must match it to the penny.
- [ ] Add daily closes, counts and vouchers to the Oakmere builder (`…080`), so a later rebuild has them. The rebuild waits for the owner.
- [ ] The automatic check on Postgres 16 stopped at its 10-minute limit at the last publish. Split the suites into parallel groups in `.github/workflows/ci.yml`, make `fin_import_test` (74 seconds) faster without removing a case, and set the limit to 20 minutes.

### Task 10: Docs, checks and reviews

- [ ] Help guides "Count a till", "Close the day", "Read your gross profit", "Money you hold for guests"; CHANGELOG and migration log ("not live yet"); ARCHITECTURE, SECURITY, ROADMAP and the shared checklist; COMPLIANCE_CHECKLIST: staff cash differences (purpose, who sees them, how long, update the DPIA), records kept 6 years, new tips code.
- [ ] Before any help text mentions a shortage and pay, read the GOV.UK rules on taking money from wages. Taventra never suggests it.
- [ ] Every SQL suite on 17 and 16, `format:check`, `lint`, `typecheck`, `test`, `build`, in parallel groups; the month with five properties and a year of closed days in under 1 second locally.
- [ ] Two independent reviews of the whole branch: money (twice, rounding, dates) and access (property, business, what a counter can see). Each finding gets a test that failed first.
- [ ] Present to the owner. Ask before the live database changes, publishing and the demo rebuild.

## Finished when

1. Thirty closed days add up exactly to the month.
2. Nobody signs a day they counted without the record saying so.
3. Food and drink profit uses two real counts, or says "Estimate" and why.
4. No deposit, voucher, tip or till purchase is counted twice.
5. A person who only counts a till can learn nothing about the business's sales.

## What an accountant should confirm before a real business relies on it

VAT on deposits, vouchers and packages; vouchers that run out; service charge and tips; the stock value method; how staff meals and free items are treated.
