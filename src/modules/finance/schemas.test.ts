import { describe, expect, it } from "vitest";
import {
  checkLinesSchema,
  joinSchema,
  billSchema,
  endCostSchema,
  lineSchema,
  regularCostSchema,
  salesSchema,
  sourceSchema,
  stepSchema,
  voidSchema,
  type FormValues,
} from "./schemas";

const ID = "7d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f";
const parse = (
  schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown; error?: unknown } },
  v: FormValues,
) => schema.safeParse(v);
const why = (
  schema: { safeParse: (v: unknown) => { error?: { issues: { message: string }[] } } },
  v: FormValues,
) => schema.safeParse(v).error?.issues[0]?.message;

const bill: FormValues = {
  id: "",
  locationId: ID,
  supplier: " City Energy ",
  reference: "INV-9",
  billDate: "2026-12-04",
  dueDate: "",
  line: "energy",
  area: "",
  from: "",
  to: "",
  net: "£6,980.00",
  vat: "",
  reason: "",
  note: "",
};

describe("a bill", () => {
  it("turns what was typed into what the database takes", () => {
    expect(billSchema.parse(bill)).toEqual({
      id: null,
      seen: null,
      company_id: null,
      location_id: ID,
      supplier_name: "City Energy",
      reference: "INV-9",
      bill_date: "2026-12-04",
      due_date: null,
      line: "energy",
      area: null,
      from_month: "2026-12-01",
      to_month: "2026-12-01",
      net_pence: 698_000,
      vat_pence: 0,
      is_credit: false,
      is_capital: false,
      one_off: false,
      one_off_reason: null,
      note: null,
      people: null,
    });
  });
  it("typed wages say how many people they are for; other costs never do", () => {
    const wages = { ...bill, line: "wages", area: "spa" };
    expect(billSchema.parse({ ...wages, people: " 12 " }).people).toBe(12);
    expect(billSchema.parse({ ...wages, people: "" }).people).toBeNull();
    expect(billSchema.parse({ ...bill, people: "12" }).people).toBeNull();
  });
  it("takes the whole business as no property", () => {
    expect(billSchema.parse({ ...bill, locationId: "business" }).location_id).toBeNull();
  });
  it("a bill needs a property or the whole business said out loud", () => {
    expect(why(billSchema, { ...bill, locationId: "" })).toBe("property");
  });
  it.each([
    [{ net: "" }, "amount"],
    [{ net: "0" }, "amount"],
    [{ net: "-5" }, "amount"],
    [{ net: "12,50" }, "amount"],
    [{ vat: "x" }, "vat"],
    [{ supplier: "A" }, "supplier"],
    [{ billDate: "2026-02-30" }, "billDate"],
    [{ billDate: "" }, "billDate"],
    [{ dueDate: "soon" }, "dueDate"],
    [{ line: "sales_rooms" }, "line"],
    [{ line: "memo_waste" }, "line"],
    // Agency staff are not typed on this screen yet.
    [{ line: "agency" }, "line"],
    [{ line: "wages", people: "0" }, "people"],
    [{ line: "wages", people: "2.5" }, "people"],
    [{ line: "wages", people: "ten" }, "people"],
    [{ from: "2026-12-01", to: "2026-11-01" }, "months"],
    [{ from: "2026-01-01", to: "2029-01-01" }, "months"],
    [{ from: "2026-01-15" }, "months"],
    [{ oneOff: "on", reason: "" }, "reason"],
  ] as [FormValues, string][])("refuses %o and says which part", (over, message) => {
    expect(why(billSchema, { ...bill, ...over })).toBe(message);
  });
  it("accepts 36 months, a credit note, CAPEX and a one-off with its reason", () => {
    const read = billSchema.parse({
      ...bill,
      from: "2026-01-01",
      to: "2028-12-01",
      credit: "on",
      capital: "on",
      oneOff: "on",
      reason: "Flood",
    });
    expect(read).toMatchObject({
      to_month: "2028-12-01",
      is_credit: true,
      is_capital: true,
      one_off: true,
      one_off_reason: "Flood",
    });
  });
  it("drops the reason when it is not a one-off", () => {
    expect(billSchema.parse({ ...bill, reason: "left over" }).one_off_reason).toBeNull();
  });
});

