import { describe, expect, it } from "vitest";
import { isUnquoted } from "@/lib/spreadsheet-amounts";
import { parseCsv } from "@/lib/spreadsheet-parse";
import { parseAccounts, type AccountRow } from "./parse";

/**
 * Every title and heading that a review or an accounting package has shown us, with what the file must lead to:
 *  - `proved`: each column that is read is clearly one month;
 *  - `ask`: the person has to say that it is, and the server insists;
 *  - anything else: refused, with that problem.
 * Add to this table; do not take out of it. A year that is saved as a month still "agrees".
 */
const DEC = "2026-12-01";
const NOV = "2026-11-01";
const OCT = "2026-10-01";
const JAN = "2027-01-01";

const read = (csv: string, month: string | null) =>
  parseAccounts(parseCsv(csv), { today: "2027-02-10", month, unquoted: isUnquoted(csv) });

/** Rows that agree, for a table with this many columns of amounts. They fall, so they do not look added up. */
function body(top: string) {
  const heads = top.trimEnd().split("\n").at(-1)!;
  if (/debit/i.test(heads)) return "4000,Sales,,500\n7000,Rent,100,\n";
  const n = Math.max(1, heads.split(",").length - 1);
  const row = (name: string, first: number) =>
    [name, ...Array.from({ length: n }, (_, i) => first - i)].join(",");
  return [row("Sales", 1200), row("Rent", -600), ""].join("\n");
}

type Row = [top: string, chosen: string | null, verdict: string, months?: string[]];
const check = ([top, chosen, verdict, months]: Row) => {
  const p = read(top + body(top), chosen);
  const got = "problem" in p ? p.problem : p.unproved ? "ask" : "proved";
  expect(got).toBe(verdict);
  if (months && !("problem" in p)) expect(p.months).toEqual(months);
};

describe("no month in the file: refused", () => {
  it.each<Row>([
    ["Account,YTD\n", DEC, "onlyYearToDate"],
    ["Account,Year to date\n", null, "onlyYearToDate"],
    ["Account,YTD December 2026\n", DEC, "onlyYearToDate"],
    ["January - December 2026\n,Total\n", DEC, "notOneMonth"],
    ["Example Hotel\nJanuary to December 2026\nAccount,Amount\n", null, "notOneMonth"],
    ["For the year ended 31 December 2026\nAccount,31 Dec 2026,31 Dec 2025\n", null, "notOneMonth"],
    ["For the year ended 31 December 2026\nAccount,31 Dec 2026\n", DEC, "notOneMonth"],
    ["1 January 2026 to 31 December 2026\nAccount,31 Dec 2026\n", DEC, "notOneMonth"],
    ["For the year ended 31 December 2026\nAccount,Amount\n", DEC, "notOneMonth"],
    ["Year to 31 December 2026\nAccount,Amount\n", DEC, "notOneMonth"],
    ["Y/E 31.12.2026\nAccount,Amount\n", DEC, "notOneMonth"],
    ["Financial year 2025/26\nAccount,Amount\n", DEC, "notOneMonth"],
    ["Year to date\nAccount,Amount\n", DEC, "notOneMonth"],
    ["Year to date December 2026\nAccount,Amount\n", DEC, "notOneMonth"],
    ["December 2026 YTD\nAccount,Total\n", DEC, "notOneMonth"],
    [",Year to date\nAccount,Amount\n", DEC, "onlyYearToDate"],
    ["From:,01/01/2026\nTo:,31/12/2026\nAccount,Balance\n", DEC, "notOneMonth"],
    [
      '"From: Month 1, April 2026"\n"To: Month 9, December 2026"\nAccount,Amount\n',
      DEC,
      "notOneMonth",
    ],
    ["Periods 1 to 9 2026/27\nAccount,Amount\n", DEC, "notOneMonth"],
    ["Start date,01/04/2026\nEnd date,31/12/2026\nAccount,Amount\n", DEC, "notOneMonth"],
    ["Rolling 12 months to December 2026\nAccount,Amount\n", DEC, "notOneMonth"],
    ["Quarter ended 31 December 2026\nAccount,Amount\n", DEC, "notOneMonth"],
    ["Six months to 31 December 2026\nAccount,Amount\n", DEC, "notOneMonth"],
    ["12 months ended 31 December 2026\nAccount,Amount\n", DEC, "notOneMonth"],
    ["November and December 2026\nAccount,Amount\n", DEC, "notOneMonth"],
    ["1 November 2026 to 31 December 2026\nAccount,Amount\n", DEC, "notOneMonth"],
    ["Account,Jan - Dec 2026\n", DEC, "notOneMonth"],
    ["Account,Year ended 31 December 2026\n", DEC, "notOneMonth"],
    ["Account,2026\n", DEC, "notOneMonth"],
    ["1 January 2026 to 31 December 2026\nN/C,Name,Debit,Credit\n", DEC, "notOneMonth"],
  ])("%j, chosen %s: %s", (...row) => check(row));
});

