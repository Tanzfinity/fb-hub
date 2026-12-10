# Shift reminders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native: owner said "you do everything"). Steps use checkbox syntax.

**Goal:** Reminders before published shifts, and "not clocked in" alerts, from a 10-minute database job.

**Architecture:** Two settings columns on `rota_settings`, a personal switch table with a setter function, a private sent-log, and `private.shift_notice_sweep()` scheduled by pg_cron. It sends through `private.notify()`, and push goes out through the existing send-push path.

**Tech Stack:** Postgres 17 (Supabase), pg_cron, Next.js 16 server actions, next-intl, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-shift-reminders-design.md`

## Global Constraints
- Reminder hours in (0, 1, 2, 4, 12), default 2; late minutes in (0, 10, 15, 30), default 15; 0 means off.
- Definer functions use `set search_path = ''` and fully qualified names; RLS uses set-based helpers only.
- Times in messages are Europe/London, 24-hour; British English; all UI strings in en-GB.json.
- The SQL suite runs on the local harness first; on live only this suite, `catalogue_test`, `table_grants_test`, after the owner approves.

## Review Focus
- A shift moved after its reminder: exactly one new reminder for the new time.
- A shift deleted or unpublished before its time: no reminder.
- Job catch-up after downtime: no flood of stale late alerts (6-hour cap).
- A department manager is never told about another department's shift.
- A person on approved leave covering the shift date: no reminder, no late alert.

---

### Task 1: Database (test first)
**Files:** Create `supabase/tests/shift_reminders_test.sql`, `supabase/migrations/20261213000800_shift_reminders.sql`.
**Produces:** `rota_settings.reminder_hours`, `rota_settings.late_alert_minutes`, `public.member_notification_settings`, `public.set_my_shift_reminders(uuid, boolean)`, `private.shift_notices_sent`, `private.shift_notice_sweep(p_now timestamptz default now()) returns int`, cron `shift-notices` `*/10 * * * *`, `notification_kind_modules` covering the `rota.` prefix (already mapped if present).
- [ ] Write the suite (cases in the spec's Tests list; call `private.shift_notice_sweep(fixed_now)` for time-independent results). Run on the harness and see it fail.
- [ ] Write the migration. Run the suite, `catalogue_test`, `table_grants_test` and the rota suites on the harness until green.
- [ ] Commit.

### Task 2: App
**Files:** Modify `src/modules/rota/planning-actions.ts` (Zod: `reminderHours`, `lateAlertMinutes`), `src/app/app/[orgSlug]/rota/planning/page.tsx` (two selects), `src/app/app/[orgSlug]/me/page.tsx` plus `me/actions.ts` (switch), `src/messages/en-GB.json`, `src/lib/database.types.ts` (regenerate or hand-add the columns and function).
- [ ] Vitest for the settings parse (allowed values, rejects 3 and -1). See it fail, then implement.
- [ ] Me switch action: authenticate, workspace, Zod boolean, rpc `set_my_shift_reminders`.
- [ ] Commit.

### Task 3: Verify, docs, stop
- [ ] Four checks and the build; browser check of both settings (360 and 1440, light and dark, axe); the help guide line on the rota and Me pages; CHANGELOG, DATABASE_SCHEMA migration log, ARCHITECTURE decision, CLAUDE.md suite list, ROADMAP and shared checklist after approval.
- [ ] Self-review, leak check, push to `claude/mint-redesign`; ask the owner before applying the migration to live; report and stop.
