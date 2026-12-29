# Finance Part 4: Bills. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** Waiting for the owner's approval. Nothing is built.

**Goal:** A bill starts as a photo from the kitchen or bar, is checked line by line against what was ordered and what arrived, and is approved by somebody else within a limit the business sets, before it can be marked as paid.

**Architecture:** Photos wait in a list until the office types them in. A bill can be linked to stock deliveries or repairs: it is then owed and in the cash flow, and replaces the estimate in the profit instead of adding to it. New finance tables are in `private`, reached only through `public.fin_*` functions; saved orders belong to Stock. Approval copies the CAPEX pattern (steps, authors, `approved_alone`).

**Tech stack:** Next.js 16, React 19, Tailwind 4, next-intl, Zod, Vitest, Supabase Postgres 17 and private Storage. No new paid service, package or scheduled job.

**Drawings:** `2026-12-29-finance-part-4-drawings/` (1 phone; 2 bills; 3 one bill; 4 set-up). Soft 3D cards, Sunrise colours, no 3D objects.

**Spec:** `docs/superpowers/specs/2026-12-26-finance-commercial-design.md`, with `docs/FINANCE_BUILD_REPORT.md` and `docs/research/2026-12-26-hospitality-full-financial-system.md`.

## What was found in the app first

| Found by reading the code | What this plan does |
|---|---|
| Where Stock counts the purchases, a supplier's stock bill is refused (`private.fin_check_cost`), so it is missing from what is owed and from the cash flow | It can be entered when linked to its deliveries. It is owed and paid, and never a second cost |
| Repairs from Maintenance have the same gap | The contractor's bill replaces the job's estimate |
| Bills have no photo and no approval | Both added. Bills already in stay as they are |
| Stock prints an order list but saves no order, so there is nothing to compare with | "Save as ordered" keeps the list as an order. Without one, only arrived and billed are compared |
| A delivery's lines cannot be edited (append-only) | The price on the bill is kept with the bill and used in place of the delivery's price. The delivery never changes |
| Suppliers are one list, but a bill can also have a typed name | Checking against a delivery needs a supplier from the list; a typed name can be joined to it once |
| Photos are shrunk to 1,600 px, small print may be lost | Bills keep up to 2,400 px |

## Choices each business makes in Set-up

| Choice | Starts as |
|---|---|
| Bills need approval, from a date | Off |
| Who approves, up to what amount with VAT, by role | Owner: any amount. Everyone else: can't approve |
| Bills up to this amount need no approval | None |
| Approval needs a photo | On, once approval is on |
| Difference on a line to ask about | Any |
| Remind about a delivery with no bill after | 14 days (1 to 60) |

## Who can do what

| Permission | Lets a person | Starts with |
|---|---|---|
| `finance.send_bill` (new) | Send photos for their property, see what they sent. No amounts, no other bill | Supervisor, Head Chef, Department Manager and above |
| `finance.bills` | Type in, link, ask for a credit | As today |
| `finance.approve_bills` (new) | Approve within their limit, never a bill they added or changed | Owner, Admin, General Manager (still needs a limit) |
| `finance.manage` | Change limits and choices | As today |

Everything except sending needs two-step sign-in, as the rest of Finance.

## Left out on purpose

- Reading the photo automatically: needs a paid AI service. A person types the bill in, beside the photo.
- Paying anybody. Taventra records a payment a person made.
- Emailing orders or bills: needs an email provider.
- Agency bills and payroll results replacing the wage estimate: after this part, because they touch pay privacy.
- Sending bills to Xero, QuickBooks or Sage: Part 5.

## Global Constraints

