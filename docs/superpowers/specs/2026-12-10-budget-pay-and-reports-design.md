# Budget pay for salaried staff, holiday pay in the payroll export, and a reorganised Reports area — design

Status: **approved by the owner 10/12/2026**. Nothing is built yet. Part A needs a database migration, which needs the owner's permission before it goes on the live database.

## Why

- Salaried people are left out of labour cost, the rota budget, department cost and the reports (counted as "no rate"), so budgets look cheaper than they are.
- The payroll export shows no figure for salaried people and no holiday-pay line for leave taken.
- Reports are spread over several screens with different, patchy downloads (CSV on some, Excel on a few, no PDF).

## Owner decisions (10/12/2026)

1. Salary cost in budget and reports = **hourly equivalent × hours rostered or worked** (same as hourly staff). Chosen over a fixed weekly cost.
2. This is **for budget and reporting only**. The person is paid the agreed salary; the export never changes what they are owed.
3. Holiday pay goes **in the payroll export**.
4. Every report downloads as **Excel, CSV and PDF**, in a **new, organised Reports page** with a nicer design.

## Goals / non-goals / anti-goals

- Goals: every person with a rate reaches cost figures; clear labelling of estimates; one place to find, view and download every report.
- Non-goals: running payroll, tax, NI, pension, pay slips; changing what anyone is paid; the full 52-week holiday-pay legal calculation for every edge case (see Part A3).
- Anti-goals: guessing a person's hours; showing pay figures to anyone without `pay.manage` / `hr.view` and `aal2` (existing rule, unchanged); claiming legal compliance.

## Part A — Pay for budgets and the payroll export

### A1. Salary to hourly equivalent
- Hourly equivalent (pence) = yearly salary ÷ 52 ÷ contracted weekly hours. Computed in one SQL function used by every cost view, so it cannot drift.
- Contracted weekly hours come from the person's dated contract. **No contracted hours → no figure, flagged "needs hours"** in the same place "no rate" is flagged today. Never a guess.
- Yearly salary and hourly rate are already entered on the person's pay page (`pay_rates`, dated, append-only). No new entry screen; the form gets clearer wording and shows the hourly equivalent live.
- Rounding: round per shift/entry to the nearest penny, as hourly staff do today.

### A2. Where it flows
Rota shift cost and budget variance, department cost, labour cost, weekly cost, Today and Overview cost figures, and the reports. Salaried people appear beside hourly staff, labelled "salary (hourly equivalent)". Training-shift split works the same way.

### A3. Payroll export
- Hourly staff: unchanged.
- Salaried staff: a column "salary for the period" (yearly ÷ 12, or ÷ 52 for weekly pay) as information only; gross is not recalculated from hours.
- Holiday pay line for leave taken by irregular-hours staff: **leave hours × a holiday rate**, where the rate is the average hourly pay over the last 52 weeks in which the person was paid (weeks without pay skipped, up to 104 weeks back). Shown with the weeks used. If fewer than one paid week exists, no figure and a flag. Fixed-hours and salaried staff are paid normal pay for holiday, so they get no extra line.
- Rolled-up holiday pay (12.07%) keeps working as now; a person on rolled-up pay gets no separate holiday line.
- Every figure is labelled "calculated by Taventra; check with your payroll provider". COMPLIANCE_CHECKLIST gets the item with [V]/[S]/[A] evidence ([A]: not checked by a payroll professional).

### A4. Data and security
- One migration: the hourly-equivalent function, the cost functions updated to use it, the holiday-rate function, `payroll_export` extended. All stay in `private` behind the existing `hr_*`/`pay_*` gate (`private.hr_can()`, `aal2`). No direct grants; no pay values in `hr_access_log`.
- SQL suite first (failing), including: hourly staff unchanged; salary with hours; salary with no hours flagged; cross-tenant; no access without permission or `aal2`; holiday rate with gaps in weeks.
- Local harness first; live only with the owner's permission.

## Part B — Reports area

### B1. Organisation
One **Reports** hub page with a card grid grouped by what a manager is trying to do. Each card: name, one-line purpose, "Open", and the three download buttons. Proposed groups (existing reports only, nothing invented):

| Group | Reports (existing source) |
|---|---|
| Operations | Operations summary (checklists, tasks, issues, handovers, briefings) — `/reports` |
| Food safety | Food safety summary; allergen chart — `/reports`, `/allergens/chart` |
| People | Staff reports, competency matrix (certificates and skills) — `/staff/reports`, `/staff/competency` |
| Rota & time | Rota export, timesheets, labour cost and budget variance — `/rota/*` |
| Pay (needs pay permission + two-step sign-in) | Payroll export, pay list — `/staff/pay` |

Existing routes keep working; the hub links to them, and period, property and department filters are shared at the top of the hub where a report supports them.

### B2. Downloads
- **Excel (.xlsx)** with `exceljs` (already a dependency), **CSV**, and **PDF** for every report, through one shared download route per report that applies the same permission, module and property checks as the page, and the existing export audit log.
- PDF: new small dependency `pdf-lib` (MIT, free, no service, no spend) with built-in fonts, A4, header with business name, period and "generated on" date (DD/MM/YYYY, Europe/London), page numbers, and tables that paginate. Pay-related PDFs carry "Calculated by Taventra; check with your payroll provider".
- British English, GBP from integer pence, DD/MM/YYYY.

### B3. Design
- Within `docs/DESIGN_SYSTEM.md` tokens and existing components; no new colours. Hero strip with title and filters, group headings, report cards with icon, and a "Download" menu per card (Excel, CSV, PDF). 360 px and desktop, light and dark, 0 axe violations.
- A mockup is shown for approval **before** the screen is built.

## Approaches considered

- Salary cost: A) hourly equivalent × hours (chosen); B) fixed weekly cost (rejected by the owner for budgets; could be added later as a separate total).
- PDF: server-side with `pdf-lib` (chosen: same permission checks as every download, consistent output); browser print-to-PDF (rejected: layout differs by browser and cannot be audited or tested the same way).
- Reports: one hub with grouped cards (chosen); keep scattered pages and add a menu (rejected: does not fix finding reports).

## Stages (each ends with a review; I stop for approval)

1. **A**: SQL suite (failing) → migration → local harness → app wiring, tests, docs. Ask before live.
2. **B1+B2**: shared download layer (xlsx/csv/pdf) with tests, every report wired, audit log.
3. **B3**: mockup for approval → hub page and design → browser checks.
Shift reminders are a separate later task.

## Left to the builder / my calls (marked)
- My call: the "needs hours" flag reuses the existing "no rate" wording slot.
- My call: PDF fonts are built-in Helvetica (covers £ and British English); no custom font embedding.
- **Owner decision (10/12/2026): pay reports are for HR and Admin only.** The Pay group, its cards and its downloads are shown and served only to people holding `pay.manage` with a two-step (`aal2`) session — by default the Owner, Admin and HR & Payroll roles. Everyone else does not see the group at all, and the download routes refuse them (404) whatever the URL. **Refined by the owner on 10/12/2026 (Stage 2 mockup approval):** someone with `pay.manage` but no two-step session sees the Pay group with its cards locked and a note to turn on the two-step sign-in; no download links are shown and the routes still refuse them (404) until the session is `aal2`. People without `pay.manage` still do not see the group. The check is the permission key, never a role name, so a business can grant it to another role on purpose.
