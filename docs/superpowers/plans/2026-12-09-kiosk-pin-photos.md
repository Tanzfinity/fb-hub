# Clock-in tablet: PIN pad, unique PINs and clock photos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (owner chose inline work: "You do everything").

**Goal:** The property tablet shows only a number pad; staff clock in, start and end breaks and clock out with a system-issued, unique 4-digit PIN, and the tablet takes a photo at each event (or marks "No photo").

**Architecture:** PINs are stored as a keyed lookup hash (unique per business) plus a Vault-keyed encrypted copy so the person and their time managers can see them. The anonymous tablet calls two definer functions (`kiosk_identify`, `kiosk_clock`); `kiosk_clock` returns a one-time photo ticket that the Edge Function `clock-photo` exchanges for an upload into the private bucket `clock-photos`. A daily pg_cron job asks the same function to delete photos older than 60 days.

**Tech stack:** Postgres 17 (pgcrypto, Vault, pg_cron, pg_net), Supabase Storage + Edge Functions (Deno), Next.js 16 server actions, next-intl, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-kiosk-pin-photos-design.md` (approved 09/12/2026 with the manager-can-see-PIN correction).

## Global constraints
- PIN: exactly 4 digits, issued by the system only; never `dddd` (same digit) or a run up/down (`0123`…`6789`, `9876`…`3210`); unique within a business.
- Tablet lockout: 5 wrong PINs → 2-minute pause for that tablet.
- Photo ticket: single use, 2 minutes, tied to one clock event. JPEG only, under 300 KB.
- Photos: private bucket `clock-photos`, path `<org_id>/<membership_id>/<photo_id>.jpg`, signed URLs only, deleted after 60 days.
- Readers: the person and managers with `time.manage` for that person (`rls_manageable_members('time.manage')`). Every manager PIN reveal or re-issue is written to `audit_logs`.
- No photo still records the event; the line shows "No photo".

## Review focus
1. Two businesses issue the same 4 digits — must work (uniqueness is per business).
2. A PIN valid in the business but for someone not at this property — must not clock them in.
3. A ticket used twice, or after 2 minutes — refused.
4. A staff member (no `time.manage`) asking for a colleague's PIN — refused.
5. Upload of a non-JPEG or a 2 MB file — refused before storage.

## Tasks
1. **SQL suite first** `supabase/tests/clock_pins_photos_test.sql` (issuing + uniqueness + weak PINs, reveal rules + audit, identify/clock with lockout, tickets, photo row isolation, anon limits, no direct writes); update `time_attendance_test.sql` T6 and `catalogue_test.sql`. Watch them fail locally.
2. **Migration** `20261212000100_clock_pins_photos.sql`; local harness green for the new suite, time_attendance, catalogue, table_grants, then all suites.
3. **Edge Function** `supabase/functions/clock-photo` (upload with ticket; purge mode) + cron migration `20261212000200_clock_photos_purge_cron.sql`.
4. **App:** kiosk actions (identify, clock, photo), kiosk page + component per mock-up (camera, capture, no-photo), clock page PIN card, profile manager PIN card, timesheet photo thumbnails and "No photo", onboarding suggested step, en-GB messages, types, Vitest for the pure helpers (PIN pad state, image checks).
5. **Verify + ship:** format, lint, typecheck, test, build, browser check (tablet width, light/dark, axe); docs; live migrations + suites + advisors; deploy function; demo rebuild; commit and push both branches.
