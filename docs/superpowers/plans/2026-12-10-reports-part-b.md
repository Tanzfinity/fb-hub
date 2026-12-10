# Reports area (Part B) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (owner rule: no agents; I do every task myself). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every report downloads as Excel, CSV and PDF through one shared file layer, with each download logged, and one organised Reports hub page that finds them all.

**Architecture:** A small format-neutral report model (`ReportFile`: title, meta lines, sections of typed columns and rows) lives in `src/lib/report-file/`. Three renderers turn it into CSV, `.xlsx` (exceljs) and PDF (pdf-lib). Each existing download route builds a `ReportFile` once and returns whichever format is asked for with `?format=`. Two new routes cover reports that have no download yet. `log_export` accepts the new kinds and `pdf`. `/reports` becomes the hub; today's summary moves to `/reports/summary`.

**Tech Stack:** Next.js 16 route handlers, exceljs 4.4.0 (already installed), pdf-lib (new, MIT, free), Supabase SQL (one migration), Vitest, the local SQL harness.

**Spec:** `docs/superpowers/specs/2026-12-10-budget-pay-and-reports-design.md` (Part B, approved 10/12/2026)

## Global Constraints

- British English; GBP from integer pence (`£1,234.56`); dates DD/MM/YYYY; times 24-hour Europe/London; "generated on" date in Europe/London.
- Every download applies the same module, permission and property checks as its page, and is written to the audit log (`log_export`) before the file is sent. If the log write fails, the download is refused (existing rule).
- Pay figures (salary, rates, pay cost, holiday pay) appear only for `pay.manage` with an `aal2` session. Everyone else gets 404 from pay downloads and never sees the Pay group. Use the permission key, never role names.
- PDF: A4, built-in Helvetica (no font files), header with business name, report title, period and "Generated on DD/MM/YYYY HH:mm"; page numbers "Page n of m"; tables continue across pages with the header row repeated. Pay PDFs carry the footer "Calculated by Taventra; check with your payroll provider."
- Existing routes and links keep working. Existing CSV column order is unchanged, so anyone's spreadsheet imports still work.
- The rota `.xlsx` keeps its current two-sheet, re-importable workbook.
- No new colours or one-off styles (DESIGN_SYSTEM.md). 360 px and desktop, light and dark, 0 axe violations.
- No spend; pdf-lib is a free npm package. One migration, which needs the owner's permission before it goes live.

## Review Focus

1. **Characters Helvetica cannot draw** (Polish "ł", emoji, Chinese names, "≥") must not crash the PDF. Replace them with the closest plain letter, or "?", and keep the £ and en dash. Test in Task 2.
2. **Very long tables** (a month of timesheets for 200 people, about 6,000 rows) must paginate without overflowing or cutting a row, within the route's time. Test in Task 2 with 6,000 rows.
3. **Long text in a cell** (a 300-character issue description) must wrap or truncate inside its column, never run over the next column. Test in Task 2.
4. **A forged `?format=`** (`pdf%00`, `PDF`, `exe`) gets 400, never a file and never a log entry. Test in Task 3.
5. **Formula injection:** a cell starting `=`, `+`, `-` or `@` in CSV and Excel is written as text, so it can't run as a formula. Test in Task 2. The existing `toCsv` already does this for CSV; check it, and add the same to xlsx.

---

## Stage 1: download layer (Tasks 1–5), then stop for the owner's review

### Task 1: `log_export` accepts PDF and the new report kinds

**Files:**
- Create: `supabase/migrations/20261213000700_export_audit_pdf_reports.sql`
- Modify: `supabase/tests/export_audit_test.sql` (add E7–E10; 6/6 → 10/10)
- Modify: `src/core/export-audit.ts` (`ExportKind` and `format` types)

