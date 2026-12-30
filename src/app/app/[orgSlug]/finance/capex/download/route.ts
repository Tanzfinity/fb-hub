import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { deliverReport, formatOr400 } from "@/core/report-download";
import { getWorkspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { addDays, londonToday } from "@/core/time";
import { capexView } from "@/modules/finance/capex-page";
import { addMonths } from "@/modules/finance/months";
import { canOpenCapex } from "@/modules/finance/open";
import { capexFile } from "@/modules/reporting/reports/capex";

/**
 * The purchases of a year, or what the business owns, as a file (?what=purchases|items&format=xlsx|csv|pdf), with the address of the page.
 * The same checks as the page, read as the same person, and recorded before it is sent (log_export).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (!ws.enabledModules.has("finance") || !canOpenCapex(ws) || !twoStepOk(ws))
    return new Response(null, { status: 404 });
  const sp = request.nextUrl.searchParams;
  const format = formatOr400(sp.get("format"));
  if (format instanceof Response) return format;
  const what = sp.get("what") === "items" ? "items" : "purchases";
  const t = await getTranslations("finance");
  const { place, places, year, nameOf } = await capexView(ws, {
    property: sp.get("property") ?? undefined,
    year: sp.get("year") ?? undefined,
  });
  if (!places.length && !year.whole) return new Response(null, { status: 404 });
  const name = place ? nameOf(place)! : t("capex.everyProperty");
  const report = await capexFile(ws, {
    what,
    place,
    name,
    year,
    nameOf: (id) => (id === null ? t("wholeBusiness") : (nameOf(id) ?? t("propertyLabel"))),
    generatedAt: new Date(),
  });
  return deliverReport(
    ws,
    what === "items" ? "owned_items" : "purchases",
    what === "items"
      ? { locationId: place }
      : {
          from: year.year,
          to: addDays(addMonths(year.year, 12), -1),
          locationId: place,
        },
    report,
    format,
    `${what === "items" ? "owned-items" : "capex"}-${name}-${(what === "items" ? londonToday() : year.year).slice(0, 7)}`
      .replace(/[^a-z0-9]+/gi, "-")
      .toLowerCase(),
  );
}
