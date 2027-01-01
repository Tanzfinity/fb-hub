/** One person in a payroll file, from payroll_export() or from a file that was kept. Pure. */
import type { Database } from "@/lib/supabase/database.types";

type Row = Database["public"]["Functions"]["payroll_export"]["Returns"][number];

/** What private.ssp_estimate() may note, in the order shown. Words under hr.payroll.sspWhy. */
export const SSP_NOTES = [
  "agency",
  "no_pay_rate",
  "no_earnings",
  "contractual",
  "max_28_weeks",
  "before_2026_rules",
] as const;
type SspNote = (typeof SSP_NOTES)[number];

export type PayrollRow = {
  membershipId: string;
  name: string;
  payrollId: string | null;
  payType: string | null;
  paidMinutes: number;
  unapproved: number;
  ratePence: number | null;
  grossPence: number;
  rotaMinutes: number;
  contractedHours: number | null;
  leaveMinutes: number;
  leavePence: number;
  /** Part of paid time spent on training shifts (already inside paid hours and gross). */
  trainingMinutes: number;
  trainingPence: number;
  /** fixed, irregular (irregular hours / part-year) or agency (the agency pays holiday). */
  holidayBasis: "fixed" | "irregular" | "agency";
  /** Rolled-up holiday pay (12.07% of worked pay) when the business uses it; else 0. */
  rolledUpPence: number;
  /** Days of confirmed sickness in the period on qualifying days. */
  sickDays: number;
  /** Of those, days with an SSP estimate. */
  sspDays: number;
  /** Statutory sick pay estimate; null when there is none. Your payroll provider confirms. */
  sspEstimatePence: number | null;
  /** Why the estimate is missing or lower than somebody would expect. */
  sspNotes: SspNote[];
  /** Salary in force on the last day for one pay period (÷ 12 monthly, ÷ 52 weekly); 0 if hourly. */
  salaryPeriodPence: number;
  /** Irregular-hours paid leave: average rate of the last 52 paid weeks (null when not used). */
  holidayRatePence: number | null;
  /** Paid weeks the holiday rate came from; 0 when there were none; null when not used. */
  holidayWeeks: number | null;
  /** Paid leave priced at the holiday rate; 0 when not used. */
  holidayPence: number;
  /** Agreed bonuses and tips shares that this file takes along (kept files only; else 0). */
  bonusPence: number;
  tipsPence: number;
};

export const payrollRow = (r: Row & { bonus_pence?: number; tips_pence?: number }): PayrollRow => ({
  membershipId: r.membership_id,
  name: r.full_name,
  payrollId: r.payroll_id,
  payType: r.pay_type,
  paidMinutes: r.paid_minutes,
  unapproved: r.unapproved_entries,
  ratePence: r.rate_pence,
  grossPence: r.gross_pence,
  rotaMinutes: r.rota_minutes,
  contractedHours: r.contracted_hours === null ? null : Number(r.contracted_hours),
  leaveMinutes: r.leave_minutes,
  leavePence: Number(r.leave_pence),
  trainingMinutes: r.training_minutes,
  trainingPence: Number(r.training_pence),
  holidayBasis: r.holiday_basis,
  rolledUpPence: Number(r.rolled_up_pence),
  sickDays: r.sick_days,
  sspDays: r.ssp_days,
  sspEstimatePence: r.ssp_estimate_pence === null ? null : Number(r.ssp_estimate_pence),
  sspNotes: SSP_NOTES.filter((n) => r.ssp_notes?.includes(n)),
  salaryPeriodPence: Number(r.salary_period_pence ?? 0),
  // `== null`: the columns are missing until the migration is on the database.
  holidayRatePence: r.holiday_rate_pence == null ? null : Number(r.holiday_rate_pence),
  holidayWeeks: r.holiday_weeks ?? null,
  holidayPence: Number(r.holiday_pence ?? 0),
  bonusPence: Number(r.bonus_pence ?? 0),
  tipsPence: Number(r.tips_pence ?? 0),
});
