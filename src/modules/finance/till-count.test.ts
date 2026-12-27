import { describe, expect, it } from "vitest";
import { countTotal, readCount, type TypedCount } from "./till-count";

const typed = (over: Partial<TypedCount> = {}): TypedCount => ({
  notes: { "5000": "2", "2000": "31", "1000": "24", "500": "9" },
  coins: "46.50",
  card: "4,310.20",
  paidOut: [{ what: "Milk and lemons", amount: "45" }],
  reason: "",
  ...over,
});

describe("countTotal", () => {
  it("adds up the drawing's drawer", () => {
    expect(
      countTotal({
        notes: { "5000": 2, "2000": 31, "1000": 24, "500": 9 },
        coins: 4650,
        float: 20000,
      }),
    ).toEqual({ counted: 105150, takings: 85150 });
  });
  it("does not read an empty box as none", () => {
    expect(
      countTotal({ notes: { "5000": null, "2000": 1, "1000": 0, "500": 0 }, coins: 0, float: 0 }),
    ).toEqual({ counted: null, takings: null });
  });
});

describe("readCount", () => {
  it("reads what was typed", () => {
    expect(readCount(typed())).toEqual({
      ok: true,
      empty: [],
      payload: {
        notes: { "5000": 2, "2000": 31, "1000": 24, "500": 9 },
        coins_pence: 4650,
        card_pence: 431020,
        reason: null,
        paid_out: [{ what: "Milk and lemons", pence: 4500 }],
      },
    });
  });
  it("names the empty boxes, and sends them as none only when that was said", () => {
    const some = typed({ notes: { "5000": "", "2000": "1", "1000": "0", "500": "0" }, card: "" });
    expect(readCount(some)).toEqual({ ok: true, empty: ["5000", "card"], payload: null });
    const sent = readCount(some, true);
    expect(sent.ok && sent.payload).toMatchObject({ notes: { "5000": 0 }, card_pence: null });
  });
  it("reads a slip below zero, when more was refunded than sold", () => {
    const r = readCount(typed({ card: "-12.50" }));
    expect(r.ok && r.payload?.card_pence).toBe(-1250);
    expect(readCount(typed({ card: "-" }))).toEqual({ ok: false, wrong: "card" });
    expect(readCount(typed({ coins: "-1" }))).toEqual({ ok: false, wrong: "coins" });
  });
  it("names the box to correct", () => {
    expect(
      readCount(typed({ notes: { "5000": "1.5", "2000": "", "1000": "", "500": "" } })),
    ).toEqual({
      ok: false,
      wrong: "5000",
    });
    expect(readCount(typed({ coins: "12,5" }))).toEqual({ ok: false, wrong: "coins" });
    expect(readCount(typed({ card: "x" }))).toEqual({ ok: false, wrong: "card" });
    expect(readCount(typed({ paidOut: [{ what: "", amount: "3" }] }))).toEqual({
      ok: false,
      wrong: "paidOut",
    });
    expect(readCount(typed({ paidOut: [{ what: "Milk", amount: "0" }] }))).toEqual({
      ok: false,
      wrong: "paidOut",
    });
  });
  it("leaves out a line for something paid that was never filled in", () => {
    const r = readCount(typed({ paidOut: [{ what: " ", amount: "" }] }));
    expect(r.ok && r.payload?.paid_out).toEqual([]);
  });
});
