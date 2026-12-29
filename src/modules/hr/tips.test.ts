import { describe, expect, it } from "vitest";
import {
  lastMonths,
  monthName,
  nextTips,
  penceOf,
  readTroncList,
  shareTips,
  tipState,
  type TipMonth,
  type TipsWay,
} from "./tips";

const split = (total: number, minutes: number[], way: TipsWay = "hours", points: number[] = []) =>
  shareTips(
    BigInt(total),
    minutes.map((m, i) => ({ minutes: m, points: points[i] ?? 1 })),
    way,
  ).shares.map(Number);

describe("shareTips", () => {
  // The same figures as T1 in supabase/tests/pay_tips_test.sql.
  it("gives what the database gives", () => {
    expect(split(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(split(184_000, [820, 640, 380])).toEqual([82_000, 64_000, 38_000]);
    expect(split(10, [0, 3, 3, 1])).toEqual([0, 4, 4, 2]);
    expect(split(2, [1, 1, 1])).toEqual([1, 1, 0]);
    expect(split(99_999, [600, 600, 300, 0])).toEqual([40_000, 39_999, 20_000, 0]);
  });
  it("every penny has an owner, and the same figures give the same shares", () => {
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    for (let i = 0; i < 300; i++) {
      const people = Array.from({ length: 1 + next(40) }, () => 1 + next(9_000));
      const total = 1 + next(900_000);
      const s = split(total, people);
      expect(s.reduce((a, b) => a + b, 0)).toBe(total);
      expect(split(total, people)).toEqual(s);
    }
  });
  it("shares equally or by points, and leaves out no hours and 0 points", () => {
    expect(split(900, [600, 60, 0], "equal")).toEqual([450, 450, 0]);
    expect(split(900, [60, 60, 60], "points", [2, 1, 0])).toEqual([600, 300, 0]);
  });
  it("says what is left when nobody can have a share", () => {
    expect(shareTips(BigInt(5), [{ minutes: 0, points: 1 }], "hours")).toEqual({
      shares: [BigInt(0)],
      left: BigInt(5),
    });
  });
});

it("penceOf reads amounts, 0 too", () => {
  expect(["£1,234.5", "0", "12", "", "-1", "1.234", "x"].map(penceOf)).toEqual([
    123_450,
    0,
    1_200,
    null,
    null,
    null,
    null,
  ]);
});

describe("readTroncList", () => {
  const people = [
    { membership_id: "a", person: "Ada One", payroll_id: "1001" },
    { membership_id: "b", person: "Ben Two", payroll_id: null },
    { membership_id: "c", person: "Ben Two", payroll_id: "1003" },
  ];
  it("finds a person by payroll number first, then by name", () => {
    const r = readTroncList(
      [
        ["Employee", "Name", "Amount"],
        ["1001", "A. One", "£120.50"],
        ["1003", "Ben Two", "80"],
      ],
      people,
    );
    expect([...r.found]).toEqual([
      ["a", 12_050],
      ["c", 8_000],
    ]);
    expect(r.unknown).toEqual([]);
  });
  it("never takes the amount for somebody's payroll number", () => {
    const list = [
      { membership_id: "a", person: "Ada One", payroll_id: "7" },
      { membership_id: "b", person: "Ben Two", payroll_id: "102" },
    ];
    expect([...readTroncList([["Ada One", "102"]], list).found]).toEqual([["a", 10_200]]);
    // The payroll number stands last: which figure is the amount can't be told.
    const r = readTroncList([["Ben Two", "50.00", "102"]], list);
    expect(r.found.size).toBe(0);
    expect(r.unknown).toEqual(["Ben Two 50.00 102"]);
  });
  it("gives back who it can't place: two with one name, a stranger, a person twice", () => {
    const r = readTroncList(
      [
        ["Ben Two", "5"],
        ["Zed", "6"],
        ["1001", "7"],
        ["Ada One", "8"],
        ["Ada One", ""],
      ],
      people,
    );
    expect([...r.found]).toEqual([["a", 700]]);
    expect(r.unknown).toEqual(["Ben Two 5", "Zed 6", "Ada One 8", "Ada One"]);
  });
});

it("names months and goes back over a year's end", () => {
  expect(monthName("2026-11-01")).toBe("November 2026");
  expect(lastMonths("2027-01-31", 3)).toEqual(["2027-01", "2026-12", "2026-11"]);
  expect(lastMonths("2027-01-31", 9, "2026-12-15")).toEqual(["2027-01", "2026-12"]);
});

describe("what still has to happen with a month", () => {
  const month = (over: Partial<TipMonth> = {}) =>
    ({
      month: "2026-11-01",
      pence: 184_000,
      state: "confirmed",
      pay_by: "2026-12-31",
      other_pence: 0,
      other_paid_on: null,
      payroll_left_pence: 0,
      ...over,
    }) as TipMonth;
  const today = "2026-12-29";
  it("says one word", () => {
    expect(tipState(month({ state: "open" }), today)).toBe("open");
    expect(tipState(month({ payroll_left_pence: 1 }), today)).toBe("ready");
    expect(tipState(month(), today)).toBe("file");
    expect(tipState(month({ other_pence: 100 }), today)).toBe("other");
    expect(tipState(month({ other_pence: 184_000, other_paid_on: today }), today)).toBe("paid");
    expect(tipState(month({ payroll_left_pence: 1 }), "2027-01-01")).toBe("late");
    expect(tipState(month(), "2027-01-01")).toBe("file");
  });
  it("adds up what has to be paid first", () => {
    const list = [
      month({ state: "open", pence: 82_000 }),
      month({ payroll_left_pence: 5, pence: 102_000 }),
      month({ month: "2026-12-01", state: "open", pay_by: "2027-01-31" }),
      month({ month: "2026-10-01", pay_by: "2026-11-30" }),
    ];
    expect(nextTips(list, today)).toEqual({
      payBy: "2026-12-31",
      month: "2026-11-01",
      pence: 184_000,
    });
    expect(nextTips([month()], today)).toBeNull();
  });
});