describe("another month than the chosen one: refused", () => {
  it.each<Row>([
    ["December 2026\nAccount,Amount\n", NOV, "titleMonth"],
    ["Month ended 31 December 2026\nAccount,Total\n", NOV, "titleMonth"],
    ["Period ended 31 December 2026\nAccount,Amount\n", NOV, "titleMonth"],
    ["Financial year 2026/27\nDecember 2026\nAccount,Amount\n", NOV, "titleMonth"],
    ["Period 12: 29 Nov 2026 to 26 Dec 2026\nAccount,Amount\n", OCT, "titleMonth"],
    ["December 2026\nN/C,Name,Debit,Credit\n", NOV, "titleMonth"],
    ["December 2026\nAccount,Nov 2026\n", null, "titleColumn"],
    ["Account,Dec 2026\n", NOV, "monthNotInFile"],
  ])("%j, chosen %s: %s", (...row) => check(row));
});

describe("the person has to say that it is one month", () => {
  it.each<Row>([
    // figures of the year so far under the names of months
    ["Year to date 2025/26\nAccount,Oct 2026,Nov 2026,Dec 2026\n", null, "ask", [OCT, NOV, DEC]],
    ["Cumulative profit and loss\nAccount,Nov 2026,Dec 2026\n", null, "ask", [NOV, DEC]],
    ["Cumulative figures 2026\nAccount,Nov 2026,Dec 2026\n", null, "ask"],
    ["Account,To 31 Oct 2026,To 30 Nov 2026\n", null, "ask", [OCT, NOV]],
    ["Account,Period ended 31 Oct 2026,Period ended 30 Nov 2026\n", null, "ask", [OCT, NOV]],
    ["Account,31 Oct 2026,30 Nov 2026,31 Dec 2026\n", null, "ask"],
    ["Account,30 Jun 2026,30 Sep 2026,31 Dec 2026\n", null, "ask"],
    [",Year to date\nAccount,Dec 2026\n", null, "ask", [DEC]],
    [",Year to date,\nAccount,Nov 2026,Dec 2026\n", null, "ask", [NOV, DEC]],
    [",Year to date,Year to date\nAccount,Nov 2026,Dec 2026\n", null, "ask", [NOV, DEC]],
    ["Year to date\nDecember 2026\nAccount,Amount\n", null, "ask", [DEC]],
    // a year or a longer period, and one month in it
    ["Financial year 2026/27\nDecember 2026\nAccount,Amount\n", null, "ask", [DEC]],
    ["Financial year 2026/27\nDecember 2026\nAccount,Amount\n", DEC, "ask", [DEC]],
    ["Financial year 2026/27\nAccount,Dec 2026\n", null, "ask", [DEC]],
    ["Financial year 2026/27\nAccount,31 Dec 2026\n", null, "ask", [DEC]],
    ["Financial year 2026/27 - December 2026\nAccount,Amount\n", null, "ask", [DEC]],
    ["FY27 December 2026\nAccount,Amount\n", null, "ask", [DEC]],
    [
      "Accounting year: 01/04/2026 - 31/03/2027\nPeriod: December 2026\nAccount,Amount\n",
      null,
      "ask",
      [DEC],
    ],
    ["December 2026\nYear end 31 March 2027\nAccount,Amount\n", null, "ask", [DEC]],
    ["Year end: 31 March 2027\nAccount,Dec 2026\n", null, "ask", [DEC]],
    ["Financial year 2026\nMonth: December 2026\nAccount,Amount\n", null, "ask", [DEC]],
    ["For the year ended 31 December 2026\nAccount,Dec 2026\n", null, "ask", [DEC]],
    ["January - December 2026\nAccount,Dec 2026\n", null, "ask", [DEC]],
    ["Year ended 31 December 2026\nAccount,Oct 2026,Dec 2026\n", null, "ask", [OCT, DEC]],
    ["Financial year 2026/27\nAccount,Dec 2026,Dec 2025\n", null, "ask"],
    ["December 2026 with year to date\nAccount,Dec 2026,Year to date\n", null, "ask", [DEC]],
    ["December 2026 with year to date\nAccount,Month,Year to date\n", null, "ask", [DEC]],
    ["Month and year to date December 2026\nAccount,Month,YTD\n", null, "ask", [DEC]],
    ["Financial year 2026/27\nPeriod 9\nAccount,Amount\n", DEC, "ask", [DEC]],
    ["Period 9 2026/27\nAccount,Amount\n", DEC, "ask", [DEC]],
    ["Financial year 2026/27 Period 9\nAccount,Amount\n", null, "noMonth"],
    [
      "Profit and loss for the period 1 April 2026 to 31 December 2026\nAccount,Dec 2026\n",
      null,
      "ask",
      [DEC],
    ],
    ["Financial year starts 1 April 2026\nDecember 2026\nAccount,Amount\n", null, "ask", [DEC]],
    ["Year end,31/03/2027\nPeriod end,31/12/2026\nAccount,Amount\n", null, "ask", [DEC]],
    ["Rolling 12 months\nAccount,Nov 2026,Dec 2026\n", null, "ask", [NOV, DEC]],
    ["Period to date December 2026\nAccount,Amount\n", null, "ask", [DEC]],
    ["Hotel report 05/01/2027 December 2026\nAccount,Amount\n", null, "ask", [DEC]],
    ["Account,Period,Year to date\n", DEC, "ask", [DEC]],
    // four or five weeks: the month of most of its days, or the one that was chosen
    ["Period 12: 29 Nov 2026 to 26 Dec 2026\nAccount,Amount\n", null, "ask", [DEC]],
    ["Period 12: 29 Nov 2026 to 26 Dec 2026\nAccount,Amount\n", NOV, "ask", [NOV]],
    ["Period 9,29/11/2026,to,02/01/2027\nAccount,Amount\n", null, "ask", [DEC]],
    ["From:,29/11/2026\nTo:,26/12/2026\nAccount,Amount\n", null, "ask", [DEC]],
    ["26 December 2026 to 25 January 2027\nAccount,Amount\n", null, "ask", [JAN]],
    ["Account,29 Nov 2026 to 26 Dec 2026\n", null, "ask", [DEC]],
    ["Account,29 Nov 2026 to 26 Dec 2026\n", NOV, "ask", [NOV]],
    ["4 weeks ended 27 December 2026\nAccount,Amount\n", null, "ask", [DEC]],
    ["1 December 2026 to 24 December 2026\nAccount,Amount\n", null, "ask", [DEC]],
    // an end without a start, or nothing at all
    ["Account,Period ended 31 December 2026\n", null, "ask", [DEC]],
    ["Account,31 Dec 2026\n", null, "ask", [DEC]],
    ["Period ended 31 December 2026\nAccount,Amount\n", DEC, "ask"],
    ["Period ended 31 December 2026\nAccount,Dec 2026\n", null, "ask"],
    ["As at 31 December 2026\nAccount,Total\n", null, "ask"],
    ["31 December 2026\nAccount,Total\n", null, "ask", [DEC]],
    ["31/01/2027\nAccount,Amount\n", DEC, "ask", [DEC]],
    ["Account,Amount\n", DEC, "ask"],
    ["Account,Total\n", DEC, "ask"],
    ["Prepared 31/01/2027\nAccount,Amount\n", DEC, "ask", [DEC]],
    // a trial balance runs from the start of the year
    ["December 2026\nN/C,Name,Debit,Credit\n", DEC, "ask"],
    ["N/C,Name,Debit,Credit\n", DEC, "ask"],
    ["Financial year 2026/27\nDecember 2026\nN/C,Name,Debit,Credit\n", null, "ask", [DEC]],
  ])("%j, chosen %s", (...row) => check(row));
});