describe("what a bill is for", () => {
  const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
  it("sends its deliveries, its repair, or the credits that it closes", () => {
    const of = (more: object) => billSchema.parse({ ...bill, ...more });
    expect(of({ deliveries: JSON.stringify([a, b]) })).toMatchObject({ deliveries: [a, b] });
    expect(of({ deliveries: "[]" })).not.toHaveProperty("deliveries");
    expect(of({ repair: a })).toMatchObject({ repair: a });
    // A credit note is for no delivery, and a bill closes no credit.
    const credit = of({ credit: "on", deliveries: JSON.stringify([a]), closes: `["${b}"]` });
    expect(credit).toMatchObject({ closes: [b] });
    expect(credit).not.toHaveProperty("deliveries");
    expect(of({ closes: `["${b}"]` })).not.toHaveProperty("closes");
  });
  it("refuses what is no list of ids", () => {
    for (const v of ["x", '["x"]', "{}"])
      expect(joinSchema.safeParse({ bill: a, seen: "s", deliveries: v }).success).toBe(false);
  });
  it("takes a quantity with 3 places and a price with 4", () => {
    const lines = (quantity: string, unit_cost_exact: string) =>
      checkLinesSchema.safeParse({
        bill: a,
        seen: "s",
        lines: JSON.stringify([{ movement_id: b, quantity, unit_cost_exact }]),
      }).success;
    expect(lines("18.125", "650.0001")).toBe(true);
    for (const [q, p] of [
      ["-1", "650"],
      ["1.0001", "650"],
      ["1", ""],
      ["1e3", "650"],
    ])
      expect(lines(q, p)).toBe(false);
  });
});

