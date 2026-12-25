# Events release 3: proposals and contracts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A manager sends a priced proposal or contract, and the organiser reads, prints and accepts it from a private link.

**Architecture:** One working draft per booking and kind. Issuing builds a frozen snapshot in the database (`ev_documents`), which the manager's page, the organiser's page and the printout all draw with one component. The link's code is kept only as a hash in `private`. Money and VAT are worked out once, in SQL.

**Tech Stack:** Next.js 16, Supabase Postgres 17, next-intl, Zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-25-events-sales-design.md`, Release 3, "Rules the money must follow", "Security and privacy". Branch: `claude/events-contracts`.

## Global Constraints

- Everything needs `events.manage`, at the property, in the events team (`private.ev_can`). Team members see none of it.
- An issued document never changes. A change is a new version; the old link says it has been replaced.
- Accepting does **not** confirm the booking and never holds a room.
- Terms are the business's own. Taventra gives empty headings and says to have them checked by a solicitor. It never says a contract is legally sound.
- The manager picks the VAT rate on each line; Taventra never decides it. A business that is not VAT registered shows no VAT.
- Prices are integer pence including VAT. VAT is worked out per rate on the document total and rounded once, in the database.
- Names, contacts, agreed prices, wording and typed names stay out of the audit log (price list changes are audited), notifications, reports and the Manager Assistant.
- Links: 32 random bytes, sent after `#`, stored only as a hash. No email is sent.
- British English, `next-intl`, design tokens, 360 px and desktop, light and dark, 0 axe violations. Nothing on live until the owner says so.

## Decisions

- **Proposal** acceptance means "I would like to go ahead" and says it is not the contract. **Contract** acceptance is the signature: typed full name and a tick.
- A contract needs a saved set of terms and the business's name and address; a proposal needs only the name and address.
- Lines: name, note, section, quantity or per person, price including VAT, VAT rate. A discount is a line with a minus price. Up to 60 lines. The total may not be below zero, nor may the lines of one VAT rate.
- Per person lines are charged for the document's guest number, which may not be below the minimum number.
- Payments: one deposit and up to 6 dated payments, together no more than the total. What is left is shown as the balance.
- A lost link cannot be shown again (only its hash is kept): **New link** makes another and the old one stops.
- If the date, time or room of the booking changes after sending, or it is cancelled or completed, the organiser cannot accept: the page asks them to contact the venue, and the manager is told to send a new version.
- An accepted contract writes its total and deposit into the booking's money details (unless the deposit is already marked paid), so nobody types them twice.
- Lines go to the function sheet once, when the manager asks, after what is already there. Discounts are left out.
- Retention: drafts and documents nobody accepted go 12 months after the event ended. Accepted ones stay (at least 6 years); a deletion date for those is for the solicitor and is in the compliance checklist.

## Review Focus

- The manager sends version 2 while the organiser is reading version 1: version 1 cannot be accepted and says why.
- Two people press Accept, or one presses twice: one acceptance, with the first name.
- "Valid until" is today: it still works until midnight in London.
- A name or note holding markup or 10,000 characters: refused or shown as plain text.
- A manager of another property or business opens the document's address or guesses its id: nothing.

## Tasks

### Task 1: Database

**Files:** `supabase/tests/events_contracts_test.sql`; `supabase/migrations/20270102100000_ev_sales_settings.sql` (seller details, price list, terms), `…100010_ev_documents.sql` (drafts, issue, link, withdraw, paper, to sheet, retention), `…100020_ev_documents_public.sql` (view, accept, alert), `…100030_demo_ev_contracts.sql`.

**Produces:**
- `ev_save_seller(p_org, p_location, p_payload)`: `name, address, phone, email, vat_registered, show_ex_vat, privacy_url`
- `ev_save_price(p_org, p_location, p_item, p_payload) → uuid`, `ev_archive_price(p_org, p_item, p_archived)`
- `ev_save_terms(p_org, p_location, p_sections) → integer` (new version; `[{heading, text}]`)
- `ev_save_draft(p_org, p_event, p_kind, p_content, p_seen)`, `ev_preview_document(p_org, p_event, p_kind) → jsonb` (the snapshot)
- `ev_issue_document(p_org, p_event, p_kind, p_check) → {id, version, token}`, `ev_new_document_link(p_org, p_document) → text`
- `ev_withdraw_document(p_org, p_document)`, `ev_record_signature(p_org, p_document, p_name, p_on)`, `ev_document_to_sheet(p_org, p_document) → integer`
- `ev_public_document(p_token) → jsonb`, `ev_document_states(p_org, p_event)`, `ev_public_accept(p_token, p_name, p_challenge, p_signature, p_solution) → jsonb`; errors EV404, EV409, 22023
- Tables `ev_sales_settings`, `ev_price_items`, `ev_terms_versions`, `ev_document_drafts`, `ev_documents` (all read-only to people with `events.manage`)

- [ ] Suite first (C1–C18), seen failing; then migrations; suite passes with `catalogue`, `table_grants`, `cron_spread`, `events`, `events_enquiries`, `events_sheets`, `events_calendar`, `demo` suites

### Task 2: Shared pieces

- [ ] `src/modules/events/documents/{types,schemas,draft}.ts`, tests first. `draft.ts` mirrors the SQL for the live total in the editor; a test holds the same worked examples as the SQL suite
- [ ] `components/document-view.tsx`: the one drawing of a document (screen and print)

### Task 3: Manager screens

- [ ] `/events/settings/prices` and `/events/settings/contracts` (business details, terms); links on the Events settings page
- [ ] Event page tab **Proposals and contracts**; `/events/[eventId]/documents/[kind]` editor; `/events/[eventId]/documents/view/[documentId]` with link, withdraw, signed on paper, copy to sheet, print

### Task 4: The organiser's page

- [ ] `/event-document`: read, print, accept; states incomplete, not found, replaced, withdrawn, expired, booking changed, accepted

### Task 5: Checks and documents

- [ ] Every SQL suite on a fresh database, Vitest, format, lint, types, clean build
- [ ] Browser: price list → draft → send → accept → copy to sheet; owner, team member, another property; 1440 and 360, light and dark, axe
- [ ] Independent review; fix what it finds
- [ ] Help guide with pictures, CHANGELOG, DATABASE_SCHEMA, SECURITY, COMPLIANCE_CHECKLIST, ARCHITECTURE, ROADMAP, CLAUDE.md suite list

## After the review (25/12/2026)

An independent review found no leak and no way to change a sent document. Fixed from it, each with a test: sending what was not read (C18), overwriting a colleague's draft (C19), older pages undoing an acceptance (C20, C21; migration `20270102100025`), copying lines that no longer stand (C22), a state of its own after the event (C23), dates that have passed (C4), a replaced link winning a race (two sessions, by hand), a failed read shown as "Withdrawn" or "not found", and printed copies that did not say they were dead or had nowhere to sign. Kept on purpose: price list changes are audited with their values.
