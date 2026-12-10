# Shift reminders and "not clocked in" alerts: design

Approved approach: owner, 10/12/2026 (option 1, a database job). Roadmap item "Rota: shift reminders".

## Intent
Fewer late starts and missed shifts. Staff get a reminder before each published shift. If a shift has started and the person has not clocked in, the person and the managers who handle that department's timesheets are told.

## Owner decisions (10/12/2026)
- Each business chooses how long before a shift the reminder goes out: Off, 1, 2, 4 or 12 hours. Default 2 hours.
- Each person can switch their own reminders off on the Me page. On by default.
- Include the "not clocked in" alert. The business chooses Off, 10, 15 or 30 minutes after the start. Default 15. It needs Time & Attendance.
- Approach: a database job every 10 minutes (no new service, nothing to pay for).

## Goals
- One reminder per person per shift time. A moved shift gets one new reminder for its new time.
- One "not clocked in" alert per shift, sent to the person and to managers with `time.manage` who can access the shift's department.
- No new vendor, no spend, light on the free-plan Nano database.

## Non-goals
- Email or SMS (no email provider yet).
- Reminders for open (unassigned) shifts or draft shifts.
- Per-person choice of timing.

## Anti-goals
- Duplicate notifications. A reminder for a shift that was cancelled, or for a person on approved leave.
- Telling managers about other departments' staff.

## Design
- **Settings:** two new columns on `public.rota_settings`, written like the existing columns (column grants, Rota → Planning settings form, `rota.manage`):
  - `reminder_hours smallint not null default 2`, check in (0, 1, 2, 4, 12), where 0 means off.
  - `late_alert_minutes smallint not null default 15`, check in (0, 10, 15, 30), where 0 means off.
  - A business with no `rota_settings` row uses the defaults.
- **Personal switch:** `public.member_notification_settings` (membership_id primary key, organisation_id, `shift_reminders boolean not null default true`, updated_at).
  - RLS: a person reads their own row only.
  - Writes only through `public.set_my_shift_reminders(p_org uuid, p_on boolean)`, a definer function that checks membership.
  - The switch covers the person's own reminder and their own "not clocked in" notice, not managers' alerts.
- **Sent log:** `private.shift_notices_sent (shift_id, kind ('reminder'|'late'), starts_at, sent_at)`, primary key (shift_id, kind, starts_at).
  - Keying on `starts_at` gives a moved shift one new notice.
  - Rows older than 14 days are purged by the same job.
- **Job:** `private.shift_notice_sweep()`, pg_cron `shift-notices` every 10 minutes.
  - Reminders: published, assigned shifts whose start is within the business's reminder window and still in the future. The rota module must be on and the person not on approved leave that day. The person's switch must be on. Not already logged.
  - "Not clocked in": published, assigned shifts that started between `late_alert_minutes` and 6 hours ago. Time & Attendance must be on. No `time_entries` row for that person whose clock-in is between 2 hours before the start and now. Not already logged.
  - Notifications are sent through `private.notify()` with kinds `rota.reminder`, `rota.late` (to the person) and `rota.late_manager` (to managers via `private.members_with_permission_in(org, 'time.manage', location, department)`, excluding the person). Push goes out through the existing send-push path.
  - The work is bounded by the `shifts (organisation_id, location_id, starts_at)` index on a window of a few hours. No heavy scans.
- **Wording (en-GB, 24-hour, Europe/London):**
  - Reminder: "Your shift starts at 14:00 (Restaurant, The Oakmere)", linking to My shifts.
  - Late, to the person: "You haven't clocked in for your 14:00 shift."
  - Late, to managers: "Sam Patel hasn't clocked in for their 14:00 shift (Restaurant)", linking to Timesheets.

## Builder's calls (mine)
- 10-minute job cadence, so a reminder can arrive up to 10 minutes after its exact time. The setting is described as "about" that long before.
- The late check ignores shifts that started more than 6 hours ago, so a broken job never sends a flood when it recovers.
- A clock-in up to 2 hours early counts as clocked in.
- Demo: the builder sets the defaults; no new sample data is needed beyond a published shift today, which the demo already has.

## Tests
- SQL suite `shift_reminders_test.sql`:
  - Cross-tenant isolation; anon has nothing; no direct writes to the switch table.
  - The reminder goes once; moved shift; draft and open shifts skipped; leave skipped; opt-out.
  - Business off; late alert reaches the right department managers only; clocked-in shift skipped; Time & Attendance off.
- Vitest for the settings parsing.
- Browser check of both settings at 360 px and desktop, light and dark, axe.
