import { describe, expect, it } from "vitest";
import { bankingSchema, daySchema, paidOutSchema } from "./day-schemas";

const location = "11111111-1111-4111-8111-111111111111";
const till = "22222222-2222-4222-8222-222222222222";
const at = { location, day: "2026-11-13", version: "3" };
const words = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.error?.issues.map((i) => i.message);
const read = (v: Record<string, unknown>) => daySchema.safeParse({ ...at, ...v });

describe("daySchema", () => {
  it("reads sales in pence; an empty box is not entered and £0 is an amount", () => {
    const sales = {
      what: "sales",
      net_food_drink: "6,250",
      vat_food_drink: "1250.00",
      food_food_drink: "4150",
      drink_food_drink: "2100",
      net_rooms: "",
      vat_rooms: "",
      net_other: "0",
      vat_other: "",
    };
    expect(read(sales).data).toMatchObject({
      version: 3,
      payload: {
        sales: {
          food_drink: {
            net_pence: 625_000,
            vat_pence: 125_000,
            food_pence: 415_000,
            drink_pence: 210_000,
          },
          rooms: { net_pence: null, vat_pence: null },
          other: { net_pence: 0, vat_pence: null },
        },
      },
    });
  });

  it("leaves the net amount of a connected till alone: only its VAT was asked", () => {
    expect(read({ what: "sales", vat_rooms: "80" }).data?.payload).toEqual({
      sales: { rooms: { vat_pence: 8_000 } },
    });
  });

  it("says what the page showed, so that an amount changed since is not put back", () => {
    const sales = { what: "sales", net_rooms: "4,600", was_rooms: "400000", net_other: "" };
    expect(read({ ...sales, was_other: "" }).data?.payload).toEqual({
      sales: {
        rooms: { net_pence: 460_000, was_pence: 400_000 },
        other: { net_pence: null, was_pence: null },
      },
    });
  });

  it("says why a till that was put away was not used, and takes it back when it is emptied", () => {
    const unused = { what: "unused", [`unused_${till}`]: " The bar was shut " };
    expect(read(unused).data?.payload).toEqual({
      not_used: [{ till_id: till, reason: "The bar was shut" }],
    });
    expect(read({ ...unused, [`unused_${till}`]: "" }).data?.payload).toEqual({
      not_used: [{ till_id: till, reason: null }],
    });
    expect(words(read({ ...unused, [`unused_${till}`]: "x" }))).toEqual(["dayReason"]);
  });

  it("reads the till reports, where refunds can be more than sales", () => {
    const reports = {
      what: "reports",
      [`cash_${till}`]: "851.50",
      [`card_${till}`]: "-12.50",
      pay_voucher: "",
      pay_guest_account: "780",
    };
    expect(read(reports).data?.payload).toEqual({
      payments: [
        { kind: "cash", till_id: till, pence: 85_150 },
        { kind: "card", till_id: till, pence: -1_250 },
        { kind: "guest_account", pence: 78_000 },
      ],
    });
  });

  it("sends the money that is no sale, and the event payments that were ticked", () => {
    const other = {
      what: "other",
      other_tips: "310",
      other_vouchers_sold: "",
      other_other: "5",
      what_other: "Found cash",
      [`event_${till}`]: "on",
    };
    expect(read(other).data?.payload).toEqual({
      other: [
        { kind: "tips", pence: 31_000 },
        { kind: "other", pence: 500, what: "Found cash" },
      ],
      events: [till],
    });
    expect(read({ what: "other" }).data?.payload).toEqual({ other: [], events: [] });
  });

  it("sends each reason to its till, and the one for the reports without a till", () => {
    const reasons = {
      what: "reasons",
      [`reason_${till}`]: " Wrong change ",
      reason_day: "Tested the till",
    };
    expect(read(reasons).data?.payload).toEqual({
      reasons: [{ till_id: till, reason: "Wrong change" }, { reason: "Tested the till" }],
    });
  });

  it("refuses what cannot be read, in its own words", () => {
    expect(words(read({ what: "sales", net_rooms: "12,50" }))).toEqual(["dayAmount"]);
    expect(words(read({ what: "sales", net_rooms: "-5" }))).toEqual(["dayAmount"]);
    expect(words(read({ what: "reports", pay_voucher: "x" }))).toEqual(["dayAmount"]);
    expect(words(read({ what: "reasons", reason_day: "x" }))).toEqual(["dayReason"]);
    expect(read({ what: "sales", net_bitcoin: "5" }).data?.payload).toEqual({ sales: {} });
    expect(read({ what: "sales", day: "2026-02-30" }).success).toBe(false);
  });
});

describe("bankingSchema and paidOutSchema", () => {
  it("needs a day and an amount above £0", () => {
    const bank = (v: object) => bankingSchema.safeParse({ location, ...v });
    expect(bank({ on: "2026-11-16", amount: "1,815", reference: "" }).data).toMatchObject({
      pence: 181_500,
      reference: null,
    });
    expect(words(bank({ on: "2026-11-16", amount: "0" }))).toEqual(["banked"]);
  });

  it("takes the VAT out of what was paid, and refuses more VAT than that", () => {
    const bill = { id: till, pence: "4500", supplier: "Corner shop", line: "stock_food" };
    const read = (v: object) => paidOutSchema.safeParse({ ...bill, area: "food_drink", ...v });
    expect(read({ vat: "" }).data?.bill).toEqual({
      supplier_name: "Corner shop",
      line: "stock_food",
      area: "food_drink",
      net_pence: 4_500,
      vat_pence: 0,
    });
    expect(read({ vat: "7.50" }).data?.bill).toMatchObject({ net_pence: 3_750, vat_pence: 750 });
    expect(words(read({ vat: "45" }))).toEqual(["paidOutVat"]);
  });
});
