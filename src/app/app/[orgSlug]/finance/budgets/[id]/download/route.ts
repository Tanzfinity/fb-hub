import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { listMyProperties } from "@/core/properties";
import { deliverReport, formatOr400 } from "@/core/report-download";
import { getWorkspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { addDays } from "@/core/time";
import { loadBudget } from "@/modules/finance/budget-load";
import { addMonths } from "@/modules/finance/months";
import { canOpenBudgets } from "@/modules/finance/open";
import { budgetFile } from "@/modules/reporting/reports/budget";

/**
 * A whole budget as a file (?format=xlsx|csv|pdf), read as the person who asks, so hidden pay stays a word. Recorded before
 * it is sent (log_export, kind finance_budget). Not for somebody who only fills in a part.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string; id: string }> },
) {
  const { orgSlug, id } = await params;
  const ws = await getWorkspace(orgSlug);
  if (!ws.enabledModules.has("finance") || !canOpenBudgets(ws) || !twoStepOk(ws))
    return new Response(null, { status: 404 });
  const format = formatOr400(request.nextUrl.searchParams.get("format"));
  if (format instanceof Response) return format;
  const [b, places, t] = await Promise.all([
    loadBudget(ws, id),
    listMyProperties(ws),
    getTranslations("finance"),
  ]);
  if (!b?.whole) return new Response(null, { status: 404 });
  const place =
    b.location_id === null
      ? t("wholeBusiness")
      : (places.find((p) => p.id === b.location_id)?.name ?? t("propertyLabel"));
  return deliverReport(
    ws,
    "finance_budget",
    {
      from: b.year_start,
      to: addDays(addMonths(b.year_start, 12), -1),
      locationId: b.location_id,
    },
    await budgetFile(ws, b, place, new Date()),
    format,
    `${b.name}-${place}-${b.version}`.replace(/[^a-z0-9]+/gi, "-").toLowerCase(),
  );
}
