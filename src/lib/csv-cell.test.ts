import { describe, expect, it } from "vitest";
import { csvCell } from "./csv-cell";

describe("csvCell", () => {
  it("keeps plain numbers as numbers, negative ones too", () => {
    for (const v of ["-5", "-12.50", "0", "-0.05", "7.25"]) expect(csvCell(v)).toBe(v);
    expect(csvCell(-1234.5)).toBe("-1234.5");
  });
  it("still disarms everything a spreadsheet could run", () => {
    for (const v of [
      "=1+1",
      "+44 20",
      "-1+1",
      "-2*cmd()",
      "@SUM(A1)",
      "\tx",
      "--5",
      "-",
      "-5\n=1",
      "-1e5",
      "-5 ",
    ])
      expect(csvCell(v).replace(/^"/, "")[0]).toBe("'");
  });
  it("quotes commas, quotes and new lines", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell(null)).toBe("");
  });
});
