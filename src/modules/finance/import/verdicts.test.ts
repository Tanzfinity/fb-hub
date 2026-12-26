import { describe, expect, it } from "vitest";
import { isUnquoted } from "@/lib/spreadsheet-amounts";
import { parseCsv } from "@/lib/spreadsheet-parse";
import { parseAccounts, type AccountRow } from "./parse";

/**
 * Every title and heading that a review or an accounting package has shown us, with what the file must lead to:
 *  - `none`: nothing in the file speaks of a longer period. The person still has to say that it is one month;
 *  - `warn`: the same, with the words of the file above the tick;
 *  - anything else: refused, with that problem.
 * Add to this table; do not take out of it.
 */
const DEC = "2026-12-01";
const NOV = "2026-11-01";
const OCT = "2026-10-01";
const JAN = "2027-01-01";

const read = (csv: string, month: string | null) =>
  parseAccounts(parseCsv(csv), { today: "2027-02-10", month, unquoted: isUnquoted(csv) });
const ok = (csv: string, month: string | null = null) => {
  const p = read(csv, month);
  if ("problem" in p) throw new Error(p.problem);
  return p;
};

/** Rows for a table with this many columns of amounts. Sales fall and rent rises, so they do not look added up. */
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
  const got =
    "problem" in p ? p.problem : p.signs.length || p.addedUp || p.debitCredit ? "warn" : "none";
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
    ["Account,Full year\n", DEC, "notOneMonth"],
    ["Account,Budget YTD\n", DEC, "onlyYearToDate"],
    ["Account,Total\n", DEC, "onlyTotal"],
    ["Year to date\nAccount,Total\n", DEC, "onlyTotal"],
    // months joined in one title
    ["Nov/Dec 2026\nAccount,Amount\n", DEC, "notOneMonth"],
    ["Nov 2026 / Dec 2026\nAccount,Amount\n", DEC, "notOneMonth"],
    ["Oct Nov Dec 2026\nAccount,Amount\n", DEC, "notOneMonth"],
    ['"Oct, Nov & Dec 2026"\nAccount,Total\n', DEC, "notOneMonth"],
    ["Dec/Jan 2027\nAccount,Amount\n", null, "notOneMonth"],
    ["Nov/Dec 2026,Amount\n", DEC, "notOneMonth"],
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
    ["Month 9 December 2026\nAccount,Amount\n", NOV, "titleMonth"],
    ["Year 2026 Month December\nAccount,Amount\n", NOV, "titleMonth"],
    ["YTD December 2026\nAccount,Amount\n", NOV, "titleMonth"],
  ])("%j, chosen %s: %s", (...row) => check(row));
});