describe("clearly one month in each column", () => {
  it.each<Row>([
    ["Account,Dec 2026\n", null, "proved", [DEC]],
    ["Account,Nov 2026,Dec 2026\n", null, "proved", [NOV, DEC]],
    ["Account,Oct 2026,Dec 2026\n", null, "proved", [OCT, DEC]],
    ["Account,Dec 2026,Year to date\n", null, "proved", [DEC]],
    ["Account,Dec 2026,YTD December 2026\n", null, "proved", [DEC]],
    ["Account,YTD December 2026,Dec 2026\n", null, "proved", [DEC]],
    [",YTD December 2026,Dec 2026\nAccount,Amount,Amount\n", null, "proved", [DEC]],
    [",Month,Year to date\nAccount,Dec 2026,Dec 2026\n", null, "proved", [DEC]],
    [",,Year to date\nAccount,Dec 2026,Dec 2026\n", null, "proved", [DEC]],
    ["Account,1 Dec 2026 - 31 Dec 2026\n", null, "proved", [DEC]],
    ["Account,Month ended 31 December 2026\n", null, "proved", [DEC]],
    ["Account,This month\n", DEC, "proved", [DEC]],
    ["December 2026\nAccount,Amount\n", null, "proved", [DEC]],
    ["Start date,01/12/2026\nEnd date,31/12/2026\nAccount,Amount\n", null, "proved", [DEC]],
    ["Month to date December 2026\nAccount,Amount\n", null, "proved", [DEC]],
    ["P&L December 2026 v December 2025\nAccount,Amount\n", null, "proved", [DEC]],
    ["December 2026\nPrior year December 2025\nAccount,Amount\n", null, "proved", [DEC]],
    ["Account,Year to 31 Dec 2026,Month of Dec 2026\n", null, "proved", [DEC]],
    ["December 2026\nAccount,Total,YTD\n", DEC, "proved", [DEC]],
    ["Month ended 31 December 2026\nAccount,Total\n", DEC, "proved", [DEC]],
    ["1 December to 31 December 2026\n,Total\n", DEC, "proved", [DEC]],
    ["From:,01/12/2026\nTo:,31/12/2026\nAccount,Amount\n", null, "proved", [DEC]],
    ["For the month ended 31 December 2026\nAccount,31 Dec 2026\n", null, "proved", [DEC]],
    ["For the year ended 31 December 2026\nAccount,Oct 2026,Nov 2026,Dec 2026\n", null, "proved"],
    ["Prepared 31/01/2027\nDecember 2026\nAccount,Amount\n", null, "proved", [DEC]],
    ["Printed 31/01/2027\nAccount,Dec 2026\n", null, "proved", [DEC]],
    ["31/01/2027\nDecember 2026\nAccount,Amount\n", null, "proved", [DEC]],
    ["31/01/2027\nAccount,Dec 2026\n", null, "proved", [DEC]],
  ])("%j, chosen %s", (...row) => check(row));
});

