# Events release 2: online enquiries Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A guest asks about an event from the business's own website, and a manager answers it in Events.

**Architecture:** The parts of spa online booking that are not about spas (visitor client, page shell, frame height, accent, website addresses, copy box) move to `src/core/visitor`, and both modules use them. Enquiries have their own tables and functions beside `ev_events`; a booking made from one goes through `ev_save_event`.

**Tech Stack:** Next.js 16, Supabase Postgres 17, next-intl, Zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-25-events-sales-design.md`, Release 2 and "Security and privacy".

## Global Constraints

- Off until someone with `events.manage` at the property switches it on. An enquiry never holds a room or promises a date.
- The visitor sees a reference and the business's phone number. No availability, prices, rooms or other bookings.
- The message box asks people not to give health or allergy details.
- Names, contacts and messages stay out of the audit log, Action Centre, notifications, reports and the Manager Assistant.
- Visitors reach functions only: form, frame list, challenge, send. The solved check is spent even when the answer is no.
- Anyone who can read or answer: `events.manage`, at the property, in the events team (`private.ev_can`).
- British English, `next-intl`, design tokens, 360 px and desktop, light and dark, 0 axe violations.
- Not on live, and no demo rebuild, until the owner says so.

## Decisions

- Addresses: `/enquire/<name>`, `/embed/events/<name>`, `/embed/events.js`. Page names are kept for the first business that used them, as for spas.
- **Start a booking** opens the booking form filled in; saving creates the enquiry-status event and answers the enquiry in one transaction (`ev_book_enquiry`), so a double press cannot make two.
- Declined and spam can be put back to New; a booked one cannot.
- "Rooms free that day" counts a room as free only when no provisional or confirmed booking touches 06:00 to midnight.
- Limits: a daily limit per property (30, can be set 1 to 200) and 3 a day per email address.
- Retention: the business's period (3 to 36 months, 12 to start) for every enquiry; the booking keeps its own details. Spam goes after 30 days. Nightly job at 04:51.
- The report sits with Events on the reports summary. Won = the booking is confirmed or completed.

## Review Focus

- The date passes while an enquiry waits: it stays listed and can still be answered, and Start a booking lets the manager choose a new date.
- A visitor writes markup, line breaks or 10,000 characters: refused or shown as plain text.
- Two managers answer the same enquiry: the second is told it has been answered.
- The business switches the form off while a visitor is typing: a clear message with the phone number.
- A manager of another property or another department opens the enquiries address: nothing is shown.

## Tasks

### Task 1: Database

**Files:** `supabase/tests/events_enquiries_test.sql`; `supabase/migrations/20261230100000_ev_online_settings.sql`, `…100010_ev_enquiries.sql`, `…100020_ev_enquiry_attention.sql`, `…100030_ev_enquiry_report.sql`, `…100040_demo_ev_enquiries.sql`.

**Produces:** `ev_save_online(p_org, p_location, p_payload)`, `ev_save_online_sites(p_org, p_location, p_origins)`, `ev_public_form(p_slug)`, `ev_public_frame(p_slug)`, `ev_public_challenge()`, `ev_public_enquire(p_slug, p_payload, p_challenge, p_signature, p_solution)` → `{ref}` or `{error}`, `ev_answer_enquiry(p_org, p_enquiry, p_status)`, `ev_book_enquiry(p_enquiry_id, …the arguments of ev_save_event)`, `report_event_enquiries(p_org, p_from, p_to, p_location)`; kind `event_enquiry_waiting`.

- [x] Suite first (Q1–Q14): settings and who may save them; closed looks the same as unknown; valid enquiry stored with a reference; bad input refused; check used once, also after a refusal; daily and per-email limits; who can read; no direct writes and nothing for visitors; answers; booking once and only at its own property; reminder after 24 hours, managers only, without a name; nothing personal in the audit log; retention; report figures
- [x] Run it: fails because the tables are missing
- [x] Migrations; suite passes; `catalogue`, `table_grants`, `cron_spread`, `action_centre`, `events`, `spa_online` pass

### Task 2: Shared visitor parts

- [x] Move to `src/core/visitor`; spa imports change; no spa behaviour changes (its tests stay as they are, apart from import paths)
- [x] `frameSites(kind, slug)` and the proxy take `spa` or `events`; proxy tests first

### Task 3: The form

- [x] `src/modules/events/online/{schemas,types,data,actions}.ts` with tests first; `enquiry-form.tsx`; the two pages; `public/embed/events.js` with its test

### Task 4: Enquiries and settings screens

- [x] `enquiries.ts` (`roomsForDay`, `waiting`) with tests first; `/events/enquiries` laid out as in the approved drawing; tab with the number of new ones; `/events/new?enquiry=`; `/events/settings/online`; menu, department pages, Action Centre maps, report card

### Task 5: Checks and documents

- [x] Every SQL suite on a fresh database, Vitest, format, lint, types, clean build
- [x] Browser: send from the page and from another website, answer, start a booking; owner, team member and another property; 1440 and 360, light and dark, axe
- [ ] Independent review; fix what it finds
- [x] Help guide, CHANGELOG, DATABASE_SCHEMA, SECURITY, COMPLIANCE_CHECKLIST, ARCHITECTURE, ROADMAP, CLAUDE.md suite list
