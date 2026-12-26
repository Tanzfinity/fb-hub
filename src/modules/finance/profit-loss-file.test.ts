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
    period: "January 2026",
    beforePeriod: "January 2025",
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
const line = (f: ReportFile, name: string) =>
  f.sections[0].rows.find((r) => r[1] === name && r[0] !== undefined)!;

describe("the profit and loss as a file", () => {
  it("has the amount, the share and the year before for every figure", () => {
    const f = file([input([...BASE, ...PAY])]);
    // 100,000 − 10,000 − 35,801 − 8,000 = 46,199
    expect(line(f, "EBITDA").slice(2, 6)).toEqual([4_619_900, 46.2, 4_619_900, 46.2]);
    expect(line(f, "EBITDA")[6]).toContain("EBITDA margin: 46.2%.");
    expect(line(f, "Net profit").slice(2, 4)).toEqual([4_399_900, 44]);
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
    expect(line(f, "EBITDA").slice(2, 6)).toEqual([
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
      expect(line(f, name).slice(2, 6)).toEqual(["Hidden", "Hidden", "Hidden", "Hidden"]);
    for (const r of f.sections[1].rows) expect(r.slice(1, 5)).toEqual(Array(4).fill("Hidden"));
    expect(f.findings?.map((x) => x.text)).toContain(messages.finance.pl.file.findHidden);
  });

  it("names a line that only the year before had, and never leaves its amount out", () => {
    const now = input(BASE);
    const f = file([{ ...now, before: input([...BASE, row("shared", "energy", 321)]).view }]);
    expect(line(f, "Energy and water").slice(2, 6)).toEqual([
      "None entered",
      "None entered",
      32_100,
      0.3,
    ]);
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
