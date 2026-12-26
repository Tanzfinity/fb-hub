import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import {
  buildView,
  lateRows,
  shownRows,
  findRow,
  PARTS,
  periodOf,
  PL_ROWS,
  placeFrom,
  WORDS,
  type PlView,
} from "./profit-loss";
import type { FinanceSetup } from "./setup";
import { AREAS, type FinRow } from "./statement";

const P = "11111111-1111-4111-8111-111111111111";
const Q = "22222222-2222-4222-8222-222222222222";
const JAN = "2026-01-01";
const FEB = "2026-02-01";
const row = (
  area: FinRow["area"],
  line: FinRow["line"],
  pounds: number | null,
  over: Partial<FinRow> = {},
): FinRow => ({
  locationId: P,
  month: JAN,
  area,
  line,
  amountPence: pounds === null ? null : pounds * 100,
  status: "ok",
  source: "bills",
  ...over,
});
const own = { locationId: null } as const;
const BELOW = [
  row("shared", "depreciation", 1_000, own),
  row("shared", "interest_paid", 500, own),
  row("shared", "tax", 700, own),
];
const BASE = [
  row("rooms", "sales_rooms", 60_000),
  row("food_drink", "sales_food_drink", 40_000),
  row("food_drink", "stock_food", 10_000),
  row("shared", "energy", 5_000),
  row("shared", "rent", 8_000),
  ...BELOW,
];
/** What somebody with pay access gets. */
const PAY = [
  row("rooms", "wages", 12_345),
  row("food_drink", "wages", 23_456),
  row("food_drink", "employer_costs", 2_345),
];
const hide = (source: string, over: Partial<FinRow> = {}): FinRow[] => [
  row("rooms", "wages", null, { status: "hidden", source: "few_people", ...over }),
  row("food_drink", "wages", null, { status: "hidden", source: "few_people", ...over }),
  row("all", "wages", null, { status: "hidden", source, ...over }),
];
const view = (rows: FinRow[], over: Partial<Parameters<typeof buildView>[1]> = {}) =>
  buildView(rows, { place: null, seesPay: true, inUse: () => [P], ...over });
const cell = (v: PlView, key: string) => findRow(v, key)!.cell;

/** Every figure with wages in it. */
const WITH_PAY = ["pay", "gop", "ebitda", "profitBeforeTax", "netProfit"];

/** What somebody with wage totals gets for a place whose month is not released, whatever its pay (migration 20270110100060). */
const notReleased = (over: Partial<FinRow> = {}): FinRow[] =>
  (["all", ...AREAS] as const).map((area) =>
    row(area, "wages", null, { status: "hidden", source: "not_released", ...over }),
  );

describe("a place that is not released", () => {
  const at = { locationId: Q } as const;
  // P is released and tells its wages by part. Q has rooms staff and no other cost or sale of rooms.
  const told = [
    ...BASE,
    row("rooms", "wages", 12_345, { source: "pay_combined" }),
    row("food_drink", "wages", 25_801, { source: "pay_combined" }),
  ];
  const kitchen = row("food_drink", "sales_food_drink", 9_000, at);
  const owner = view([...BASE, ...PAY, kitchen, row("rooms", "wages", 5_000, at)]);
  const reader = view([...told, kitchen, ...notReleased(at)], { seesPay: false });

  it("hides the profit of every part of the business, also one it has only wages of", () => {
    for (const part of PARTS) {
      expect(cell(reader, part), part).toMatchObject({
        pence: null,
        marginBp: null,
        word: "hidden",
        reasons: ["not_released"],
      });
      const alone = view([...told, kitchen, ...notReleased(at)], { seesPay: false, part });
      expect(cell(alone, "partProfit"), part).toMatchObject({ pence: null, word: "hidden" });
    }
    for (const r of [...owner.parts, ...owner.sections.flatMap((s) => s.rows)]) {
      const same = findRow(reader, r.key)?.cell;
      if (same && same.word !== "hidden") expect(same.pence, r.key).toBe(r.cell.pence);
    }
  });

  it("does the same for that place alone", () => {
    const v = view([kitchen, ...notReleased(at)], { seesPay: false, place: Q, part: "rooms" });
    expect(cell(v, "sales").pence).toBe(0);
    expect(cell(v, "partProfit")).toMatchObject({ pence: null, word: "hidden" });
  });
});