describe("figures that look added up", () => {
  const top = "Account,Oct 2026,Nov 2026,Dec 2026\n";
  it.each([
    ["Sales,100,210,330\nRent,50,100,150\n", "addedUp"],
    // one of them stands still
    ["Sales,100,210,330\nLicence,50,50,50\n", "addedUp"],
    // costs with minus signs, and an account that starts later
    ["Sales,100,210,330\nRent,-50,-100,-150\nLift,,,20\n", "addedUp"],
    ["Sales,100,210,200\nRent,50,100,150\n", null],
    ["Rent,50,50,50\nLift,20,20,20\n", null],
    ["Sales,100,210,330\n", null],
  ])("%j: %s", (rows, unproved) => {
    const p = read(top + rows, null);
    if ("problem" in p) throw new Error(p.problem);
    expect(p.unproved).toBe(unproved);
  });
  it("two months say nothing about it", () => {
    const p = read("Account,Nov 2026,Dec 2026\nSales,100,210\nRent,50,100\n", null);
    expect(p).toMatchObject({ unproved: null });
  });
});

describe("the year-to-date column is named among what is left out", () => {
  it.each(["Account,YTD December 2026,Dec 2026\n", "Account,Dec 2026,YTD December 2026\n"])(
    "%j",
    (top) =>
      expect(read(top + body(top), null)).toMatchObject({
        leftOutColumns: [{ name: "YTD December 2026", why: "yearToDate" }],
      }),
  );
});

