# Spa online payments (Stripe, test mode): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** approved by the owner 23/12/2026, P1–P7 as recommended, in test mode on a separate branch. Nothing is live, no Stripe account exists and nothing has been spent.

**Goal:** a spa can ask online guests for a card guarantee, a deposit or full payment, paid straight into the business's own Stripe account.

**Architecture:** the guest types card details on Stripe's own page, never on ours. Each business connects its own Stripe account and is the seller ("direct charges" in Stripe Connect), so its money never passes through Taventra. One Edge Function, `spa-pay`, holds the Stripe key and is the only code that talks to Stripe; the database decides every amount. A booking that needs a card holds its time for up to 35 minutes, then lets it go.

**Tech Stack:** Supabase Postgres 17, a Supabase Edge Function (Deno, plain `fetch`), Next.js 16, next-intl (en-GB), local SQL harness, a local stand-in for Stripe in tests. No new npm package.

**Spec:** `docs/superpowers/specs/2026-12-21-spa-booking-design.md` (Phase 3). Builds on `2026-12-23-spa-online-booking.md`, which must be live first.

## Decisions for the owner

| # | Question | Recommendation |
|---|---|---|
| P1 | What may a spa ask for? | It picks one: nothing, **card guarantee** (the default once Stripe is connected), deposit, or full payment. |
| P2 | Whose Stripe account? | The business's own. It pays Stripe's fees, gives refunds and answers disputes. Taventra takes no cut to start with. |
| P3 | Who charges a no-show or late-cancellation fee? | **A manager, each time**, after seeing the booking and the agreed amount. Never automatic, never the Manager Assistant. Needs a new permission, `spa.charge`. |
| P4 | How much can the fee be? | Up to the amount the guest ticked to accept, shown in pounds before booking. The spa sets a percentage, from 0 to 50 to start with. |
| P5 | What if staff decline a paid request? | Full refund, automatically. Stripe may keep its fee on the first payment, so the settings page suggests accepting paid bookings automatically. |
| P6 | What if the guest cancels in time? | Deposit or payment refunded in full. After the notice, a manager decides how much to refund. |
| P7 | Test mode first? | Yes. Everything is built and shown with Stripe's test cards. Live mode is a separate approval. |

## What it costs (checked 23/12/2026; confirm with Stripe before going live)

| Item | Price | Who pays |
|---|---|---|
| Building and test mode | £0 | nobody |
| Standard UK card | 1.5% + 20p | the business |
| Premium UK card | 2.8% + 20p | the business |
| EU card | 2.5% + 20p | the business |
| Card guarantee, never charged | no card payment is made; confirm Stripe has no other charge for it | the business |
| Connect, when Stripe sets the prices | no platform fee | Taventra |
| Connect, when Taventra sets the prices | £2 per active account a month + 0.25% + 10p per payout | Taventra |

Example: a £100 treatment paid in full with a standard UK card costs the business £1.70.

## What only the owner can do

1. Open a Stripe platform account for Taventra (free) and turn on Connect in **test mode**.
2. Save the test key and the webhook signing secret as Supabase secrets. They are never pasted into chat or committed.
3. **Before live mode:** paid hosting, Stripe's business checks, an email service for receipts and "your card was charged" messages, and a solicitor's check of the cancellation wording.

## What the law expects

- A fee or kept deposit must be a genuine estimate of what the spa loses, not a penalty. GOV.UK and CMA guidance say a kept deposit should be a small part of the price, and that "never refundable" wording is unlikely to be fair. [S]
- The guest must agree to the exact amount before booking. We keep the wording, the amount and the time of agreement, unchanged.
- Whether a guest has a 14-day right to cancel depends on the service and the date. This is a question for the solicitor; the product does not decide it. [A]

## Global Constraints

- British English; GBP in integer pence; Europe/London; all wording in `next-intl`; WCAG 2.2 AA; design tokens only.
- Test keys only: `spa-pay` refuses to start with a key that does not begin `sk_test_` until live mode is approved.
- Card numbers never reach our pages, database or logs. We store Stripe's ids, brand, last four digits and expiry.
- The browser never sends an amount to charge. Amounts are worked out in SQL from the booking's saved price.
- Every Stripe write carries an `Idempotency-Key`; every webhook event is handled once.
- `SECURITY DEFINER` functions set `search_path = ''`; RLS on every table; nothing to `anon` except the narrow functions named here.
- With payments off, online booking works exactly as it does today.

## Review Focus

