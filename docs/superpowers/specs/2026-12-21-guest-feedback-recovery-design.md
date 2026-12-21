# Guest complaint and recovery log: design

Owner request 21/12/2026 (roadmap: "Guest complaint and recovery log"). Status: awaiting owner approval.

## Why
Guest complaints are written down today (Issues, type "Guest"; Food safety, "Complaint") but what was done to put them right, why they happened and what it cost is lost, and nobody sees patterns. Managers should see what keeps going wrong, what recovery costs and whether it is getting better. It later feeds Guest Intelligence.

## Goals
- Record, for each guest complaint or request: the cause, the area, what was given to put it right, the cost, who handled it and whether the guest left happy.
- A weekly patterns view: complaints by cause, area and day of the week; recovery cost against last week; share of guests who left happy; repeat causes flagged.
- Recovery cost shown in the Performance summary next to Complaints.

## Non-goals
- No guest contact details (owner decision 21/12/2026). No names: a room or table number is enough to follow up during the stay. (My call: the "optional first name" from the sketch is dropped, so the log holds no guest personal data.)
- Nothing sent to guests. No online review import. The AI does not judge complaints.

## Anti-goals
- A second place to type the same complaint. Logging must stay under 30 seconds on a phone.
- Staff seeing recovery cost.

## Approaches
1. **Build on Issues (chosen).** A guest complaint stays an Issues record (`incident_reports`, kind `guest`, and food complaints). A new kind `guest_request` for requests. The recovery lives in a new one-to-one table `guest_recoveries`, readable and writable only by people with `incidents.manage`, so cost stays with managers. The Action Centre already lists open Issues, and the Performance summary's Complaints count keeps working unchanged (requests are not counted).
2. New standalone `guest_feedback` table. Cleaner fields, but duplicates the Issues form, its notifications and Action Centre items, and food complaints would need entering twice.
3. Extra columns on `incident_reports`. Simplest, but any staff member who can see the issue could read the cost; column-level hiding is fragile.

## Design
**Data** (module `incidents`, no new module or permission keys):
- `incident_reports.kind` gains `guest_request`.
- `public.guest_recoveries`: `incident_id` (primary key, references the issue), `organisation_id`, `area` (restaurant, bar, rooms, spa, events, other), `cause` (food quality, wait time, staff, cleanliness, noise, booking, price, other), `recovery` (a set of: apology, replacement, discount, free item, refund, room move, other), `cost_pence` (integer, 0 to £5,000), `outcome` (happy, not happy, not known), `handled_by`, `recorded_at`, `updated_at`. RLS with the set-based helpers: `incidents.manage` and the issue's site/department access. No direct writes: `guest_recovery_save()` (definer, checks the caller) writes it.
- Resolving a guest complaint (kind `guest`) needs a recovery first (trigger). Food complaints and requests may have one but do not need it.
- `guest_feedback_summary(p_org, p_from, p_to)`: counts by cause, area and weekday, recovery cost, happy/not happy/unknown, for the period and the one before; repeat-cause flag when a cause has 3 or more this period and more than the period before. Needs `incidents.manage`; 366-day limit like the Performance summary.
- `performance_summary` gains `recovery_pence` (null unless the caller has `incidents.manage`).

**Screens:**
- Issue form: "Guest" splits into "Guest complaint" and "Guest request"; room/table goes in the title or description (hint text tells staff not to type names or phone numbers).
- Issue detail (managers): a "Putting it right" panel with area, cause, recovery, cost, outcome.
- New page Issues → Guest feedback: a list (filter by complaint/request, open/closed, cause) and a "Patterns" tab with the weekly figures and a week picker.
- Performance summary: a "Recovery cost" figure under Complaints.

**Tests:** a SQL suite (cross-tenant isolation, staff cannot read recovery or cost, anon nothing, no direct writes, resolve-needs-recovery, summary maths, 366-day limit, performance_summary still 13/13 plus recovery); Vitest for the patterns maths; browser check at 360 and 1440 px, light and dark, 0 axe.

**Compliance:** no new personal data; one checklist note saying the log is designed to hold none. Demo sample data at the next requested rebuild.

## Left to the builder
Exact wording, layout within the design tokens, and the Help guide step.
