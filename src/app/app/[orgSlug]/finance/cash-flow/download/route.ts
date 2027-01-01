import { type NextRequest } from "next/server";
import { deliverReport, formatOr400 } from "@/core/report-download";
import { can, getWorkspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { addDays } from "@/core/time";
import { mayOpenCash } from "@/modules/finance/cash-access";
import { loadCashFlow } from "@/modules/finance/cash-load";
import { weeksOf } from "@/modules/finance/cash-words";
import { loadSetup } from "@/modules/finance/data";
import { cashFlowReport } from "@/modules/reporting/reports/cash-flow";

/**
 * The 13 weeks and every amount in them as a file (?format=xlsx|csv|pdf&company=). The same checks as the page, read as
 * the same person, and recorded before it is sent (log_export).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  // Before anything is read: the set-up itself refuses whoever may not open Finance.
  if (!ws.enabledModules.has("finance") || !can(ws, "finance.cash") || !twoStepOk(ws))
    return new Response(null, { status: 404 });
  if (!mayOpenCash(ws, await loadSetup(ws))) return new Response(null, { status: 404 });
  const sp = request.nextUrl.searchParams;
  const format = formatOr400(sp.get("format"));
  if (format instanceof Response) return format;
  const flow = await loadCashFlow(ws, sp.get("company"));
  if (!flow?.balance) return new Response(null, { status: 404 });
  const weeks = weeksOf(flow);
  return deliverReport(
    ws,
    "cash_flow",
    { from: weeks[0].start, to: addDays(weeks.at(-1)!.start, 6) },
    await cashFlowReport(ws, flow, weeks, new Date()),
    format,
    `cash-flow-${flow.today}`,
  );
}
