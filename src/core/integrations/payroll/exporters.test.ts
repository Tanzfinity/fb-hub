import { describe, expect, it } from "vitest";
import { csvCell } from "@/lib/csv-cell";
import { genericCsvExporter, PAYROLL_EXPORTERS, type PayrollExportRow } from "./exporters";

const row = (over: Partial<PayrollExportRow> = {}): PayrollExportRow => ({
  payrollId: "E001",
  name: "Alex Example",
  payType: "hourly",
  paidMinutes: 2_250,
  leaveMinutes: 480,
  ratePence: 1_221,
  grossPence: 45_788,
  leavePence: 9_768,
  ...over,
});

describe("generic payroll CSV", () => {
  const period = { from: "2026-11-01", to: "2026-11-30" };

  it("writes a header and one line per person, hours as decimals and money in pounds", () => {
    const csv = genericCsvExporter.render([row()], period);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).trimEnd().split("\r\n");
    expect(lines[0]).toBe(
      "period_start,period_end,payroll_id,name,pay_type,paid_hours,leave_hours,hourly_rate,worked_gross,leave_gross",
    );
    expect(lines[1]).toBe(
      "2026-11-01,2026-11-30,E001,Alex Example,hourly,37.50,8.00,12.21,457.88,97.68",
    );
    expect(genericCsvExporter.fileName(period)).toBe("payroll-2026-11-01-to-2026-11-30.csv");
  });

  it("leaves unknown money blank and neutralises spreadsheet formulas", () => {
    const csv = genericCsvExporter.render(
      [
        row({
          payrollId: null,
          name: '=HYPERLINK("x")',
          payType: "salaried",
          ratePence: null,
          grossPence: null,
          leavePence: null,
        }),
      ],
      period,
    );
    expect(csv).toContain(`,"'=HYPERLINK(""x"")",salaried,37.50,8.00,,,`);
    expect(csvCell("-1+1")).toBe("'-1+1");
    expect(csvCell("a,b")).toBe('"a,b"');
  });

  it("is the only exporter, and is not presented as a vendor format", () => {
    expect(PAYROLL_EXPORTERS.map((e) => [e.key, e.vendorFormat])).toEqual([["generic_csv", false]]);
  });
});
