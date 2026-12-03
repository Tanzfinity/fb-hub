import { describe, expect, it } from "vitest";
import { parseCsv, parseDate, parseShiftRows, parseTime } from "./import-parse";

const ctx = {
  people: [
    { membershipId: "m1", name: "Sam Staff", email: "sam@example.test" },
    { membershipId: "m2", name: "Alex Cook", email: null },
    { membershipId: "m3", name: "Alex Cook", email: "alex2@example.test" },
  ],
  departments: [{ id: "d1", name: "Kitchen" }],
  days: [
    "2026-12-07",
    "2026-12-08",
    "2026-12-09",
    "2026-12-10",
    "2026-12-11",
    "2026-12-12",
    "2026-12-13",
  ],
};

describe("parseCsv", () => {
  it("handles quotes, doubled quotes, CRLF and a BOM", () => {
    expect(parseCsv('﻿a,"b, c","say ""hi"""\r\n1,2,3\r\n')).toEqual([
      ["a", "b, c", 'say "hi"'],
      ["1", "2", "3"],
    ]);
  });
});

describe("dates and times", () => {
  it("reads UK dates, never US order", () => {
    expect(parseDate("07/12/2026")).toBe("2026-12-07");
    expect(parseDate("7/12/26")).toBe("2026-12-07");
    expect(parseDate("2026-12-07")).toBe("2026-12-07");
    expect(parseDate("12/31/2026")).toBeNull();
  });
  it("reads 24-hour times", () => {
    expect(parseTime("9")).toBe("09:00");
    expect(parseTime("21.30")).toBe("21:30");
    expect(parseTime("0930")).toBe("09:30");
    expect(parseTime("25:00")).toBeNull();
  });
});

describe("parseShiftRows", () => {
  it("matches people by name or email, departments by name, and blanks as open shifts", () => {
    const r = parseShiftRows(
      [
        ["Date", "Person", "Start", "End", "Break", "Department", "Job title"],
        ["07/12/2026", "sam staff", "09:00", "17:00", "30", "kitchen", "Chef"],
        ["08/12/2026", "", "17:00", "23:00", "", "", ""],
        ["09/12/2026", "alex2@example.test", "10", "14", "", "", ""],
      ],
      ctx,
    );
    expect(r.problems).toEqual([]);
    expect(
      r.rows.map((x) => [x.membershipId, x.departmentId, x.breakMinutes, x.roleLabel]),
    ).toEqual([
      ["m1", "d1", 30, "Chef"],
      [null, null, 0, null],
      ["m3", null, 0, null],
    ]);
  });

  it("explains rows it cannot use and keeps the rest", () => {
    const r = parseShiftRows(
      [
        ["date", "name", "start", "end", "department"],
        ["01/01/2027", "Sam Staff", "09:00", "17:00", ""],
        ["07/12/2026", "Nobody", "09:00", "17:00", ""],
        ["07/12/2026", "Alex Cook", "09:00", "17:00", ""],
        ["07/12/2026", "Sam Staff", "9", "9", ""],
        ["07/12/2026", "Sam Staff", "9", "12", "Bar"],
        ["31/02/2026", "Sam Staff", "9", "12", ""],
        ["08/12/2026", "Sam Staff", "22:00", "06:00", ""],
      ],
      ctx,
    );
    expect(r.problems.map((p) => [p.line, p.problem])).toEqual([
      [2, "outsideWeek"],
      [3, "person"],
      [4, "personAmbiguous"],
      [5, "time"],
      [6, "department"],
      [7, "date"],
    ]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ line: 8, start: "22:00", end: "06:00" });
  });

  it("needs date, start and end columns", () => {
    expect(parseShiftRows([["Person", "Start"]], ctx).problems[0].problem).toBe("noHeader");
  });
});
