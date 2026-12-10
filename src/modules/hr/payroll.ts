import "server-only";
import type { Workspace } from "@/core/tenancy";
import type { Supabase } from "@/core/server-action";
import { fetchAll } from "@/lib/supabase/fetch-all";

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
  /** Salary in force on the last day for one pay period (÷ 12 monthly, ÷ 52 weekly); 0 if hourly. */
  salaryPeriodPence: number;
  /** Irregular-hours paid leave: average rate of the last 52 paid weeks (null when not used). */
  holidayRatePence: number | null;
  /** Paid weeks the holiday rate came from; 0 when there were none; null when not used. */
  holidayWeeks: number | null;
  /** Paid leave priced at the holiday rate; 0 when not used. */
  holidayPence: number;
};

export type PayrollCheck = {
  severity: "block" | "warn";
  key: string;
  membershipId: string;
  name: string;
  date: string | null;
  detail: number | null;
};

/** Reads the payroll export (logged in the database each time). */
export async function loadPayroll(
  supabase: Supabase,
  ws: Workspace,
  from: string,
  to: string,
  locationId: string | null,
): Promise<{ rows: PayrollRow[]; error: string | null }> {
  const { data, error } = await supabase.rpc("payroll_export", {
    p_org: ws.organisation.id,
    p_from: from,
    p_to: to,
    p_location: locationId,
  });
  if (error) return { rows: [], error: error.code === "P0001" ? error.message : "generic" };
  return {
    rows: (data ?? []).map((r) => ({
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
      salaryPeriodPence: Number(r.salary_period_pence ?? 0),
      // `== null`: the columns are missing until the migration is on the database.
      holidayRatePence: r.holiday_rate_pence == null ? null : Number(r.holiday_rate_pence),
      holidayWeeks: r.holiday_weeks ?? null,
      holidayPence: Number(r.holiday_pence ?? 0),
    })),
    error: null,
  };
}

/**
 * Is the period ready for payroll? "block" items (still clocked in, not approved,
 * no pay rate) stop the export; "warn" items are for a manager to look at.
 */
export async function loadPayrollChecks(
  supabase: Supabase,
  ws: Workspace,
  from: string,
  to: string,
  locationId: string | null,
): Promise<{ checks: PayrollCheck[]; error: string | null }> {
  const { data, error } = await fetchAll((a, b) =>
    supabase
      .rpc("payroll_checks", {
        p_org: ws.organisation.id,
        p_from: from,
        p_to: to,
        p_location: locationId,
      })
      // The function's own order: blocking first, then name and day.
      .order("severity")
      .order("full_name")
      .order("work_date", { nullsFirst: true })
      .order("check_key")
      .order("membership_id")
      .order("detail")
      .range(a, b),
  );
  if (error) return { checks: [], error: error.code === "P0001" ? error.message : "generic" };
  return {
    checks: (data ?? []).map((c) => ({
      severity: c.severity,
      key: c.check_key,
      membershipId: c.membership_id,
      name: c.full_name,
      date: c.work_date,
      detail: c.detail,
    })),
    error: null,
  };
}

/** First day of this month and today (London), as the default payroll period. */
export function defaultPeriod(today: string): { from: string; to: string } {
  return { from: `${today.slice(0, 8)}01`, to: today };
}

export const hours = (minutes: number) => Math.round((minutes / 60) * 100) / 100;
