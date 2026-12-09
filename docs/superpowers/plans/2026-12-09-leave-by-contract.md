# Leave by contract type, unpaid leave, statutory sick pay and absence types (stream C)

Status: owner approved the requirement on 09/12/2026. This is the implementation plan for branch `agent/leave-contracts` (migrations 20261210500000–20261210500999). Nothing is applied to the live project; no spend; no deployment.

Not touched (another stream, `agent/leave-requests-v3`): `record_leave`, the overlap functions, the request-history export. `private.leave_before_write` is recreated once, from its latest version (20261210100950), with two small, commented additions for sick reports.

## Decisions

| # | Decision | Why |
|---|---|---|
| D1 | Holiday basis: `agency` when `staff_profiles.employment_type = 'agency'`; otherwise the new per-person override `rota_people.holiday_basis` (`fixed` or `irregular`); otherwise `casual` → irregular and everything else (full time, part time, apprentice, not set) → fixed. | Reuses `employment_type`; one new field covers hourly staff with set hours and part-year workers. |
| D2 | Normal week: new `rota_people.working_days` (ISO weekdays, 1 = Monday). Days per week = how many. Not set → five days, and the old weekday rule for which days count. | Needed to count only the person's normal working days; hospitality staff often work weekends, so no Monday–Friday assumption when the days are known. |
| D3 | Normal day = contracted hours ÷ days per week, else the business's leave day hours (default 8). `private.leave_day_hours` follows the same rule. | Pro rata to the normal week. |
| D4 | Fixed hours entitlement (days) = min(5.6 × days per week, 28) × max(1, business default ÷ 28); hours = days × normal day. The default of 28 gives exactly the statutory figure; a business that gives more keeps its extra, pro rata. | 5.6 weeks capped at 28 days, without losing a contractual extra. |
| D5 | Irregular and part-year: 12.07% of approved timesheet hours in each pay period (new setting `rota_settings.holiday_pay_period`, weekly (Monday) or calendar monthly, default monthly); a period's figure with a fraction of half an hour or more rounds up to the next whole hour, smaller fractions are kept (2 decimals), never rounded down; the year is capped at 5.6 × the average week worked (hours ÷ weeks with approved hours). Leave years starting before 01/04/2024 are not calculated (manual figure). | Owner's rule; the cap definition is our assumption [A]. |
| D6 | Rolled-up holiday pay: `rota_settings.rolled_up_holiday_pay` (off). On: irregular workers have no balance; the payroll export adds 12.07% of their worked pay as rolled-up holiday pay. | Owner's rule. |
| D7 | Agency workers: no balance; labelled "paid by the agency". | Owner's rule. |
| D8 | Manual override in hours: new `rota_people.leave_hours` (existing `leave_days` values are copied across as days × normal day; `leave_days` is kept but no longer read). | Balances move to hours. |
| D9 | Leave counted against the balance: allowance types only, on the person's working days, never on a bank holiday unless the type is the bank holiday type; part days count their own hours. | Fixes weekends and bank holidays being counted. |
| D10 | `private.paid_leave_days` counts the person's working days when known (else the old rule). Unpaid, statutory (incl. sick) and unavailability are never in it. | Payroll consistent with the balance. |
| D11 | Sick report: `public.report_sick(org)` (the person, today only, no reason, no note) creates a pending leave request of the `sick` type; managers are told through the existing request trigger (`private.notify`). `public.set_sick_return(id, back_on)` lets the person or their manager add the return date later. A manager confirms with `decide_request` or records sickness with `record_leave`, as today. | No free text about health. |
| D12 | SSP rates are data: `private.statutory_pay_rates` (`ssp`, from 06/04/2026: £123.25 a week, 80%). Estimate per day of approved sickness on a qualifying (working) day from the rate's start = min(weekly rate, 80% × AWE) ÷ qualifying days a week. AWE = hourly: approved worked pay in the 8 weeks before the spell ÷ 8; salary: yearly ÷ 52. Inside `payroll_export` (aal2, `pay.manage`). | Rate changes need no code change; marked as an estimate. |
| D13 | Absence types: `no_show` "No-show" (renamed from "Unpaid absence / no-show" only if untouched), new `unauthorised` "Unauthorised absence" (unpaid, manager only, attendance kind `unplanned`), `absence` "Explained absence" unchanged. Nothing deleted; past records keep their types. | Owner's list. |
| D14 | Absence report: `public.absence_report(org, from, to)` (rota managers; people from `private.rls_manageable_members('rota.manage')`, never themselves; approved absence types: attendance kind set, sick or unpaid), counts and days by type. No scoring. | Department scoping through the set-based helper. |

## Slices (test first in each)

1. Pure logic `src/modules/rota/entitlement.ts` with Vitest: basis, normal day, fixed entitlement, accrual rounding and cap, leave taken on working days, balance summary.
2. Database 500000–500200: contract fields and settings, helpers, `leave_day_hours`, `paid_leave_days`, `leave_entitlement_facts`; SQL suite `leave_contracts_test.sql` (isolation, roles, anon, no direct writes).
3. Database 500300: absence types (seed and careful migration).
4. Database 500400: sick reports (`leave_before_write` minimal change, `report_sick`, `set_sick_return`).
5. Database 500500–500600: SSP rates and `payroll_export` (basis, rolled-up pay, sick days, SSP estimate).
6. Database 500700: `absence_report`.
7. UI: balances in hours (and days), rota people form, rota settings, "Not paid", "I'm off sick today", one-tap no-show, payroll page and CSV, absence report page; en-GB strings; 360 px and 1280 px, light and dark, axe.
8. Docs: CHANGELOG, DATABASE_SCHEMA (Not applied), SECURITY, COMPLIANCE_CHECKLIST §17, CLAUDE.md suite list.

Every figure is shown as "Calculated by Taventra; check with your payroll provider." SSP is "Estimate — your payroll provider confirms." Nothing claims legal compliance.
