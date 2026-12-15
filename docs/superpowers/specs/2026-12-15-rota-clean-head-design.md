# Rota: notices as small buttons, a view picker, and drag on the Day view

_Owner request 15/12/2026, with screenshot of the full-width busy-days note, warnings badge and practice line. Approach for 2 weeks / dates chosen by the owner: **A**._

## Why
The rota should be clean and clear for a busy manager: read it at a glance and adjust it quickly, without typing times.

## Goals
1. **Notices as small buttons.** The full-width "Busy days this week" note, the "N Working Time warnings" badge, the "Week locked" badge and the "Practice figures" line become a row of small buttons beside the week line. A click (or Enter/Space) opens a small panel with the full text; the busy-days panel keeps "Add a shift".
2. **A visible view picker.** Under the head: **Day · Week · 2 weeks · Dates…**. "Dates…" asks for a start and end date (up to 31 days).
3. **Drag on the Day view.** Managers drag a shift bar along the timeline (same length, start snaps to 15 minutes) or onto another person's row. Every drag is an unsaved change, reviewed and saved like the week grid.

## Non-goals
- No editable grid across several weeks (owner chose A): 2 weeks and Dates are overviews; a day opens the editable Day view, a week opens the editable Week.
- No change to saving, publishing, locking, Working Time checks, printing or the database.
- The dashboard is not in this change (the owner has not said which strips there).

## Anti-goals
- Hiding that figures are practice: the Practice button is always shown when practice figures are in use.
- A drag that changes a published shift without the existing review and confirmation.

## Approaches (for 2 weeks and Dates)
- **A. Overview, then edit** (chosen): extend the existing read-only range page with a free date range; days and weeks link to the editable views. Small, fast, nothing saved to the wrong week.
- B. Stacked editable weeks: twice (or more) the page data on a slow database.
- C. One grid across any dates: rebuild saving, publishing and checks; large and risky.

## Decided
- Notice buttons use the existing disclosure pattern (`MoreMenu`, works without script, Escape and click-outside close it).
- Short labels: "⚠ 5 warnings", "! Busy: Tue, Fri", "Locked", "Practice".
- Month stays in More. Dates range capped at 31 days; a longer range is cut to 31 days with a note.
- Day drag uses `reviewRotaChanges` and `ReviewDialog` (the week grid's save path); only shifts in departments the manager plans, not on a locked week; the shift page stays the non-drag way to change times (WCAG 2.5.7).

## Left to the builder
Exact spacing and icons within DESIGN_SYSTEM tokens; the drag preview look.
