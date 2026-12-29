import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { getWorkspace } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { deliverReport, formatOr400, reportLabels } from "@/core/report-download";
import { attendanceAt, workforceReportAccess } from "@/core/workforce-reports";
import { workforcePeriod, workforceSections } from "@/core/workforce-report-file";
import { formatDate, londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";

/**
 * Workforce report download (CSV, Excel or PDF): attendance and overtime at the current
 * property (time.manage) and training shifts (rota.manage), as on the Workforce reports page.
 * No pay figures: those are in the Labour cost download. Logged before it is sent.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  const access = workforceReportAccess(ws);
  if (!ws.enabledModules.has("staff") || !(access.attendance || access.training)) {
    return new Response(null, { status: 404 });
  }
  const sp = request.nextUrl.searchParams;
  const format = formatOr400(sp.get("format"));
  if (format instanceof Response) return format;
  const { from, to } = workforcePeriod(
    { from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined },
    londonToday(),
  );
  const { current } = await getCurrentProperty(ws);
  const attendanceOn = !!current && attendanceAt(ws, current.id);
  if (!attendanceOn && !access.training) return new Response(null, { status: 403 });
  const supabase = await createClient();
  const none = Promise.resolve({ data: null, error: null });
  const [attendance, overtime, training, departments] = await Promise.all([
    attendanceOn
      ? supabase.rpc("attendance_summary", { p_location: current!.id, p_from: from, p_to: to })
      : none,
    attendanceOn
      ? fetchAll((a, b) =>
          supabase
            .rpc("overtime_summary", { p_location: current!.id, p_from: from, p_to: to })
            .order("week_start")
            .order("full_name")
            .order("membership_id")
            .range(a, b),
        )
      : none,
    access.training
      ? fetchAll((a, b) =>
          supabase
            .rpc("training_report", { p_org: ws.organisation.id, p_from: from, p_to: to })
            .order("work_date")
            .order("full_name")
            .order("shift_id")
            .range(a, b),
        )
      : none,
    supabase.from("departments").select("id, name").eq("organisation_id", ws.organisation.id),
  ]);
  if (attendance.error || overtime.error || training.error || departments.error) {
    return new Response(null, { status: 503 });
  }
  const tf = await getTranslations("reportFile");
  const tw = await getTranslations("reportFile.workforce");
  const meta: [string, string][] = [[tf("period"), `${formatDate(from)} – ${formatDate(to)}`]];
  if (attendanceOn) meta.unshift([tf("property"), current!.name]);
  return deliverReport(
    ws,
    "workforce",
    { from, to, locationId: attendanceOn ? current!.id : null },
    {
      title: tf("titles.workforce"),
      business: ws.organisation.name,
      meta,
      sections: workforceSections({
        access: { attendance: attendanceOn, training: access.training },
        attendance: attendance.data ?? [],
        overtime: overtime.data ?? [],
        training: training.data ?? [],
        departments: new Map((departments.data ?? []).map((d) => [d.id, d.name])),
        t: (k) => tw(k),
      }),
      generatedAt: new Date(),
      labels: await reportLabels(),
    },
    format,
    `workforce-report-${from}-to-${to}`,
  );
}