describe("the profit and loss", () => {
  it("shows each profit as an amount and as a share of sales", () => {
    const v = view([...BASE, ...PAY]);
    expect(cell(v, "grossProfit")).toMatchObject({ pence: 9_000_000, marginBp: 9_000 });
    // 90,000 − 38,146 − 5,000 = 46,854; less rent 38,854; less 1,500; less tax 700
    expect(cell(v, "gop")).toMatchObject({ pence: 4_685_400, marginBp: 4_690 });
    expect(cell(v, "ebitda")).toMatchObject({ pence: 3_885_400, marginBp: 3_890, word: "ok" });
    expect(cell(v, "profitBeforeTax")).toMatchObject({ pence: 3_735_400, marginBp: 3_740 });
    expect(cell(v, "netProfit")).toMatchObject({ pence: 3_665_400, marginBp: 3_670 });
  });

  it("the lines of each section add up to its figures, and every figure says how", () => {
    const v = view([...BASE, ...PAY]);
    for (const key of ["grossProfit", "gop", "ebitda", "profitBeforeTax", "netProfit"]) {
      const { terms, cell } = findRow(v, key)!;
      expect(
        terms!.reduce((n, x) => n + x.sign * x.cell.pence!, 0),
        key,
      ).toBe(cell.pence);
    }
    const part = v.parts.find((r) => r.key === "food_drink")!;
    expect(part.cell).toMatchObject({ pence: 419_900, marginBp: 1_050 });
    expect(part.terms!.reduce((n, x) => n + x.sign * x.cell.pence!, 0)).toBe(419_900);
    expect(v.parts.map((r) => r.key)).toEqual(["rooms", "food_drink"]);
  });

  it("no sales gives no margin, and a loss keeps its sign in both", () => {
    const none = view([row("rooms", "sales_rooms", 0), ...BASE.slice(2)]);
    expect(cell(none, "ebitda")).toMatchObject({
      pence: -2_300_000,
      marginBp: null,
      margin: "no_sales",
    });
    const loss = view([row("rooms", "sales_rooms", 10_000), ...BASE.slice(2)]);
    expect(cell(loss, "ebitda")).toMatchObject({ pence: -1_300_000, marginBp: -13_000 });
  });

  it("says what is missing, not connected or to be chosen, with no amount after it", () => {
    for (const status of ["missing", "not_connected", "choose_source"] as const) {
      const v = view([
        ...BASE.filter((r) => r.line !== "rent"),
        row("shared", "rent", null, { status }),
        ...PAY,
      ]);
      expect(cell(v, "rent")).toMatchObject({ pence: null, word: status, margin: "unknown" });
      expect(cell(v, "gop").pence).toBe(4_685_400);
      expect(cell(v, "ebitda")).toMatchObject({
        pence: null,
        marginBp: null,
        word: "incomplete",
        missing: ["rent"],
      });
      expect(cell(v, "netProfit").missing).toEqual(["rent"]);
    }
  });

  it("a line below EBITDA without a row is named, not left out", () => {
    const v = view([...BASE.filter((r) => r.line !== "depreciation"), ...PAY]);
    expect(cell(v, "depreciation")).toMatchObject({ pence: null, word: "missing", months: [JAN] });
    expect(cell(v, "ebitda").word).toBe("ok");
    expect(cell(v, "profitBeforeTax").missing).toEqual(["depreciation"]);
  });

  it("marks what is an estimate, and everything that holds it", () => {
    const v = view([
      ...BASE,
      ...PAY.map((r) => ({ ...r, status: "estimate" as const, source: "clock" })),
    ]);
    expect(cell(v, "wages").word).toBe("estimate");
    expect(cell(v, "gop").word).toBe("estimate");
    expect(cell(v, "grossProfit").word).toBe("ok");
  });

  it("accounts that nobody has matched have their own line, count only in the net profit, and leave the rest open", () => {
    const v = view([
      ...BASE,
      ...PAY,
      row("shared", "accounts_not_matched", 300, { source: "accounts" }),
    ]);
    expect(cell(v, "accounts_not_matched")).toMatchObject({ pence: 30_000, word: "not_matched" });
    expect(cell(v, "ebitda")).toMatchObject({ pence: null, missing: ["accounts_not_matched"] });
    expect(cell(v, "netProfit").pence).toBe(3_635_400);
  });

  it("a cost the business pays for a property has no amount and says so", () => {
    const v = view(
      [
        ...BASE.filter((r) => r.locationId && r.line !== "rent"),
        row("shared", "rent", null, { status: "held_by_business" }),
        ...PAY,
      ],
      { place: P },
    );
    expect(cell(v, "rent")).toMatchObject({ pence: null, word: "held_by_business" });
    expect(cell(v, "ebitda").pence).toBe(4_685_400);
    expect(v.statement.notes).toContain("before_costs_held_by_business");
  });
});

