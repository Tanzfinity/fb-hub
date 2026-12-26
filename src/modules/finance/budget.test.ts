import { describe, expect, it } from "vitest";
import {
  applyRise,
  budgetRows,
  choiceOf,
  daysIn,
  linesOf,
  linesToAdd,
  riseOf,
  salesFromDrivers,
  shareOfSales,
  spreadYear,
  sumOf,
  whyHidden,
  yearMonths,
  yearName,
  type BudgetLine,
} from "./budget";
import { buildView, findRow } from "./profit-loss";

const months = yearMonths("2027-01-01");

describe("what drives sales", () => {
  // The same numbers as B6 of supabase/tests/fin_budgets_test.sql.
  it("rooms × nights × share × rate, rounded once, with the extra night of a leap year", () => {
    const rooms = { rooms_available: 40, rooms_sold_bp: 7_250, room_rate: 9_555 };
    // 40 × 29 = 1,160 nights, 72.5% = 841 sold, × £95.55 = £80,357.55
    expect(salesFromDrivers("sales_rooms", rooms, "2028-02-01")).toBe(8_035_755);
    // 40 × 28 = 1,120 nights, 812 sold = £77,586.60
    expect(salesFromDrivers("sales_rooms", rooms, "2027-02-01")).toBe(7_758_660);
    // 7 × 31 × 33.33% × £101.01 = £7,305.659…
    expect(
      salesFromDrivers(
        "sales_rooms",
        { rooms_available: 7, rooms_sold_bp: 3_333, room_rate: 10_101 },
        "2028-03-01",
      ),
    ).toBe(730_566);
    expect([daysIn("2028-02-01"), daysIn("2100-02-01"), daysIn("2027-12-01")]).toEqual([
      29, 28, 31,
    ]);
  });
  it("covers, events and treatments", () => {
    expect(
      salesFromDrivers("sales_food_drink", { covers: 100, spend_per_head: 1_850 }, months[0]),
    ).toBe(185_000);
    expect(salesFromDrivers("sales_events", { events: 3, value_per_event: 0 }, months[0])).toBe(0);
    expect(
      salesFromDrivers("sales_spa", { treatments: 7, value_per_treatment: 6_333 }, months[0]),
    ).toBe(44_331);
  });
  it("is not known, and not £0, while one of them is empty", () => {
    expect(salesFromDrivers("sales_food_drink", { covers: 100 }, months[0])).toBeNull();
    expect(
      salesFromDrivers("sales_events", { events: null, value_per_event: 5 }, months[0]),
    ).toBeNull();
  });
});

describe("rises, shares and spreading", () => {
  it("starts a rise in its month and rounds each month for itself, half away from zero", () => {
    const rise = applyRise(Array(12).fill(100_001), 400, 3);
    expect(rise.slice(2, 5)).toEqual([100_001, 104_001, 104_001]);
    expect(applyRise([50, -50, null, 150], 100, 0)).toEqual([51, -51, null, 152]);
    expect(applyRise([50], 0, 0)).toEqual([50]);
  });
  it("takes a share of sales, and none of sales that are not known", () => {
    expect(shareOfSales(1_000_001, 2_850)).toBe(285_000);
    expect(shareOfSales(null, 2_850)).toBeNull();
    expect(shareOfSales(5_000, 1)).toBe(1); // 0.5 of a penny
  });
  it("twelve months add up to the year exactly", () => {
    for (const year of [0, 1, 11, 100, 1_000_003, 99_999_999_999, -7]) {
      const list = spreadYear(year);
      expect(list).toHaveLength(12);
      expect(sumOf(list)).toBe(year);
      expect(Math.max(...list) - Math.min(...list)).toBeLessThanOrEqual(1);
    }
    expect(sumOf([1, null, 2])).toBeNull();
  });
  it("adds the pay rise to wages only, and no rise to rent, agency or sales", () => {
    expect(
      (["wages", "energy", "stock_food", "admin", "rent", "agency", "sales_rooms"] as const).map(
        riseOf,
      ),
    ).toEqual(["pay_rise", "energy_rise", "price_rise", "price_rise", null, null, null]);
  });
  it("names a year by its first month", () => {
    expect([yearName("2027-01-01"), yearName("2027-04-01"), yearName("2099-10-01")]).toEqual([
      "2027",
      "2027/28",
      "2099/00",
    ]);
    expect(yearMonths("2027-04-01").at(-1)).toBe("2028-03-01");
  });
});

const line = (over: Partial<BudgetLine>, month = 0): BudgetLine => ({
  area: "shared",
  line: "rent",
  month: months[month],
  amount_pence: 100,
  base_pence: 100,
  status: "ok",
  source: "budget",
  how: "typed",
  share_bp: null,
  revision: 3,
  mine: false,
  ...over,
});
const year = (over: Partial<BudgetLine>) => months.map((_, i) => line(over, i));

