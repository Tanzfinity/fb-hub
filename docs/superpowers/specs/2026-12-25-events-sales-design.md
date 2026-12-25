# Events: calendar, online enquiries, contracts and invoices: design

Owner request 25/12/2026 ("Yes, start with Events"). Status: **approved by the owner 25/12/2026** ("Yes go ahead with everything"), D1–D6 as recommended.

## Why

Events starts once somebody types a booking in, and stops at the function sheet. The selling before it (enquiry, quote, contract) and the money after it (deposit, invoice, balance) happen in email and spreadsheets. Managers cannot see at a glance which room is free on a date. This design joins it up: **enquiry → proposal → contract → deposit → function sheet → final invoice**, on the booking that already exists.

## What is there today (read in the code, 25/12/2026)

- `ev_events`: statuses enquiry, provisional, confirmed, completed, cancelled. A provisional or confirmed event cannot overlap another in the same room (`private.ev_check_clash`).
- `ev_event_details` (readable with `events.manage` only): organiser contact, one quoted total, one deposit with due and paid dates.
- Function sheet lines with a quantity and unit price; issued sheets are frozen versions.
- The page is a list by date. No calendar, public form, contract, VAT rate, invoice or payment record.
- Spa online booking already has the parts a public form needs: a hosted page, an embed for the business's own website, an anti-robot check, limits held in the database, a private link after `#`.

## Goals

1. See every room and date on one calendar.
2. A guest can ask about an event from the business's own website.
3. A manager can send a priced proposal and contract, and the organiser can accept it from a private link.
4. Deposit, interim and final invoices with correct numbers and VAT, and a clear view of who still owes what.

## Non-goals (this round)

- Taking card payments. Payments are recorded by hand; Stripe can follow once the spa trial has proved it.
- Sending email. There is no email service yet: managers copy the link or open their own email app.
- Bookkeeping, VAT returns or a link to accounting software. A CSV goes to the accountant.
- Instant online booking of a room. An enquiry never holds a room or promises a date.
- Seating plans, and choosing dishes online.

## Anti-goals

- Typing the same thing twice between booking, contract, sheet and invoice.
- An issued contract or invoice that can be quietly changed.
- Claiming that a contract is legally sound or that an invoice makes the business VAT compliant.

## Approaches

| | Approach | For | Against |
|---|---|---|---|
| **A (recommended)** | Build on today's bookings, with frozen documents beside them | One record from enquiry to invoice; existing clash check, permissions and sheets keep working | Most work in the database |
| B | Upload contracts and invoices as files | Quick | No totals, no overdue list, everything typed twice |
| C | Link to an outside events or accounting product | Mature | Costs money, needs partner access, and data leaves Taventra |

## Four releases, each approved and published on its own

### Release 1: Calendar

- `Events` gains a **Calendar** tab; today's tabs (Events, My tasks, Rooms, Settings) stay. Month view for all rooms; week view with one row per room, so a free room is an empty cell. On phones: a list by day.
- Confirmed is solid, provisional has a dashed edge, enquiries are plain text. Never colour alone. Choosing an empty day opens **New booking** with the date and room filled in.
- Same reading rules as the list: people with `events.view` see confirmed and completed events only.
- A provisional booking gets **Hold until** (a date). When it passes, the Action Centre asks the manager to confirm or release it. It never releases a room by itself.
- Database: one column, one Action Centre item.

### Release 2: Online enquiries

- One form, used three ways like spa booking: a hosted page, embedded in the business's website, or behind a button. Off until a manager switches it on.
- It asks for: event type, preferred date (and whether it can move), start time, guests, name, email, phone, company (optional), message (optional). The message box asks people **not** to give health or allergy details at this stage.
- Enquiries land in `ev_enquiries`, apart from real bookings, because anyone can send one. **Enquiries** shows new ones first with the date's free rooms beside each. The manager chooses **Start a booking** (copies it into an enquiry-status event), **Decline** or **Spam**.
- The visitor sees a reference and the business's phone number. No availability, prices or other bookings are ever shown.
- Action Centre: an enquiry unanswered after 24 hours. Report: enquiries, time to first answer, share won, by month and event type.
- Unused enquiries are deleted after a period the business sets (12 months to start).

### Release 3: Proposals and contracts

- **Price list** per property: packages and extras (for example "Day delegate rate, per person"), price, VAT rate, per person or fixed.
- **Proposal**: lines from the price list or typed, minimum number, deposit, payment dates, notes, "valid until". **Contract**: the same, plus the business's own terms.
- Terms are written by the business and kept in versions. Taventra supplies empty headings only (cancellation, final numbers, deposit, damage) and says to have them checked by a solicitor.
- Issuing freezes a numbered version. A change makes a new version, and the older link then says it has been replaced.
- The organiser opens a private link: reads it, prints it, types their full name, ticks "I accept" and presses **Accept**. We keep the name, time, version and a fingerprint of the exact text. The link can be withdrawn and stops working after its "valid until" date.
- Acceptance does **not** confirm the booking. The manager is told, sees that the deposit is due, and confirms. A contract signed on paper can be recorded with its date.
- Accepted lines are copied to the function sheet once, on request, never over someone's edits.

