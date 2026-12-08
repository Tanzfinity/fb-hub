// Payroll file exporters. A payroll integration is a file the business imports into its payroll
// product (no API, no partner programme: docs/INTEGRATIONS_RESEARCH.md §3 and §6 [S]).
//
// Only the generic CSV is built. The research names BrightPay, Sage 50 Payroll, Moneysoft and
// IRIS imports, but the repository does not hold their exact column layouts (headers, order,
// scaling) or sample files, so no vendor-specific exporter is written: each needs a sample file
// from the product before it is added here (docs/ACTIVATION.md, "Payroll files").
//
// Core code: the rows are passed in by the caller (the hr_pay module's payroll export reads
// them); nothing here imports a module.

/** One person's approved figures for the pay period. Money in pence, time in minutes. */
export type PayrollExportRow = {
  payrollId: string | null;
  name: string;
  payType: string | null;
  paidMinutes: number;
  leaveMinutes: number;
  ratePence: number | null;
  /** Worked gross (hourly staff only); null when not calculated. */
  grossPence: number | null;
  leavePence: number | null;
};

export type PayrollPeriod = { from: string; to: string };

export interface PayrollExporter {
  key: string;
  /** True only when built and checked against the product's documented format. */
  vendorFormat: boolean;
  fileName(period: PayrollPeriod): string;
  contentType: string;
  render(rows: readonly PayrollExportRow[], period: PayrollPeriod): string;
}

/** CSV cell: quotes when needed, and neutralises spreadsheet formulas. */
export function csvCell(value: string | number | null): string {
  let s = value === null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const hours = (minutes: number) => (minutes / 60).toFixed(2);
const pounds = (pence: number | null) => (pence === null ? "" : (pence / 100).toFixed(2));

/**
 * A plain CSV any payroll product with a column-mapping import can read: one header row,
 * ISO dates, hours as decimals, money in pounds with two decimals, UTF-8 with a BOM.
 */
export const genericCsvExporter: PayrollExporter = {
  key: "generic_csv",
  vendorFormat: false,
  contentType: "text/csv; charset=utf-8",
  fileName: (p) => `payroll-${p.from}-to-${p.to}.csv`,
  render(rows, period) {
    const header = [
      "period_start",
      "period_end",
      "payroll_id",
      "name",
      "pay_type",
      "paid_hours",
      "leave_hours",
      "hourly_rate",
      "worked_gross",
      "leave_gross",
    ];
    const lines = rows.map((r) =>
      [
        period.from,
        period.to,
        r.payrollId,
        r.name,
        r.payType,
        hours(r.paidMinutes),
        hours(r.leaveMinutes),
        pounds(r.ratePence),
        pounds(r.grossPence),
        pounds(r.leavePence),
      ]
        .map(csvCell)
        .join(","),
    );
    return `\uFEFF${[header.join(","), ...lines].join("\r\n")}\r\n`;
  },
};

export const PAYROLL_EXPORTERS: readonly PayrollExporter[] = [genericCsvExporter];
