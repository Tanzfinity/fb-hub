import { describe, expect, it } from "vitest";
import { dayTotals, type DayFigures, type DaySale, type DayTill } from "./day-close";

const sale = (stream: DaySale["stream"], net: number | null, vat: number | null): DaySale => ({
  stream,
  owner: stream === "events" ? "events" : "takings",
  source: "manual",
  from_system: false,
  at_till: stream !== "events",
  net_pence: net,
  vat_pence: vat,
  food_pence: null,
  drink_pence: null,
  status: net === null ? "missing" : "ok",
});
const till = (over: Partial<DayTill>): DayTill => ({
  id: "t",
  name: "Till",
  counted: true,
  used: true,
  counted_by: "Priya",
  counted_at: "2026-11-13T23:40:00Z",
  counted_pence: 0,
  float_pence: 0,
  card_pence: 0,
  cash_reported: 0,
  card_reported: 0,
  paid_out: [],
  reason: null,
  said: null,
  ...over,
});

/** Friday 13/11/2026 of the drawing. */
const friday: DayFigures = {
  shut: false,
  sales: [
    sale("food_drink", 625_000, 125_000),
    sale("rooms", 400_000, 80_000),
    sale("spa", 60_000, 12_000),
  ],
  other: [
    { id: "1", kind: "tips", what: null, payment_id: null, undone: false, pence: 31_000 },
    { id: "2", kind: "vouchers_sold", what: null, payment_id: null, undone: false, pence: 15_000 },
    { id: "3", kind: "deposits", what: "INV-0042", payment_id: "p", undone: false, pence: 120_000 },
  ],
  payments: [
    { kind: "voucher", pence: 9_000 },
    { kind: "guest_account", pence: 78_000 },
  ],
  tills: [
    till({
      counted_pence: 105_150,
      float_pence: 20_000,
      cash_reported: 85_150,
      card_pence: 762_980,
      card_reported: 762_980,
    }),
    till({
      counted_pence: 101_350,
      float_pence: 5_000,
      cash_reported: 101_850,
      card_pence: 431_020,
      card_reported: 431_020,
      paid_out: [{ id: "o", what: "Milk and lemons", pence: 4_500, bill_id: null }],
    }),
  ],
  reason: null,
  reason_over_pence: 0,
  stops: [],
};

describe("dayTotals", () => {
  it("adds up the day of the drawing", () => {
    expect(dayTotals(friday)).toEqual({
      net: 1_085_000,
      vat: 217_000,
      gross: 1_302_000,
      toAccountFor: 1_468_000,
      reported: 1_468_000,
      reportDifference: 0,
      cashReported: 187_000,
      cashCounted: 186_000,
      cashDifference: -1_000,
      cardReported: 1_194_000,
      cardCounted: 1_194_000,
      cardDifference: 0,
      paidOut: 4_500,
      toBank: 181_500,
      unknown: [],
    });
  });

  it("does not ask the tills to explain events, which are paid by invoice", () => {
    const day = { ...friday, sales: [...friday.sales, sale("events", 900_000, null)] };
    expect(dayTotals(day).toAccountFor).toBe(1_468_000);
  });

  it("knows no total when a part of it is not known, and says which part", () => {
    const noVat = dayTotals({ ...friday, sales: [sale("food_drink", 625_000, null)] });
    expect(noVat).toMatchObject({ net: 625_000, vat: null, toAccountFor: null });
    expect(noVat).toMatchObject({ reportDifference: null, unknown: ["sales"], toBank: 181_500 });
    const notCounted = dayTotals({
      ...friday,
      tills: [friday.tills[0], till({ counted: false, counted_pence: null, cash_reported: 5 })],
    });
    expect(notCounted).toMatchObject({ cashDifference: null, toBank: null, unknown: ["counts"] });
    const noVoucher = dayTotals({ ...friday, payments: [{ kind: "voucher", pence: null }] });
    expect(noVoucher).toMatchObject({ reported: null, unknown: ["payments"] });
    expect(dayTotals({ ...friday, sales: [] })).toMatchObject({ net: null, unknown: ["sales"] });
    expect(dayTotals({ ...friday, sales: [], shut: true })).toMatchObject({ net: 0, unknown: [] });
    expect(dayTotals({ ...friday, tills: [] })).toMatchObject({ toBank: null, reported: null });
  });

  it("waits for no till that was added after the day, and for no card total where none is taken", () => {
    const later = till({ counted: false, used: false, counted_pence: null, cash_reported: null });
    const cashOnly = till({ counted_pence: 700, float_pence: 200, cash_reported: 500 });
    const day = dayTotals({
      ...friday,
      tills: [{ ...cashOnly, card_pence: null, card_reported: null }, later],
    });
    expect(day).toMatchObject({ cashDifference: 0, cardDifference: 0, toBank: 500, unknown: [] });
    const noSlip = dayTotals({ ...friday, tills: [{ ...cashOnly, card_pence: null }] });
    expect(noSlip).toMatchObject({ cardDifference: null, unknown: ["counts"] });
  });

  it("keeps both sides equal on 200 made-up days, in whole pence", () => {
    let seed = 7;
    const any = (max: number) => (seed = (seed * 48_271) % 2_147_483_647) % max;
    for (let n = 0; n < 200; n++) {
      const sales = [
        sale("food_drink", any(2_000_000), any(400_000)),
        sale("rooms", any(900_000), 0),
      ];
      const other = [{ ...friday.other[0], pence: any(50_000) }];
      const due = sales.reduce((sum, s) => sum + s.net_pence! + s.vat_pence!, 0) + other[0].pence;
      // The whole amount is shared out over the ways to pay; the drawer is short by a known amount.
      const cash = any(due + 1);
      const card = any(due - cash + 1);
      const short = any(500);
      const paid = any(300);
      const float = any(30_000);
      const day = dayTotals({
        ...friday,
        sales,
        other,
        payments: [{ kind: "voucher", pence: due - cash - card }],
        tills: [
          till({
            cash_reported: cash,
            card_reported: card,
            card_pence: card,
            float_pence: float,
            counted_pence: float + cash - paid - short,
            paid_out: paid ? [{ id: "o", what: "Milk", pence: paid, bill_id: null }] : [],
          }),
        ],
      });
      expect(day.reported).toBe(day.toAccountFor);
      expect(day.cashDifference).toBe(short === 0 ? 0 : -short);
      expect(day.toBank! + paid + short).toBe(cash);
    }
  });
});
