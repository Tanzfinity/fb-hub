import { describe, expect, it } from "vitest";
import type { ModuleKey } from "@/core/modules";
import {
  areaChoices,
  billLines,
  costLines,
  lineStateAt,
  locationsFor,
  locationsIn,
  nextStep,
  ownerChoices,
  payLines,
  parseStops,
  setupSteps,
  sourceAt,
  type FinanceLocation,
  type FinanceSetup,
} from "./setup";

const location = (over: Partial<FinanceLocation> = {}): FinanceLocation => ({
  id: "l1",
  name: "Oakmere House",
  company_id: "c1",
  not_used: [],
  business_wide: [],
  line_choices: [],
  sources: {},
  choices: [],
  providers: [],
  ...over,
});
const setup = (over: Partial<FinanceSetup["settings"]> = {}, whole = true): FinanceSetup => ({
  whole_business: whole,
  sees_pay: true,
  settings: {
    accounts_in: null,
    data_in: "typed",
    year_start_month: 1,
    day_ends_at: "05:00",
    capex_min_pence: null,
    min_pay_group: 5,
    pension_bp: 300,
    needs_you_from_pence: 25_000,
    site_profit_leaves_out: ["property"],
    first_views: {},
    payments_from: null,
    assets_from: null,
    set_up_at: null,
    steps_done: [],
    ...over,
  },
  companies: [],
  line_choices: [],
  months_ahead: 36,
  locations: [location()],
  closed_locations: [],
  lines: [
    { key: "sales_rooms", section: "sales", by_area: true, needed: false },
    { key: "stock_food", section: "stock", by_area: true, needed: false },
    { key: "wages", section: "wages", by_area: true, needed: true },
    { key: "laundry", section: "direct", by_area: true, needed: false },
    { key: "rent", section: "property", by_area: false, needed: true },
    { key: "tax", section: "below", by_area: false, needed: false },
  ],
});

describe("the steps", () => {
  it("asks everything of someone who covers the whole business", () => {
    expect(setupSteps(setup())).toEqual([
      "accounts",
      "figures",
      "year",
      "day",
      "sources",
      "costs",
      "capex",
      "pay",
      "people",
    ]);
  });
  it("asks a manager of one property only what belongs to a property", () => {
    expect(setupSteps(setup({}, false))).toEqual(["sources", "costs"]);
  });
  it("continues at the first step nobody has answered, whatever the order", () => {
    expect(nextStep(setup())).toBe("accounts");
    expect(nextStep(setup({ steps_done: ["accounts", "year"] }))).toBe("figures");
    expect(nextStep(setup({ steps_done: [...setupSteps(setup())] }))).toBeNull();
  });
});

describe("who counts a figure", () => {
  const rows = [
    { figure: "stock", from_day: "2000-01-01", owner: "bills", provider: null },
    { figure: "stock", from_day: "2026-06-01", owner: "stock", provider: null },
    { figure: "sales_rooms", from_day: "2026-06-15", owner: "takings", provider: "toast" },
  ] as FinanceLocation["choices"];
  it("takes the latest choice that has started", () => {
    const l = location({ choices: rows });
    expect(sourceAt(l, "stock", "2026-05-01")?.owner).toBe("bills");
    expect(sourceAt(l, "stock", "2026-06-01")?.owner).toBe("stock");
    expect(sourceAt(l, "sales_rooms", "2026-06-01")).toBeNull();
    expect(sourceAt(l, "sales_other", "2026-06-01")).toBeNull();
  });
  it("offers only what the business has, and what is chosen now", () => {
    const on = (...m: ModuleKey[]) => new Set<ModuleKey>(m);
    expect(ownerChoices("sales_events", on("rota", "events"))).toEqual([
      "takings",
      "events",
      "typed",
      "none",
    ]);
    expect(ownerChoices("sales_spa", on())).toEqual(["typed", "none"]);
    expect(ownerChoices("stock", on())).toEqual(["bills", "none"]);
    expect(ownerChoices("stock", on(), "stock")).toEqual(["stock", "bills", "none"]);
    // clocked wages need both
    expect(ownerChoices("wages", on("time_attendance"))).toEqual(["bills", "none"]);
    expect(ownerChoices("wages", on("time_attendance", "hr_pay"))).toEqual([
      "clock",
      "bills",
      "none",
    ]);
  });
});

