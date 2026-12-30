import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { can, getWorkspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { deliverReport, formatOr400, reportLabels } from "@/core/report-download";
import { labourCostSections, workforcePeriod } from "@/core/workforce-report-file";
import { formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";

/**
 * Labour cost download (CSV, Excel or PDF): cost by property and department and pay rate
 * changes for the period. Pay data: HR & Pay and Time & attendance on, pay.manage and a
 * two-step (aal2) session, else 404 whatever the URL. The database checks the same again.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (
    !ws.enabledModules.has("hr_pay") ||
    !ws.enabledModules.has("time_attendance") ||
    !can(ws, "pay.manage") ||
    !twoStepOk(ws)
  ) {
    return new Response(null, { status: 404 });
  }
  const sp = request.nextUrl.searchParams;
  const format = formatOr400(sp.get("format"));
  if (format instanceof Response) return format;
  const { from, to } = workforcePeriod(
    { from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined },
    londonToday(),
  );
  const org = ws.organisation.id;
  const supabase = await createClient();
  const [cost, changes, locations, departments] = await Promise.all([
    supabase.rpc("labour_cost_breakdown", { p_org: org, p_from: from, p_to: to }),
    supabase.rpc("pay_rate_changes", { p_org: org, p_from: from, p_to: to }),
    supabase.from("locations").select("id, name").eq("organisation_id", org),
    supabase.from("departments").select("id, name").eq("organisation_id", org),
  ]);
  if (cost.error || changes.error || locations.error || departments.error) {
    return new Response(null, { status: 503 });
  }
  const tf = await getTranslations("reportFile");
  const tl = await getTranslations("reportFile.labour");
  return deliverReport(
    ws,
    "labour_cost",
    { from, to },
    {
      title: tf("titles.labourCost"),
      business: ws.organisation.name,
      meta: [[tf("period"), `${formatDate(from)} – ${formatDate(to)}`]],
      sections: labourCostSections({
        cost: cost.data ?? [],
        changes: changes.data ?? [],
        places: new Map((locations.data ?? []).map((l) => [l.id, l.name])),
        departments: new Map((departments.data ?? []).map((d) => [d.id, d.name])),
        t: (k) => tl(k),
      }),
      footnote: tf("payFootnote"),
      generatedAt: new Date(),
      labels: await reportLabels(),
    },
    format,
    `labour-cost-${from}-to-${to}`,
  );
}
