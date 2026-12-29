import { describe, expect, it } from "vitest";
import { chosenColumnsExporter, columnsLeftOut, headingsFrom, type PayrollColumn } from "./columns";

const layout: PayrollColumn[] = [
  { heading: "Works no", key: "payroll_id" },
  { heading: "Dept", key: "" },
  { heading: "Bonus, £", key: "bonus" },
];

describe("the business's own columns", () => {
  it("writes the headings as they were given, and a blank column stays blank", () => {
    const csv = chosenColumnsExporter(layout).render([{ payroll_id: "E001", bonus: "150.00" }, {}]);
    expect(csv).toBe('\uFEFFWorks no,Dept,"Bonus, £"\r\nE001,,150.00\r\n,,\r\n');
  });
  it("makes formulas in names and headings harmless", () => {
    const csv = chosenColumnsExporter([{ heading: "=1+1", key: "name" }]).render([
      { name: '=HYPERLINK("x")' },
    ]);
    expect(csv).toContain("'=1+1");
    expect(csv).toContain("'=HYPERLINK");
  });
  it("notices money without a column", () => {
    expect(columnsLeftOut(layout, { bonus: 100, tips: 0 })).toEqual([]);
    expect(columnsLeftOut(layout, { bonus: 100, tips: 1 })).toEqual(["tips"]);
  });
});

describe("headings from a file", () => {
  it("reads the first line only, whatever stands between the columns", () => {
    expect(headingsFrom('\uFEFF\r\nEmployee,"Hours, basic",Rate\r\nAda,1,2')).toEqual([
      "Employee",
      "Hours, basic",
      "Rate",
    ]);
    expect(headingsFrom("A;B;C\n1;2;3")).toEqual(["A", "B", "C"]);
    expect(headingsFrom("A\tB\t\t\n")).toEqual(["A", "B"]);
  });
  it("names an empty heading and gives nothing for an empty file", () => {
    expect(headingsFrom("A,,C")).toEqual(["A", "Column 2", "C"]);
    expect(headingsFrom("\n\n")).toEqual([]);
  });
});
