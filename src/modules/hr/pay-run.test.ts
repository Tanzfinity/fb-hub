import { describe, expect, it } from "vitest";
import { fileInUse, type PayRunItem } from "./pay-run";
import { payrollCells, payrollColumns, unplacedFigures } from "./payroll-file";
import { payrollRow, SSP_NOTES, type PayrollRow } from "./payroll-row";
import messages from "@/messages/en-GB.json";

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
  sspNotes: [],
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

describe("money that a file would leave out", () => {
  it("shows hours worked by the hour of somebody whose pay changed to or from a salary", () => {
    const c = payrollCells(
      row({ payType: "salary", grossPence: 7_000, leavePence: 500 }),
      true,
      String,
    );
    expect([c.worked_gross, c.leave_gross, c.gross, c.salary]).toEqual([
      "70.00",
      "5.00",
      "75.00",
      "",
    ]);
    const none = payrollCells(
      row({ payType: "salary", grossPence: 0, salaryPeriodPence: 250_000 }),
      true,
      String,
    );
    expect([none.worked_gross, none.training_gross, none.gross, none.salary]).toEqual([
      "",
      "",
      "",
      "2500.00",
    ]);
  });
  const at = (...keys: string[]) => keys.map((key) => ({ heading: key, key: key as "name" }));
  it("names every figure that has money and no column", () => {
    const rows = [
      row({ leaveMinutes: 480, leavePence: 10_400 }),
      row({ salaryPeriodPence: 1, sspEstimatePence: 1, holidayPence: 1, rolledUpPence: 1 }),
    ];
    expect(unplacedFigures(at("name"), rows)).toEqual([
      "worked",
      "leave",
      "salary",
      "ssp",
      "holiday_pay",
      "rolled_up",
    ]);
    expect(unplacedFigures(at("gross", "salary", "ssp", "holiday_pay", "rolled_up"), rows)).toEqual(
      [],
    );
    expect(unplacedFigures(at("paid_hours", "leave_hours"), [rows[0]!])).toEqual([]);
    expect(unplacedFigures(at("worked_gross"), [rows[0]!])).toEqual(["leave"]);
  });
});

describe("the notes on a sick pay estimate", () => {
  const from = (ssp_notes: string[] | null) =>
    payrollRow({ ssp_notes } as Parameters<typeof payrollRow>[0]).sspNotes;
  it("keeps the ones we have words for, in one order", () => {
    expect(from(["max_28_weeks", "no_pay_rate", "something_new"])).toEqual([
      "no_pay_rate",
      "max_28_weeks",
    ]);
    expect(from(null)).toEqual([]);
  });
  it("has words for each", () => {
    expect(Object.keys(messages.hr.payroll.sspWhy).sort()).toEqual([...SSP_NOTES].sort());
  });
});