- British English, whole pence, DD/MM/YYYY, Europe/London. Missing is never £0.
- Business VAT records are kept "for at least 6 years" [V, VAT Notice 700/21 §2.4]. A photo on a typed-in bill cannot be deleted; a bill is voided with a reason.
- Paper: "If the image is retained and contains all the detail required for VAT purposes" the original is not needed "unless it's required for another purpose"; typed figures alone are "not a copy of the invoice" [V, 700/21 §6]. The help says this and that an accountant decides. The app never tells anybody to throw paper away.
- Private bucket `bill-files`, path `{org}/{user}/{uuid}`, JPEG, PNG or PDF, 10 MB, 20 pages a bill, short signed links. No amounts in photo names, audit, notifications or the Manager Assistant.
- No amount in a phone alert. Nobody approves their own; if nobody else can, the record says "Approved alone".
- Locked months do not change. A bill for one goes in the open month and says so, as today.

## Review Focus

1. The same bill twice: photographed by two people, typed twice, or sent again after "void".
2. One bill for three deliveries, one delivery on two bills, or a delivery part-billed.
3. A bill changed, or its credit note added, after approval or after it was part paid.
4. A bill split in three to stay under a limit.
5. A delivery in December and its bill in January.

## Stages

| Stage | Tasks | The owner sees |
|---|---|---|
| 4A | 1–2 | Send a photo, type it in beside the photo |
| 4B | 3–5 | Ordered, arrived, billed; credits to chase; profit and cash right |
| 4C | 6–7 | Limits, approve, send back |
| 4D | 8–9 | Example month, demo, help, reviews |

An independent review and pictures end each stage. At most 4 agents work at once.

---

### Task 1: Photos

**Files:** Create `supabase/migrations/20270116100010_fin_bill_photos.sql`, `supabase/tests/fin_bill_photos_test.sql`, `src/modules/finance/components/bill-pages-field.tsx`, `src/app/app/[orgSlug]/finance/send-bill/page.tsx`. Modify `src/lib/images.ts` (`compressImage(file, maxSide = 1600)`), `src/core/permissions.ts`, messages, `menu-map.ts`.

**Produces:** `private.fin_bill_photos` (`location_id`, `supplier_id`, `batch_id`, `pages text[]`, `client_id`, `status` in `waiting, typed_in, not_a_bill`, `bill_id`, `reason`, `sent_by`, `sent_at`); `fin_send_bill(p_org, p_location, p_client_id uuid, p_payload jsonb) → uuid`; `fin_my_sent_bills(p_org) → jsonb`; `fin_bill_photos(p_org, p_location) → jsonb`; `fin_set_photo_aside(p_org, p_id, p_reason)`; `private.fin_can_see_bill_file(p_path) → boolean` for the storage policy.

- [ ] Failing suite: P1 a chef sends for their property and is refused for another; P2 the same `client_id` twice makes one; P3 a sender sees only their own, with no amount or bill; P4 the office of property A sees no photo of property B, by list or by file; P5 a page uploaded by somebody else is refused; P6 "not a bill" needs a reason and can be undone; P7 `anon`, another business, module off; P8 a page on a typed-in bill cannot be deleted by anyone signed in.
- [ ] Fail, write, pass. Phone at 360 px: take, look, add a page, send; kept on the phone if the signal goes. Commit.

### Task 2: Type in beside the photo

**Files:** Create `…020_fin_bill_pages.sql`, `supabase/tests/fin_bill_pages_test.sql`, `finance/costs/[bill]/page.tsx`, `components/bill-photo.tsx`. Modify `bill-form.tsx`, `finance/costs/page.tsx`.

**Produces:** `fin_bills.pages text[]`; `fin_save_bill` accepts `photo_id` and `pages`; `fin_bill(p_org, p_id) → jsonb` (the bill, its pages, links, payments, steps).

- [ ] Failing suite: T1 typing in marks the photo and joins both ways in one step; T2 two people typing in the same photo: one wins, the other is told; T3 same supplier and reference is refused and names the bill already there, whatever the spaces or capitals; T4 same supplier, date and amount without a reference asks first; T5 a voided bill gives its photo back to the list; T6 old bills open without a photo.
- [ ] Build drawing 2's "Photos to type in" and drawing 3's photo side, with zoom and turn by keyboard. Browser checks (360 and 1280 px, light, dark, axe 0). Commit. **Review; pictures to the owner.**

### Task 3: Saved orders in Stock

