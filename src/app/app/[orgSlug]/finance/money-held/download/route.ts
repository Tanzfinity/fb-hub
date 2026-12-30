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
import { moneyHeldFile } from "@/modules/reporting/reports/money-held";

/**
 * The money held on the screen as a file (?format=xlsx|csv|pdf), with the same address: month and property. The same checks as
 * the page, read as the same person, and recorded before it is sent (log_export, kind money_held).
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
  const month = parseMonth(sp.get("month"), monthOf(londonToday()));
  const name =
    [...setup.locations, ...setup.closed_locations].find((l) => l.id === place)?.name ??
    t("wholeBusiness");
  return deliverReport(
    ws,
    "money_held",
    { from: month, to: addDays(addMonths(month, 1), -1), locationId: place },
    await moneyHeldFile(ws, setup, { place, name, month, generatedAt: new Date() }),
    format,
    `money-held-${name}-${month.slice(0, 7)}`.replace(/[^a-z0-9]+/gi, "-").toLowerCase(),
  );
}
