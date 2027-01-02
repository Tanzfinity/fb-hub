import { propertyLimits } from "@/core/property-limits";
import { reportAccess } from "@/modules/reporting/reports/access";
import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { getWorkspace } from "@/core/tenancy";
import { deliverReport, formatOr400 } from "@/core/report-download";
import { resolveScope } from "@/modules/reporting/reports/context";
import {
  busyResponse,
  checkPeriod,
  downloadOf,
  ReportBusy,
  ReportTooLong,
} from "@/modules/reporting/reports/covers";
import { canOpen, findReport } from "@/modules/reporting/reports/registry";

/**
 * A report as a file (?format=xlsx|csv|pdf) for the same period and property as the screen.
 * Same checks as the screen (module, permission, two-step for Pay); recorded in the export
 * audit log before it is sent, where log_export checks the rule again.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string; key: string }> },
) {
  const { orgSlug, key } = await params;
  const ws = await getWorkspace(orgSlug);
  const def = findReport(key);
  if (!def || !canOpen(ws, def)) return new Response(null, { status: 404 });
  const sp = request.nextUrl.searchParams;
  const format = formatOr400(sp.get("format"));
  if (format instanceof Response) return format;
  const access = reportAccess(def, await propertyLimits(ws), await resolveScope(ws, sp));
  if (access.state !== "open")
    return new Response(null, { status: access.state === "failed" ? 503 : 403 });
  const scope = access.scope;
  let report;
  try {
    checkPeriod(def.maxDays, scope.from, scope.to);
    report = await def.build({ ws, scope, generatedAt: new Date() });
  } catch (error) {
    const t = await getTranslations("reportScreens.common");
    if (error instanceof ReportTooLong)
      return new Response(error.maxDays ? t("tooLong", { days: error.maxDays }) : t("tooMany"), {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    if (!(error instanceof ReportBusy)) throw error;
    return busyResponse(t("busy"));
  }
  const { slug, detail } = downloadOf(key, scope, report.covers);
  return deliverReport(ws, def.exportKind, detail, report, format, slug);
}
