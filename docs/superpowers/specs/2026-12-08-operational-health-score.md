# Operational Health score: calculation proposal

**Status:** approved as proposed by the owner on 09/12/2026 and built (migration `20261210900000_operational_health`, suite `operational_health_test.sql`). Section 7 below describes the state before approval. Earlier text: proposal for the owner's approval. Nothing in this document was built. Until it is approved, the Overview shows the health ring and the "health by area" panel in their approved design, in a **"Not calculated yet"** state, with no number (see section 7).

**Date:** 08/12/2026. **Owner decision needed:** sections 3–6 and the open questions in section 9.

## 1. What it is for

A manager opening the Overview should see, in one figure, how well the routine work of the property is being kept up, and which area is slipping. It is a **summary of records already kept in Taventra Hub**. It is not an inspection rating, a food hygiene rating, or a statement that the business is safe or compliant, and the page must say so (section 8).

## 2. Rules that apply to every part

- Only records already in the database are used. No estimate, no placeholder figure, no invented sample. Where an area has no records in the window, it shows **"No data"**, never 0% and never 100%.
- An area whose module is switched off is **left out**: not shown, not counted.
- The figures are worked out with the viewer's own access (row-level security applies). Two people with different access can see different scores; the panel says "Based on what you can see".
- One property, or every property the viewer can see, follows the property switcher already in the top bar.
- Times are Europe/London; days run from midnight to midnight local time.

## 3. The four areas (proposal)

| Area | Counted when | Score | Source already in the app |
|---|---|---|---|
| Food safety | Food Safety on | Temperature readings that were due in the window and logged on time ÷ readings due | Equipment reading schedule and readings (Phase 5b/5c, "logged today" figures on the food safety page) |
| Cleaning | Food Safety on | Cleaning tasks due in the window and signed off ÷ cleaning tasks due | `fs_cleaning_schedule` |
| Staffing | Rota on | Published shifts in the window that had a person assigned **and** (if Time & Attendance is on) were clocked in no more than 5 minutes after the start ÷ published shifts | Rota shifts; clock-in times (the existing 5-minute lateness rule) |
| Maintenance | Maintenance on | Open jobs with a due date that are not overdue ÷ open jobs with a due date, as at the end of the window | Maintenance jobs (`due_on`, status) |

"On time" for food safety uses the due time already used by `dashboard_checks_week` and the food safety page. Jobs without a due date are not counted (open question Q3).

## 4. The window and "vs last week" (proposal)

- **Score window: the last 7 days, up to now** (a rolling week). A today-only score swings wildly at 8 am when only one or two checks are due.
- **"vs last week"**: the same calculation for the 7 days before that, shown as a difference in points (for example "+4 pts"). If either week has no data, the comparison is hidden.
- An area needs at least **5 due items** in a window to get a score; fewer shows "Not enough data yet". (Open question Q2.)

## 5. The overall score (proposal)

- The **plain average** of the area scores that have a score, rounded to a whole number. No weighting.
- If no area has a score, the ring shows "No data".
- Status words always appear beside the colour:
  - 90–100: **On track** (green)
  - 75–89: **Needs attention** (amber)
  - below 75: **At risk** (red)

## 6. How it would be built (after approval only)

- One SQL function, `public.operational_health(p_org uuid, p_location uuid, p_now timestamptz)`, `security invoker`, `set search_path = ''`, returning one row per area (area, due, done, score or null, previous-week score or null). It reads only existing tables, so no new tables or stored data.
- A new SQL test suite (`supabase/tests/operational_health_test.sql`): cross-tenant isolation, module off leaves the area out, no data gives null (not 0), the 5-item minimum, the 5-minute lateness edge, and the overdue edge at midnight.
- A pure TypeScript function `overallHealth(areas)` with Vitest tests: average of non-null areas, rounding, status bands at 74/75 and 89/90, all-null gives null.
- This is a database and business-logic change, so it needs your approval before work starts, and it is applied to the live project only with your separate approval.

## 7. Until it is approved

- The ring renders in its approved shape and colours with an empty track, the words **"Not calculated yet"**, and the line "The health score is being set up. Your checks, cleaning, shifts and jobs are still listed below."
- The "health by area" panel shows the four area names with "Not calculated yet" in place of bars.
- No figure, percentage or trend arrow is shown anywhere. A test asserts that the Overview never renders a health percentage while the feature is off.

## 8. Wording on the page

Under the ring, in small text: "A summary of records kept in Taventra Hub. It is not an inspection rating and does not confirm that your business is safe or compliant."

## 9. Open questions for the owner

- **Q1.** Are the four areas right? Other candidates with existing data: checklists completed (Daily Operations), audits passed, allergen approvals up to date.
- **Q2.** Is 5 due items the right minimum before an area gets a score?
- **Q3.** Should maintenance jobs with no due date count as "not overdue", or be left out (proposed: left out)?
- **Q4.** Should the overall score be weighted (for example food safety double), or a plain average (proposed)?
- **Q5.** Are the bands 90 / 75 right?
