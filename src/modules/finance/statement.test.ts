import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import {
  buildStatement,
  HIDDEN_REASONS,
  LINE_KEYS,
  marginBp,
  NOTES,
  type FinRow,
} from "./statement";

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
    source: "bills",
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
    expect(s.purchases).toEqual(ok(222_500, 1_110));
    expect(s.grossProfit).toEqual(ok(1_777_500, 8_890));
    expect(s.areas.rooms.profit).toEqual(ok(720_000, 6_550));
    expect(s.areas.rooms.wages.pence).toBe(26_000_000);
    expect(s.areas.food_drink.profit).toEqual(ok(117_500, 1_570));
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
    expect(s.netProfit).toEqual(ok(106_650, 530));
    expect(s.ebitdaFromBottom).toEqual(s.ebitda);
    expect(s.agrees).toBe(true);
    expect(s.missing).toEqual([]);
  });

  it.each([-2_300, 900])(
    "counts £%i from selling something below EBITDA, from the top and from the bottom",
    (pounds) => {
      const s = buildStatement([...EXAMPLE, row("shared", "asset_sales", pounds)]);
      expect(s.ebitda).toEqual(ok(270_000, 1_350));
      expect(s.assetSales.pence).toBe(pounds * 100);
      expect(s.profitBeforeTax.pence).toBe((140_000 + pounds) * 100);
      expect(s.netProfit.pence).toBe((106_650 + pounds) * 100);
      expect(s.ebitdaFromBottom).toEqual(s.ebitda);
      expect(s.agrees).toBe(true);
    },
  );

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
    expect(s.agrees).toBeNull();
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
        expect(s.agrees, target.line).toBeNull();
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
    expect(s.areas.rooms.profit).toEqual(ok(720_000, 6_550));
    expect(s.gop).toEqual(ok(520_000, 2_600));
    expect(s.missing).toEqual([]);
  });

  it("one total of wages from accounts is not called an estimate from the clock", () => {
    const of = (source: string) =>
      buildStatement([
        row("spa", "sales_spa", 900),
        row("spa", "wages", null, "hidden"),
        { ...row("all", "wages", 400), source },
      ]);
    expect(of("accounts_combined").notes).not.toContain("employer_costs_assumed");
    expect(of("typed_combined").gop.pence).toBe(50_000);
    expect(of("pay_combined").notes).toContain("employer_costs_assumed");
  });
  it("without wage totals: sales, purchases, gross profit and other costs show; nothing with wages in it does", () => {
    const hide = (area: "spa" | "all") => ({
      ...row(area, "wages", null, "hidden"),
      source: "no_wage_totals",
    });
    const s = buildStatement([
      row("spa", "sales_spa", 900),
      row("food_drink", "stock_food", 100),
      row("shared", "energy", 50),
      hide("spa"),
      hide("all"),
    ]);
    expect([s.sales.pence, s.purchases.pence, s.grossProfit.pence]).toEqual([
      90_000, 10_000, 80_000,
    ]);
    for (const f of [s.areas.spa.wages, s.areas.spa.profit, s.gop, s.ebitdaBeforeRent, s.ebitda])
      expect(f).toEqual({ pence: null, marginBp: null, state: "hidden" });
    for (const f of [s.adjustedEbitda, s.profitBeforeTax, s.netProfit, s.ebitdaFromBottom])
      expect(f).toEqual({ pence: null, marginBp: null, state: "hidden" });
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
    // nor does one of the business itself
    const whole = buildStatement([
      ...spa,
      row("spa", "wages", null, "hidden"),
      row("all", "wages", 45_000, "ok", { locationId: null }),
    ]);
    expect(whole.gop.state).toBe("hidden");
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
    expect(s.grossProfit).toEqual({ pence: 177_750_000, marginBp: 8_890, state: "estimate" });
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
    expect(s.netProfit).toEqual(ok(106_650, 530));
    expect(s.purchases.pence).toBe(22_250_000);
  });

  it("says nothing is known when there are no rows at all", () => {
    const s = buildStatement([]);
    expect(s.sales).toEqual({ pence: null, marginBp: null, state: "incomplete" });
    expect(s.netProfit.pence).toBeNull();
    expect(s.agrees).toBeNull();
  });

  it("has no net profit until depreciation, interest and tax are entered or marked as none", () => {
    const s = buildStatement(without("depreciation", "interest_paid", "tax"));
    expect(s.ebitda).toEqual(ok(270_000, 1_350));
    for (const f of [s.depreciationAmortisation, s.interest, s.profitBeforeTax, s.tax]) {
      expect(f.state).toBe("incomplete");
    }
    expect(s.netProfit).toEqual({ pence: null, marginBp: null, state: "incomplete" });
    expect(s.missing).toEqual(["depreciation", "interest_paid", "tax"]);
    expect(s.agrees).toBeNull();

    const noTax = buildStatement(without("tax"));
    expect(noTax.profitBeforeTax).toEqual(ok(140_000, 700));
    expect(noTax.netProfit.state).toBe("incomplete");
    expect(noTax.missing).toEqual(["tax"]);

    const none = { locationId: null, source: "not_used" };
    const t = buildStatement([
      ...without("depreciation", "amortisation", "interest_paid", "tax"),
      row("shared", "depreciation", 0, "ok", none),
      row("shared", "interest_paid", 0, "ok", none),
      row("shared", "tax", 0, "ok", none),
    ]);
    expect(t.netProfit.pence).toBe(27_100_000);
    expect(t.missing).toEqual([]);
  });

  it("one property's answer is not the answer of the other", () => {
    const both = [...without("depreciation"), row("shared", "energy", 1, "ok", { locationId: Q })];
    const at = (locationId: string) =>
      row("shared", "depreciation", 0, "ok", { locationId, source: "not_used" });
    expect(buildStatement([...both, at(P)]).missing).toEqual(["depreciation"]);
    expect(buildStatement([...both, at(P)]).netProfit.state).toBe("incomplete");
    expect(buildStatement([...both, at(P), at(Q)]).missing).toEqual([]);
    // A property in use without a single row is known only from the set-up.
    const alone = [...without("depreciation"), at(P)];
    expect(buildStatement(alone).missing).toEqual([]);
    expect(buildStatement(alone, () => [P, Q]).missing).toEqual(["depreciation"]);
  });

  it("needs them in every month", () => {
    const s = buildStatement([
      ...EXAMPLE,
      ...without("tax").map((r) => ({ ...r, month: "2026-07-01" })),
    ]);
    expect(s.profitBeforeTax.pence).toBe(28_000_000);
    expect(s.netProfit.state).toBe("incomplete");
    expect(s.missing).toEqual(["tax"]);
  });

  it("disagrees when a row is on a line the statement above does not know", () => {
    const s = buildStatement([
      ...EXAMPLE,
      row("shared", "ground_rent" as FinRow["line"], 1_000, "ok"),
    ]);
    expect(s.ebitda.pence).toBe(27_000_000);
    expect(s.ebitdaFromBottom.pence).toBe(26_900_000);
    expect(s.agrees).toBe(false);
  });

  it("notes the assumptions behind the figures it shows", () => {
    expect(buildStatement(EXAMPLE).notes).toEqual(["purchases_not_stock_used"]);
    const s = buildStatement([
      row("rooms", "wages", 100, "estimate", { source: "clock_no_department" }),
      row("events", "sales_events", 100, "estimate", { source: "events_not_completed" }),
    ]);
    expect(s.notes).toEqual([
      "employer_costs_assumed",
      "employment_allowance_left_out",
      "events_not_completed",
    ]);
    const t = buildStatement([
      row("food_drink", "stock_food", 1, "estimate", { source: "stock_some_costs_missing" }),
      row("spa", "sales_spa", 1, "estimate", { source: "spa_not_completed" }),
      row("all", "wages", 1, "estimate", { source: "pay_combined" }),
    ]);
    expect(t.notes).toEqual(
      NOTES.filter((n) => n !== "events_not_completed" && n !== "before_costs_held_by_business"),
    );
  });
});

