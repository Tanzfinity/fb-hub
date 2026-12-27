import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Workspace } from "@/core/tenancy";

export type ExportKind =
  | "rota"
  | "timesheets"
  | "payroll"
  | "competency"
  | "operations"
  | "allergens"
  | "workforce"
  | "labour_cost"
  | "maintenance"
  | "audits"
  | "housekeeping"
  | "events"
  | "event_invoices"
  | "stock"
  | "leave"
  | "labour_budget"
  | "haccp"
  | "refusals"
  | "spa"
  | "dish_costing"
  | "profit_loss"
  | "finance_budget"
  | "key_figures"
  | "gross_profit"
  | "money_held"
  | "purchases"
  | "owned_items"
  | "cash_flow";

/**
 * Records a download in the audit log: who, what, which week or period and
 * property, the format and how many rows; never the file's contents. The
 * database checks the caller may make that download. Returns false if the
 * record could not be written, and the route then refuses the download, so
 * no rota, timesheet or payroll file leaves without a trace.
 */
export async function logExport(
  ws: Workspace,
  kind: ExportKind,
  detail: {
    week?: string;
    from?: string;
    to?: string;
    locationId?: string | null;
    format?: "csv" | "xlsx" | "pdf";
    rows: number;
  },
): Promise<boolean> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("log_export", {
    p_org: ws.organisation.id,
    p_kind: kind,
    p_detail: {
      week: detail.week,
      from: detail.from,
      to: detail.to,
      location_id: detail.locationId ?? undefined,
      format: detail.format,
      rows: detail.rows,
    },
  });
  return !error;
}

/** The response when the download could not be recorded. */
export const exportNotRecorded = () =>
  new Response("The download could not be recorded. Please try again.", {
    status: 503,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