describe("a sign of a longer period: a warning", () => {
  it.each<Row>([
    // the top left cell of the table
    ["Profit and loss - year to date,Dec 2026\n", null, "warn", [DEC]],
    ["Year ended,Dec 2026\n", null, "warn", [DEC]],
    ["For the year ended 31 December 2026,Dec 2026\n", null, "warn", [DEC]],
    ["Cumulative,Oct 2026,Nov 2026,Dec 2026\n", null, "warn", [OCT, NOV, DEC]],
    ["YTD December 2026,Dec 2026\n", null, "warn", [DEC]],
    // what it is compared with, and when it was printed
    ["P&L vs budget year to date\nAccount,Dec 2026\n", null, "warn", [DEC]],
    ["December 2026 vs budget - YTD\nAccount,Amount\n", null, "warn", [DEC]],
    ["Actual v budget for the year to date\nAccount,Dec 2026\n", null, "warn", [DEC]],
    ["December 2026 against previous year to date\nAccount,Amount\n", null, "warn", [DEC]],
    ["Printed 05/01/2027 - Year to date\nAccount,Dec 2026\n", null, "warn", [DEC]],
    ["Printed: 05/01/2027 (year to date)\nAccount,Amount\n", DEC, "warn", [DEC]],
    // longer periods in words
    ...["Periods 1-12", "Month 1 to 12", "Last 12 months", "Full year", "52 weeks"].flatMap(
      (words): Row[] => [
        [`${words}\nAccount,Dec 2026\n`, null, "warn", [DEC]],
        [`${words}\nDecember 2026\nAccount,Amount\n`, null, "warn", [DEC]],
        [`${words}\nAccount,Amount\n`, DEC, "warn", [DEC]],
      ],
    ),
    ["P&L for the 11 months\nAccount,Dec 2026\n", null, "warn", [DEC]],
    ["Periods 1-12 December 2026\nAccount,Amount\n", null, "warn", [DEC]],
    ["Month 1 to 12 December 2026\nAccount,Amount\n", null, "warn", [DEC]],
    ["Year to date\nAccount,Amount\n", DEC, "warn", [DEC]],
    ["Year to date December 2026\nAccount,Amount\n", null, "warn", [DEC]],
    ["December 2026 YTD\nAccount,Total\n", DEC, "warn", [DEC]],
    ["Nov/Dec 2026\nAccount,Dec 2026\n", null, "warn", [DEC]],
    ["For the year ended 31 December 2026\nAccount,Oct 2026,Nov 2026,Dec 2026\n", null, "warn"],
    // the year and the month apart
    ["Year 2026 Month December\nAccount,Amount\n", null, "warn", [DEC]],
    ["Year,2026,Month,December\nAccount,Amount\n", null, "warn", [DEC]],
    ["Year: 2026\nMonth: December\nAccount,Total\n", null, "warn", [DEC]],
    ["Financial year 2026/27\nMonth: December\nAccount,Amount\n", DEC, "warn", [DEC]],
    // figures of the year so far under the names of months
    ["Year to date 2025/26\nAccount,Oct 2026,Nov 2026,Dec 2026\n", null, "warn", [OCT, NOV, DEC]],
    ["Cumulative profit and loss\nAccount,Nov 2026,Dec 2026\n", null, "warn", [NOV, DEC]],
    ["Cumulative figures 2026\nAccount,Nov 2026,Dec 2026\n", null, "warn"],
    ["Account,To 31 Oct 2026,To 30 Nov 2026\n", null, "warn", [OCT, NOV]],
    ["Account,Period ended 31 Oct 2026,Period ended 30 Nov 2026\n", null, "warn", [OCT, NOV]],
    ["Account,31 Oct 2026,30 Nov 2026,31 Dec 2026\n", null, "warn"],
    ["Account,30 Jun 2026,30 Sep 2026,31 Dec 2026\n", null, "warn"],
    [",Year to date\nAccount,Dec 2026\n", null, "warn", [DEC]],
    [",Year to date,\nAccount,Nov 2026,Dec 2026\n", null, "warn", [NOV, DEC]],
    [",Year to date,Year to date\nAccount,Nov 2026,Dec 2026\n", null, "warn", [NOV, DEC]],
    ["Year to date\nDecember 2026\nAccount,Amount\n", null, "warn", [DEC]],
    // a year or a longer period, and one month in it
    ["Financial year 2026/27\nDecember 2026\nAccount,Amount\n", null, "warn", [DEC]],
    ["Financial year 2026/27\nDecember 2026\nAccount,Amount\n", DEC, "warn", [DEC]],
    ["Financial year 2026/27\nAccount,Dec 2026\n", null, "warn", [DEC]],
    ["Financial year 2026/27\nAccount,31 Dec 2026\n", null, "warn", [DEC]],
    ["Financial year 2026/27 - December 2026\nAccount,Amount\n", null, "warn", [DEC]],
    ["FY27 December 2026\nAccount,Amount\n", null, "warn", [DEC]],
    [
      "Accounting year: 01/04/2026 - 31/03/2027\nPeriod: December 2026\nAccount,Amount\n",
      null,
      "warn",
      [DEC],
    ],
    ["December 2026\nYear end 31 March 2027\nAccount,Amount\n", null, "warn", [DEC]],
    ["Year end: 31 March 2027\nAccount,Dec 2026\n", null, "warn", [DEC]],
    ["Financial year 2026\nMonth: December 2026\nAccount,Amount\n", null, "warn", [DEC]],
    ["For the year ended 31 December 2026\nAccount,Dec 2026\n", null, "warn", [DEC]],
    ["January - December 2026\nAccount,Dec 2026\n", null, "warn", [DEC]],
    ["Year ended 31 December 2026\nAccount,Oct 2026,Dec 2026\n", null, "warn", [OCT, DEC]],
    ["Financial year 2026/27\nAccount,Dec 2026,Dec 2025\n", null, "warn"],
    ["December 2026 with year to date\nAccount,Dec 2026,Year to date\n", null, "warn", [DEC]],
    ["December 2026 with year to date\nAccount,Month,Year to date\n", null, "warn", [DEC]],
    ["Month and year to date December 2026\nAccount,Month,YTD\n", null, "warn", [DEC]],
    ["Financial year 2026/27\nPeriod 9\nAccount,Amount\n", DEC, "warn", [DEC]],
    ["Period 9 2026/27\nAccount,Amount\n", DEC, "warn", [DEC]],
    ["Financial year 2026/27 Period 9\nAccount,Amount\n", null, "noMonth"],
    [
      "Profit and loss for the period 1 April 2026 to 31 December 2026\nAccount,Dec 2026\n",
      null,
      "warn",
      [DEC],
    ],
    ["Financial year starts 1 April 2026\nDecember 2026\nAccount,Amount\n", null, "warn", [DEC]],
    ["Year end,31/03/2027\nPeriod end,31/12/2026\nAccount,Amount\n", null, "warn", [DEC]],
    ["Rolling 12 months\nAccount,Nov 2026,Dec 2026\n", null, "warn", [NOV, DEC]],
    ["Period to date December 2026\nAccount,Amount\n", null, "warn", [DEC]],
    ["Hotel report 05/01/2027 December 2026\nAccount,Amount\n", null, "warn", [DEC]],
    // four or five weeks: the month of most of its days, or the one that was chosen
    ["Period 12: 29 Nov 2026 to 26 Dec 2026\nAccount,Amount\n", null, "warn", [DEC]],
    ["Period 12: 29 Nov 2026 to 26 Dec 2026\nAccount,Amount\n", NOV, "warn", [NOV]],
    ["Period 9,29/11/2026,to,02/01/2027\nAccount,Amount\n", null, "warn", [DEC]],
    ["From:,29/11/2026\nTo:,26/12/2026\nAccount,Amount\n", null, "warn", [DEC]],
    ["26 December 2026 to 25 January 2027\nAccount,Amount\n", null, "warn", [JAN]],
    ["Account,29 Nov 2026 to 26 Dec 2026\n", null, "warn", [DEC]],
    ["Account,29 Nov 2026 to 26 Dec 2026\n", NOV, "warn", [NOV]],
    ["4 weeks ended 27 December 2026\nAccount,Amount\n", null, "warn", [DEC]],
    ["1 December 2026 to 24 December 2026\nAccount,Amount\n", null, "warn", [DEC]],
    // an end without a start, or nothing at all
    ["Account,Period ended 31 December 2026\n", null, "warn", [DEC]],
    ["Account,31 Dec 2026\n", null, "warn", [DEC]],
    ["Period ended 31 December 2026\nAccount,Amount\n", DEC, "warn"],
    ["Period ended 31 December 2026\nAccount,Dec 2026\n", null, "warn"],
    ["As at 31 December 2026\nAccount,Total\n", null, "warn"],
    ["31 December 2026\nAccount,Total\n", null, "warn", [DEC]],
    // a trial balance runs from the start of the year
    ["December 2026\nN/C,Name,Debit,Credit\n", DEC, "warn"],
    ["N/C,Name,Debit,Credit\n", DEC, "warn"],
    ["Financial year 2026/27\nDecember 2026\nN/C,Name,Debit,Credit\n", null, "warn", [DEC]],
  ])("%j, chosen %s", (...row) => check(row));
});

