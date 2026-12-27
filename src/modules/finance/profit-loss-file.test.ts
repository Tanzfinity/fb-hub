import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { toCsvText } from "@/lib/report-file/csv";
import { rowCount, type ReportFile } from "@/lib/report-file/model";
import type { Say } from "./pl-words";
import { buildView, shownSections, withPlaced } from "./profit-loss";
import {
  profitLossFindings,
  profitLossGlossary,
  profitLossSections,
  type FileInput,
} from "./profit-loss-file";
import { LINE_KEYS, lineSection, type FinRow } from "./statement";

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
  it("is the amount less the budget, with above, below, over or under in words; a cost that isn't used counts as nothing spent, as in the profit", () => {
    const x = table(BASE, BUDGET);
    expect(x.of(messages.finance.lines.sales_rooms)).toEqual([
      5_000_000,
      55.6,
      1_000_000,
      "£10,000.00 above",
    ]);
    expect(x.of(messages.finance.lines.energy)).toEqual([
      300_000,
      3.3,
      -300_000,
      "£3,000.00 under",
    ]);
    expect(x.of(messages.finance.lines.rent)).toEqual([
      "Not in the budget",
      "Not in the budget",
      800_000,
      "£8,000.00 over",
    ]);
    expect(x.of(messages.finance.lines.sales_food_drink).slice(2)).toEqual([0, "On budget"]);
    // 90,000 - 12,000 - 3,000
    expect(x.of("EBITDA")).toEqual([7_500_000, 83.3, 700_000, "£7,000.00 above"]);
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

describe("every line is there, so the rows add up to the figures", () => {
  const view = (rows: FinRow[], place: string | null = null) =>
    buildView(rows, { place, seesPay: true, inUse: () => [P] });
  const tables = (rows: FinRow[], budget: FinRow[], place: string | null = null) =>
    profitLossSections(t, {
      view: view(rows, place),
      before: null,
      plan: view(budget, place),
      several: false,
    });

  it("a budgeted line stays when nothing of its whole section was spent", () => {
    const sales = [row("rooms", "sales_rooms", 10_000), row("shared", "rent", 1_000)];
    const [s] = tables(sales, [...sales, row("rooms", "laundry", 2_000)]);
    const names = s.rows.map((r) => r[0]);
    const at = names.indexOf(messages.finance.lines.laundry);
    expect(s.rows[at].slice(1, 7)).toEqual([
      "None",
      "n/a",
      200_000,
      20,
      -200_000,
      "£2,000.00 under",
    ]);
    // Above the figure that it is in.
    expect(at).toBeLessThan(names.indexOf("Operating profit (GOP)"));
    expect(at).toBeGreaterThan(names.indexOf("Gross profit"));
  });

  it("a line of the budget stands above its figure, also beside one-off costs", () => {
    const now = [
      row("rooms", "sales_rooms", 10_000),
      row("shared", "repairs", 900),
      row("shared", "memo_one_off", 900),
    ];
    const names = tables(now, [
      ...now.slice(0, 1),
      row("shared", "insurance", 50),
      row("shared", "depreciation", 70),
    ])[0].rows.map((r) => r[0]);
    const order = ["insurance", "depreciation"].map((k) =>
      names.indexOf(messages.finance.lines[k as "insurance"]),
    );
    expect(order[0]).toBeLessThan(names.indexOf("EBITDA"));
    expect(order[1]).toBeLessThan(names.indexOf("Profit before tax"));
    expect(order[1]).toBeGreaterThan(names.indexOf("EBITDA"));
  });

  it("whatever is recorded, budgeted or was there a year before, in every column", () => {
    let seed = 20_261_226;
    const next = (n: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((seed / 2_147_483_648) * n);
    };
    const lines = LINE_KEYS.filter((k) => !["memo", "unmatched"].includes(lineSection(k)));
    const AREA = ["rooms", "food_drink", "events", "spa", "other"] as const;
    const some = (place: string | null) =>
      lines.flatMap((k) => {
        const s = lineSection(k);
        const always = s === "below" && place === null && !["amortisation"].includes(k);
        if ((place !== null && s === "below") || (!always && next(3) > 0)) return [];
        const area =
          s === "sales"
            ? (k.slice(6) as "rooms")
            : ["stock", "wages", "direct"].includes(s)
              ? AREA[next(5)]
              : "shared";
        return [
          row(area, k, null, {
            amountPence: next(9_000_000) - 500_000,
            locationId: place,
          }),
        ];
      });
    // "Not compared" is a line that neither has: it adds nothing.
    const none = new Set(["None entered", "None", "Not in the budget", "Not compared"]);
    let totals = 0;
    for (let i = 0; i < 400; i++) {
      const place = i % 2 ? P : null;
      const [now, budget, before] = [some(place), some(place), some(place)];
      if (!now.length) continue;
      const input = {
        view: view(now, place),
        before: view(before, place),
        plan: view(budget, place),
        several: false,
      };
      const [s] = profitLossSections(t, input);
      const keys = shownSections(input.view, [input.before, input.plan]).flatMap((x) =>
        x.rows.map((r) => r.row),
      );
      expect(s.rows).toHaveLength(keys.length);
      for (const label of ["Amount", "Budget", "Difference", "The year before"]) {
        const c = s.columns.findIndex((x) => x.label === label);
        expect(c, label).toBeGreaterThan(0);
        let sum = 0;
        keys.forEach((k, n) => {
          const cell = s.rows[n][c];
          if (k.kind === "line") {
            expect(typeof cell === "number" || none.has(String(cell)), `${k.key} ${cell}`).toBe(
              true,
            );
            const adds =
              k.key.startsWith("sales_") || ["interest_received", "asset_sales"].includes(k.key);
            sum += (adds ? 1 : -1) * (typeof cell === "number" ? cell : 0);
          } else if (typeof cell === "number") {
            totals++;
            expect(cell, `${label}: ${k.key}, round ${i}`).toBe(sum);
          }
        });
      }
    }
    expect(totals).toBeGreaterThan(3_000);
  });
});

describe("a part of the business whose costs the budget has elsewhere", () => {
  const now = [
    row("rooms", "sales_rooms", 82_000),
    row("food_drink", "sales_food_drink", 70_000),
    row("food_drink", "stock_food", 21_000),
    row("rooms", "wages", 19_000),
    row("food_drink", "wages", 21_500),
  ];
  const plan = [
    ...now.slice(0, 2),
    row("food_drink", "stock_food", 20_000),
    row("shared", "wages", 40_000),
  ];
  const parts = (a: FinRow[], b: FinRow[]) => {
    const view = (rows: FinRow[]) => buildView(rows, { place: P, seesPay: true, inUse: () => [P] });
    const s = profitLossSections(t, {
      view: view(a),
      before: null,
      plan: view(b),
      several: false,
    })[1];
    const c = s.columns.findIndex((x) => x.label === "Difference");
    return Object.fromEntries(s.rows.map((r) => [r[0], [r[c], r[c + 1]]]));
  };
  const why =
    "The budget and the records have Wages in different parts of the business, so this part can't be compared.";

  it("can't be compared, and says why; the whole business still can", () => {
    expect(parts(now, plan)).toEqual({
      Rooms: ["Can't be compared", why],
      "Food and drink": ["Can't be compared", why],
    });
    const [whole] = profitLossSections(t, {
      view: buildView(now, { place: P, seesPay: true, inUse: () => [P] }),
      before: null,
      plan: buildView(plan, { place: P, seesPay: true, inUse: () => [P] }),
      several: false,
    });
    const wages = whole.rows.find((r) => r[0] === "Wages")!;
    expect(wages.slice(5, 7)).toEqual([50_000, "£500.00 over"]);
  });
  it("is compared when both have the cost in the same part, or when only one of them has it at all", () => {
    const same = [...plan.slice(0, 3), row("rooms", "wages", 20_000)];
    // Rooms like for like. Food and drink have wages that nobody budgeted, in no other part either.
    expect(parts(now, same)).toEqual({
      Rooms: [100_000, "£1,000.00 above"],
      "Food and drink": [-2_250_000, "£22,500.00 below"],
    });
    expect(parts(now, plan.slice(0, 3)).Rooms).toEqual([-1_900_000, "£19,000.00 below"]);
  });
  it("a cost that is partly shared in only one of them isn't like for like either", () => {
    const partly = [
      ...plan.slice(0, 3),
      row("rooms", "wages", 5_000),
      row("shared", "wages", 35_000),
    ];
    expect(parts(now, partly).Rooms).toEqual(["Can't be compared", why]);
    // £0 in a part is nothing there.
    expect(
      parts(now, [...plan.slice(0, 3), row("rooms", "wages", 5_000), row("shared", "wages", 0)])
        .Rooms[0],
    ).toBe(-1_400_000);
  });
  it("the office's wages, shared in both, don't make it like for like", () => {
    const office = row("shared", "wages", 9_000);
    expect(parts([...now, office], plan).Rooms).toEqual(["Can't be compared", why]);
  });
  it("the whole business: one property's wages in another part are enough, however well the others compare", () => {
    const Q = "00000000-0000-4000-8000-0000000000ff";
    const at = (rows: FinRow[], id: string) => rows.map((r) => ({ ...r, locationId: id }));
    const all = (rows: FinRow[]) =>
      buildView(rows, { place: null, seesPay: true, inUse: () => [P, Q] });
    const alike = [...now, row("shared", "wages", 9_000)];
    // Here the wages are by department and shared; there the budget has them all shared. Added up they look alike.
    const records = [...alike, ...at(now, Q)];
    const budget = [...alike, ...at(plan, Q)].map((r) => ({ ...r, locationId: null }));
    const placed = (rows: FinRow[], id: string) =>
      rows
        .filter((r) => r.line === "wages")
        .map((r) => ({ location_id: id, line: r.line, area: r.area as "rooms" }));
    const compare = (list: ReturnType<typeof placed>) => {
      const s = profitLossSections(t, {
        view: all(records),
        before: null,
        plan: withPlaced(all(budget), list),
        several: false,
      })[1];
      const c = s.columns.findIndex((x) => x.label === "Difference");
      return s.rows.find((r) => r[0] === "Rooms")!.slice(c, c + 2);
    };
    expect(compare([...placed(alike, P), ...placed(plan, Q)])).toEqual(["Can't be compared", why]);
    expect(compare([...placed(alike, P), ...placed(now, Q)])[0]).toBeTypeOf("number");
  });
  it("the same when one part is looked at alone: its line and its profit, not its sales", () => {
    const view = (rows: FinRow[]) =>
      buildView(rows, { place: P, part: "rooms", seesPay: true, inUse: () => [P] });
    const [s] = profitLossSections(t, {
      view: view(now),
      before: null,
      plan: view(plan),
      several: false,
      part: true,
    });
    const c = s.columns.findIndex((x) => x.label === "Difference");
    const of = (name: string) => s.rows.find((r) => r[0] === name)!.slice(c, c + 2);
    expect(of("Wages")).toEqual(["Can't be compared", why]);
    expect(of("Profit of this part")).toEqual(["Can't be compared", why]);
    expect(of("Total sales")).toEqual([0, "On budget"]);
  });
  it("hidden pay stays hidden, and nothing is said about where it is", () => {
    const hidden = (rows: FinRow[]) =>
      rows.map((r) =>
        r.line === "wages"
          ? { ...r, amountPence: null, status: "hidden" as const, source: "no_wage_totals" }
          : r,
      );
    expect(parts(hidden(now), hidden(plan)).Rooms).toEqual(["Hidden", "Hidden"]);
  });
});
