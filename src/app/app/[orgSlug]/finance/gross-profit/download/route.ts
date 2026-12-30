import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { getCurrentProperty } from "@/core/properties";
import { deliverReport, formatOr400 } from "@/core/report-download";
import { can, getWorkspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { addDays, londonToday } from "@/core/time";
import { loadSetup } from "@/modules/finance/data";
import { addMonths, monthOf, parseMonth } from "@/modules/finance/months";
import { placeFrom } from "@/modules/finance/profit-loss";
import { busyResponse, ReportBusy } from "@/modules/reporting/reports/covers";
import { grossProfitFile } from "@/modules/reporting/reports/gross-profit";

/**
 * The gross profit on the screen as a file (?format=xlsx|csv|pdf), with the same address: month and property. The same checks as
 * the page, read as the same person, and recorded before it is sent (log_export, kind gross_profit).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (!ws.enabledModules.has("finance") || !can(ws, "finance.view") || !twoStepOk(ws))
    return new Response(null, { status: 404 });
  const sp = request.nextUrl.searchParams;
  const format = formatOr400(sp.get("format"));
  if (format instanceof Response) return format;
  const [setup, { current }, t] = await Promise.all([
    loadSetup(ws),
    getCurrentProperty(ws),
    getTranslations("finance"),
  ]);
  const place = placeFrom(setup, sp.get("property"), current?.id);
  if (place === undefined) return new Response(null, { status: 404 });
  const closed = setup.closed_locations.find((l) => l.id === place)?.last_month;
  const now = monthOf(londonToday());
  const month = parseMonth(sp.get("month"), closed && closed < now ? closed : now);
  const name =
    [...setup.locations, ...setup.closed_locations].find((l) => l.id === place)?.name ??
    t("wholeBusiness");
  try {
    const report = await grossProfitFile(ws, setup, {
      place,
      name,
      month,
      now,
      generatedAt: new Date(),
    });
    return await deliverReport(
      ws,
      "gross_profit",
      { from: month, to: addDays(addMonths(month, 1), -1), locationId: place },
      report,
      format,
      `gross-profit-${name}-${month.slice(0, 7)}`.replace(/[^a-z0-9]+/gi, "-").toLowerCase(),
    );
  } catch (error) {
    if (!(error instanceof ReportBusy)) throw error;
    return busyResponse(t("busy"));
  }
}
