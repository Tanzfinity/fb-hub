import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { toCsvText } from "@/lib/report-file/csv";
import { rowCount, type ReportFile } from "@/lib/report-file/model";
import type { Say } from "./pl-words";
import { buildView } from "./profit-loss";
import {
  profitLossFindings,
  profitLossGlossary,
  profitLossSections,
  type FileInput,
} from "./profit-loss-file";
import type { FinRow } from "./statement";

const t = createTranslator({
  locale: "en-GB",
  messages,
  namespace: "finance",
}) as unknown as Say;
const P = "11111111-1111-4111-8111-111111111111";
const row = (
  area: FinRow["area"],
  line: FinRow["line"],
  pounds: number | null,
  over: Partial<FinRow> = {},
): FinRow => ({
  locationId: P,
  month: "2026-01-01",
  area,
  line,
  amountPence: pounds === null ? null : pounds * 100,
  status: "ok",
  source: "bills",
  ...over,
});
const own = { locationId: null } as const;
const BASE = [
  row("rooms", "sales_rooms", 60_000),
  row("food_drink", "sales_food_drink", 40_000),
  row("food_drink", "stock_food", 10_000),
  row("shared", "rent", 8_000),
  row("shared", "depreciation", 1_000, own),
  row("shared", "interest_paid", 500, own),
  row("shared", "tax", 700, own),
];
const PAY = [row("rooms", "wages", 12_345), row("food_drink", "wages", 23_456)];
const HIDDEN = ["rooms", "food_drink", "all"].map((a) =>
  row(a as FinRow["area"], "wages", null, { status: "hidden", source: "few_people" }),
);
const input = (
  rows: FinRow[],
  over: Partial<FileInput> & { seesPay?: boolean } = {},
): FileInput => {
  const { seesPay = true, ...rest } = over;
  const view = buildView(rows, { place: null, seesPay, inUse: () => [P] });
  return {
    view,
    before: view,
    several: false,
    ...rest,
  };
};
const file = (inputs: FileInput[]): ReportFile => ({
  title: "Profit and loss",
  business: "Oak",
  meta: [],
  sections: inputs.flatMap((i) => profitLossSections(t, i)),
  findings: profitLossFindings(t, inputs),
  glossary: profitLossGlossary(t),
  generatedAt: new Date("2026-12-26T10:00:00Z"),
});
const line = (f: ReportFile, name: string) => f.sections[0].rows.find((r) => r[0] === name)!;

describe("the profit and loss as a file", () => {
  it("has the amount, the share and the year before for every figure", () => {
    const f = file([input([...BASE, ...PAY])]);
    // 100,000 − 10,000 − 35,801 − 8,000 = 46,199
    expect(line(f, "EBITDA").slice(1, 5)).toEqual([4_619_900, 46.2, 4_619_900, 46.2]);
    expect(line(f, "EBITDA")[5]).toContain("EBITDA margin: 46.2%.");
    expect(line(f, "Net profit").slice(1, 3)).toEqual([4_399_900, 44]);
    // The same rounding as on the screen, below zero too: −125 hundredths are −1.3%.
    const loss = file([
      input([
        row("rooms", "sales_rooms", 100_000),
        row("shared", "energy", 101_250),
        ...BASE.slice(4),
      ]),
    ]);
    expect(line(loss, "Operating profit (GOP)")[2]).toBe(-1.3);
    expect(f.sections[1].rows.map((r) => r[0])).toEqual(["Rooms", "Food and drink"]);
  });

  it("no cell is empty but the note, and nothing unknown is £0", () => {
    const f = file([
      input([...BASE.slice(1), row("shared", "energy", null, { status: "missing" })], {
        before: null,
      }),
    ]);
    for (const s of f.sections)
      for (const r of s.rows)
        for (const c of r.slice(0, -1)) expect(c, r.join("|")).not.toBeOneOf(["", null, 0]);
    expect(line(f, "EBITDA").slice(1, 5)).toEqual([
      "Not complete",
      "Not known",
      "Didn't load",
      "Didn't load",
    ]);
    expect(f.findings).toContainEqual(expect.objectContaining({ problem: true }));
  });

  it("without wage access nothing in the file is a wage, or a figure with wages in it", () => {
    const f = file([input([...BASE, ...HIDDEN], { seesPay: false })]);
    const known = f.sections.flatMap((s) =>
      s.rows.flatMap((r) => r.filter((c) => typeof c === "number")),
    );
    // Only sales, stock, gross profit, rent, and what stands after EBITDA: as amounts, then as shares.
    const allowed = [60_000, 40_000, 100_000, 10_000, 90_000, 8_000, 1_000, 500, 700];
    for (const n of known)
      expect([...allowed.map((p) => p * 100), ...allowed.map((p) => p / 1_000)]).toContain(n);
    for (const name of ["Operating profit (GOP)", "EBITDA", "Profit before tax", "Net profit"])
      expect(line(f, name).slice(1, 5)).toEqual(["Hidden", "Hidden", "Hidden", "Hidden"]);
    for (const r of f.sections[1].rows) expect(r.slice(1, 5)).toEqual(Array(4).fill("Hidden"));
    expect(f.findings?.map((x) => x.text)).toContain(messages.finance.pl.file.findHidden);
  });

  it("names a line that only the year before had, and never leaves its amount out", () => {
    const now = input(BASE);
    const f = file([{ ...now, before: input([...BASE, row("shared", "energy", 321)]).view }]);
    expect(line(f, "Energy and water").slice(1, 5)).toEqual(["None entered", "n/a", 32_100, 0.3]);
  });

  it("a property is not said to miss what only the whole business has", () => {
    const view = buildView(BASE.slice(0, 4), { place: P, seesPay: true, inUse: () => [P] });
    expect(profitLossFindings(t, [{ ...input(BASE), view }]).filter((f) => f.problem)).toEqual([]);
    const whole = buildView(BASE.slice(0, 6), { place: null, seesPay: true, inUse: () => [P] });
    expect(profitLossFindings(t, [{ ...input(BASE), view: whole }])[0]).toEqual({
      text: "Missing: Company tax.",
      problem: true,
    });
  });

  it("each property has its own tables, by name", () => {
    const f = file([input(BASE, { name: "Harbour" }), input(BASE, { name: "Mill" })]);
    expect(f.sections.map((s) => s.heading)).toEqual([
      "Harbour: Profit and loss",
      "Harbour: Profit by part of the business",
      "Mill: Profit and loss",
      "Mill: Profit by part of the business",
    ]);
    expect(rowCount(f)).toBeGreaterThan(20);
    expect(toCsvText(f)).toContain("Mill: Profit and loss");
  });
});

