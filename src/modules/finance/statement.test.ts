import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildStatement, LINE_KEYS, marginBp, type FinRow } from "./statement";

const P = "11111111-1111-4111-8111-111111111111";
const Q = "22222222-2222-4222-8222-222222222222";

/** Amounts here are whole pounds, as in the worked example; the row holds pence. */
function row(
  area: FinRow["area"],
  line: FinRow["line"],
  pounds: number | null,
  status: FinRow["status"] = "ok",
  over: Partial<FinRow> = {},
): FinRow {
  return {
    locationId: P,
    month: "2026-06-01",
    area,
    line,
    amountPence: pounds === null ? null : pounds * 100,
    status,
    ...over,
  };
}

/** Example Hotel: docs/research/2026-12-26-hospitality-full-financial-system.md. */
const EXAMPLE: FinRow[] = [
  row("rooms", "sales_rooms", 1_100_000),
  row("food_drink", "sales_food_drink", 750_000),
  row("other", "sales_other", 50_000),
  row("spa", "sales_spa", 100_000),
  row("food_drink", "stock_food", 150_000),
  row("food_drink", "stock_drink", 62_500),
  row("spa", "stock_other", 10_000),
  row("rooms", "wages", 230_000),
  row("rooms", "employer_costs", 30_000),
  row("food_drink", "wages", 330_000),
  row("other", "wages", 5_000),
  row("spa", "wages", 45_000),
  row("rooms", "laundry", 20_000),
  row("rooms", "commissions", 100_000),
  row("food_drink", "card_fees", 90_000),
  row("other", "other_direct", 12_500),
  row("spa", "other_direct", 15_000),
  row("shared", "wages", 150_000),
  row("shared", "energy", 110_000),
  row("shared", "repairs", 60_000),
  row("shared", "marketing", 60_000),
  row("shared", "rent", 180_000),
  row("shared", "business_rates", 45_000),
  row("shared", "insurance", 25_000),
  row("shared", "depreciation", 90_000, "ok", { locationId: null }),
  row("shared", "amortisation", 5_000, "ok", { locationId: null }),
  row("shared", "interest_paid", 36_000, "ok", { locationId: null }),
  row("shared", "interest_received", 1_000, "ok", { locationId: null }),
  row("shared", "tax", 33_350, "ok", { locationId: null }),
];

const ok = (pounds: number, bp: number | null) => ({
  pence: pounds * 100,
  marginBp: bp,
  state: "ok",
});
const without = (...lines: string[]) => EXAMPLE.filter((r) => !lines.includes(r.line));

