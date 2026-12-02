import { type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { can, getWorkspace } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { formatDate, isoToLondonLocal, londonToday } from "@/core/time";
import { toCsv } from "@/modules/reporting/report";
import { loadRotaWeek } from "@/modules/rota/data";
import { parseWeek } from "@/modules/rota/week";
import { workedHours } from "@/modules/rota/working-time";

/**
 * CSV of one week's rota at the current property, for printing or payroll
 * preparation. Same checks as the rota page for managers; RLS applies again.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  if (!ws.enabledModules.has("rota") || !can(ws, "rota.manage")) {
    return new Response(null, { status: 404 });
  }
  const { current } = await getCurrentProperty(ws);
  if (!current) return new Response(null, { status: 404 });
  const t = await getTranslations("rota.csv");
  const monday = parseWeek(request.nextUrl.searchParams.get("week") ?? undefined, londonToday());
  const data = await loadRotaWeek(ws, current.id, monday);
  const name = new Map(data.people.map((p) => [p.membershipId, p.name]));
  const dept = new Map(data.departments.map((d) => [d.id, d.name]));
  const local = (iso: string) => isoToLondonLocal(iso);
  const rows: (string | number | null)[][] = [
    [
      t("date"),
      t("person"),
      t("start"),
      t("end"),
      t("break"),
      t("hours"),
      t("department"),
      t("role"),
      t("status"),
      t("notes"),
    ],
    ...data.shifts.map((s) => [
      formatDate(local(s.starts_at).slice(0, 10)),
      s.membership_id ? (name.get(s.membership_id) ?? "") : t("open"),
      local(s.starts_at).slice(11, 16),
      local(s.ends_at).slice(11, 16),
      s.break_minutes,
      Math.round(
        workedHours({ startsAt: s.starts_at, endsAt: s.ends_at, breakMinutes: s.break_minutes }) *
          100,
      ) / 100,
      s.department_id ? (dept.get(s.department_id) ?? "") : "",
      s.role_label ?? "",
      s.status === "draft" ? t("draft") : t("published"),
      s.notes ?? "",
    ]),
  ];
  const file = `rota-${current.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${monday}.csv`;
  return new Response(`﻿${toCsv(rows)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
