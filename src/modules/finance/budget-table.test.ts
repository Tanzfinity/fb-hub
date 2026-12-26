import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import type { ReportFile } from "@/lib/report-file/model";
import { toCsvText } from "@/lib/report-file/csv";
import { toXlsxBuffer } from "@/lib/report-file/xlsx";
import { readAmountSheet } from "@/lib/spreadsheet";
import messages from "@/messages/en-GB.json";
import { yearMonths, type Budget, type BudgetLine } from "./budget";
import { changedLines, linesSection, readBudgetSheet, summarySection } from "./budget-file";
import {
  changeOf,
  inThousands,
  roomFigures,
  tableOf,
  thousands,
  wholePounds,
} from "./budget-table";
import type { Say } from "./pl-words";

vi.mock("server-only", () => ({}));
const t = createTranslator({ locale: "en-GB", messages, namespace: "finance" }) as unknown as Say;
const months = yearMonths("2027-04-01");
const year = (over: Partial<BudgetLine>, at: (i: number) => Partial<BudgetLine> = () => ({})) =>
  months.map<BudgetLine>((month, i) => ({
    area: "shared",
    line: "rent",
    month,
    amount_pence: 100_001,
    base_pence: 100_001,
    status: "ok",
    source: "budget",
    how: "typed",
    share_bp: null,
    revision: 2,
    mine: false,
    ...over,
    ...at(i),
  }));
const budget = (lines: BudgetLine[], over: Partial<Budget> = {}) =>
  ({
    id: "b",
    location_id: "a",
    year_start: months[0],
    sees_pay: false,
    lines,
    drivers: [],
    ...over,
  }) as Budget;
const hidden = {
  amount_pence: null,
  base_pence: null,
  status: "hidden",
  source: "no_wage_totals",
} as const;
const sales = year({ area: "rooms", line: "sales_rooms" }, (i) => ({
  amount_pence: 1_000_000 + i,
  base_pence: 1_000_000 + i,
}));

describe("the budget by month", () => {
  it("adds twelve months up to the year exactly, for every row", () => {
    const rows = tableOf(budget([...sales, ...year({})]), months);
    expect(rows.map((r) => r.key)).toEqual(["sales_rooms", "sales", "property", "ebitda"]);
    for (const r of rows) expect(r.months.reduce((n, c) => n + c.pence!, 0)).toBe(r.year.pence);
    expect(rows.at(-1)!.year.pence).toBe(12_000_066 - 1_200_012);
  });
  it("hides wages and EBITDA in every month and the year, and says nothing in numbers", () => {
    const rows = tableOf(budget([...sales, ...year({ line: "wages", ...hidden })]), months);
    for (const key of ["wages", "ebitda"]) {
      const r = rows.find((x) => x.key === key)!;
      for (const c of [r.year, ...r.months])
        expect(c).toMatchObject({ pence: null, marginBp: null, word: "hidden" });
    }
  });
  it("one month hidden hides the year, not the other months", () => {
    const rows = tableOf(
      budget([...sales, ...year({ line: "wages", mine: true }, (i) => (i === 3 ? hidden : {}))]),
      months,
    );
    const wages = rows.find((r) => r.key === "wages")!;
    expect(wages.year.word).toBe("hidden");
    expect(wages.months.map((c) => c.pence === null).filter(Boolean)).toHaveLength(1);
  });
  it("compares with a year before only when both are known", () => {
    expect([
      changeOf(106_300, 100_000),
      changeOf(95, 100),
      changeOf(1, null),
      changeOf(1, 0),
    ]).toEqual([6.3, -5, null, null]);
  });
  it("never shows something small as 0", () => {
    expect(
      [0, 4_999, 5_000, 40_000, 99_949, 99_950, 114_000_000, -260_000].map((p) =>
        thousands(p, "<0.1"),
      ),
    ).toEqual(["0", "<0.1", "0.1", "0.4", "1.0", "1", "1,140", "\u22123"]);
    expect([0, 49, 50, -49, 1_234_567].map((p) => wholePounds(p, "<1"))).toEqual([
      "0",
      "<1",
      "1",
      "\u2212<1",
      "12,346",
    ]);
    expect([null, 99_999_999, 100_000_000].map(inThousands)).toEqual([false, false, true]);
  });
  it("works out rooms sold and the average rate over the year, by nights", () => {
    const drivers = months.flatMap((month) => [
      { driver: "rooms_available" as const, month, value: 10 },
      { driver: "rooms_sold_bp" as const, month, value: month === "2027-04-01" ? 10_000 : 5_000 },
      { driver: "room_rate" as const, month, value: 10_000 },
    ]);
    const lines = sales.map((l) => ({
      ...l,
      how: "drivers" as const,
      amount_pence:
        l.month === "2027-04-01"
          ? 3_000_000
          : new Date(Date.UTC(+l.month.slice(0, 4), +l.month.slice(5, 7), 0)).getUTCDate() * 50_000,
    }));
    // 366 nights to March 2028: 30 full and 336 half = 198 of 366
    expect(roomFigures({ drivers, lines })).toEqual({ soldTenths: 54.1, ratePence: 10_000 });
    expect(roomFigures({ drivers, lines: sales })).toBeNull();
  });
});