describe("cost lines", () => {
  it("a state starts in its month and the months before are 'used'", () => {
    const choices = [
      { line: "rent", from_month: "2026-04-01", state: "business_wide" as const },
      { line: "rent", from_month: "2026-08-01", state: "not_used" as const },
    ];
    expect(lineStateAt(choices, "rent", "2026-03-01")).toBe("used");
    expect(lineStateAt(choices, "rent", "2026-05-01")).toBe("business_wide");
    expect(lineStateAt(choices, "rent", "2026-09-01")).toBe("not_used");
    expect(lineStateAt(choices, "energy", "2026-09-01")).toBe("used");
  });
  it("never offers sales or pay, and keeps the costs below EBITDA for the whole business", () => {
    expect(costLines(setup()).map((l) => l.key)).toEqual(["stock_food", "laundry", "rent", "tax"]);
    expect(costLines(setup({}, false)).map((l) => l.key)).toEqual([
      "stock_food",
      "laundry",
      "rent",
    ]);
  });
  it("wages go on a bill or a monthly cost only for somebody who sees pay, and agency staff never", () => {
    const pay = ["wages", "employer_costs", "agency"].map((key) => ({
      key,
      section: "wages",
      by_area: true,
      needed: false,
    }));
    const s = {
      ...setup(),
      lines: [...setup().lines.filter((l) => l.section !== "wages"), ...pay],
    };
    const keys = (sees_pay: boolean) => billLines({ ...s, sees_pay }).map((l) => l.key);
    expect(keys(false)).toEqual(costLines(s).map((l) => l.key));
    expect(keys(true)).toEqual([...costLines(s).map((l) => l.key), "wages", "employer_costs"]);
  });
  it("offers the pay lines in the set-up of a property only to somebody who sees pay", () => {
    const pay = [
      { key: "wages", section: "wages", by_area: true, needed: true },
      { key: "agency", section: "wages", by_area: true, needed: false },
    ];
    const s = { ...setup(), lines: [...setup().lines, ...pay] };
    expect(payLines(s).map((l) => l.key)).toContain("wages");
    expect(payLines(s).map((l) => l.key)).toContain("agency");
    expect(payLines(s).every((l) => l.section === "wages")).toBe(true);
    expect(payLines({ ...s, sees_pay: false })).toEqual([]);
  });
  it("asks for the part of the business only where a line has one", () => {
    expect(areaChoices(true)).toContain("food_drink");
    expect(areaChoices(false)).toEqual(["shared"]);
  });
});

describe("closed properties", () => {
  const closed = { ...location({ id: "l2", name: "Old Mill" }), last_month: "2026-10-01" };
  const s: FinanceSetup = { ...setup(), closed_locations: [closed] };
  it("count up to their last month, after the open ones", () => {
    expect(locationsIn(s, "2026-10-01").map((l) => l.id)).toEqual(["l1", "l2"]);
    expect(locationsIn(s, "2026-11-01").map((l) => l.id)).toEqual(["l1"]);
  });
  it("are in a list only when the address asks for one", () => {
    expect(locationsFor(s, undefined).map((l) => l.id)).toEqual(["l1"]);
    expect(locationsFor(s, "l2").map((l) => l.id)).toEqual(["l1", "l2"]);
  });
});

describe("parseStops", () => {
  const detail = JSON.stringify({
    bills: [
      {
        id: "b",
        name: "Harbour Fish",
        reference: "4471",
        line: "stock_food",
        from_month: "2026-11-01",
        to_month: "2026-12-01",
      },
    ],
    regular_costs: [
      { id: "r", name: "Fruit box", line: "stock_food", from_month: "2026-01-01", to_month: null },
    ],
    sales_months: ["2026-11-01"],
    more: 3,
    pay_costs: false,
  });
  it("reads the list the database sends", () => {
    expect(parseStops({ code: "22023", details: detail })).toMatchObject({
      bills: [{ name: "Harbour Fish" }],
      regular_costs: [{ to_month: null }],
      sales_months: ["2026-11-01"],
      more: 3,
      later: [],
    });
  });
  it("reads the choices with a later start, with or without amounts", () => {
    const later = [{ from: "2026-06-01", choice: "stock", provider: null }];
    expect(parseStops({ code: "22023", details: JSON.stringify({ later }) })).toMatchObject({
      bills: [],
      later: [{ from: "2026-06-01", choice: "stock" }],
    });
  });
  it("is null for every other refusal", () => {
    expect(parseStops({ code: "22023", details: "" })).toBeNull();
    expect(parseStops({ code: "22023", details: "Not JSON" })).toBeNull();
    expect(parseStops({ code: "22023", details: "{}" })).toBeNull();
    expect(parseStops({ code: "42501", details: detail })).toBeNull();
  });
});
