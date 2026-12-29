/** The columns of a payroll file, by figure. One place for the ordinary file and for the business's own columns. Pure. */
import type { PayrollColumn, PayrollFigure } from "@/core/integrations/payroll/columns";
import type { PayrollRow } from "./payroll-row";

export type Cell = string | number | null;
export const hours = (minutes: number) => Math.round((minutes / 60) * 100) / 100;

type Column = { key: PayrollFigure; label: string; kind?: "number" | "pence" };
/** The ordinary file, in its order. `label` is a message under hr.payroll. */
const COLUMNS: readonly Column[] = [
  { key: "payroll_id", label: "payrollId" },
  { key: "name", label: "csvName" },
  { key: "pay_type", label: "csvPayType" },
  { key: "contracted_hours", label: "contracted", kind: "number" },
  { key: "rota_hours", label: "rotaHours", kind: "number" },
  { key: "paid_hours", label: "hours", kind: "number" },
  { key: "training_hours", label: "trainingHours", kind: "number" },
  { key: "leave_hours", label: "leaveHours", kind: "number" },
  { key: "rate", label: "csvRate", kind: "pence" },
  { key: "worked_gross", label: "csvWorkedGross", kind: "pence" },
  { key: "training_gross", label: "csvTrainingGross", kind: "pence" },
  { key: "leave_gross", label: "csvLeaveGross", kind: "pence" },
  { key: "gross", label: "csvGross", kind: "pence" },
  { key: "holiday_basis", label: "csvHolidayBasis" },
  { key: "rolled_up", label: "csvRolledUp", kind: "pence" },
  { key: "sick_days", label: "csvSickDays", kind: "number" },
  { key: "ssp_days", label: "csvSspDays", kind: "number" },
  { key: "ssp", label: "csvSsp", kind: "pence" },
  { key: "salary", label: "csvSalaryPeriod", kind: "pence" },
  { key: "holiday_rate", label: "csvHolidayRate", kind: "pence" },
  { key: "holiday_weeks", label: "csvHolidayWeeks", kind: "number" },
  { key: "holiday_pay", label: "csvHolidayPay", kind: "pence" },
];
const EXTRAS: readonly Column[] = [
  { key: "bonus", label: "csvBonus", kind: "pence" },
  { key: "tips", label: "csvTips", kind: "pence" },
];
/** Every figure with its name, for choosing the business's own columns. */
export const FIGURE_LABELS: readonly Pick<Column, "key" | "label">[] = [
  ...COLUMNS,
  ...EXTRAS,
  { key: "period_from", label: "csvFrom" },
  { key: "period_to", label: "csvTo" },
];

export const payrollTotals = (rows: readonly PayrollRow[]) => ({
  bonus: rows.reduce((a, r) => a + r.bonusPence, 0),
  tips: rows.reduce((a, r) => a + r.tipsPence, 0),
});

/** Bonus and tips have a column only when there are any: without them the file is as it always was. */
export function payrollColumns(rows: readonly PayrollRow[]): Column[] {
  const totals = payrollTotals(rows);
  return [...COLUMNS, ...EXTRAS.filter((c) => totals[c.key as "bonus" | "tips"] > 0)];
}

/** CSV keeps money as plain pounds ("12.34") for payroll imports; Excel and PDF get pence. */
export function payrollCells(
  r: PayrollRow,
  csv: boolean,
  basis: (key: PayrollRow["holidayBasis"]) => string,
): Partial<Record<PayrollFigure, Cell>> {
  const m = (pence: number): Cell => (csv ? (pence / 100).toFixed(2) : pence);
  const none: Cell = csv ? "" : null;
  // Pay that changed to or from a salary in the period: the hours before or after it are money too.
  const byHour = (pence: number) => (r.payType === "hourly" || pence > 0 ? m(pence) : none);
  return {
    payroll_id: r.payrollId ?? "",
    name: r.name,
    pay_type: r.payType ?? "",
    contracted_hours: r.contractedHours ?? none,
    rota_hours: hours(r.rotaMinutes),
    paid_hours: hours(r.paidMinutes),
    training_hours: hours(r.trainingMinutes),
    leave_hours: hours(r.leaveMinutes),
    rate: r.ratePence ? m(r.ratePence) : none,
    worked_gross: byHour(r.grossPence),
    training_gross: byHour(r.trainingPence),
    leave_gross: byHour(r.leavePence),
    gross: byHour(r.grossPence + r.leavePence),
    holiday_basis: basis(r.holidayBasis),
    rolled_up: r.rolledUpPence ? m(r.rolledUpPence) : none,
    sick_days: r.sickDays || none,
    ssp_days: r.sickDays ? r.sspDays : none,
    ssp: r.sspEstimatePence !== null ? m(r.sspEstimatePence) : none,
    salary: r.salaryPeriodPence ? m(r.salaryPeriodPence) : none,
    holiday_rate: r.holidayRatePence !== null ? m(r.holidayRatePence) : none,
    holiday_weeks: r.holidayRatePence !== null ? r.holidayWeeks : none,
    holiday_pay: r.holidayRatePence !== null ? m(r.holidayPence) : none,
    bonus: r.bonusPence ? m(r.bonusPence) : none,
    tips: r.tipsPence ? m(r.tipsPence) : none,
  };
}

/** Money in the file, and the columns that can carry it (hours too: the payroll product then prices them). */
const CARRIES = [
  ["worked", (r: PayrollRow) => r.grossPence, ["gross", "worked_gross", "paid_hours"]],
  ["leave", (r: PayrollRow) => r.leavePence, ["gross", "leave_gross", "leave_hours"]],
  ["salary", (r: PayrollRow) => r.salaryPeriodPence, ["salary"]],
  ["ssp", (r: PayrollRow) => r.sspEstimatePence ?? 0, ["ssp"]],
  ["holiday_pay", (r: PayrollRow) => r.holidayPence, ["holiday_pay"]],
  ["rolled_up", (r: PayrollRow) => r.rolledUpPence, ["rolled_up"]],
] as const;

/** What the business's own columns leave out without a word. It can be meant so, so it is said and not refused. */
export const unplacedFigures = (layout: readonly PayrollColumn[], rows: readonly PayrollRow[]) =>
  CARRIES.filter(
    ([, pence, keys]) =>
      rows.some((r) => pence(r) > 0) &&
      !layout.some((c) => (keys as readonly string[]).includes(c.key)),
  ).map(([key]) => key);