describe("nothing that speaks of a longer period", () => {
  it.each<Row>([
    ["Account,Dec 2026\n", null, "none", [DEC]],
    ["Month 9 December 2026\nAccount,Amount\n", null, "none", [DEC]],
    ["Month 12 December 2026\nAccount,Amount\n", null, "none", [DEC]],
    ["Month 09 Dec-26\nAccount,Amount\n", null, "none", [DEC]],
    ["Period 6 April 2026 to 5 May 2026\nAccount,Amount\n", null, "warn", ["2026-04-01"]],
    ["Period 9 December 2026\nAccount,Amount\n", null, "none", [DEC]],
    ["December 2026 vs prior year\nAccount,Amount\n", null, "none", [DEC]],
    ["Account,Amount\n", DEC, "none", [DEC]],
    ["31/01/2027\nAccount,Amount\n", DEC, "none", [DEC]],
    ["Prepared 31/01/2027\nAccount,Amount\n", DEC, "none", [DEC]],
    ["Account,Nov 2026,Dec 2026\n", null, "none", [NOV, DEC]],
    ["Account,Oct 2026,Dec 2026\n", null, "none", [OCT, DEC]],
    ["Account,Dec 2026,Year to date\n", null, "none", [DEC]],
    ["Account,Dec 2026,YTD December 2026\n", null, "none", [DEC]],
    ["Account,YTD December 2026,Dec 2026\n", null, "none", [DEC]],
    [",YTD December 2026,Dec 2026\nAccount,Amount,Amount\n", null, "none", [DEC]],
    [",Month,Year to date\nAccount,Dec 2026,Dec 2026\n", null, "none", [DEC]],
    [",,Year to date\nAccount,Dec 2026,Dec 2026\n", null, "none", [DEC]],
    ["Account,1 Dec 2026 - 31 Dec 2026\n", null, "none", [DEC]],
    ["Account,Month ended 31 December 2026\n", null, "none", [DEC]],
    ["Account,This month\n", DEC, "none", [DEC]],
    ["Account,Period,Year to date\n", DEC, "none", [DEC]],
    ["December 2026\nAccount,Amount\n", null, "none", [DEC]],
    ["Start date,01/12/2026\nEnd date,31/12/2026\nAccount,Amount\n", null, "none", [DEC]],
    ["Month to date December 2026\nAccount,Amount\n", null, "none", [DEC]],
    ["P&L December 2026 v December 2025\nAccount,Amount\n", null, "none", [DEC]],
    ["December 2026\nPrior year December 2025\nAccount,Amount\n", null, "none", [DEC]],
    ["Account,Year to 31 Dec 2026,Month of Dec 2026\n", null, "none", [DEC]],
    ["December 2026\nAccount,Total,YTD\n", DEC, "none", [DEC]],
    ["Month ended 31 December 2026\nAccount,Total\n", DEC, "none", [DEC]],
    ["1 December to 31 December 2026\n,Total\n", DEC, "none", [DEC]],
    ["From:,01/12/2026\nTo:,31/12/2026\nAccount,Amount\n", null, "none", [DEC]],
    ["For the month ended 31 December 2026\nAccount,31 Dec 2026\n", null, "none", [DEC]],
    ["Prepared 31/01/2027\nDecember 2026\nAccount,Amount\n", null, "none", [DEC]],
    ["Printed 31/01/2027\nAccount,Dec 2026\n", null, "none", [DEC]],
    ["31/01/2027\nDecember 2026\nAccount,Amount\n", null, "none", [DEC]],
    ["31/01/2027\nAccount,Dec 2026\n", null, "none", [DEC]],
  ])("%j, chosen %s", (...row) => check(row));
});