**Files:** Create `…030_stock_orders.sql`, `supabase/tests/stock_orders_test.sql`. Modify `stock/order/page.tsx`, the delivery form, `src/modules/stock/actions.ts`.

**Produces:** `public.st_orders` (`location_id`, `supplier_id`, `ordered_on`, `expected_on`, `status` in `ordered, arrived, cancelled`) and `public.st_order_lines` (`item_id`, `quantity`, `unit_cost_exact`), RLS on both, costs not granted; `st_save_order(…) → uuid`, `st_cancel_order(…)`; `st_book_delivery` takes an optional `p_order_id`.

- [ ] Failing suite: O1 cross-business and cross-property; O2 who may only count sees no cost; O3 an order arrives in two deliveries; O4 cancelled orders take no delivery; O5 `stock_test` and `stock_cost_test` unchanged; O6 an item already on order says so on the order list.
- [ ] "Save as ordered" per supplier; "Book in this order" fills the delivery with what was ordered, to correct. Nothing is sent to the supplier: the screen says so. Commit.

### Task 4: Check a bill against deliveries

**Files:** Create `…040_fin_bill_check.sql`, `supabase/tests/fin_bill_check_test.sql`, `src/modules/finance/bill-check.ts` and `.test.ts`, `components/bill-check.tsx`.

**Produces:** `private.fin_bill_links` (`bill_id`, `kind` in `delivery, repair`, `batch_id`, `job_id`), `private.fin_bill_lines` (`bill_id`, `movement_id`, `item_id`, `quantity`, `unit_cost_exact`, `net_pence`, `decision` in `accept, credit`), `private.fin_credits_asked` (`bill_id`, `line_id`, `pence`, `asked_on`, `credit_bill_id`, `dropped_reason`); `fin_link_bill(p_org, p_bill, p_seen, p_payload)`, `fin_open_deliveries(p_org, p_location, p_supplier)`, `fin_decide_line(…)`; TypeScript `checkBill({ ordered, arrived, billed, askOver }): { lines, total: bigint | null }`.

**Rules:**
- Difference = billed amount − (arrived × ordered price, or the usual price without an order). Short delivery and dearer price are shown apart, never as one unexplained sum.
- Lines start filled from the delivery, so the office only changes what differs. Lines must add up to the net amount, or it says how much is left.
- "Accept the new price" also offers to update the item's cost in Stock, for people with `stock.manage`.
- A credit asked for is a reminder. It lowers what is owed only when the credit note is entered and joined.

- [ ] Vitest with drawing 3: ordered £474.00, arrived £461.00, billed £480.40, difference £19.40 = £13.00 short + £6.40 dearer. No order: usual price, and it says so. A unit price of 0.4p keeps its part-pennies.
- [ ] Failing suite: K1 one bill for three deliveries; K2 one line can't be billed twice, by two bills at once either; K3 part-billed deliveries stay in "no bill yet" with the rest; K4 deliveries of another supplier or property are refused; K5 a returned item (`supplier_return`) lowers "arrived"; K6 a stock bill without a link is still refused where Stock counts purchases, now with "Choose its delivery"; K7 a credit note closes the credit once.
- [ ] Commit.

### Task 5: Profit, owed and cash count it once

**Files:** Create `…050_fin_bill_once.sql`, `supabase/tests/fin_bill_once_test.sql`. Modify the current versions of `private.fin_cost_rows`, `private.fin_stock_used`, `private.fin_cash_moves`, the Overview's "still to come".

- [ ] Failing suite: N1 the drawing's delivery and bill make £467.40 of cost, £480.40 owed, £13.00 to claim; N2 before the bill, the delivery is a cost and expected cash, after it the bill replaces both; N3 December delivery, January bill: cost in December, owed in January; if December is locked, the £6.40 goes to January and says why; N4 a repair estimate of £200 and a bill of £235 make £235; N5 bills as the source: nothing changes; N6 `fin_example_month_test` and `fin_cash_flow_test` stay the same to the penny without links; N7 void puts the estimate back.
- [ ] Build drawing 2's "Delivered, no bill yet" and "Credits to chase", and drawing 3. Browser checks. Commit. **Review; pictures to the owner.**