describe("costs held by the business", () => {
  const held = (line: FinRow["line"], over: Partial<FinRow> = {}) =>
    row("shared", line, null, "held_by_business", { source: "business_wide", ...over });

  it("says that a property's profit is before them, and counts nothing for them", () => {
    const s = buildStatement([...without("rent"), held("rent")]);
    expect(s.ebitda.pence).toBe(45_000_000);
    expect(s.ebitda.state).toBe("ok");
    expect(s.agrees).toBe(true);
    expect(s.missing).toEqual([]);
    expect(s.heldByBusiness).toEqual(["rent"]);
    expect(s.notes).toContain("before_costs_held_by_business");
  });

  it("also when the property pays a part itself", () => {
    const source = "bills_partly_held_by_business";
    const s = buildStatement([row("shared", "rent", 100, "ok", { source })]);
    expect(s.ebitda.pence).toBe(-10_000);
    expect(s.heldByBusiness).toEqual(["rent"]);
  });

  it("needs no note once the business's own cost is in the same statement and month", () => {
    const rent = { locationId: null };
    const s = buildStatement([
      ...without("rent"),
      held("rent"),
      row("shared", "rent", 9, "ok", rent),
    ]);
    expect(s.heldByBusiness).toEqual([]);
    expect(s.notes).not.toContain("before_costs_held_by_business");
    const other = buildStatement([
      held("rent"),
      row("shared", "rent", 9, "ok", { ...rent, month: "2026-07-01" }),
    ]);
    expect(other.heldByBusiness).toEqual(["rent"]);
  });

  it("has no margin or profit from a mark alone", () => {
    expect(buildStatement([held("rent")]).sales.pence).toBe(0);
    expect(buildStatement([row("rooms", "sales_rooms", null, "missing")]).heldByBusiness).toEqual(
      [],
    );
  });
});