it("the warning quotes the file, each cell once", () => {
  const top = "Example Hotel\nYear to date\nProfit and loss - year to date,To 31 Dec 2026\n";
  expect(ok(top + body(top)).signs).toEqual([
    "Year to date",
    "Profit and loss - year to date",
    "To 31 Dec 2026",
  ]);
  expect(ok(",Year to date\nAccount,Dec 2026\nSales,5\n").signs).toEqual(["Year to date"]);
});

describe("figures that look added up", () => {
  const top = "Account,Oct 2026,Nov 2026,Dec 2026\n";
  it.each([
    ["Sales,100,210,330\nRent,50,100,150\n", true],
    // one of them stands still
    ["Sales,100,210,330\nLicence,50,50,50\n", true],
    // costs with minus signs, and an account that starts later
    ["Sales,100,210,330\nRent,-50,-100,-150\nLift,,,20\n", true],
    // the year starts again: every account drops at once
    ["Sales,900,100,210\nRent,600,50,100\n", true],
    ["Sales,900,1000,90\nRent,600,650,50\n", true],
    ["Sales,100,210,200\nRent,50,100,150\n", false],
    ["Rent,50,50,50\nLift,20,20,20\n", false],
    ["Sales,100,210,330\n", false],
    ["Sales,330,210,100\n", false],
  ])("%j: %s", (rows, addedUp) => expect(ok(top + rows).addedUp).toBe(addedUp));
  it("looks at every month in the file, not only the chosen one", () => {
    const rows = "Sales,100,200,300\nWages,40,80,120\n";
    expect(ok(top + rows, DEC)).toMatchObject({ months: [DEC], addedUp: true });
  });
  it("a month without amounts is no drop", () => {
    expect(ok(top + "Sales,210,200,\nRent,50,60,\n").addedUp).toBe(false);
  });
  it("two months: only a drop of every account says something", () => {
    const two = "Account,Mar 2026,Apr 2026\n";
    expect(ok(two + "Sales,100,210\nRent,50,100\n").addedUp).toBe(false);
    expect(ok(two + "Sales,1200,100\nRent,600,50\n").addedUp).toBe(true);
    const years = "Account,Dec 2025,Dec 2026\n";
    expect(ok(years + "Sales,1200,1100\nRent,600,550\n").addedUp).toBe(false);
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
    const p = ok(`Account,Dec 2026\n${rows}`);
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
    const p = ok(csv);
    expect(p.accounts.map((a) => [a.code, a.name, a.amounts[DEC]])).toEqual([
      ["", "Wages", 30000],
      ["", "Rent", 20000],
    ]);
    expect(p.leftOutColumns).toHaveLength(1);
  });
});
