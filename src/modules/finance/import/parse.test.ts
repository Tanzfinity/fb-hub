import { describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/spreadsheet-parse";
import { matchOf, type Match } from "./match";
import {
  ACCOUNTS_MAX_ROWS,
  parseAccounts,
  parseAmount,
  readAmounts,
  type ParsedAccounts,
} from "./parse";

const TODAY = "2026-12-26";
const DEC = "2026-12-01";
const NOV = "2026-11-01";
const read = (csv: string, month: string | null = null) =>
  parseAccounts(parseCsv(csv), { today: TODAY, month });
const ok = (csv: string, month: string | null = null): ParsedAccounts => {
  const r = read(csv, month);
  if ("problem" in r) throw new Error(`${r.problem} ${r.names?.join()}`);
  return r;
};
const none = () => null;
/** Nothing matched: what the page shows first. */
const sums = (p: ParsedAccounts, lineOf: (key: string) => Match | null = none) =>
  readAmounts(p, lineOf).months;
const names = (p: ParsedAccounts) => p.accounts.map((a) => a.name);

const PRINTED = `Example Hotel
Profit and Loss
,Nov 2026,Dec 2026,Total
Turnover,,,
Room sales,"10,000.00","12,000.50","22,000.50"
Refunds,(100.00),-50.50,-150.50
Total Turnover,"9,900.00","11,950.00","21,850.00"

Less Cost of Sales,,,
Food bought,2000,2100,4100
Total Cost of Sales,2000,2100,4100
Gross Profit,7900,9850,17750
Administrative Costs,,,
Wages,3000,3100,6100
Lift contract,0.50,0.50,1
Total Administrative Costs,3000.50,3100.50,6101
Net Profit,4899.50,6749.50,11649
`;

describe("parseAmount", () => {
  it.each([
    ["1,234.50", 123450],
    ["£1,234.5", 123450],
    ["(1,234.50)", -123450],
    ["-12", -1200],
    ["−12", -1200],
    ["12.00-", -1200],
    ["(£12.00)", -1200],
    ["£(12.00)", -1200],
    ["0.5", 50],
    [".5", 50],
    ["1.4210854715202004e-14", 0],
    ["100.00 CR", -10000],
    ["100.00 Dr", 10000],
    ["0", 0],
  ])("reads %s", (text, pence) => {
    expect(parseAmount(text)).toEqual({ ok: true, pence });
  });
  it.each(["", " ", "-", "–"])("nothing is not £0: %j", (text) => {
    expect(parseAmount(text)).toEqual({ ok: true, pence: null });
  });
  it.each(["12,50", "1.234,50", "n/a", "#REF!", "=SUM(A1:A3)", "12 apples", "9".repeat(20)])(
    "refuses %s",
    (text) => expect(parseAmount(text)).toEqual({ ok: false }),
  );
});

describe("an amount that could be another one", () => {
  it.each(["1.234", "1234.565", "-1.2340", "£1.000"])("%s has too many decimals", (text) =>
    expect(parseAmount(text)).toEqual({ ok: false, why: "decimals" }),
  );
  it("stops the file and is named", () => {
    expect(read("Account,Dec 2026\nSales,1.234\nRent,5\nLift,2.000\n")).toEqual({
      problem: "decimals",
      names: ["Sales", "Lift"],
    });
  });
  it("a thousand without quotes in a comma file is not one pound", () => {
    expect(read("Account,Dec 2026\nSales,1,234.50\nRent,200\nLift,3,000\n")).toEqual({
      problem: "splitAmounts",
      names: ["Sales", "Lift"],
    });
  });
});

describe("a year is never one month", () => {
  const BODY = "Sales,1200\nRent,-600\nNet profit,600\n";
  it.each([
    ["Account,YTD\n" + BODY, "onlyYearToDate"],
    ["Account,Year to date\n" + BODY, "onlyYearToDate"],
    ["January - December 2026\n,Total\n" + BODY, "notOneMonth"],
    ["Year to 31 December 2026\nAccount,Amount\n" + BODY, "notOneMonth"],
    ["Financial year 2025/26\nAccount,Amount\n" + BODY, "notOneMonth"],
    ["From:,01/01/2026\nTo:,31/12/2026\nAccount,Balance\n" + BODY, "notOneMonth"],
    ["For the year ended 31 December 2026\nAccount,Dec 2026\n" + BODY, "notOneMonth"],
    [
      "For the year ended 31 December 2026\nAccount,31 Dec 2026,31 Dec 2025\nSales,1200,1100\nNet profit,1200,1100\n",
      "notOneMonth",
    ],
    ["Account,Jan - Dec 2026\n" + BODY, "notOneMonth"],
    ["Account,Year ended 31 December 2026\n" + BODY, "notOneMonth"],
    ["Account,2026\n" + BODY, "notOneMonth"],
    ["For the year ended 31 December 2026\n" + BODY, "notOneMonth"],
    ["1 January 2026 to 31 December 2026\nN/C,Name,Debit,Credit\n4000,Sales,,5\n", "notOneMonth"],
  ])("%j", (csv, problem) => {
    for (const month of [DEC, null]) expect(read(csv, month)).toMatchObject({ problem });
  });
  it("names the period it read", () => {
    expect(read("Example Hotel\nJanuary - December 2026\n,Total\n" + BODY, DEC)).toEqual({
      problem: "notOneMonth",
      names: ["January - December 2026"],
    });
  });
  it("a title with another month than the chosen one is refused, with both", () => {
    expect(read("December 2026\nAccount,Amount\n" + BODY, NOV)).toEqual({
      problem: "titleMonth",
      names: [DEC, NOV],
    });
    expect(read("December 2026\nAccount,Nov 2026\n" + BODY)).toEqual({
      problem: "titleColumn",
      names: [DEC, NOV],
    });
  });
  it("a year-to-date column beside a month is left out by name", () => {
    const p = ok("Account,Dec 2026,Year to date\nSales,100,1200\nNet profit,100,1200\n");
    expect(p.months).toEqual([DEC]);
    expect(p.leftOutColumns).toEqual([{ name: "Year to date", why: "yearToDate" }]);
    expect(p.unproved).toBeNull();
    const q = ok("December 2026\nAccount,Total,YTD\nSales,100,1200\nNet profit,100,1200\n", DEC);
    expect(q.leftOutColumns).toEqual([{ name: "YTD", why: "yearToDate" }]);
    expect(sums(q)[0].total).toBe(10000);
  });
  it("the words above a column count too", () => {
    const p = ok(
      ",Month,Year to date\nAccount,Dec 2026,Dec 2026\nSales,100,1200\nNet profit,100,1200\n",
    );
    expect(sums(p)[0]).toMatchObject({ total: 10000, difference: 0 });
    expect(p.leftOutColumns).toEqual([{ name: "Dec 2026", why: "yearToDate" }]);
  });
  it.each([
    ["December 2026\nAccount,Amount\n", null],
    ["Month ended 31 December 2026\nAccount,Total\n", DEC],
    ["1 December to 31 December 2026\n,Total\n", DEC],
    ["Account,Dec 2026\n", null],
    ["Account,1 Dec 2026 - 31 Dec 2026\n", null],
    ["For the month ended 31 December 2026\nAccount,31 Dec 2026\n", null],
    ["Account,This month\n", DEC],
  ])("%j proves one month", (top, month) => {
    const p = ok(top + BODY, month);
    expect(p).toMatchObject({ months: [DEC], unproved: null });
  });
  it.each([
    ["Account,Period ended 31 December 2026\n", null, "end"],
    ["Account,31 Dec 2026\n", null, "end"],
    ["Period ended 31 December 2026\nAccount,Amount\n", DEC, "end"],
    ["Period ended 31 December 2026\nAccount,Dec 2026\n", null, "end"],
    ["As at 31 December 2026\nAccount,Total\n", null, "end"],
    ["Account,Amount\n", DEC, "notSaid"],
    ["Account,Total\n", DEC, "notSaid"],
  ])("%j does not, so the person has to say it", (top, month, unproved) => {
    expect(ok(top + BODY, month)).toMatchObject({ months: [DEC], unproved });
  });
  it("months side by side prove themselves, also under the title of a year", () => {
    const three = "Sales,1,2,3\nNet profit,1,2,3\n";
    for (const top of [
      "For the year ended 31 December 2026\nAccount,Oct 2026,Nov 2026,Dec 2026\n",
      "Account,31 Oct 2026,30 Nov 2026,31 Dec 2026\n",
    ])
      expect(ok(top + three)).toMatchObject({ unproved: null });
    // Quarter by quarter, or this year and last: each of them could be a longer period.
    expect(ok("Account,30 Jun 2026,30 Sep 2026,31 Dec 2026\n" + three).unproved).toBe("end");
  });
  it("a trial balance never says since when", () => {
    const p = ok("December 2026\nN/C,Name,Debit,Credit\n4000,Sales,,500\n7000,Rent,100,\n", DEC);
    expect(p.unproved).toBe("trialBalance");
  });
});

describe("a profit and loss by month", () => {
  const p = ok(PRINTED);
  it("counts the accounts and never a total", () => {
    expect(p.months).toEqual([NOV, DEC]);
    expect(names(p)).toEqual(["Room sales", "Refunds", "Food bought", "Wages", "Lift contract"]);
    expect(p.leftOut).toEqual([
      { name: "Total Turnover", why: "total" },
      { name: "Total Cost of Sales", why: "total" },
      { name: "Gross Profit", why: "result" },
      { name: "Total Administrative Costs", why: "total" },
      { name: "Net Profit", why: "result" },
    ]);
    expect(p.leftOutColumns).toEqual([{ name: "Total", why: "notMonth" }]);
  });
  it("agrees to the file's own total in each month, with costs printed as plain amounts", () => {
    expect(sums(p)).toEqual([
      { month: NOV, total: 489950, own: 489950, difference: 0 },
      { month: DEC, total: 674950, own: 674950, difference: 0 },
    ]);
    const r = readAmounts(p, none);
    expect(r.mode).toBe("printed");
    // A refund takes from sales; a cost takes from profit.
    expect(r.rows.map((x) => x.amounts[DEC])).toEqual([1200050, -5050, -210000, -310000, -50]);
    expect(r.rows.every((x) => !x.assumed)).toBe(true);
  });
  it("shows the difference when a row was changed", () => {
    const q = ok(PRINTED.replace('"12,000.50"', '"12,010.50"'));
    expect(sums(q)[1]).toEqual({ month: DEC, total: 675950, own: 674950, difference: 1000 });
  });
});

describe("other ways to print the same month", () => {
  it("costs with minus signs", () => {
    const p = ok("Account,Dec 2026\nSales,500\nRent,-200\nWages,(100)\nNet profit,200\n");
    expect(readAmounts(p, none).mode).toBe("signed");
    expect(sums(p)[0]).toMatchObject({ total: 20000, difference: 0 });
  });
  it("ledger style: sales negative, costs positive", () => {
    const p = ok("Account,Dec 2026\nSales,-500\nRent,200\nWages,100\nNet profit,-200\n");
    expect(readAmounts(p, none).mode).toBe("ledger");
    expect(sums(p)[0]).toMatchObject({ total: 20000, difference: 0 });
  });
  it("separate debit and credit columns", () => {
    const p = ok(
      "N/C,Name,Debit,Credit\n4000,Sales,,500\n7000,Wages,100,\n7100,Rent,200,20\nTotals,,300,520\n",
      DEC,
    );
    expect(p.accounts.map((a) => [a.code, a.name])).toEqual([
      ["4000", "Sales"],
      ["7000", "Wages"],
      ["7100", "Rent"],
    ]);
    expect(p.leftOut).toEqual([{ name: "Totals", why: "total" }]);
    expect(sums(p)[0]).toEqual({ month: DEC, total: 22000, own: 22000, difference: 0 });
  });
  it("a loss, printed as a plain amount under Net loss", () => {
    const p = ok("Account,Dec 2026\nIncome\nSales,100\nExpenses\nRent,300\nNet loss,200\n");
    expect(sums(p)[0]).toMatchObject({ total: -20000, own: -20000, difference: 0 });
  });
  it("one month that the file does not name: the person says which", () => {
    const csv = "Account,Amount\nSales,100\n";
    expect(read(csv)).toMatchObject({ problem: "noMonth" });
    expect(ok(csv, NOV).months).toEqual([NOV]);
  });
  it("only the month asked for", () => {
    expect(ok(PRINTED, DEC).months).toEqual([DEC]);
    expect(ok(PRINTED, DEC).leftOutColumns).toContainEqual({ name: "Nov 2026", why: "otherMonth" });
    expect(read(PRINTED, "2026-01-01")).toMatchObject({ problem: "monthNotInFile" });
  });
  it("a code inside the name, and names indented over two columns", () => {
    const p = ok(
      ",,Dec 2026\nIncome,,\n,4000 Room sales,10\n,4010 - Bar sales,5\nTotal for Income,,15\nNet income,,15\n",
    );
    expect(p.accounts.map((a) => [a.code, a.name])).toEqual([
      ["4000", "Room sales"],
      ["4010", "Bar sales"],
    ]);
    expect(sums(p)[0]).toMatchObject({ total: 1500, difference: 0 });
  });
});

describe("rows that look like totals", () => {
  it("a parent that equals the rows under it is left out when the file's total says so", () => {
    const p = ok(
      "Account,Dec 2026\nIncome\nSales,1000\nExpenses\nStaff,500\nWages,400\nPension,100\nRent,50\nNet profit,450\n",
    );
    expect(names(p)).toEqual(["Sales", "Wages", "Pension", "Rent"]);
    expect(p.leftOut).toContainEqual({ name: "Staff", why: "equalsRows" });
    expect(sums(p)[0]).toMatchObject({ total: 45000, difference: 0 });
  });
  it("without a total to agree with, it counts and is pointed out", () => {
    const p = ok("Account,Dec 2026\nExpenses\nStaff,500\nWages,400\nPension,100\n");
    expect(names(p)).toEqual(["Staff", "Wages", "Pension"]);
    expect(p.suspects).toEqual(["Staff"]);
    expect(sums(p)[0]).toMatchObject({ own: null, difference: null });
  });
  it("a lucky sum is not pointed out when the total agrees", () => {
    const p = ok(
      "Account,Dec 2026\nIncome\nSales,1000\nExpenses\nRent,500\nWages,400\nPension,100\nNet profit,0\n",
    );
    expect(names(p)).toHaveLength(4);
    expect(p.suspects).toEqual([]);
  });
  it("Loss on sale of equipment is an account", () => {
    const p = ok(
      "Account,Dec 2026\nLoss on sale of equipment,20\nProfit on ordinary activities,5\n",
    );
    expect(names(p)).toEqual(["Loss on sale of equipment"]);
  });
  it("amounts without a name are left out, and percentages", () => {
    const p = ok("Account,Dec 2026\nSales,100\n,100\nGross profit %,45.2%\nNet profit,100\n");
    expect(p.leftOut).toContainEqual({ name: "", why: "noName" });
    expect(p.leftOut).toContainEqual({ name: "Gross profit %", why: "result" });
    expect(sums(p)[0].difference).toBe(0);
  });
});

describe("a sign nobody can read from the file", () => {
  const p = ok("Account,Dec 2026\nSundry,100\n");
  it("counts as a cost until the account is matched to income", () => {
    expect(readAmounts(p, none).rows[0]).toMatchObject({
      assumed: true,
      amounts: { [DEC]: -10000 },
    });
    expect(sums(p)[0].total).toBe(-10000);
    expect(sums(p, () => matchOf("sales_other"))[0].total).toBe(10000);
  });
});

describe("what is not read", () => {
  it("later months, months without amounts, budgets", () => {
    const p = ok(
      "Account,Oct 2026,Nov 2026,Dec 2026,Jan 2027,Dec 2026 Budget\nSales,,0,100,5,90\nOld account,,0,,,\n",
    );
    expect(p.months).toEqual([DEC]);
    expect(p.leftOutColumns).toEqual([
      { name: "Oct 2026", why: "empty" },
      { name: "Nov 2026", why: "empty" },
      { name: "Jan 2027", why: "later" },
      { name: "Dec 2026 Budget", why: "notMonth" },
    ]);
    expect(p.leftOut).toEqual([{ name: "Old account", why: "noAmount" }]);
  });
  it.each([
    ["", "empty"],
    ["Account,Dec 2026\n", "noAccounts"],
    ["Account,Dec 2026\nTotal,5\n", "noAccounts"],
    ["Account,Jan,Feb\nSales,1,2\n", "monthsWithoutYear"],
    ["Account,Dec 2026,31/12/2026\nSales,1,2\n", "sameMonthTwice"],
    ["Account,Debit,Credit,Debit,Credit\nSales,1,2,3,4\n", "severalAmounts"],
    ["Name,Notes\nSales,good\n", "noAmounts"],
  ])("%j: %s", (csv, problem) => {
    expect(read(csv, csv.includes("Debit") ? DEC : null)).toMatchObject({ problem });
  });
  it("an amount that is not one stops the file and is named, never £0", () => {
    expect(read("Account,Dec 2026\nSales,abc\nRent,5\n")).toEqual({
      problem: "unreadableAmount",
      names: ["Sales"],
    });
  });
  it("text that starts like a formula is only text", () => {
    const p = ok('Account,Dec 2026\n"=HYPERLINK(""x"")",5\n');
    expect(names(p)).toEqual(['=HYPERLINK("x")']);
  });
  it(`more than ${ACCOUNTS_MAX_ROWS} rows`, () => {
    const rows = (n: number) => [
      ["Account", "Dec 2026"],
      ...Array.from({ length: n }, (_, i) => [`Account ${i}`, "1"]),
    ];
    expect(parseAccounts(rows(ACCOUNTS_MAX_ROWS), { today: TODAY, month: null })).toHaveProperty(
      "accounts",
    );
    expect(parseAccounts(rows(ACCOUNTS_MAX_ROWS + 1), { today: TODAY, month: null })).toMatchObject(
      {
        problem: "tooManyRows",
      },
    );
  });
});

describe("the name an account is remembered by", () => {
  it("does not depend on capitals or spaces; two sections with one name stay apart", () => {
    const one = ok("Account,Dec 2026\n Room  Sales ,5\n").accounts[0].key;
    expect(ok("Account,Dec 2026\nroom sales,5\n").accounts[0].key).toBe(one);
    const p = ok("Account,Dec 2026\nIncome\nOther,5\nExpenses\nOther,2\nNet profit,3\n");
    expect(new Set(p.accounts.map((a) => a.key)).size).toBe(2);
    expect(sums(p)[0].difference).toBe(0);
  });
  it("the same account twice is added up", () => {
    const p = ok("Account,Dec 2026\nIncome\nSales,5\nSales,2\nNet profit,7\n");
    expect(p.accounts).toHaveLength(1);
    expect(sums(p)[0]).toMatchObject({ total: 700, difference: 0 });
  });
});