### Task 6: Limits

**Files:** Create `…060_fin_bill_limits.sql`, `supabase/tests/fin_bill_limits_test.sql`, `finance/setup/bills/page.tsx`.

**Produces:** `private.fin_bill_settings` and `private.fin_bill_limits` (`role_id`, `max_pence`, null = any amount); `private.fin_bill_limit(p_org, p_location, p_user) → (allowed, max_pence)`; `fin_bill_setup`, `fin_save_bill_setup`.

- [ ] Failing suite: L1 only `finance.manage`; L2 nobody raises a limit above their own; L3 no limit row means can't approve; L4 a role's limit works only at the person's own properties; L5 every change is in the audit log with who and when; L6 a new start date never touches older bills. Commit.

### Task 7: Approve

**Files:** Create `…070_fin_bill_approval.sql`, `supabase/tests/fin_bill_approval_test.sql`, `components/bill-approval.tsx`. Modify `fin_pay_bills`, `needs-you.ts`, Approvals, My work.

**Produces:** `private.fin_bill_steps` (`bill_id`, `step` in `sent, approved, sent_back, changed`, `by`, `at`, `note`, `figures jsonb`), `fin_bills.approval` in `not_needed, waiting, sent_back, approved`, `approved_alone`; `fin_decide_bill(p_org, p_bill, p_seen, p_decision, p_note)`.

**Rules:** A waiting bill counts in the profit and in what is owed, marked "Not approved yet": the cost is real. It cannot be recorded as paid until approved. Changing an amount, supplier, date, link or photo asks for approval again. Bills of one supplier, dated or added the same day, are added together for the limit. Credit notes need approval as bills do. Monthly regular costs are not approved each month.

- [ ] Failing suite: A1 the person who typed, linked or changed it cannot approve; A2 £500.00 passes a £500 limit, £500.01 does not; A3 two at £400 the same day need £800; A4 change after approval waits again and keeps the old step; A5 a sole approver is recorded as alone; A6 two approvers at once make one approval; A7 an old `p_seen` is refused; A8 paying before approval is refused, also from "Paid out of the till", which offers approval instead of losing the cash record; A9 no photo when the business asks for one; A10 without two-step sign-in, another property, another business.
- [ ] Build drawing 1 (right), 2 and 3. "2 bills to approve" in My work and one notice a day with no amounts. Browser checks. Commit. **Review; pictures to the owner.**

### Task 8: Example month and demo

- [ ] Work an order, three deliveries, two bills, a credit note and an approval into `docs/FINANCE_EXAMPLE_MONTH.md` by hand first; the suite must match. Add them to the Oakmere builder. The rebuild waits for the owner.

### Task 9: Docs, checks and reviews

- [ ] Help guides "Send a bill", "Check a bill", "Approve bills"; CHANGELOG, DATABASE_SCHEMA, ARCHITECTURE, SECURITY, ROADMAP and the shared checklist; COMPLIANCE_CHECKLIST: photos can show names of sole traders and drivers (purpose, who sees them, 6 years).
- [ ] All SQL suites on 17 and 16, format, lint, typecheck, tests and build in parallel groups; the Bills page with 5,000 bills in under 1 second locally.
- [ ] Two independent reviews of the branch: money (twice, dates, rounding) and access (files, property, limits). Each finding gets a test that failed first.
- [ ] Present to the owner. Ask before the live database changes, publishing and the demo rebuild.

## Finished when

1. No bill can be typed in, counted or paid twice.
2. Nobody approves a bill they added, or one over their limit, without the record saying so.
3. A delivery and its bill are one cost.
4. Every difference is explained as short, dearer, or both.
5. A person who only sends photos learns nothing about the business's money.

## What an accountant should confirm before a real business relies on it

When paper may be thrown away; cost at the billed price for goods that arrived; credits asked for but not received at a month end; VAT on part-credited bills.
