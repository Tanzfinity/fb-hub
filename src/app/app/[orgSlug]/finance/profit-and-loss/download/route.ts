import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { getCurrentProperty } from "@/core/properties";
import { deliverReport, formatOr400 } from "@/core/report-download";
import { can, getWorkspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { addDays, londonToday } from "@/core/time";
import { loadSetup } from "@/modules/finance/data";
import { addMonths, monthOf, parseMonth } from "@/modules/finance/months";
import { partFrom, periodOf, placeFrom, spanFrom } from "@/modules/finance/profit-loss";
import { busyResponse, ReportBusy } from "@/modules/reporting/reports/covers";
import { profitLossFile } from "@/modules/reporting/reports/finance";

/**
 * The profit and loss on the screen as a file (?format=xlsx|csv|pdf), with the same address: month, view, property and
 * part. The same checks as the page (module, permission, two-step sign-in), read as the same person, and recorded before
 * it is sent, where log_export checks them again.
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
  const part = partFrom(sp.get("part"));
  const { from, to } = periodOf(
    month,
    spanFrom(sp.get("view")),
    setup.settings.year_start_month,
    now,
  );
  const name =
    [...setup.locations, ...setup.closed_locations].find((l) => l.id === place)?.name ??
    t("wholeBusiness");
  try {
    const report = await profitLossFile(ws, setup, {
      places: [{ id: place, name }],
      from,
      to,
      part,
      generatedAt: new Date(),
    });
    const slug =
      `profit-and-loss-${part ? `${part}-` : ""}${name}-${from.slice(0, 7)}${from === to ? "" : `-to-${to.slice(0, 7)}`}`
        .replace(/[^a-z0-9]+/gi, "-")
        .toLowerCase();
    return await deliverReport(
      ws,
      "profit_loss",
      { from, to: addDays(addMonths(to, 1), -1), locationId: place },
      report,
      format,
      slug,
    );
  } catch (error) {
    if (!(error instanceof ReportBusy)) throw error;
    return busyResponse(t("busy"));
  }
}