describe("a budget as a profit and loss", () => {
  const view = (lines: BudgetLine[], seesPay = false) =>
    buildView(budgetRows(lines, "a"), { place: "a", seesPay, inUse: () => ["a"] });
  const sales = year({ area: "rooms", line: "sales_rooms", amount_pence: 1_000_000 });
  const rent = year({ amount_pence: 100_000 });

  it("the year is the sum of its months, down to EBITDA", () => {
    const ebitda = findRow(view([...sales, ...rent]), "ebitda")!.cell;
    expect([ebitda.pence, ebitda.marginBp]).toEqual([10_800_000, 9_000]);
  });
  it("hidden wages hide every figure that holds them, and no amount is left to work them out", () => {
    const wages = year({
      line: "wages",
      amount_pence: null,
      base_pence: null,
      status: "hidden",
      source: "no_wage_totals",
    });
    const v = view([...sales, ...rent, ...wages]);
    for (const key of ["pay", "gop", "ebitda"])
      expect(findRow(v, key)!.cell).toMatchObject({ pence: null, marginBp: null, word: "hidden" });
    expect(findRow(v, "sales")!.cell.pence).toBe(12_000_000);
  });
  it("a month that is not filled in leaves the year open, never £0", () => {
    const gap = rent.map((r, i) =>
      i === 4 ? { ...r, amount_pence: null, status: "missing" as const } : r,
    );
    expect(findRow(view([...sales, ...gap]), "ebitda")!.cell).toMatchObject({
      pence: null,
      word: "incomplete",
      missing: ["rent"],
    });
  });
});

describe("choosing between budgets", () => {
  it("starts with what differs, because a phone cuts the rest off", () => {
    const head = { name: "Budget 2027, expected", year_start: "2027-01-01" };
    const choices = [
      choiceOf({ ...head, version: 1 }, "Oakmere House", "Replaced"),
      choiceOf({ ...head, version: 2 }, "Oakmere House", "Approved"),
      choiceOf({ ...head, version: 1 }, "Oakmere Brasserie", "Approved"),
      choiceOf({ ...head, version: 1, year_start: "2026-01-01" }, "Oakmere House", "Approved"),
    ];
    expect(choices[1]).toBe("2027 v2, Oakmere House, Approved: Budget 2027, expected");
    // about what fits at 360 px
    expect(new Set(choices.map((c) => c.slice(0, 22))).size).toBe(4);
  });
});

describe("what the page passes on and explains", () => {
  const row = (area: BudgetLine["area"], revision: number | null, source = "budget") =>
    ({ area, revision, source, status: source === "budget" ? "ok" : "hidden" }) as BudgetLine;
  it("the profit and loss reads what the business pays itself as shared", () => {
    const [r] = budgetRows([{ ...row("rooms", 1), area: "business", month: "2027-01-01" }], null);
    expect(r.area).toBe("shared");
  });
  it("only the lines that the business was asked for can be added as its own", () => {
    const lines = [{ key: "it", section: "shared", by_area: false }];
    const o = { areas: ["shared"] as const, whole: true };
    expect(linesToAdd([], lines, o)).toEqual([{ area: "shared", line: "it" }]);
    expect(linesToAdd([], lines, { ...o, own: ["it"] })).toContainEqual({
      area: "business",
      line: "it",
    });
  });
  it("each reason for hidden wages once", () => {
    expect(
      whyHidden([
        row("rooms", 1, "budget_not_approved"),
        row("spa", 1, "budget_not_approved"),
        row("shared", 1),
      ]),
    ).toEqual(["budget_not_approved"]);
  });
});

describe("the lines of a budget", () => {
  it("puts twelve months together, with the newest revision and the gaps", () => {
    const list = year({}).map((l, i) =>
      i === 2 ? { ...l, amount_pence: null, status: "missing" as const, revision: 9 } : l,
    );
    const total = line({ area: "all", line: "wages" });
    const [one, ...rest] = linesOf({ lines: [...list, total] });
    expect(rest).toEqual([]);
    expect(one).toMatchObject({
      area: "shared",
      line: "rent",
      seen: 9,
      year: null,
      hidden: false,
      gaps: [months[2]],
    });
    expect(linesOf({ lines: year({}) })[0].year).toBe(1_200);
  });
  it("offers what is not there yet, in the parts that this person has", () => {
    const lines = [
      { key: "sales_rooms", section: "sales", by_area: true },
      { key: "laundry", section: "direct", by_area: true },
      { key: "rent", section: "property", by_area: false },
      { key: "tax", section: "below", by_area: false },
      { key: "memo_waste", section: "memo", by_area: true },
    ];
    expect(
      linesToAdd([{ area: "rooms", line: "laundry" }], lines, {
        areas: ["rooms", "shared"],
        whole: false,
      }),
    ).toEqual([
      { area: "rooms", line: "sales_rooms" },
      { area: "shared", line: "laundry" },
      { area: "shared", line: "rent" },
    ]);
    expect(linesToAdd([], lines, { areas: ["spa"], whole: false })).toEqual([
      { area: "spa", line: "laundry" },
    ]);
  });
});