describe("somebody who cannot see pay", () => {
  const reader = { seesPay: false };

  it("gets no amount, share or part from which wages could be worked out", () => {
    for (const reason of [
      "no_wage_totals",
      "few_people",
      "people_not_typed",
      "people_not_entered",
      "accounts_agency",
      "property_pay_recorded",
    ]) {
      const v = view([...BASE, ...hide(reason)], reader);
      for (const key of WITH_PAY) {
        expect(cell(v, key), key).toMatchObject({
          pence: null,
          marginBp: null,
          margin: "hidden",
          word: "hidden",
          reasons: [reason],
        });
      }
      for (const part of v.parts) {
        expect(part.cell).toMatchObject({ pence: null, marginBp: null, word: "hidden" });
        expect(part.terms!.find((x) => x.key === "wages")!.cell.pence).toBeNull();
      }
      // What has no wages in it stays.
      expect(cell(v, "sales").pence).toBe(10_000_000);
      expect(cell(v, "grossProfit").pence).toBe(9_000_000);
      expect(cell(v, "energy").pence).toBe(500_000);
      // The parts of a hidden figure are no way round it either.
      for (const key of WITH_PAY.slice(1)) {
        const hidden = findRow(v, key)!.terms!.filter((x) => x.cell.pence === null);
        expect(hidden.length, key).toBeGreaterThan(0);
      }
    }
  });

  it("with one total: the total and the profit show, the parts do not", () => {
    const rows = hide("accounts_combined").map((r) =>
      r.area === "all"
        ? { ...r, status: "ok" as const, amountPence: 3_814_600 }
        : { ...r, source: "accounts_pay" },
    );
    const v = view([...BASE, ...rows], reader);
    expect(cell(v, "pay")).toMatchObject({ pence: 3_814_600, word: "ok" });
    expect(cell(v, "ebitda").pence).toBe(3_885_400);
    expect(v.parts.map((p) => [p.cell.pence, p.cell.reasons])).toEqual([
      [null, ["accounts_pay"]],
      [null, ["accounts_pay"]],
    ]);
    const part = view([...BASE, ...rows], { ...reader, part: "rooms" });
    expect(cell(part, "pay")).toMatchObject({ pence: null, reasons: ["accounts_pay"] });
    expect(cell(part, "partProfit").pence).toBeNull();
    expect(JSON.stringify(part)).not.toContain("3814600,");
  });

  it("an agency's own bill keeps its line; agency staff from the clock do not", () => {
    const v = view(
      [
        ...BASE,
        row("rooms", "agency", 900),
        row("food_drink", "agency", null, {
          locationId: Q,
          status: "hidden",
          source: "clocked_agency",
        }),
        row("all", "wages", null, { locationId: Q, status: "hidden", source: "few_people" }),
      ],
      reader,
    );
    expect(cell(v, "agency").pence).toBe(90_000);
    expect(cell(v, "pay")).toMatchObject({ pence: null, word: "hidden" });
  });

  it("the year so far is hidden when one month is, also with another month missing", () => {
    const shown = row("all", "wages", 7_777, { status: "estimate", source: "pay_combined" });
    const feb = [...BASE, ...hide("few_people")].map((r) => ({ ...r, month: FEB }));
    const v = view([...BASE, shown, ...feb], reader);
    for (const key of WITH_PAY)
      expect(cell(v, key)).toMatchObject({ pence: null, marginBp: null, word: "hidden" });
    // Nothing on the page gives the shown month as the year's.
    expect(JSON.stringify(v)).not.toContain("777700");
    const gap = feb.map((r) =>
      r.line === "energy" ? { ...r, amountPence: null, status: "missing" as const } : r,
    );
    const both = view([...BASE, shown, ...gap], reader);
    expect(cell(both, "energy")).toMatchObject({ pence: null, word: "missing", months: [FEB] });
    expect(cell(both, "gop")).toMatchObject({ word: "hidden", missing: ["energy"] });
  });
});

