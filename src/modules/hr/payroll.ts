import "server-only";
import type { Workspace } from "@/core/tenancy";
import type { Supabase } from "@/core/server-action";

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
    })),
    error: null,
  };
}

/** First day of this month and today (London), as the default payroll period. */
export function defaultPeriod(today: string): { from: string; to: string } {
  return { from: `${today.slice(0, 8)}01`, to: today };
}

export const hours = (minutes: number) => Math.round((minutes / 60) * 100) / 100;