describe("the other forms", () => {
  it("a monthly cost can have no last month", () => {
    const cost: FormValues = {
      id: "",
      locationId: ID,
      name: "Rent",
      line: "rent",
      area: "",
      net: "9500",
      from: "2026-01-01",
      to: "",
    };
    expect(regularCostSchema.parse(cost)).toMatchObject({
      name: "Rent",
      net_pence: 950_000,
      from_month: "2026-01-01",
      to_month: null,
    });
    expect(why(regularCostSchema, { ...cost, to: "2025-12-01" })).toBe("months");
    expect(why(regularCostSchema, { ...cost, line: "agency" })).toBe("line");
    expect(regularCostSchema.parse({ ...cost, line: "employer_costs", people: "6" })).toMatchObject(
      { line: "employer_costs", people: 6 },
    );
  });

  it("sales: empty is taken away, £0 is kept, and only what changed is sent", () => {
    const read = salesSchema.parse({
      locationId: ID,
      month: "2026-11-01",
      sales_rooms: "12,000",
      was_sales_rooms: "",
      sales_food_drink: "0",
      was_sales_food_drink: "",
      sales_events: "",
      was_sales_events: "500.00",
      sales_other: "80.00",
      was_sales_other: "80.00",
    });
    expect(read.changes).toEqual([
      { figure: "sales_rooms", pence: 1_200_000, was: null },
      { figure: "sales_food_drink", pence: 0, was: null },
      { figure: "sales_events", pence: null, was: 50_000 },
    ]);
    expect(why(salesSchema, { locationId: ID, month: "2026-11-01", sales_rooms: "a lot" })).toBe(
      "sales",
    );
    expect(why(salesSchema, { locationId: ID, month: "2026-11-02" })).toBe("month");
  });

  it("a source: from a month, for all time, or a day for a till", () => {
    const base: FormValues = { locationId: ID, figure: "sales_rooms", owner: "takings" };
    expect(sourceSchema.parse({ ...base, from: "", provider: "toast", day: "2026-06-15" })).toEqual(
      {
        location_id: ID,
        figure: "sales_rooms",
        owner: "takings",
        provider: "toast",
        from: "2026-06-15",
        confirm: false,
      },
    );
    expect(sourceSchema.parse({ ...base, from: "2026-06-01", confirm: "1" })).toMatchObject({
      from: "2026-06-01",
      provider: null,
      confirm: true,
    });
    // The day and the till belong to takings only.
    expect(
      sourceSchema.parse({
        ...base,
        owner: "typed",
        from: "",
        provider: "toast",
        day: "2026-06-15",
      }),
    ).toMatchObject({ from: null, provider: null });
    expect(sourceSchema.parse({ ...base, owner: "" }).owner).toBeNull();
    expect(parse(sourceSchema, { ...base, owner: "abacus" }).success).toBe(false);
    expect(parse(sourceSchema, { ...base, figure: "sales_lottery" }).success).toBe(false);
    expect(parse(sourceSchema, { ...base, provider: "mock_epos" }).success).toBe(false);
  });

  it("a cost line: the business itself cannot be covered by the business", () => {
    const base: FormValues = { locationId: ID, line: "rent", state: "business_wide", from: "" };
    expect(lineSchema.parse(base)).toEqual({
      location_id: ID,
      line: "rent",
      state: "business_wide",
      from: null,
      confirm: false,
    });
    expect(parse(lineSchema, { ...base, locationId: "business", line: "tax" }).success).toBe(false);
    expect(
      parse(lineSchema, { ...base, locationId: "business", line: "tax", state: "not_used" })
        .success,
    ).toBe(true);
    expect(parse(lineSchema, { ...base, line: "sales_rooms" }).success).toBe(false);
    // Pay: only whether both count
    for (const line of ["wages", "employer_costs", "agency"])
      expect(
        ["used", "both", "not_used", "business_wide"].map(
          (state) => parse(lineSchema, { ...base, line, state }).success,
        ),
      ).toEqual([true, true, false, false]);
  });

  it("each step sends its own answer and nothing else", () => {
    expect(stepSchema.parse({ step: "accounts", accountsIn: "sage", capex: "5" })).toEqual({
      step_done: "accounts",
      accounts_in: "sage",
    });
    expect(stepSchema.parse({ step: "figures", dataIn: "typed" })).toEqual({
      step_done: "figures",
      data_in: "typed",
    });
    expect(stepSchema.parse({ step: "year", yearStart: "4" })).toEqual({
      step_done: "year",
      year_start_month: 4,
    });
    expect(stepSchema.parse({ step: "day", dayEnds: "05:00" })).toEqual({
      step_done: "day",
      day_ends_at: "05:00",
    });
    expect(stepSchema.parse({ step: "capex", capex: "" })).toEqual({
      step_done: "capex",
      capex_min_pence: null,
    });
    expect(stepSchema.parse({ step: "people" })).toEqual({ step_done: "people" });
    // The first screens: choices that have an answer already, so no question is ticked off.
    expect(
      stepSchema.parse({
        step: "overview",
        needsFrom: "500",
        shared: "on",
        [`view:${ID}`]: "week",
        "view:x": "week",
      }),
    ).toEqual({
      needs_you_from_pence: 50_000,
      site_profit_leaves_out: ["shared"],
      first_views: { [ID]: "week" },
    });
    expect(stepSchema.parse({ step: "overview", needsFrom: "0", [`view:${ID}`]: "" })).toEqual({
      needs_you_from_pence: 0,
      site_profit_leaves_out: [],
      first_views: {},
    });
    for (const needsFrom of ["", "-1", "1000001"])
      expect(why(stepSchema, { step: "overview", needsFrom })).toBe("needsFrom");
    expect(
      stepSchema.safeParse({ step: "overview", needsFrom: "1", [`view:${ID}`]: "all" }).success,
    ).toBe(false);
    expect(why(stepSchema, { step: "accounts", accountsIn: "" })).toBe("accountsIn");
    expect(why(stepSchema, { step: "year", yearStart: "13" })).toBe("yearStart");
    expect(why(stepSchema, { step: "day", dayEnds: "25:00" })).toBe("dayEnds");
    expect(why(stepSchema, { step: "capex", capex: "lots" })).toBe("capex");
    // Never fewer than five people; the database also refuses less than what is saved.
    expect(stepSchema.parse({ step: "pay", minPay: "8" })).toEqual({
      step_done: "pay",
      min_pay_group: 8,
    });
    expect(stepSchema.parse({ step: "pay", minPay: "8", pension: "4.5" })).toMatchObject({
      pension_bp: 450,
    });
    for (const pension of ["", "x", "101"])
      expect(why(stepSchema, { step: "pay", minPay: "8", pension })).toBe("percent");
    for (const minPay of ["4", "", "5.5", "1001"])
      expect(why(stepSchema, { step: "pay", minPay })).toBe("minPay");
  });

  it("voiding needs a reason, ending needs a month", () => {
    expect(why(voidSchema, { id: ID, reason: " " })).toBe("voidReason");
    expect(voidSchema.parse({ id: ID, reason: "Entered twice" }).reason).toBe("Entered twice");
    expect(why(endCostSchema, { id: ID, lastMonth: "" })).toBe("lastMonth");
  });
});
