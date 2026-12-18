# First 90 days: keeping new starters — short design

Status: approved by the owner 18/12/2026, with one change: sickness absence is included as a sign. Roadmap: `docs/ROADMAP.md` ("First 90 days", Claude). Not training: no courses, lessons or progress tracking (owner rule, 08/12/2026).

## Why
Hospitality loses many people in their first weeks. Managers need a simple routine (a buddy and four check-ins) and an early view of signs that are worth a conversation, plus a count of early leavers per site so owners can see whether things improve.

## What people see
- **Manager, on a person's profile (people who started in the last 90 days):** a "First 90 days" card showing:
  - a buddy picker (someone at the same site);
  - check-ins at day 7, 30, 60 and 90, each with a due date, "Done" and a short rating ("Going well / Some concerns / Worried");
  - an optional note, with a hint not to record health or personal circumstances;
  - "Signs to talk about": plain facts from the last 4 weeks, never a score.
- **Manager, a "New starters" page under People:** everyone in their first 90 days at the sites the manager can see. It shows the next check-in due or overdue and the number of signs, plus an early-leaver count: people who left within 90 days of starting, over the last 12 months, per site.
- **Action Centre:** overdue check-ins appear as items for the person's manager (existing `private.notify()` / action items).
- **The new starter (staff phone, Me):** their buddy's name and their own check-in dates. They do not see managers' ratings or notes.

## Signs to talk about (facts only, last 4 weeks)
All come from data the manager can already see:
- clocked in more than 10 minutes after the shift start, 2 or more times;
- a rostered shift with no clock-in and no leave;
- rostered hours down by more than half against their first two weeks;
- 2 or more new unavailability entries or shift change requests;
- a check-in overdue by more than 7 days.

- 2 or more separate sickness absences (owner decision 18/12/2026). Only the number of absences is shown: no dates on the list, no reasons and no notes.

Each sign links to the records behind it.

## Approaches
- **A. Recommended:** small new tables for buddy and check-ins. Signs are worked out live in one SQL function and never stored.
- **B. Reuse onboarding steps:** add steps such as "Day 7 check-in". It is cheapest, but has no due dates, buddy, signs or leaver counts.
- **C. A "flight risk" score:** rejected. It is profiling that rates people, falls under the ICO's DPIA trigger, and goes against the rule that the AI never decides employment matters.

## Build (approach A)
- **Module and permissions:**
  - Lives in the Staff module.
  - New permission `staff.new_starters`, given by default to Owner, Admin, General Manager, Manager and Department Manager. It is added in a migration and in `permissions.ts`.
  - Department scoping follows `private.can_access_department()`, using the set-based helpers.
- **Tables (organisation_id, RLS, explicit grants, writes only through functions):**
  - `ns_plans`: membership, buddy membership.
  - `ns_checkins`: membership, day (7/30/60/90), done_at, done_by, rating, note of at most 500 characters.
- **Functions:**
  - `ns_save_buddy`, `ns_complete_checkin`.
  - `ns_signs(org, site)`: facts per person, security definer, set-based.
  - `ns_early_leavers(org, site, months)`.
  - Read-only screens use `fetchAll` where needed.
- **Tests:**
  - New suite `new_starters_test.sql` (written first): cross-tenant isolation, managers out of scope blocked, staff see only their own buddy and dates, anon gets nothing, no direct writes.
  - Vitest for the due-date and sign logic.
- **Demo:** sample new starters at the next rebuild you ask for.

## Personal data check
1. **Profiling.** The ICO says a DPIA is needed for monitoring that uses profiling or may affect performance management [V]. "Signs" use rota and time data about named people, so this is profiling. Action: add it to the DPIA (checklist 1.6) before real staff data is used.
2. **No automated decisions.** Nothing is decided or sent to the person automatically. Signs are facts with links, and a manager decides what to do. Article 22 applies only to decisions made without meaningful human involvement [V]. Product wording never says "risk", "likely to leave" or "score" [A].
3. **Health data (owner decision 18/12/2026: sickness included as a sign).** A count of sickness absences is health data (special category) [A]. Limits:
   - only the count is shown, to the same managers who already see sickness on the rota;
   - the note field warns against health and personal details;
   - nothing is decided automatically.

   Before real staff data is used, the Article 9 condition and the DPIA (checklist 1.6, 1.8) must cover this use [A].
4. **Transparency.** Workers must be told how monitoring works [V]. Action: add a line to the staff privacy notice template (1.4) and the record of processing (1.5). The starter sees their buddy and check-in dates.
5. **Retention [A], owner to confirm.** Check-in ratings and notes are deleted 12 months after day 90, or 12 months after the person leaves if sooner. Early-leaver counts are counts only.
6. **Not a new vendor, and no AI.** The Manager Assistant does not read notes or ratings.
7. **Caveat.** The ICO's monitoring guidance is under review after the Data (Use and Access) Act 2025 [V]. Re-check it at pilot time.

New compliance checklist item: 17.x "First 90 days data". It is ticked only with evidence.

Sources: [ICO: data protection and monitoring workers](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/employment/monitoring-workers/data-protection-and-monitoring-workers/); [ICO: monitoring tools that use solely automated processes](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/employment/monitoring-workers/what-do-we-need-to-do-if-we-use-monitoring-tools-that-use-solely-automated-processes/).

## Left to the builder
- Exact card layout, within DESIGN_SYSTEM.md.
- Message wording, in en-GB.
- Index choices.
