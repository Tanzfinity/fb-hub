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