### Release 4: Invoices and payments

- **Invoice details** per property (a group's hotels can be different companies): legal name, address, company number, VAT number or "not VAT registered", payment terms, bank details, number prefix.
- Invoice kinds: **deposit**, **interim**, **final**, and **credit note**. The final invoice lists the agreed lines and takes off deposits already invoiced. It suggests the higher of final guests and the contract minimum; the manager checks before issuing.
- Numbers come from the database when issued, one series per property, with no gaps or repeats, even when two people press Issue together. Drafts have no number.
- An issued invoice never changes or disappears. A mistake is put right with a credit note.
- **Payments** recorded by hand: date, amount, method, reference, who entered it. A wrong entry is reversed, not deleted. Refunds are recorded the same way.
- Views: not yet due, due this week, overdue, paid. Action Centre: an overdue invoice. CSV for the accountant, audited like other exports.

## Rules the money must follow

| Rule | Evidence |
|---|---|
| A full VAT invoice shows: a sequential number that uniquely identifies it, time of supply, date of issue if different, supplier's name, address and VAT number, customer's name and address, description, quantity, unit price, VAT rate, amount excluding VAT, any cash discount, total VAT in sterling | [S] HMRC VAT Notice 700/21 §4.1 |
| Any invoice shows: a unique number, both parties' names and addresses, the seller's contact details, what is charged for, supply date, invoice date, amounts and total; limited companies use their full registered name | [S] gov.uk, Invoicing and taking payment |
| Only VAT-registered businesses can issue VAT invoices, so an unregistered business's invoices show no VAT | [S] VAT Notice 700/21 §3.1 |
| Most deposits are advance payments and create a tax point when received or invoiced, whichever is first; so a deposit invoice carries its own VAT and the final invoice takes it off | [S] VAT Notice 700 §14.2.2–14.2.3 |
| VAT business records are generally kept at least 6 years | [S] VAT Notice 700/21 |
| The 14-day right to cancel does not cover accommodation, catering or leisure services for a specific date | [S] Consumer Contracts Regulations 2013, reg. 28(1)(h). Whether a room-hire-only contract fits is for the solicitor [A] |
| A typed name and a tick are enough for this kind of contract | [A] Solicitor to confirm before launch |
| Room hire can be exempt from VAT while catering is not, so the manager picks a rate per line; Taventra never decides it | [A] Accountant to confirm the wording |

Money is integer pence. Prices are entered including VAT; the document can show them excluding VAT for companies. VAT is worked out per rate on the document total and rounded once, in the database.

## Who can do what

| | See confirmed events | Enquiries, proposals, contracts | Invoices, payments |
|---|---|---|---|
| `events.view` | Yes | No | No |
| `events.manage` | Yes | Yes | See status only |
| `events.invoices` (new) | Yes | Read | Yes |

`events.invoices` goes to Owner, Admin and General Manager at first, and can be given to any role in Settings. Property limits and the events department limit apply everywhere.

## Security and privacy

- New tables: row level security, no direct writes, every change through a function that checks module, permission and property; a test suite for each release, written first (other businesses see nothing, visitors get no table).
- Public functions only: send an enquiry, view a document by its link, accept it. Links use a long random code kept only as a hash and sent after `#`, so it is not in server logs. Same anti-robot check and database limits as spa booking.
- Organiser details stay out of the calendar, reports, notifications and the Manager Assistant. The Assistant never prices, sends, accepts or issues anything.
- Compliance checklist additions: enquirers and signatories in the privacy notice; retention (unused enquiries 12 months; contracts and invoices at least 6 years); bank details shown only on issued invoices.
- **No real business may use the public form or links until hosting allows commercial use** (Vercel Hobby does not). The demo may: its documents say "Demonstration: not a real invoice".

## Decisions for the owner

| # | Question | Recommendation |
|---|---|---|
| D1 | Order | Calendar, enquiries, contracts, invoices. The calendar helps on day one and needs the least |
| D2 | Does an online enquiry hold the room? | No. A manager holds it by making it provisional |
| D3 | Does accepting the contract confirm the booking? | No. A manager confirms, normally once the deposit is in |
| D4 | Who can issue invoices? | A separate permission, starting with Owner, Admin and General Manager |
| D5 | One invoice series per business or per property? | Per property |
| D6 | Whose contract terms? | Each business writes its own; we give headings only |

## Left to the builder

Exact wording and spacing within the design tokens, table and function names, and the Help guide steps.