describe("the year so far", () => {
  it("adds the months, and a month with a gap leaves no amount", () => {
    const feb = [...BASE, ...PAY].map((r) => ({ ...r, month: FEB }));
    expect(cell(view([...BASE, ...PAY, ...feb]), "ebitda")).toMatchObject({
      pence: 7_770_800,
      marginBp: 3_890,
    });
    const v = view([...BASE, ...PAY, ...feb.filter((r) => r.line !== "tax")]);
    expect(cell(v, "tax")).toMatchObject({ pence: null, word: "missing", months: [FEB] });
    expect(cell(v, "ebitda").pence).toBe(7_770_800);
    expect(cell(v, "netProfit").missing).toEqual(["tax"]);
  });

  it("starts in the month the business year starts, and compares with the same months a year before", () => {
    expect(periodOf("2026-11-01", "month", 4, "2026-12-01")).toEqual({
      from: "2026-11-01",
      to: "2026-11-01",
      before: { from: "2025-11-01", to: "2025-11-01" },
    });
    expect(periodOf("2026-02-01", "year", 4, "2026-12-01")).toEqual({
      from: "2025-04-01",
      to: "2026-02-01",
      before: { from: "2024-04-01", to: "2025-02-01" },
    });
    expect(periodOf("2026-04-01", "year", 4, "2026-12-01").from).toBe("2026-04-01");
  });

  it("a line that only last year had is not lost when it arrives later, and stands above the figure that it is in", () => {
    const now = view([...BASE, ...PAY]);
    const before = view([...BASE, ...PAY, row("rooms", "laundry", 50), row("shared", "it", 20)]);
    const late = (section: "direct" | "shared", figure: string | null) =>
      lateRows(shownRows(now, [], section), before, section, figure).map((r) => r.key);
    expect(late("direct", null)).toEqual(["laundry"]);
    expect(late("shared", "gop")).toEqual(["it"]);
    expect(late("shared", null)).toEqual([]);
  });
});

describe("a place", () => {
  const setup = (whole: boolean) =>
    ({
      whole_business: whole,
      locations: [{ id: P }, { id: Q }],
      closed_locations: [{ id: "closed", last_month: JAN }],
    }) as unknown as FinanceSetup;

  it("is the whole business for somebody who covers it, else a property of theirs", () => {
    expect(placeFrom(setup(true), undefined, P)).toBeNull();
    expect(placeFrom(setup(true), Q, P)).toBe(Q);
    expect(placeFrom(setup(true), "closed", P)).toBe("closed");
    expect(placeFrom(setup(false), "all", Q)).toBe(Q);
    expect(placeFrom(setup(false), "another", null)).toBe(P);
    expect(placeFrom({ ...setup(false), locations: [] }, "another", null)).toBeUndefined();
  });

  it("a property ends at EBITDA: tax and net profit belong to the whole business", () => {
    const v = view(BASE.filter((r) => r.locationId).concat(PAY), { place: P });
    expect(findRow(v, "ebitda")).toBeDefined();
    expect(findRow(v, "netProfit")).toBeUndefined();
    expect(findRow(v, "profitBeforeTax")).toBeUndefined();
  });
});

it("has words for every row and state", () => {
  const m = messages.finance;
  for (const w of WORDS) expect(m.pl.words, w).toHaveProperty(w);
  for (const r of PL_ROWS) expect(m.pl.rows, r).toHaveProperty(r);
  for (const r of ["grossProfit", "gop", "ebitda", "profitBeforeTax", "netProfit", "partProfit"])
    expect(m.pl.how, r).toHaveProperty(r);
});
