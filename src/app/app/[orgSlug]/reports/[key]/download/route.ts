import { propertyLimits } from "@/core/property-limits";
import { reportAccess } from "@/modules/reporting/reports/access";
import { type NextRequest } from "next/server";
import { getWorkspace } from "@/core/tenancy";
import { deliverReport, formatOr400 } from "@/core/report-download";
import { resolveScope } from "@/modules/reporting/reports/context";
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
  const report = await def.build({ ws, scope, generatedAt: new Date() });
  const place = scope.location === "all" ? "all-properties" : (scope.locations[0]?.name ?? "");
  const slug = `${key}-${place}-${scope.from}-to-${scope.to}`
    .replace(/[^a-z0-9]+/gi, "-")
    .toLowerCase();
  return deliverReport(
    ws,
    def.exportKind,
    {
      from: scope.from,
      to: scope.to,
      locationId: scope.location === "all" ? null : (scope.locations[0]?.id ?? null),
    },
    report,
    format,
    slug,
  );
}
