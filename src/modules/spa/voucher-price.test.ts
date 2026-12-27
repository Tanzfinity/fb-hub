import { describe, expect, it } from "vitest";
import { voucherPrice } from "./voucher-price";

const paid = { paid: "paid", price: "40", paidOn: "2026-12-27", paidBy: "card" };

describe("what was paid for a voucher", () => {
  it("is left out where the business has no Finance, whatever the form says", () => {
    expect(voucherPrice(paid, false)).toEqual({});
  });
  it("is asked for, never guessed", () => {
    expect(voucherPrice({}, true)).toBeNull();
    expect(voucherPrice({ ...paid, price: "" }, true)).toBeNull();
    expect(voucherPrice({ ...paid, price: "0" }, true)).toBeNull();
    expect(voucherPrice({ ...paid, price: "lots" }, true)).toBeNull();
    expect(voucherPrice({ ...paid, paidOn: "soon" }, true)).toBeNull();
    expect(voucherPrice({ ...paid, paidBy: "gold" }, true)).toBeNull();
  });
  it("is what was paid, the day and how", () => {
    expect(voucherPrice(paid, true)).toEqual({
      paid_pence: 4_000,
      paid_on: "2026-12-27",
      paid_by: "card",
    });
  });
  it("is £0 for a free one, whatever stands in the other boxes", () => {
    expect(voucherPrice({ ...paid, paid: "free" }, true)).toEqual({ paid_pence: 0 });
  });
});