- **The guest pays just as the hold ends:** the booking is kept if the time is still free; otherwise the money is refunded in full and the guest is told. Never paid with no booking and no refund. (Task 3)
- **The webhook arrives twice, late, or before the guest returns:** same result each time. (Task 3)
- **The guest closes Stripe's page:** the time is free again after the hold; nothing shows as a real booking to staff. (Task 2)
- **Two managers press Charge at once:** one charge. (Task 4)
- **The saved card is refused later:** the fee shows as "not paid" with the reason; no automatic retry. (Task 4)

## File structure

| File | Purpose |
|---|---|
| `supabase/migrations/<date>_spa_pay_accounts.sql` | connected accounts, payment settings, `spa.charge` |
| `supabase/migrations/<date>_spa_pay_bookings.sql` | payments table, card step, hold |
| `supabase/migrations/<date>_spa_pay_events.sql` | handled events, results, refunds and charges |
| `supabase/functions/spa-pay/index.ts`, `stripe.ts` | the only code that calls Stripe; signature check |
| `src/modules/spa/online/components/pay-step.tsx` | terms, tick box, "Continue to Stripe" |
| `src/app/app/[orgSlug]/spa/setup/online/payments.tsx` | connect Stripe, choose what to ask for |
| `src/modules/spa/components/booking-payment.tsx` | staff view: paid, refunded, charge a fee |
| `supabase/tests/spa_pay_test.sql` | SQL suite |
| `scripts/local-app/stripe-stand-in.mjs` | pretend Stripe for local tests |

---

### Task 1: Connect a business and choose what to ask for

