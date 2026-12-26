import { describe, expect, it } from "vitest";
import { periodOfHeading, periodVerdict, readTitles } from "./period";

const DEC = "2026-12-01";
/** The verdict on one column of amounts under these rows. */
const title = (...rows: string[]) =>
  periodVerdict({
    titles: readTitles(rows.map((r) => r.split("|"))),
    columns: [],
    column: null,
    chosen: null,
  });

describe("a heading", () => {
  it.each([
    "Dec 2026",
    "December 2026",
    "Dec-26",
    "01/12/2026",
    "2026-12",
    "12/2026",
    "Month ended 31 December 2026",
    "1 Dec 2026 - 31 Dec 2026",
    "1 - 31 Dec 2026",
    "1 December to 31 December 2026",
    "01/12/2026 to 31/12/2026",
    "Dec 2026 Actual",
    "Dec 2026 (£)",
  ])("%s proves December 2026", (text) =>
    expect(periodOfHeading(text)).toEqual({ month: DEC, also: [], days: "whole" }),
  );
  it.each([
    "31 Dec 2026",
    "31/12/2026",
    "Period ended 31 December 2026",
    "Period to 31 December 2026",
    "As at 31 December 2026",
    "To 31/12/26",
    "4 weeks ended 27 December 2026",
  ])("%s ends in December 2026 and does not say where it starts", (text) =>
    expect(periodOfHeading(text)).toMatchObject({ month: DEC, days: "end" }),
  );
  it.each([
    "YTD",
    "Year to date",
    "Dec 2026 YTD",
    "YTD Dec 2026",
    "Yr to date",
    "Cumulative",
    "Y.T.D.",
    "YTD26",
    "TTM",
    "Accumulative",
  ])("%s is a year so far", (text) => expect(periodOfHeading(text)).toBe("toDate"));
  it.each([
    "Jan - Dec 2026",
    "Year to 31 Dec 2026",
    "Nov/Dec 2026",
    "Oct Nov Dec 2026",
    "Jan-Dec 2026",
    "Jan 26 - Dec 26",
    "1 April 2025 to 31 March 2026",
    "Year ended 31 December 2026",
    "12 months ended 31/12/2026",
    "Quarter ended 31 December 2026",
    "Q4 2026",
    "FY26",
    "FY 2025/26",
    "2025-26",
    "2026",
    "52 weeks ended 27 December 2026",
  ])("%s is more than one month", (text) => expect(periodOfHeading(text)).toBe("longer"));
  it.each(["Dec", "Total", "Dec 2026 Budget", "13/2026", "Hotel A", "Amount", ""])(
    "%s names no month",
    (text) => expect(periodOfHeading(text)).toBeNull(),
  );
});

describe("the rows above the table", () => {
  it.each([
    ["December 2026"],
    ["Example Hotel|", "Profit and loss for December 2026"],
    ["Month ended 31 December 2026"],
    ["Example Hotel - 1 December to 31 December 2026"],
    ["From:|01/12/2026", "To:|31/12/2026"],
    ["Date from 01/12/2026|Date to 31/12/2026"],
    ["Period: 1st December 2026 to 31st December 2026", "Printed on 05/01/2027"],
    ["Printed:|05 January 2027", "For the month of December 2026"],
    ["December 2026 compared with December 2025"],
  ])("%s: one month", (...rows) => expect(title(...rows)).toEqual({ month: DEC, signs: [] }));
  it.each([
    [["January - December 2026"], "January - December 2026"],
    [
      ["Example Hotel", "For the year ended 31 December 2026"],
      "For the year ended 31 December 2026",
    ],
    [["For the year ended|31 December 2026"], "For the year ended 31 December 2026"],
    [["Y/E 31.12.2026"], "Y/E 31.12.2026"],
    [["Financial year 2025/26"], "Financial year 2025/26"],
    [["Accounts for the year ended 31st March 2026"], "31st March 2026"],
    [["From: Month 1, April 2026", "To: Month 9, December 2026"], "April 2026"],
    [["From|01/01/2026", "To|31/12/2026"], "01/01/2026"],
    [["Six months to 31 December 2026"], "Six months to"],
    [["01.04.2025 - 31.03.2026"], "01.04.2025"],
    [["2026-01-01 to 2026-12-31"], "2026-01-01"],
    [["November and December 2026"], "November and December 2026"],
    [["Dec 31, 2025 to Dec 31, 2026"], "Dec 31, 2025"],
  ])("%j: more than one month", (rows, says) => {
    const p = title(...rows);
    expect(p).toMatchObject({ refuse: "notOneMonth" });
    expect((p as { names: string[] }).names.join()).toContain(says);
  });
  it.each([
    ["Period ended 31 December 2026"],
    ["As at 31 December 2026"],
    ["31 December 2026"],
    ["Balance to|31/12/2026"],
  ])("%s: an end without a start", (...rows) =>
    expect(title(...rows)).toEqual({ month: DEC, signs: [rows.at(-1)!.replace("|", " ")] }),
  );
  it.each([
    ["Example Hotel", "Profit and Loss"],
    ["Printed 05/01/2027 10:21"],
    ["Report date|05/01/2027"],
    ["Hotel 2026 Ltd"],
    ["May Hotel"],
    ["05/01/2027"],
  ])("%s: nothing about the period", (...rows) =>
    expect(title(...rows)).toEqual({ month: null, signs: [] }),
  );
  it("two rows with a month each: the person chooses, and sees both", () => {
    const signs = ["November 2026", "December 2026"];
    expect(title(...signs)).toEqual({ month: null, signs });
  });
});
