# Rota day timeline, split shifts, young-worker checks and quick break editing — design

Status: draft for owner approval (09/12/2026). Mock-ups: claude.ai artifact 6muPTEzFGhVPtjVMAdGqM1 (option B chosen for desktop, option D for phones).

## Intent

Managers find the rota hard to read on a busy day and cannot see at a glance who works the morning and who comes back for the evening. The owner wants:

1. A desktop day view laid out as a timeline, one row per person (option B, like the owner's photo reference of a timeline rota). A person with a split shift has two bars on their row, and the manager adds the second shift by clicking the empty part of that row.
2. A phone layout as a day agenda (option D).
3. Split shifts that the checks understand (the gap is not a rest breach).
4. Young-worker checks (option A, approved 09/12/2026).
5. Quick break editing on timesheets: more, less, or "no break taken".

## Goals

- **G1 Day timeline (desktop, ≥ 768 px).** One row per person working that day (plus open shifts at the bottom, then leave and unavailability as today). Left columns: department tag (department colour), start – finish (several lines for several shifts), name with "Under 18" and "Split" chips. Right: hour axis from the earliest start (no later than 07:00) to the latest finish (no earlier than 23:00), as `day-view.tsx` does now; each shift is a bar coloured by department, labelled "7h 30m + 30m break · Bar", with the break shaded at its planned time if known, otherwise not drawn. Warnings turn the bar orange (`--warning`) with the reason in its label or tooltip. The staffing chart (`staffing-chart.tsx`) sits above the axis on the same scale. Sort: start time (default), finish time, first name, last name, department, shift length.
- **G2 Add another shift from the row.** Managers (rota.manage) click/tap an empty stretch of a person's row: the existing add-shift panel opens with that person, that day, and a start time rounded to the clicked half hour (end = start + 4 h, editable). Keyboard: each row has an "Add shift for <name>" button. Same draft/save/checks flow as the week board.
- **G3 Phone agenda (< 768 px).** The day view becomes a list ordered by start: big start time with finish under it, name, department, chips, warnings in words; split shifts show as one entry per shift with "Split" chip; day strip to change day; "+ Add shift" button. The week board stays available on phones as it is today.
- **G4 Split shifts.** No new table: a split shift is two or more shifts for the same person starting on the same London date. Checks change:
  - `rest_between` (11 h, `working-time.ts`) is measured only between shifts on **different** London dates (last end of one working day to the first start of the next). A gap between same-date shifts is not a rest breach.
  - Daily totals (young workers' 8 h) add up every shift on that date.
  - The 20-minute break rule stays per shift (each part over 6 h needs its break).
  - Owner 09/12/2026: hospitality rotas sometimes need less than 11 hours between working days. The short rest is still flagged on the shift and in the save review, but by default it no longer needs a reason or permission to save (`rest_between` default `override` → `warn`). A business can raise it again in the rota checks settings.
- **G5 Young-worker checks** (16–17 on the shift date; WTR young-worker rules). New rule keys with default levels, configurable in rota calendar settings like the existing rules:

  | Rule key | Check | Default |
  |---|---|---|
  | `young_daily_hours` | more than 8 working hours on a date (sum of shifts, breaks excluded) | override |
  | `young_weekly_hours` | more than 40 hours in the rota week; no averaging, opt-out ignored | override |
  | `young_rest_between` | less than 12 h between working days | override |
  | `young_weekly_rest` | longest rest in the week under 48 h (`value` shows it; under 36 h says "below the reduced minimum") | override |
  | `young_break` | a shift longer than 4.5 h with less than 30 min break | override |
  | `young_night_core` | any work between 00:00 and 04:00 | block |
  | `young_night_edge` | any work 22:00–00:00 or 04:00–06:00 (allowed in hospitality only in exceptional cases, supervised) | override, reason must say who supervises |
  | `under_16` | any shift for someone under 16 | override ("check their council work permit and hours") |

  Under-18s also keep the adult checks they share (for example skills, day off). For a young worker the adult `over_48_week` and `rest_between` are replaced by the stricter rules, not shown twice.
- **G6 Privacy.** The rota never sees a date of birth. A new SQL function returns, per person and date range, only the band `u16` or `u18`. Callers need `rota.manage` (or the rota view permission the board uses) in that organisation; no HR access or `aal2` is needed because no HR value leaves the function. If no date of birth is recorded, nothing is returned (no flag); the HR profile already prompts for it.
- **G7 Quick break editing on timesheets.** Each timesheet line (manager view, `rota/timesheets`) gets: − and + buttons (5-minute steps, 0–600), the current break ("None" at 0), and a "No break taken" tick box (sets 0; unticking restores the previous value or the shift's planned break). Paid hours update instantly on screen. Saving writes `break_minutes_override` and a manager note; a note is **required** when the break is reduced or removed. The existing `time_entries` audit trigger records the change. Warning chip if no break and the worked span is over 6 h (over 4.5 h for an under-18). Approved entries cannot be changed this way (as today).

## Non-goals

- No drag-to-resize or drag-to-move on the timeline in this round (the week board keeps its drag; the timeline uses click to add and the existing shift panel to edit).
- No "split shift" record or pay premium for split shifts.
- No change to the week grid's look beyond showing "Split" on a cell with two shifts (it already lists both).
- No school-hours check for under-16s beyond the single override flag.

## Anti-goals

- Showing a date of birth or exact age to rota managers.
- Letting a young-worker breach save silently: block or recorded reason only.
- Claiming the product guarantees legal compliance; messages say "check".

## Approaches considered

- **Split shift as two separate shifts on one row (chosen by the owner).** Uses the existing shift model; only the checks and the day view change.
- Split shift as one shift with two parts: needs a new parts table, changes clocking and pay; rejected (more schema, and the owner prefers adding another shift).
- Day view sorted one row per *shift* (today): rejected because split shifts appear as two unrelated rows.
- Age from HR directly on the rota page: rejected; HR needs `aal2` and the rota must not see dates of birth.

## Constraints

- Every rule change goes through `checkRota()` / `RULES` / `DEFAULT_RULES` so the save gate, overrides and history keep working.
- New SQL function: `security definer`, `set search_path = ''`, set-based, `rota_young_workers(p_org uuid, p_from date, p_to date) returns table (membership_id uuid, band text, from_date date, to_date date)`. Migration plus a SQL suite (`rota_young_workers_test.sql`: cross-tenant, permission, anon nothing, no date of birth in output, band changes on the 16th/18th birthday inside the range). Applying it to the live database needs the owner's permission.
- British English, en-GB messages for every new string; 44 px targets; WCAG 2.2 AA; checked at 360 px and desktop, light and dark.

## Evidence for the young-worker rules

The rule values above are the owner-approved option A (09/12/2026). During implementation each value is checked against the Working Time Regulations 1998 on legislation.gov.uk (regs 5A, 6A, 10(2), 11(3), 12(4), 27A) and GOV.UK "Employing young workers", and the result is recorded in COMPLIANCE_CHECKLIST.md with [V] tags. Any difference found is brought back to the owner before coding that rule.

## Left to the builder

Exact component split for the timeline, tooltip wording, the hour-snap for click-to-add (30 min proposed), how open shifts are drawn (dashed bar, proposed), and the test layout.