describe("the budget beside the amounts", () => {
  const plan = (rows: FinRow[], seesPay = true) =>
    buildView(rows, { place: null, seesPay, inUse: () => [] });
  const table = (rows: FinRow[], budget: FinRow[] | null, seesPay = true) => {
    const one = input(rows, { seesPay });
    const [s] = profitLossSections(t, { ...one, plan: budget && plan(budget, seesPay) });
    const labels = s.columns.map((c) => c.label);
    return {
      labels,
      of: (name: string) => {
        const r = s.rows.find((x) => x[0] === name)!;
        return [
          r[labels.indexOf("Budget")],
          r[labels.indexOf("Share, budget")],
          r[labels.indexOf("Difference")],
          r[labels.indexOf("Against budget")],
        ];
      },
    };
  };
  const whole = { locationId: null } as const;
  const BUDGET = [
    row("rooms", "sales_rooms", 50_000, whole),
    row("food_drink", "sales_food_drink", 40_000, whole),
    row("food_drink", "stock_food", 12_000, whole),
    row("shared", "energy", 3_000, whole),
  ];

  it("has no columns without an approved budget", () => {
    expect(table(BASE, null).labels).not.toContain("Budget");
  });
  it("is the amount less the budget, with better or worse in words; a line without an entry counts as nothing spent, as in the profit", () => {
    const x = table(BASE, BUDGET);
    expect(x.of(messages.finance.lines.sales_rooms)).toEqual([
      5_000_000,
      55.6,
      1_000_000,
      "Better than budget",
    ]);
    expect(x.of(messages.finance.lines.energy)).toEqual([
      300_000,
      3.3,
      -300_000,
      "Better than budget",
    ]);
    expect(x.of(messages.finance.lines.rent)).toEqual([
      "Not in the budget",
      "Not in the budget",
      800_000,
      "Worse than budget",
    ]);
    expect(x.of(messages.finance.lines.sales_food_drink).slice(2)).toEqual([0, "On budget"]);
    // 90,000 - 12,000 - 3,000
    expect(x.of("EBITDA")).toEqual([7_500_000, 83.3, 700_000, "Better than budget"]);
  });
  it("the differences of the lines add up to that of EBITDA; a missing amount leaves both unknown", () => {
    const lines = ["sales_rooms", "sales_food_drink", "stock_food", "energy", "rent"] as const;
    const x = table(BASE, BUDGET);
    const sum = lines.reduce(
      (n, k) => n + (k.startsWith("sales") ? 1 : -1) * Number(x.of(messages.finance.lines[k])[2]),
      0,
    );
    expect(sum).toBe(x.of("EBITDA")[2]);
    const gap = table([...BASE, row("shared", "energy", null, { status: "missing" })], BUDGET);
    for (const name of [messages.finance.lines.energy, "EBITDA"])
      expect(gap.of(name).slice(2)).toEqual(["Not known", "Not known"]);
  });
  it("a cost that the business holds is nothing at the property, as in its profit", () => {
    const held = row("shared", "energy", null, {
      status: "held_by_business",
      source: "business_wide",
    });
    expect(table([...BASE, held], BUDGET).of(messages.finance.lines.energy)[2]).toBe(-300_000);
  });
  it("nothing is known of a month without any figures", () => {
    expect(table([], BUDGET).of(messages.finance.lines.energy).slice(2)).toEqual([
      "Not known",
      "Not known",
    ]);
  });
  it("hides the difference when either of them holds wages that are hidden", () => {
    const wages = (rows: FinRow[]) => [
      ...rows,
      row("shared", "wages", null, { ...whole, status: "hidden", source: "no_wage_totals" }),
    ];
    for (const [now, then] of [
      [[...BASE, ...HIDDEN], BUDGET],
      [BASE, wages(BUDGET)],
      [[...BASE, ...HIDDEN], wages(BUDGET)],
    ]) {
      expect(table(now, then, false).of("EBITDA").slice(2)).toEqual(["Hidden", "Hidden"]);
    }
    expect(table(BASE, wages(BUDGET), false).of("EBITDA")).toEqual([
      "Hidden",
      "Hidden",
      "Hidden",
      "Hidden",
    ]);
  });
});