describe("buildStatement", () => {
  it("matches the hand-worked Example Hotel, from the top and from the bottom", () => {
    const s = buildStatement(EXAMPLE);
    expect(s.sales).toEqual(ok(2_000_000, 10_000));
    expect(s.stockUsed).toEqual(ok(222_500, 1_113));
    expect(s.grossProfit).toEqual(ok(1_777_500, 8_888));
    expect(s.areas.rooms.profit).toEqual(ok(720_000, 6_545));
    expect(s.areas.rooms.wages.pence).toBe(26_000_000);
    expect(s.areas.food_drink.profit).toEqual(ok(117_500, 1_567));
    expect(s.areas.spa.profit).toEqual(ok(30_000, 3_000));
    expect(s.areas.other.profit).toEqual(ok(32_500, 6_500));
    expect(s.areas.events.profit).toEqual(ok(0, null));
    expect(s.shared).toEqual(ok(380_000, 1_900));
    expect(s.gop).toEqual(ok(520_000, 2_600));
    expect(s.ebitdaBeforeRent).toEqual(ok(450_000, 2_250));
    expect(s.ebitda).toEqual(ok(270_000, 1_350));
    expect(s.adjustedEbitda).toEqual(s.ebitda);
    expect(s.depreciationAmortisation.pence).toBe(9_500_000);
    expect(s.interest.pence).toBe(3_500_000);
    expect(s.profitBeforeTax).toEqual(ok(140_000, 700));
    expect(s.tax.pence).toBe(3_335_000);
    expect(s.netProfit).toEqual(ok(106_650, 533));
    expect(s.ebitdaFromBottom).toEqual(s.ebitda);
    expect(s.agrees).toBe(true);
    expect(s.missing).toEqual([]);
  });

  it("adds several months and properties together", () => {
    const s = buildStatement([
      ...EXAMPLE,
      ...EXAMPLE.map((r) => ({ ...r, locationId: Q, month: "2026-07-01" })),
    ]);
    expect(s.ebitda).toEqual(ok(540_000, 1_350));
  });

  it("leaves GOP whole and EBITDA incomplete when the rent is missing", () => {
    const s = buildStatement([...without("rent"), row("shared", "rent", null, "missing")]);
    expect(s.gop).toEqual(ok(520_000, 2_600));
    expect(s.ebitdaBeforeRent).toEqual(ok(450_000, 2_250));
    for (const f of [
      s.ebitda,
      s.adjustedEbitda,
      s.profitBeforeTax,
      s.netProfit,
      s.ebitdaFromBottom,
    ]) {
      expect(f).toEqual({ pence: null, marginBp: null, state: "incomplete" });
    }
    expect(s.agrees).toBe(false);
    expect(s.missing).toEqual(["rent"]);
  });

  it.each(["missing", "not_connected", "choose_source", "hidden"] as const)(
    "never counts a %s figure as £0, wherever it is",
    (status) => {
      for (const target of EXAMPLE) {
        const s = buildStatement([
          ...EXAMPLE.filter((r) => r !== target),
          { ...target, amountPence: null, status },
        ]);
        expect(s.netProfit.pence, target.line).toBeNull();
        expect(s.netProfit.marginBp, target.line).toBeNull();
        expect(s.netProfit.state, target.line).toBe(status === "hidden" ? "hidden" : "incomplete");
        expect(s.agrees, target.line).toBe(false);
        expect(s.missing, target.line).toEqual(status === "hidden" ? [] : [target.line]);
      }
    },
  );

  it("does not trust an amount on a row that says it is missing, or a row without its amount", () => {
    const s = buildStatement([...without("rent"), row("shared", "rent", 5, "missing")]);
    expect(s.ebitda.state).toBe("incomplete");
    const t = buildStatement([...without("rent"), row("shared", "rent", null, "ok")]);
    expect(t.ebitda.state).toBe("incomplete");
  });

  it("hides the spa's profit but not GOP when the hidden wages come as one amount", () => {
    const hidden = [
      ...EXAMPLE.filter((r) => !(r.line === "wages" && (r.area === "spa" || r.area === "other"))),
      row("spa", "wages", null, "hidden"),
      row("other", "wages", null, "hidden"),
      row("all", "wages", 50_000),
    ];
    const s = buildStatement(hidden);
    expect(s.areas.spa.wages).toEqual({ pence: null, marginBp: null, state: "hidden" });
    expect(s.areas.spa.profit).toEqual({ pence: null, marginBp: null, state: "hidden" });
    expect(s.areas.spa.sales.pence).toBe(10_000_000);
    expect(s.areas.rooms.profit).toEqual(ok(720_000, 6_545));
    expect(s.gop).toEqual(ok(520_000, 2_600));
    expect(s.missing).toEqual([]);
  });

  it("hides GOP and everything below it when even the total is hidden, or nothing covers the hidden rows", () => {
    const spa = EXAMPLE.filter((r) => !(r.line === "wages" && r.area === "spa"));
    for (const rows of [
      [...spa, row("spa", "wages", null, "hidden"), row("all", "wages", null, "hidden")],
      [...spa, row("spa", "wages", null, "hidden")],
      // the total of another month or property does not cover it
      [
        ...spa,
        row("spa", "wages", null, "hidden"),
        row("all", "wages", 1, "ok", { month: "2026-07-01" }),
      ],
      [
        ...spa,
        row("spa", "wages", null, "hidden"),
        row("all", "wages", 1, "ok", { locationId: Q }),
      ],
    ]) {
      const s = buildStatement(rows);
      expect(s.gop.state).toBe("hidden");
      expect(s.netProfit.pence).toBeNull();
      expect(s.grossProfit.state).toBe("ok");
    }
    // one total for the whole business covers every property
    const whole = buildStatement([
      ...spa,
      row("spa", "wages", null, "hidden"),
      row("all", "wages", 45_000, "ok", { locationId: null }),
    ]);
    expect(whole.gop).toEqual(ok(520_000, 2_600));
  });

  it("gives margins of null, never 0%, when nothing was sold", () => {
    const s = buildStatement([row("shared", "energy", 100), row("shared", "rent", 50)]);
    expect(s.sales).toEqual({ pence: 0, marginBp: null, state: "ok" });
    expect(s.gop).toEqual({ pence: -10_000, marginBp: null, state: "ok" });
    expect(s.areas.spa.profit).toEqual({ pence: 0, marginBp: null, state: "ok" });
  });

  it("shows a loss as a negative amount and margin", () => {
    const s = buildStatement([row("spa", "sales_spa", 100), row("spa", "wages", 250)]);
    expect(s.areas.spa.profit).toEqual(ok(-150, -15_000));
    expect(s.gop).toEqual(ok(-150, -15_000));
  });

  it("marks what rests on an estimate", () => {
    const s = buildStatement([
      ...without("stock_food"),
      row("food_drink", "stock_food", 150_000, "estimate"),
    ]);
    expect(s.grossProfit).toEqual({ pence: 177_750_000, marginBp: 8_888, state: "estimate" });
    expect(s.areas.rooms.profit.state).toBe("ok");
    expect(s.netProfit.state).toBe("estimate");
  });

  it("adds one-off costs back in the adjusted line only, and never adds a memo", () => {
    const s = buildStatement([
      ...EXAMPLE,
      row("shared", "memo_one_off", 20_000),
      row("food_drink", "memo_waste", 9_999, "estimate"),
    ]);
    expect(s.ebitda).toEqual(ok(270_000, 1_350));
    expect(s.adjustedEbitda).toEqual(ok(290_000, 1_450));
    expect(s.netProfit).toEqual(ok(106_650, 533));
    expect(s.stockUsed.pence).toBe(22_250_000);
  });

  it("says nothing is known when there are no rows at all", () => {
    const s = buildStatement([]);
    expect(s.sales).toEqual({ pence: null, marginBp: null, state: "incomplete" });
    expect(s.netProfit.pence).toBeNull();
    expect(s.agrees).toBe(false);
  });
});

describe("marginBp", () => {
  it("rounds half away from zero, both ways", () => {
    expect(marginBp(1, 20_000)).toBe(1);
    expect(marginBp(-1, 20_000)).toBe(-1);
    expect(marginBp(0, 20_000)).toBe(0);
  });
  it("is null without sales or without an amount", () => {
    expect(marginBp(100, 0)).toBeNull();
    expect(marginBp(100, null)).toBeNull();
    expect(marginBp(null, 100)).toBeNull();
    expect(marginBp(100, -5)).toBeNull();
  });
});

describe("LINE_KEYS", () => {
  it("has every line of private.fin_lines, in the same order", () => {
    const sql = readFileSync("supabase/migrations/20270110100020_fin_setup.sql", "utf8");
    const seed = sql.slice(sql.indexOf("insert into private.fin_lines"));
    const rows = [
      ...seed.slice(0, seed.indexOf(";")).matchAll(/\('([a-z_]+)', '([a-z]+)', (\d+)\)/g),
    ].sort((a, b) => Number(a[3]) - Number(b[3]));
    expect(rows.map((r) => r[1])).toEqual(LINE_KEYS);
  });
});
