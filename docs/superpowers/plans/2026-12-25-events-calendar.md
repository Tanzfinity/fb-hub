# Events calendar and holds: Implementation Plan (release 1 of 4)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** see every function room and date on one calendar, and be reminded when a provisional hold runs out.

**Architecture:** a server-rendered page at `/events/calendar` reading `ev_events` under today's RLS; the choice of view, date and room is in the address, so it needs no client code. One new column and one function in the database, one new "My work" kind.

**Tech Stack:** Supabase Postgres 17, Next.js 16, next-intl, Vitest, local SQL harness. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-25-events-sales-design.md`, release 1. Execution: native, on `claude/events-sales`.

## Global Constraints

- Who sees what does not change: `events.view` sees confirmed and completed only; every other status needs the permissions the list needs today.
- A hold never releases a room by itself.
- British English through next-intl; London days, DD/MM/YYYY, 24-hour; status never shown by colour alone.
- Nothing is pushed to the live branch or applied to the live database without the owner's yes.

## Review Focus

1. A party from 19:00 to 01:00 belongs to one day, not two. A conference over three days shows on all three.
2. Clock-change days (28/03/2027, 31/10/2027) appear once, with the right events.
3. A wrong date, view or room in the address shows today's month, never an error page.
4. A booking with no room, or in an archived room, still shows in the week view.
5. Moving a booking on from provisional clears its hold, so no stale reminder remains.

### Task 1: Hold date and reminder (database)

**Files:** `supabase/migrations/20261229100000_ev_hold_until.sql`, `20261229100010_ev_hold_attention.sql`, `supabase/tests/events_calendar_test.sql`.

**Produces:** `ev_events.hold_until date`; `public.ev_set_hold(p_organisation_id uuid, p_event_id uuid, p_hold_until date) returns void`; Action Centre kind `event_hold_due` (event title, property name, link `/events/<id>`).

- [ ] Failing suite C1–C8: manager sets and clears a hold; refused for team member, other business, anon, enquiry or confirmed status, a past date, a date after the event; status change clears it; reminder on the day (severity 3) and after (severity 2), not before; event stays provisional.
- [ ] Migrations; suites `events_calendar`, `events`, `action_centre`, `catalogue`, `table_grants` pass.

### Task 2: Calendar logic

**Files:** `src/modules/events/calendar.ts`, `calendar.test.ts`.

**Produces:** `parseCalendar(params, today)`, `monthWeeks(date)`, `weekDays(date)`, `step(view, date, by)`, `eventDays(event)`, `byDay(events)`, `londonDayStart(day)`.

- [ ] Failing tests for Review Focus 1–3, Monday-first weeks, month ends; then the code.

### Task 3: Page, tab, hold form, prefilled booking

**Files:** `src/app/app/[orgSlug]/events/calendar/page.tsx`; modify `section-tabs.tsx`, `events/new/page.tsx`, `events/[eventId]/page.tsx`, `actions.ts`, `data.ts`, action-centre maps, `en-GB.json`, `database.types.ts`.

- [ ] Month table and week-by-room table on wide screens; a list by day on phones. Managers choose an empty day (or free room) to start a booking there.
- [ ] Browser check at 360 px and desktop, light and dark, manager and team member, 0 axe violations.

### Task 4: Docs and checks

- [ ] CHANGELOG, DATABASE_SCHEMA, CLAUDE.md suite list, help guide, roadmap; lint, types, Vitest, build; code review.