**Interfaces:**
- Produces: `public.log_export(p_org, p_kind, p_detail)`, same signature. New kinds:
  - `operations`: `module_member(org,'reporting') and has_permission(org,'reports.view')`
  - `allergens`: `module_member(org,'allergens')` (the chart page's own rule)
  - `workforce`: any of `time_attendance`+`time.manage`, `rota`+`rota.manage`, `staff`+`staff.view`
  - `labour_cost`: `module_member(org,'hr_pay') and private.hr_can(org,'pay.manage')`
  - `format` may be `csv`, `xlsx` or `pdf`.
- Produces (TS): `ExportKind = "rota" | "timesheets" | "payroll" | "competency" | "operations" | "allergens" | "workforce" | "labour_cost"`; `format?: "csv" | "xlsx" | "pdf"`.

- [ ] **Step 1:** Add the failing tests:
  - E7: a manager's `operations` download with `format=pdf` is recorded with `format` "pdf".
  - E8: a team member without `reports.view` cannot log `operations`; `allergens` needs the module.
  - E9: `labour_cost` needs `pay.manage` and aal2. aal1 fails with 42501; aal2 succeeds.
  - E10: `workforce` succeeds for a holder of `time.manage` only, and fails for a person with none of the three rules.
- [ ] **Step 2:** Run `scripts/db-local/test.sh export_audit_test`. Expected: it fails at E7 ("not allowed").
- [ ] **Step 3:** Write the migration: `create or replace` with the same body, adding the four `when` branches, `'pdf'` in the format list and the comment. Then update `export-audit.ts`.
- [ ] **Step 4:** Run `scripts/db-local/migrate.sh`, then `test.sh export_audit_test catalogue_test table_grants_test`. Expected: EXPORT AUDIT 10/10, CATALOGUE 8/8, TABLE GRANTS 3/3.
- [ ] **Step 5:** Commit: `feat(reports): log PDF and new report downloads`.

### Task 2: the shared report file layer

**Files:**
- Create: `src/lib/report-file/model.ts`, `csv.ts`, `xlsx.ts`, `pdf.ts`, `response.ts`, and `report-file.test.ts`
- Modify: `package.json` / `pnpm-lock.yaml` (add `pdf-lib`; look up its current API in Context7 first)

**Interfaces:**
- Produces:
  ```ts
  type Cell = string | number | null;
  type ColumnKind = "text" | "number" | "pence" | "date" | "percent";
  type Column = { label: string; kind?: ColumnKind; width?: number }; // width: PDF share, default equal
  type Section = { heading?: string; columns: Column[]; rows: Cell[][] };
  type ReportFile = {
    title: string; business: string; meta: [string, string][]; // e.g. ["Period", "01/12/2026 – 07/12/2026"]
    sections: Section[]; footnote?: string; generatedAt: Date;
  };
  type ReportFormat = "csv" | "xlsx" | "pdf";
  function parseFormat(v: string | null): ReportFormat | null;   // null → 400; absent → "csv"
  function toCsvText(r: ReportFile): string;                     // meta rows, blank line, each section (heading row, header, rows)
  async function toXlsxBuffer(r: ReportFile): Promise<Buffer>;   // one sheet per section (name ≤ 31 chars, unique), meta at the top of the first; pence as £ number format; dates as text DD/MM/YYYY
  async function toPdfBytes(r: ReportFile): Promise<Uint8Array>;
  function reportResponse(r: ReportFile, format: ReportFormat, baseName: string): Response; // Content-Type, Content-Disposition attachment; filename `${baseName}.${ext}`
  ```
- `pence` cells hold integer pence. CSV and PDF show them as `£1,234.56`; xlsx stores pounds as a number with the format `"£"#,##0.00`.

- [ ] **Step 1:** Write the failing tests in `report-file.test.ts`:
  - `parseFormat`: "csv", "xlsx" and "pdf" pass; null gives "csv"; "PDF", "exe" and "pdf\u0000" give null.
  - CSV: the meta and section layout; `=SUM(A1)` becomes `'=SUM(A1)`; pence 123456 becomes `£1,234.56`.
  - xlsx: read back with exceljs. Sheet names are unique and ≤ 31 characters. The pence cell is the number 1234.56 with the £ format. The formula-looking text cell is a string, not a formula.
  - PDF:
    - Starts with `%PDF`.
    - 6,000 rows give more than one page, in under 5 s.
    - A row containing "Łukasz 😀 ≥" doesn't throw.
    - A 300-character cell doesn't throw.
    - Read back with pdf-lib, the page count matches the "Page n of m" footer.
  - `reportResponse`: the headers for each format.
- [ ] **Step 2:** Run `pnpm vitest run src/lib/report-file`. Expected: it fails (modules missing).
- [ ] **Step 3:** Add `pdf-lib` and implement the five files.
  - PDF layout: margins 36 pt, 9 pt body, 8 pt header row on a light grey band (`rgb(0.94,0.95,0.96)`), cell text truncated with "…" to fit its column width.
  - Unsupported characters: try `font.encodeText` per character, using an NFD fold to the base letter, else "?".
- [ ] **Step 4:** Run `pnpm vitest run src/lib/report-file`. Expected: all pass.
- [ ] **Step 5:** Commit: `feat(reports): shared CSV, Excel and PDF report files`.

### Task 3: the six existing downloads move to the shared layer and gain Excel and PDF

**Files:**
- Modify these routes, keeping each route's checks exactly as they are now, CSV columns unchanged:
  - `reports/export` (kind `operations`)
  - `allergens/chart/export` (`allergens`)
  - `staff/competency/export`
  - `rota/export`
  - `rota/timesheets/export`
  - `staff/pay/export` (`payroll`, with the pay footnote)
- Test: `src/lib/report-file/routes.test.ts` (route-level tests calling `GET` with the workspace mocked, as other route tests here do; follow the nearest existing pattern)

**Interfaces:**
- Consumes (Task 2): `ReportFile`, `parseFormat`, `reportResponse`. Consumes (Task 1): the new `ExportKind`s.
- Each route: checks → `parseFormat` (400 if null) → load → build `ReportFile` → `logExport(... format, rows)` (refuse if false) → `reportResponse`.
- `rota/export?format=xlsx` keeps its own workbook; only `csv` and `pdf` use the shared layer.

- [ ] **Step 1:** Write the failing tests:
  - Each route returns PDF for `?format=pdf` and xlsx for `?format=xlsx`.
  - `?format=exe` gives 400 and no `log_export` call.
  - Payroll with aal1 gives 404.
  - The CSV header row is unchanged for payroll and timesheets.
- [ ] **Step 2:** Run them. Expected: they fail.
- [ ] **Step 3:** Convert the routes. The allergens and operations downloads now log, which they didn't before.
- [ ] **Step 4:** Run `pnpm vitest run src/lib/report-file src/app`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(reports): Excel and PDF for every existing download`.

### Task 4: the two new downloads

**Files:**
- Create: `src/app/app/[orgSlug]/staff/reports/export/route.ts` (kind `workforce`): the sections the person can see on the page, from `workforceReportAccess`, without pay figures.
- Create: `src/app/app/[orgSlug]/staff/reports/labour-cost/export/route.ts` (kind `labour_cost`): `labour_cost_breakdown` and `pay_rate_changes` for the period; `pay.manage` with aal2, else 404; the pay footnote.
- Test: add cases to `routes.test.ts`.

- [ ] **Step 1:** Write the failing tests:
  - Workforce leaves out the sections the person lacks access to (a `time.manage`-only person gets attendance and overtime only).
  - Labour cost with aal1 gives 404.
  - Both return all three formats.
- [ ] **Step 2:** Run them. Expected: they fail.
- [ ] **Step 3:** Implement. Reuse the page's loaders; if the page loads inline, move that query into a small function in `src/modules/hr/` or `src/core/workforce-reports.ts` that both call.
- [ ] **Step 4:** Run the tests. Expected: they pass.
- [ ] **Step 5:** Commit: `feat(reports): workforce and labour cost downloads`.

### Task 5: Stage 1 checks and stop

- [ ] Run `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, then `rm -rf .next && pnpm build`. Expected: all pass.
- [ ] Browser check, one page at a time: download each report in the three formats as the demo owner (pay needs an aal2 account, so it can't be checked with the demo; say so). Open each PDF and xlsx and look at it.
- [ ] Docs:
  - DATABASE_SCHEMA migration log (700, "local harness only").
  - CHANGELOG.
  - COMPLIANCE_CHECKLIST: the audit-log line now covers PDF and the new kinds.
  - ARCHITECTURE decision: "pdf-lib for server PDFs".
  - Record the new dependency's licence in the dependency notes.
- [ ] Self-review against this plan, fix findings test-first, push, report to the owner, and ask before the live migration. **Stop.**

## Stage 2: the hub page (Tasks 6–8)

### Task 6: mockup for approval

- [ ] Publish a claude.ai artifact mockup of the hub, desktop and 360 px, light and dark, using the app's navy and mint tokens:
  - Hero strip: title, period pills (7/30/90 days and custom), property and department pickers.
  - Group headings: Operations, Food safety, People, Rota & time, Pay.
  - Report cards: icon, name, one-line purpose, Open, and a Download menu (Excel, CSV, PDF).
  - The Pay group shown only for pay viewers, with a lock note when two-step sign-in is needed.
- [ ] **Stop for the owner's approval.** Build Task 7 to the approved mockup.

### Task 7: the hub at `/reports`

**Files:**
- Move: `src/app/app/[orgSlug]/reports/page.tsx` → `reports/summary/page.tsx`. `/reports` requests carrying `period`, `scope` or `location` redirect to `/reports/summary` with the same query, so old links still land on the summary.
- Create: `src/app/app/[orgSlug]/reports/page.tsx` (hub), `src/core/report-catalogue.ts` + `report-catalogue.test.ts`, and the hub card component under `src/components/reports/`.
- Modify: section tabs, wide routes (and their test), `en-GB.json` (`reportsHub.*`), and the menu link if the summary is linked directly.

**Interfaces:**
- Produces: `reportCatalogue(ws): ReportGroup[]`, where `ReportGroup = { key, label, cards: ReportCard[] }` and `ReportCard = { key, href, downloadHref, formats: ReportFormat[], filters: ("period"|"property"|"department")[], pay?: true }`.
  - It holds only the cards the person can open, by the same module and permission rules as the routes.
  - Groups with no cards are dropped.
  - Pay cards appear only with `pay.manage`. Without aal2, they show the two-step note instead of downloads.
- [ ] Write the failing tests first: the catalogue for owner, team member, a `time.manage`-only person and a pay viewer at aal1 and at aal2. Then build the page to the mockup and pass the tests.

### Task 8: checks, docs, review and stop

- [ ] Run all four checks and the build.
- [ ] Browser: the hub and the summary at 360 and 1440, light and dark, with 0 axe violations and no sideways scroll; every card link and download works; an old `/reports?period=30` link lands on the summary.
- [ ] Update the help guide for Reports.
- [ ] Docs, CHANGELOG, and tick ROADMAP and the shared checklist after approval. Self-review, push, report. **Stop.**

## My calls (owner can change)
- The hub takes `/reports`; today's summary moves to `/reports/summary`, and old links with filters redirect there.
- Workforce download leaves out pay figures; those are a separate "Labour cost" report in the Pay group, so the pay rule stays simple.
- The allergen chart and operations summary downloads start being audit-logged (they weren't).
- The rota Excel file stays the re-importable two-sheet workbook rather than the generic layout.
