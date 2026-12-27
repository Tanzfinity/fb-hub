import { describe, expect, it } from "vitest";
import {
  assetSchema,
  capexCheckSchema,
  goneSchema,
  moneySchema,
  moveSchema,
  orderSchema,
  purchaseSchema,
} from "./purchase-schemas";

const ID = "6f2d8d0e-5b0c-4a53-9d5e-0d6c1a2b3c4d";
const problem = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.success ? null : r.error!.issues[0].message;

const ask = {
  locationId: ID,
  name: "Combination oven",
  area: "food_drink",
  kind: "saving",
  reason: "The old one breaks down",
  plannedMonth: "2027-05-01",
  cost: "14,000",
  yearly: "4,000",
  lasting: "yes",
  whole: "yes",
  better: "yes",
  back: "no",
  half: "no",
  repairReason: "A whole new oven",
};

describe("purchaseSchema", () => {
  it("turns what was typed into the purchase", () => {
    expect(purchaseSchema.parse({ ...ask, lifeYears: "10", contingency: "500" })).toMatchObject({
      location_id: ID,
      name: "Combination oven",
      planned_month: "2027-05-01",
      cost_pence: 1_400_000,
      contingency_pence: 50_000,
      yearly_benefit_pence: 400_000,
      life_months: 120,
      repair_answers: { lasting: true, whole: true, better: true, back: false, half: false },
      quotes: [],
    });
  });
  it("a draft can leave the questions about a repair, but not half of them", () => {
    const { lasting, whole, better, back, half, ...rest } = ask;
    void [lasting, whole, better, back, half];
    expect(purchaseSchema.parse(rest).repair_answers).toBeNull();
    expect(problem(purchaseSchema.safeParse({ ...rest, whole: "yes" }))).toBe("repairAll");
  });
  it("what it brings in counts only for something that saves or earns", () => {
    const safety = purchaseSchema.parse({ ...ask, kind: "safety" });
    expect(safety.yearly_benefit_pence).toBeNull();
    expect(safety.benefit_how).toBeNull();
  });
  it("reads the quotes, and leaves out the empty lines", () => {
    const quotes = (list: unknown) => ({ ...ask, quotes: JSON.stringify(list) });
    expect(
      purchaseSchema.parse(
        quotes([
          { supplier: "Builder A", amount: "26,500", note: "Includes making good", chosen: true },
          { supplier: "", amount: "", note: "", chosen: false },
        ]),
      ).quotes,
    ).toEqual([
      {
        supplier_name: "Builder A",
        net_pence: 2_650_000,
        note: "Includes making good",
        chosen: true,
      },
    ]);
    expect(problem(purchaseSchema.safeParse(quotes([{ supplier: "Builder A", amount: "" }])))).toBe(
      "quotes",
    );
    expect(problem(purchaseSchema.safeParse({ ...ask, quotes: "[" }))).toBe("quotes");
  });
  it.each([
    [{ name: " " }, "purchaseName"],
    [{ kind: "other" }, "purchaseKind"],
    [{ cost: "0" }, "purchaseCost"],
    [{ cost: "" }, "purchaseCost"],
    [{ plannedMonth: "2027-05-02" }, "purchaseMonth"],
    [{ lifeYears: "51" }, "life"],
  ])("refuses %j", (change, message) =>
    expect(problem(purchaseSchema.safeParse({ ...ask, ...change }))).toBe(message),
  );
});

describe("the steps", () => {
  it("a refusal and a cancellation need a reason", () => {
    expect(problem(moveSchema.safeParse({ id: ID, seen: "3", to: "refused", reason: " " }))).toBe(
      "purchaseWhy",
    );
    expect(moveSchema.parse({ id: ID, seen: "3", to: "approved" })).toMatchObject({
      seen: 3,
      reason: null,
      confirm: false,
    });
  });
  it("an order has a supplier, an amount and a day", () => {
    const order = {
      id: ID,
      seen: "3",
      supplier: "Builder A",
      net: "17,000",
      orderedOn: "2027-06-02",
    };
    expect(orderSchema.parse(order)).toMatchObject({ net: 1_700_000, vat: 0, payOn: null });
    expect(problem(orderSchema.safeParse({ ...order, net: "" }))).toBe("amount");
  });
  it("still needed can go back to nothing typed", () => {
    expect(moneySchema.parse({ id: ID, seen: "1", amount: "" }).amount).toBeNull();
    expect(moneySchema.parse({ id: ID, seen: "1", amount: "0" }).amount).toBe(0);
  });
});

describe("what the business owns", () => {
  const item = {
    locationId: "business",
    name: "Boiler",
    inUseFrom: "2027-03-01",
    cost: "24,000",
    lifeYears: "2.5",
  };
  it("takes a life in years, also half ones", () => {
    expect(assetSchema.parse(item)).toMatchObject({
      location_id: null,
      cost_pence: 2_400_000,
      end_value_pence: 0,
      life_months: 30,
      written_down_pence: null,
      intangible: false,
    });
    expect(problem(assetSchema.safeParse({ ...item, lifeYears: "" }))).toBe("life");
    expect(problem(assetSchema.safeParse({ ...item, endValue: "24,001" }))).toBe("endValue");
  });
  it("sold needs what was received", () => {
    const gone = { id: ID, seen: "x", on: "2027-08-01" };
    expect(problem(goneSchema.safeParse({ ...gone, how: "sold", sold: "" }))).toBe("sold");
    expect(goneSchema.parse({ ...gone, how: "lost", sold: "5" }).sold).toBeNull();
  });
  it("the four amounts of the accounts can be £0, not empty", () => {
    const four = {
      company: ID,
      year: "2027-01-01",
      opening: "0",
      closing: "1",
      depreciation: "0",
      gone: "0",
    };
    expect(capexCheckSchema.parse(four)).toMatchObject({ opening: 0, closing: 100 });
    expect(problem(capexCheckSchema.safeParse({ ...four, gone: "" }))).toBe("fourAmounts");
  });
});
