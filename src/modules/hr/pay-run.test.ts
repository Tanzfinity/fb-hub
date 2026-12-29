import { describe, expect, it } from "vitest";
import { fileInUse, type PayRunItem } from "./pay-run";
import { payrollCells, payrollColumns } from "./payroll-file";
import type { PayrollRow } from "./payroll-row";

const row = (over: Partial<PayrollRow> = {}): PayrollRow => ({
  membershipId: "m",
  name: "Alex Example",
  payrollId: "E1",
  payType: "hourly",
  paidMinutes: 2_250,
  unapproved: 0,
  ratePence: 1_300,
  grossPence: 48_750,
  rotaMinutes: 2_400,
  contractedHours: 37.5,
  leaveMinutes: 0,
  leavePence: 0,
  trainingMinutes: 0,
  trainingPence: 0,
  holidayBasis: "fixed",
  rolledUpPence: 0,
  sickDays: 0,
  sspDays: 0,
  sspEstimatePence: null,
  salaryPeriodPence: 0,
  holidayRatePence: null,
  holidayWeeks: null,
  holidayPence: 0,
  bonusPence: 0,
  tipsPence: 0,
  ...over,
});

describe("the columns of a payroll file", () => {
  it("is the same file as before for a business without bonuses and tips", () => {
    const r = row();
    const cols = payrollColumns([r]);
    expect(cols).toHaveLength(22);
    const cells = payrollCells(r, true, (b) => b);
    expect(cols.map((c) => cells[c.key])).toEqual(
      [
        "E1",
        "Alex Example",
        "hourly",
        37.5,
        40,
        37.5,
        0,
        0,
        "13.00",
        "487.50",
        "0.00",
        "0.00",
        "487.50",
        "fixed",
      ].concat(Array(8).fill("")),
    );
  });
  it("adds a bonus or tips column only when there is money in it", () => {
    const paid = row({ bonusPence: 15_000 });
    expect(payrollColumns([row(), paid]).at(-1)?.key).toBe("bonus");
    expect(payrollCells(paid, true, String).bonus).toBe("150.00");
    expect(payrollCells(paid, false, String).bonus).toBe(15_000);
    expect(payrollColumns([row({ bonusPence: 1, tipsPence: 1 })])).toHaveLength(24);
  });
});

it("finds the file that a new one would replace", () => {
  const run = (over: Partial<PayRunItem>) =>
    ({
      id: "a",
      from: "2026-12-01",
      to: "2026-12-31",
      location_id: null,
      state: "made",
      yours: true,
      ...over,
    }) as PayRunItem;
  const find = (r: PayRunItem, loc = "") => fileInUse([r], "2026-12-01", "2026-12-31", loc)?.id;
  expect(find(run({}))).toBe("a");
  expect(find(run({ state: "taken_back" }))).toBeUndefined();
  expect(find(run({ yours: false }))).toBeUndefined();
  expect(find(run({ to: "2026-12-30" }))).toBeUndefined();
  expect(find(run({ location_id: "x" }))).toBeUndefined();
  expect(find(run({ location_id: "x" }), "x")).toBe("a");
});