**Interfaces — Produces:**
- `public.spa_pay_accounts` (`organisation_id`, `location_id` unique, `stripe_account text`, `charges_enabled boolean`, `livemode boolean`); read by `spa.manage`, written only by functions.
- `spa_settings`: `online_pay text` in (`none`,`guarantee`,`deposit`,`full`), default `none`; `online_deposit_percent integer` 1–100; `online_fee_percent integer` 0–50.
- `public.spa_save_pay(p_org uuid, p_location uuid, p_mode text, p_deposit_percent integer, p_fee_percent integer) returns void`.
- `spa-pay` action `connect` → `{ url }` (Stripe's hosted sign-up); event `account.updated` sets `charges_enabled`.
- Permission key `spa.charge`, for owners and general managers.

- [ ] **Step 1: Failing SQL tests.** P1 another business reads and saves nothing. P2 `spa_save_pay` with `deposit` and no enabled account → 22023; `none` always saves. P3 `spa.book` alone → 42501. P4 fee of 51 → 22023.
- [ ] **Step 2: Run** `scripts/db-local/test.sh spa_pay_test` → fails: relation `spa_pay_accounts` does not exist.
- [ ] **Step 3: Write the migration, the `connect` action and the settings screen.** Create the account with the full Stripe Dashboard and Stripe collecting fees and losses, so the business deals with Stripe directly. Read the current Connect "accounts" and "account links" pages first: Stripe now documents both v1 and v2 calls; use the one that is generally available.
- [ ] **Step 4: Run** the suite, `catalogue_test` and `table_grants_test` → pass. Vitest: a live key makes `spa-pay` answer 500 with no call to Stripe.
- [ ] **Step 5: Commit** `Spa payments: connect Stripe and settings`.

### Task 2: The card step and the 35-minute hold

**Interfaces — Consumes:** Task 1 settings; `spa_public_request`, `private.spa_book_core`, `private.spa_slot_problem`, `BookingFlow` steps. **Produces:**
- Booking status `awaiting_payment`, `spa_bookings.hold_until timestamptz`. It takes the slot while `hold_until > now()` and is left out of staff lists, reports and the Action Centre.
- `public.spa_payments` (`booking_id`, `kind` in (`guarantee`,`deposit`,`full`,`fee`,`refund`), `amount_pence`, `state` in (`waiting`,`paid`,`saved`,`failed`,`refunded`,`expired`), Stripe ids, `card_brand`, `card_last4`, `terms_text`, `terms_amount_pence`, `agreed_at`).
- `spa_public_menu.payment` becomes `none | guarantee | deposit | full`, with `deposit_percent` and `fee_percent`.
- `spa_public_request` gains payload `agreed_pence`; it must equal the amount worked out in SQL, or `{"error":"SP409"}`.
- `spa-pay` action `start` with the guest's private token → `{ url }`.

- [ ] **Step 1: Failing SQL tests.** P5 with `none`, the request behaves exactly as now (run `spa_online_test` unchanged). P6 £80 with a 25% deposit → `amount_pence = 2000`; 33% of £10.01 → 330, always rounded down. P7 a held time is refused to a second guest, and free once `hold_until` has passed. P8 a held booking is in no staff list, report or Action Centre item. P9 wrong `agreed_pence` → SP409. P10 `terms_text` and `agreed_at` cannot be changed later.
- [ ] **Step 2: Run** → fails: column `hold_until` does not exist.
- [ ] **Step 3: Write the migration.** Hold = 35 minutes: Stripe's page cannot be set to close sooner than 30 minutes after it opens.
- [ ] **Step 4: `start`.** One Checkout Session on the connected account (`Stripe-Account` header), `expires_at` 31 minutes ahead, `client_reference_id` = booking id, idempotency key `start:<booking id>`. `guarantee` uses `mode: setup`; the others use `mode: payment`.
- [ ] **Step 5: Pay step.** Shows the amount in pounds, the cancellation notice and an unticked box: "I agree the spa may charge up to £X if I cancel with less than Y hours' notice or do not arrive." On a business's website the button opens Stripe in the whole window, not in the frame: confirm first that Stripe refuses to be framed.
- [ ] **Step 6: Run** the suites and `pnpm test src/modules/spa/online` → pass. Browser at 360 px and 1280 px, light and dark: 0 axe violations.
- [ ] **Step 7: Commit** `Spa payments: card step and hold`.

### Task 3: What Stripe tells us

**Interfaces — Produces:**
- `private.spa_pay_events` (`event_id text primary key`, `type`, `received_at`), kept 90 days.
- `private.spa_pay_result(p_event text, p_type text, p_booking uuid, p_details jsonb) returns text`: `done`, `repeat` or `refund`. Run by the service role only.
- `spa-pay` webhook: checks `Stripe-Signature` on the raw body (5 minutes' tolerance) and that the event's `account` is the booking's own account.

- [ ] **Step 1: Failing tests.** P11 the same event twice → `done`, then `repeat`, with one payment row. P12 `checkout.session.expired` frees the time. P13 payment after the hold ended and the time was taken → `refund`, booking cancelled. P14 an event from another business's account changes nothing. P15 `awaiting_payment` becomes `requested` or `confirmed` by the spa's own setting. Vitest: a changed body or an old signature → 400 and no database call.
- [ ] **Step 2: Run** → fails: function `spa_pay_result` does not exist.
- [ ] **Step 3: Write the migration and the webhook.** The return page never trusts its own address: it shows what the database says, and waits up to 20 seconds for the event.
- [ ] **Step 4: Run** → pass, with the local stand-in sending events twice and out of order.
- [ ] **Step 5: Commit** `Spa payments: results from Stripe`.

### Task 4: Refunds and no-show fees

**Interfaces — Produces:**
- `public.spa_pay_fee(p_org uuid, p_booking uuid, p_amount_pence integer, p_reason text) returns uuid` and `public.spa_pay_refund(p_org uuid, p_booking uuid, p_amount_pence integer, p_reason text) returns uuid`: both make a `waiting` row, which `spa-pay` action `run` sends with that row's id as the idempotency key.
- Declining a request, or a guest cancelling in time, makes a full refund row in the same transaction.

- [ ] **Step 1: Failing tests.** P16 a fee above `terms_amount_pence` → 22023. P17 a fee is allowed only for a no-show or a cancellation after the notice. P18 without `spa.charge` → 42501. P19 a second fee for one booking → 23505. P20 refunds together never pass what was paid. P21 decline and cancel-in-time each leave one full refund row. P22 the audit log records who, how much and why, and no card details.
- [ ] **Step 2: Run** → fails: function `spa_pay_fee` does not exist.
- [ ] **Step 3: Write the migration, the `run` action and the staff card.** The confirm window names the guest, the amount and the reason. A refused card shows "Not paid" with Stripe's reason in plain words.
- [ ] **Step 4: Run** the suites → pass.
- [ ] **Step 5: Commit** `Spa payments: refunds and fees`.

### Task 5: Checks, guide and docs

- [ ] **Step 1: Whole journey in a real browser** with the stand-in: guarantee, deposit, full payment, closed page, late payment, decline, fee, refused card.
- [ ] **Step 2: The same journey on Stripe's test mode** with Stripe's test cards, including one that asks for bank approval and one refused later. Needs the owner's test key and `api.stripe.com` allowed for this workspace, each approved at the time.
- [ ] **Step 3: Docs.** Guide "Take payments for online spa bookings", CHANGELOG, DATABASE_SCHEMA, SECURITY, ARCHITECTURE decision, COMPLIANCE_CHECKLIST (Stripe as a vendor, card details held, fairness of fees), LAUNCH_REMINDERS, BUDGET.
- [ ] **Step 4: Full checks:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, build, every SQL suite, an independent security review.
- [ ] **Step 5: Commit, push the side branch, report.** Ask before the live database changes, the Edge Function and its secrets, and publishing.

## Later, not in this plan

Live mode; voucher sales; paying the balance online; Apple Pay and Google Pay settings; memberships; a Taventra fee.