describe("accounts that are not matched yet", () => {
  const accounts = EXAMPLE.map((r) => ({ ...r, locationId: null, source: "accounts" }));
  const open = (over: Partial<FinRow> = {}) =>
    row("shared", "accounts_not_matched", 1_000, "ok", {
      locationId: null,
      source: "accounts",
      ...over,
    });

  it("count in the net profit, which still agrees with the accounts", () => {
    const s = buildStatement([...accounts, open()]);
    expect(s.netProfit).toMatchObject({ pence: 105_650 * 100, state: "ok" });
  });
  it("leave every other figure open: they could belong to any of them", () => {
    const s = buildStatement([...accounts, open()]);
    for (const f of [s.sales, s.purchases, s.grossProfit, s.gop, s.ebitda, s.profitBeforeTax])
      expect(f).toEqual({ pence: null, marginBp: null, state: "incomplete" });
    expect(s.areas.rooms.profit.state).toBe("incomplete");
    expect(s.missing).toEqual(["accounts_not_matched"]);
    expect(s.agrees).toBeNull();
  });
  it("hide everything they could change from somebody who cannot see them", () => {
    const s = buildStatement([
      ...accounts,
      open({ amountPence: null, status: "hidden", source: "accounts_not_matched" }),
    ]);
    expect(s.netProfit).toMatchObject({ pence: null, state: "hidden" });
    expect(s.ebitda).toMatchObject({ pence: null, state: "hidden" });
  });
  it("are not there once each is matched; stock from the accounts is not called purchases", () => {
    const s = buildStatement(accounts);
    expect(s.agrees).toBe(true);
    expect(s.notes).toEqual([]);
  });
});

describe("labels", () => {
  it("has a message for every note and every reason pay is hidden", () => {
    expect(Object.keys(messages.finance.notes)).toEqual([...NOTES]);
    expect(Object.keys(messages.finance.hidden)).toEqual([...HIDDEN_REASONS]);
  });
  it("knows every reason the database gives", () => {
    const sql = ["060_fin_periods", "090_fin_budgets"]
      .map((f) => readFileSync(`supabase/migrations/20270110100${f}.sql`, "utf8"))
      .join();
    for (const reason of HIDDEN_REASONS) expect(sql).toContain(`'${reason}'`);
  });
});

describe("marginBp", () => {
  it("rounds half away from zero, both ways", () => {
    expect(marginBp(1, 2_000)).toBe(10);
    expect(marginBp(-1, 2_000)).toBe(-10);
    expect(marginBp(0, 20_000)).toBe(0);
  });
  it("rounds once, to the tenth that is shown", () => {
    // 14,899.67 ÷ 17,000 = 87.645…%: 87.6%, and not 87.65% first and then 87.7%
    expect(marginBp(1_489_967, 1_700_000)).toBe(8_760);
    expect(marginBp(-1_489_967, 1_700_000)).toBe(-8_760);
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
    ].map((m) => [m[1], Number(m[3]) * 10] as const);
    // Added later, with its place written out.
    const later = readFileSync("supabase/migrations/20270112100040_fin_assets.sql", "utf8");
    const [, key, sort] =
      /insert into private\.fin_lines .* values \('([a-z_]+)', '[a-z]+', (\d+)/.exec(later)!;
    expect(
      [...rows, [key, Number(sort)] as const].sort((a, b) => a[1] - b[1]).map((r) => r[0]),
    ).toEqual(LINE_KEYS);
  });
});