describe("the spreadsheet of a budget", () => {
  const b = budget([
    ...sales,
    ...year({}, (i) =>
      i === 1 ? { amount_pence: null, base_pence: null, status: "missing" as const } : {},
    ),
    ...year({ line: "energy", amount_pence: 105, base_pence: 100 }),
    ...year({ line: "wages", ...hidden }),
  ]);
  const cells = (row: unknown[]) =>
    row.map((c) => (typeof c === "number" ? (c / 100).toFixed(2) : c === null ? "" : String(c)));
  const section = linesSection(t, b, months);
  const sheet = [
    ["Budget 2027/28"],
    [],
    section.columns.map((c) => c.label),
    ...section.rows.map(cells),
    [],
  ];

  it("has what was typed before a rise, a word for hidden pay, and nothing for a gap", () => {
    const text = JSON.stringify(section.rows);
    expect(text).toContain("Hidden");
    expect(section.rows[1][3]).toBeNull();
    expect(section.rows[2].slice(2)).toEqual(Array(12).fill(100));
  });
  it("comes back without a change", () => {
    const read = readBudgetSheet(t, sheet, months);
    if ("problem" in read) throw new Error(JSON.stringify(read));
    expect(read.lines).toHaveLength(3);
    expect(changedLines(b, read.lines)).toEqual([]);
  });
  it("gives the lines that changed, whole, with the revision that was read", () => {
    const next = sheet.map((r) => [...r]);
    next[4][3] = "£1,234.50";
    const read = readBudgetSheet(t, next, months);
    if ("problem" in read) throw new Error("refused");
    expect(changedLines(b, read.lines)).toEqual([
      {
        area: "shared",
        line: "rent",
        seen: 2,
        months: [100_001, 123_450, ...Array(10).fill(100_001)],
      },
    ]);
  });
  it("is refused with names instead of leaving something out", () => {
    const [title, gap, header, first, ...rest] = sheet;
    const at = (rows: string[][]) => readBudgetSheet(t, rows, months);
    expect(at([title])).toEqual({ problem: "noTable" });
    expect(at([header])).toEqual({ problem: "empty" });
    expect(at([header.filter((c) => c !== "May 2027"), first])).toEqual({
      problem: "months",
      names: ["May 2027"],
    });
    expect(at([title, gap, header, ["Rooms", "Flowers"]])).toEqual({
      problem: "unknown",
      names: ["Rooms, Flowers"],
    });
    expect(at([header, first, first])).toMatchObject({ problem: "twice" });
    expect(at([header, ["Shared", "Rent", "about 5"], ...rest])).toMatchObject({
      problem: expect.stringMatching(/amount|twice/),
    });
    // another year's months are not this budget's
    expect(readBudgetSheet(t, sheet, yearMonths("2028-04-01"))).toMatchObject({
      problem: "months",
    });
  });
  it.each(["csv", "xlsx"] as const)("goes out as %s and comes back the same", async (format) => {
    const report: ReportFile = {
      title: "Budget 2027/28",
      business: "The Oakmere",
      meta: [["Version", "2"]],
      sections: [section, summarySection(t, tableOf(b, months), months, (r) => r.key)],
      footnote: "Estimates",
      generatedAt: new Date(0),
    } as unknown as ReportFile;
    const file =
      format === "csv"
        ? new File([toCsvText(report)], "b.csv")
        : new File([new Uint8Array(await toXlsxBuffer(report))], "b.xlsx");
    const read = readBudgetSheet(t, (await readAmountSheet(file, 1000)).rows, months);
    if ("problem" in read) throw new Error(JSON.stringify(read));
    expect(read.lines).toHaveLength(3);
    expect(changedLines(b, read.lines)).toEqual([]);
  });
  it("the table to read shows hidden pay as a word, in amounts and shares", () => {
    const rows = tableOf(b, months);
    const s = summarySection(t, rows, months, (r) => r.key);
    const ebitda = s.rows.find((r) => r[0] === "ebitda")!;
    expect(ebitda.slice(1).every((c) => typeof c === "string" && /[a-z]/i.test(c))).toBe(true);
  });
});