describe("amounts cut at their comma, in a file without quotes", () => {
  it.each([
    ["Account,Nov 2026,Dec 2026\nRooms sales,1,200,1,300\nRent,5,6\n", ["Rooms sales"]],
    ["Account,Dec 2026\nSales,1,234.50\nRent,200\nLift,3,000\n", ["Sales", "Lift"]],
    ["Account,Nov 2026,,Dec 2026\nSales,1,200,300\n", ["Sales"]],
    ["Account,Nov 2026,Dec 2026\nSales,1,200,-\n", ["Sales"]],
  ])("%j", (csv, names) => expect(read(csv, null)).toEqual({ problem: "splitAmounts", names }));
  it("empty cells at the end, and quoted amounts, are fine", () => {
    for (const csv of ["Account,Dec 2026\nSales,1200,,\n", 'Account,Dec 2026\nSales,"1,200",300\n'])
      expect(read(csv, null)).toMatchObject({ months: [DEC] });
  });
});

describe("a row that may be a total of the one row above it", () => {
  const of = (rows: string) => {
    const p = read(`Account,Dec 2026\n${rows}`, null);
    if ("problem" in p) throw new Error(p.problem);
    return { questions: p.questions, names: p.accounts.map((a: AccountRow) => a.name) };
  };
  it.each([
    ["Wages,300\nTotal Gas & Power,300\n", ["total gas & power"]],
    ["Expenses\nWages,300\nTotal Gas & Power,300\n", ["total gas & power"]],
    ["Wages,300\nTotal energy costs,300\n", ["total energy costs"]],
    ["Establishment costs\nRent,300\nTotal Establishment costs,300\n", []],
    ["Less Cost of Sales\nFood bought,300\nTotal Cost of Sales,300\n", []],
    ["Income\nSales,300\nTotal income,300\n", []],
    ["Wages,300\nTotal,300\n", []],
  ])("%j", (rows, questions) => {
    const got = of(rows);
    expect(got.questions).toEqual(questions);
    // What is asked about still counts, so nothing goes silently.
    expect(got.names).toHaveLength(1 + questions.length);
  });
});

describe("percentages are not money", () => {
  it.each([
    ["Account,Wages %,Dec 2026\nWages,1%,300\nRent,2%,200\n"],
    ["Account,Dec 2026,Wages %\nWages,300,1%\nRent,200,2%\n"],
    ["December 2026\nAccount,Amount,Wages %\nWages,300,1\nRent,200,2\n"],
    ["December 2026\nAccount,Total,% of sales\nWages,300,1\nRent,200,2\n"],
  ])("%j", (csv) => {
    const p = read(csv, null);
    if ("problem" in p) throw new Error(p.problem);
    expect(p.accounts.map((a) => [a.code, a.name, a.amounts[DEC]])).toEqual([
      ["", "Wages", 30000],
      ["", "Rent", 20000],
    ]);
    expect(p.leftOutColumns).toHaveLength(1);
  });
});
