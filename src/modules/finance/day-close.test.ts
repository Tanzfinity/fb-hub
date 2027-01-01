import { describe, expect, it } from "vitest";
import {
  checksOf,
  dayTotals,
  nextStep,
  restOfMonths,
  summaryOf,
  type DayFigures,
  type DayRow,
  type DaySale,
  type DayTill,
  signBelow,
} from "./day-close";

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
  put_away: false,
  not_used: null,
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

  it("does not take cards for £0 while a till is not counted or its report is not typed", () => {
    const nothing = {
      counted_pence: null,
      float_pence: null,
      card_pence: null,
      cash_reported: null,
      card_reported: null,
    };
    const open = till({ ...nothing, counted: false });
    expect(dayTotals({ ...friday, tills: [open] })).toMatchObject({
      cardReported: null,
      cardCounted: null,
      cardDifference: null,
    });
    // One till is known to the penny; the other may still bring a card total.
    expect(dayTotals({ ...friday, tills: [friday.tills[0], open] })).toMatchObject({
      cardReported: null,
      cardCounted: null,
    });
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

describe("a day on which its only till was not used", () => {
  it("has no cash, and that is known", () => {
    const x = till({ counted: false, used: false, put_away: true, not_used: "The bar was shut" });
    const totals = dayTotals({ ...friday, payments: [], tills: [x] });
    expect(totals).toMatchObject({ toBank: 0, cashDifference: 0, reported: 0 });
    // A till added later says nothing about that day.
    expect(dayTotals({ ...friday, tills: [{ ...x, not_used: null }] }).toBank).toBeNull();
  });
});

describe("nextStep", () => {
  const me = { enter: true, sign: true, reopen: true };
  const day = {
    status: "draft" as const,
    month_locked: false,
    second_person: true,
    my_part: null as "counted" | "handed_in" | null,
    changed: [] as { stream: string }[],
    figures: { stops: [] as { code: string }[] },
  };
  const missing = { stops: [{ code: "no_count" }] };

  it("is one thing at a time: fill in, hand in, sign", () => {
    expect(nextStep({ ...day, figures: missing }, me)).toBe("fill");
    expect(nextStep(day, me)).toBe("hand_in");
    expect(nextStep({ ...day, status: "handed_in" }, me)).toBe("sign");
    expect(nextStep({ ...day, status: "closed" }, me)).toBe("done");
  });

  it("asks for somebody else when this person counted, handed in or may not sign", () => {
    const handed = { ...day, status: "handed_in" as const };
    expect(nextStep({ ...handed, my_part: "counted" }, me)).toBe("other_signs");
    expect(nextStep(handed, { ...me, sign: false })).toBe("waits");
    expect(nextStep({ ...handed, my_part: "counted", second_person: false }, me)).toBe("sign");
    expect(nextStep(day, { ...me, enter: false })).toBe("unfinished");
  });

  it("lets one person sign a day that was not handed in, where the business chose that", () => {
    expect(nextStep({ ...day, second_person: false }, me)).toBe("sign");
    expect(nextStep({ ...day, second_person: false }, { ...me, sign: false })).toBe("hand_in");
  });

  it("puts a changed day first, and nothing in a closed month", () => {
    const changed = { ...day, status: "closed" as const, changed: [{ stream: "rooms" }] };
    expect(nextStep(changed, me)).toBe("reopen");
    expect(nextStep(changed, { ...me, reopen: false })).toBe("changed");
    expect(nextStep({ ...changed, month_locked: true }, me)).toBe("locked");
  });
});

describe("checksOf", () => {
  it("puts each thing that stops a day under its question", () => {
    const groups = checksOf([
      { code: "vat", stream: "rooms" },
      { code: "count", name: "Bar till" },
      { code: "cash_report", name: "Bar till" },
      { code: "pay_type", kind: "voucher" },
      { code: "reason", name: "Bar till" },
      { code: "report_reason" },
    ]);
    expect(Object.entries(groups).map(([k, v]) => [k, v.map((s) => s.code)])).toEqual([
      ["sales", ["vat"]],
      ["reports", ["cash_report", "pay_type"]],
      ["counts", ["count"]],
      ["reasons", ["reason", "report_reason"]],
    ]);
  });
});

describe("summaryOf", () => {
  const row = (day: string, over: Partial<DayRow>): DayRow => ({
    day,
    status: "closed",
    changed: false,
    submitted_by: null,
    signed_by: null,
    one_person: false,
    my_part: null,
    net_pence: 100,
    cash_difference: 0,
    to_bank: 10,
    ...over,
  });

  it("counts the days that are over, without those on which the property was closed", () => {
    const days = [
      row("2026-11-10", { cash_difference: -1_300 }),
      row("2026-11-11", { status: "shut", cash_difference: null }),
      row("2026-11-12", { changed: true, cash_difference: -1_000 }),
      row("2026-11-13", { status: "handed_in", cash_difference: null }),
      row("2026-11-14", { status: "not_started", cash_difference: null }),
    ];
    const read = summaryOf(days, "2026-11-14", { sign: true, secondPerson: true });
    expect(read).toEqual({
      closed: 2,
      of: 3,
      toSign: ["2026-11-13"],
      changed: ["2026-11-12"],
      cashDifference: -2_300,
      next: { day: "2026-11-13", step: "sign" },
    });
  });

  it("gives the oldest day that is not done, and none when all are", () => {
    const late = [row("2026-11-12", { status: "draft" }), row("2026-11-13", { status: "draft" })];
    const me = { sign: true, secondPerson: true };
    expect(summaryOf(late, "2026-11-14", me).next).toEqual({ day: "2026-11-12", step: "open" });
    expect(summaryOf([row("2026-11-12", {})], "2026-11-14", me).next).toBeNull();
    const mine = [row("2026-11-12", { status: "handed_in", my_part: "counted" })];
    expect(summaryOf(mine, "2026-11-14", me).next).toBeNull();
    expect(summaryOf([], "2026-11-14", me).cashDifference).toBeNull();
  });
});

describe("restOfMonths: earlier days that nobody signed (01/01/2027)", () => {
  const day = (d: string) => ({ day: d, status: "draft" as const, mine: true });
  it("counts the days that are not named, by month", () => {
    expect(
      restOfMonths({
        days: [day("2026-11-29"), day("2026-11-30"), day("2026-12-01")],
        months: [
          { month: "2026-11-01", n: 2 },
          { month: "2026-12-01", n: 31 },
        ],
      }),
    ).toEqual([{ month: "2026-12-01", n: 30 }]);
  });
  it("is empty when every day is named", () => {
    expect(
      restOfMonths({ days: [day("2026-12-31")], months: [{ month: "2026-12-01", n: 1 }] }),
    ).toEqual([]);
  });
});

describe("signBelow", () => {
  const days = ["2026-06-30", "2026-12-31", "2027-01-03", "2026-11-02"].map((day) => ({ day }));
  const left = (month: string, listed = true) =>
    signBelow(days, { month, now: "2027-01-01", listed }).map((d) => d.day);
  it("leaves out the days that the list of earlier days names", () => {
    expect(left("2027-01-01")).toEqual(["2026-06-30", "2027-01-03"]);
    expect(left("2026-12-01")).toEqual(["2026-06-30", "2026-12-31", "2027-01-03"]);
  });
  it("keeps every day for people who don't get that list", () => {
    expect(left("2027-01-01", false)).toHaveLength(4);
  });
});
