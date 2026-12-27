import { describe, expect, it } from "vitest";
import { eventMoney, monthsToClose } from "./work";

const invoice = (over: object = {}) => ({
  state: "not_due",
  due_on: "2027-01-10" as string | null,
  balance_pence: 1_000,
  ...over,
});

describe("what the finance team has to do", () => {
  it("event money: late, in the next 30 days, later; never what is paid or to be paid back", () => {
    expect(
      eventMoney(
        [
          invoice({ state: "overdue", due_on: "2026-12-01", balance_pence: 420_000 }),
          invoice({ state: "due_soon", due_on: "2026-12-27" }),
          invoice({ due_on: "2027-01-25" }),
          invoice({ due_on: "2027-01-26" }),
          invoice({ due_on: null }),
          invoice({ state: "paid", balance_pence: 0 }),
          invoice({ state: "refund", balance_pence: -500 }),
        ],
        "2026-12-27",
      ),
    ).toEqual({
      late: { count: 1, pence: 420_000 },
      soon: { count: 2, pence: 2_000 },
      later: { count: 2, pence: 2_000 },
    });
  });

  it("the first three ended months with a place that is not closed, and how many come after them", () => {
    const m = (month: string, status: string) => ({ month, status });
    expect(
      monthsToClose(
        [
          m("2026-07-01", "locked"),
          m("2026-08-01", "provisional"),
          m("2026-09-01", "open"),
          m("2026-10-01", "locked"),
          m("2026-10-01", "provisional"),
          m("2026-11-01", "open"),
          m("2026-12-01", "open"),
        ],
        "2026-12-01",
      ),
    ).toEqual({ first: ["2026-08-01", "2026-09-01", "2026-10-01"], more: 1 });
    expect(monthsToClose([m("2026-11-01", "locked")], "2026-12-01")).toEqual({
      first: [],
      more: 0,
    });
  });
});
