# Events release 4: invoices and payments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A person with `events.invoices` issues numbered deposit, interim and final invoices and credit notes from a booking, records payments by hand, and sees who still owes what.

**Architecture:** The pattern of release 3: one working draft per booking and kind, a build function in SQL that works out all money and VAT, and a frozen snapshot when it is issued (`ev_invoices`). The number is given in the same transaction, under a lock on the property's invoice details. Payments are their own rows. What is owed is always worked out, never stored.

**Tech Stack:** Next.js 16, Supabase Postgres 17, next-intl, Zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-25-events-sales-design.md`, Release 4, "Rules the money must follow", "Security and privacy". Branch: `claude/events-invoices`.

## Global Constraints

- Full invoices and payments need `events.invoices`, at the property, in the events team (`private.ev_can`). `events.manage` alone sees kind, number, dates and status: no amounts.
- `events.invoices` starts with Owner, Admin and General Manager and also reads enquiries, proposals and contracts.
- Numbers come from the database at the moment of issuing: one series per property, no gaps, no repeats. Drafts have none.
- An issued invoice never changes and is never deleted. Mistakes are put right with a credit note. A wrong payment is reversed, not deleted.
- Integer pence. Prices include VAT. VAT per rate on the document total, rounded once, in the database.
- The person picks every VAT rate. Taventra never decides one and never says an invoice makes the business VAT compliant.
- Bank details appear only on invoices and in the invoice settings. Amounts, names, references and bank details stay out of the audit log, notifications, reports, the calendar and the Manager Assistant.
- No email is sent, no card is taken, no VAT return is made. Demo invoices say "Demonstration: not a real invoice".
- British English, `next-intl`, design tokens, 360 px and desktop, light and dark, 0 axe violations. Nothing on live until the owner says so.

## Decisions

- **Credit notes use the same series** as invoices. The prefix must be different for each property of a business, so a number is never used twice under one VAT registration. The prefix and first number are fixed once an invoice has been issued. The first number can be set, for a business that comes from another system.
- **The final invoice** lists the agreed lines and takes off every deposit and interim invoice, less its credit notes. Its VAT for each rate is the VAT on all the lines less the VAT already invoiced, so the invoices of one booking add up to the penny.
- A booking has one final invoice that stands. After it, nothing more is invoiced until it is credited in full; what it took off cannot be credited while it stands.
- **Credit notes** give the original's number and date and a reason. They can be for part of an invoice, never for more than is left at that VAT rate.
- **VAT date (tax point)**: the day of issue unless the person gives an earlier one. The screen explains the rule and says to ask an accountant when unsure.
- **Payments**: bank transfer, card, cash, cheque or other. More than is owed needs a tick. A refund cannot be more than was paid. If somebody else recorded a payment since the page was opened, it is refused and the person looks again.
- **Status**: not yet due, due this week (today and the next 6 days), overdue, paid, to refund (paid more than is owed), credited.
- A deposit invoice paid in full fills in "deposit paid" on the booking; reversing that payment takes it out again.
- If the booking says a deposit was paid and there is no deposit invoice, the check page says so, because the final invoice cannot take it off.
- If "VAT registered" differs between the proposal details and the invoice details, nothing can be issued until they agree.
- **Accountant's file**: two CSV files for a period: invoices and credit notes (one row for each VAT rate) and payments. Each download is recorded without its contents.
- Retention: drafts go 12 months after the event. Invoices and payments stay (at least 6 years).

## Review Focus

- Two people press Issue together: two different documents get two numbers in a row, the same draft is issued once.
- A deposit at 20% and a final invoice with 20% and 0% lines: VAT adds up over both invoices.
- A deposit credited in full, or in part, before the final invoice: only what is left is taken off.
- A booking moved to another property after its deposit invoice.
- Somebody with `events.manage` alone asks the database directly for amounts: nothing.

## Tasks

### Task 1: Database

**Files:** `supabase/tests/events_invoices_test.sql`; `supabase/migrations/20270103100000_ev_invoice_permission.sql`, `…100010_ev_invoices.sql`, `…100020_ev_invoice_payments.sql`, `…100030_ev_invoice_attention.sql` (Action Centre and export kind), `…100040_demo_ev_invoices.sql`.

**Produces:**
- `ev_save_invoice_settings(p_org, p_location, p_payload)`: `legal_name, address, phone, email, company_number, vat_number, payment_days, payment_note, bank_name, sort_code, account_number, prefix, first_number`
- `ev_save_invoice_draft(p_org, p_event, p_kind, p_content, p_seen)`; content: `client_name, client_company, client_address, reference, supply_on, due_on, notes, credits, lines[{name, note, quantity, price_pence, vat_bp}]`
- `ev_preview_invoice(p_org, p_event, p_kind) → jsonb`, `ev_issue_invoice(p_org, p_event, p_kind, p_check) → {id, number}`
- `ev_record_payment(p_org, p_invoice, p_amount, p_on, p_method, p_reference, p_refund, p_over, p_seen) → uuid`, `ev_reverse_payment(p_org, p_payment, p_reason)`
- `ev_invoice_states(p_org, p_event) → (invoice_id, kind, number, issued_on, due_on, state)`
- `ev_invoice_list(p_org, p_location, p_event) → rows with amounts`
- Tables `ev_invoice_settings`, `ev_invoice_drafts`, `ev_invoices`, `ev_invoice_payments`

- [ ] Suite first (V1–V20), seen failing; then migrations; suite passes with `catalogue`, `table_grants`, `cron_spread`, every `events_*`, Action Centre, export and demo suite

### Task 2: Shared pieces

- [ ] `src/modules/events/invoices/{types,schemas,draft,csv}.ts`, tests first; `components/invoice-view.tsx`: the one drawing of an invoice

### Task 3: Screens

- [ ] `/events/settings/invoices`; event page tab **Invoices**; `/events/[eventId]/invoices/[kind]` and `…/check`
- [ ] `/events/invoices` (list by status, accountant's files) and `/events/invoices/[invoiceId]` (view, print, payments, credit note)
- [ ] Menu, tabs, Action Centre labels, export route, read access to enquiries, proposals and contracts

### Task 4: Checks and documents

- [ ] Every SQL suite on a fresh database, two sessions issuing together, Vitest, format, lint, types, clean build
- [ ] Browser: settings → deposit → payment → final → credit note; owner, manager without the permission, another property; 1440 and 360, light and dark, axe
- [ ] Independent review; fix what it finds
- [ ] Help guide with pictures, CHANGELOG, DATABASE_SCHEMA, SECURITY, COMPLIANCE_CHECKLIST, ARCHITECTURE, ROADMAP, LAUNCH_REMINDERS, CLAUDE.md suite list
