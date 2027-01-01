import "server-only";
import { check } from "./list";
import { getTranslations } from "next-intl/server";
import { listFormerPeople, listTeam } from "@/core/people";
import { addDays, isoToLondonLocal } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Cell, Finding, ReportFile } from "@/lib/report-file/model";
import { weekBounds } from "@/modules/rota/week";
import { workedHours } from "@/modules/rota/working-time";
import { reportBase, shortDate, type BuildContext } from "./context";

type ShiftRow = {
  id: string;
  membership_id: string | null;
  department_id: string | null;
  location_id: string;
  starts_at: string;
  ends_at: string;
  break_minutes: number;
  role_label: string | null;
  notes: string | null;
  status: string;
};

/**
 * Every shift in the period at the chosen properties. Red: open shifts (nobody assigned)
 * and shifts still in draft (staff cannot see them).
 */
export async function buildRota(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.rota");
  const c = await getTranslations("rota.csv");
  const { ws, scope } = ctx;
  const supabase = await createClient();
  const ids = scope.locations.map((l) => l.id);
  const [team, former, shiftsRes, departments] = await Promise.all([
    listTeam(ws),
    listFormerPeople(ws),
    ids.length
      ? fetchAll<ShiftRow>((a, b) =>
          supabase
            .from("shifts")
            .select(
              "id, membership_id, department_id, location_id, starts_at, ends_at, break_minutes, role_label, notes, status",
            )
            .eq("organisation_id", ws.organisation.id)
            .in("location_id", ids)
            .gte("starts_at", weekBounds(scope.from).startIso)
            .lt("starts_at", weekBounds(addDays(scope.to, 1)).startIso)
            .order("starts_at")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve({ data: [] as ShiftRow[], error: null }),
    supabase.from("departments").select("id, name").eq("organisation_id", ws.organisation.id),
  ]);
  check("rota", shiftsRes, departments);
  const name = new Map([...former, ...team].map((p) => [p.membershipId, p.name]));
  const dept = new Map((departments.data ?? []).map((d) => [d.id, d.name]));
  const place = new Map(scope.locations.map((l) => [l.id, l.name]));
  const many = scope.locations.length > 1;
  const shifts = (shiftsRes.data ?? []).filter((s) => {
    const day = isoToLondonLocal(s.starts_at).slice(0, 10);
    return day >= scope.from && day <= scope.to;
  });
  let hours = 0;
  let open = 0;
  let draft = 0;
  const rows: Cell[][] = [];
  const problems: (number[] | undefined)[] = [];
  const off = many ? 1 : 0;
  for (const s of shifts) {
    const local = isoToLondonLocal(s.starts_at);
    const h =
      Math.round(
        workedHours({ startsAt: s.starts_at, endsAt: s.ends_at, breakMinutes: s.break_minutes }) *
          100,
      ) / 100;
    hours += h;
    const isOpen = !s.membership_id;
    const isDraft = s.status === "draft";
    if (isOpen) open++;
    if (isDraft) draft++;
    rows.push([
      shortDate(local.slice(0, 10)),
      ...(many ? [place.get(s.location_id) ?? ""] : []),
      isOpen ? c("open") : (name.get(s.membership_id!) ?? ""),
      local.slice(11, 16),
      isoToLondonLocal(s.ends_at).slice(11, 16),
      s.break_minutes,
      h,
      s.department_id ? (dept.get(s.department_id) ?? "") : "",
      s.role_label ?? "",
      isDraft ? t("draftNotPublished") : c("published"),
      s.notes ?? "",
    ]);
    const cols = [...(isOpen ? [1 + off] : []), ...(isDraft ? [8 + off] : [])];
    problems.push(cols.length ? [0, ...cols] : undefined);
  }
  hours = Math.round(hours * 100) / 100;
  const people = new Set(shifts.filter((s) => s.membership_id).map((s) => s.membership_id)).size;
  const findings: Finding[] = [{ text: t("findShifts", { count: shifts.length, hours, people }) }];
  if (open) findings.push({ text: t("findOpen", { count: open }), problem: true });
  if (draft) findings.push({ text: t("findDraft", { count: draft }), problem: true });
  if (shifts.length && !open && !draft) findings.push({ text: t("findNone") });
  const total: Cell[] = [
    t("total", { count: shifts.length }),
    ...(many ? [""] : []),
    "",
    "",
    "",
    "",
    hours,
    "",
    "",
    "",
    "",
  ];
  return {
    ...(await reportBase(ctx, {
      title: t("title"),
      about: t("about"),
      glossary: [
        [c("open"), t("g.open")],
        [c("draft"), t("g.draft")],
        [c("hours"), t("g.hours")],
      ],
    })),
    findings,
    figures: [
      { label: t("fig.shifts"), value: String(shifts.length) },
      { label: t("fig.hours"), value: hours.toLocaleString("en-GB") },
      { label: t("fig.open"), value: String(open), problem: open > 0 },
      { label: t("fig.draft"), value: String(draft), problem: draft > 0 },
    ],
    sections: [
      {
        heading: t("tableHeading"),
        columns: [
          { label: c("date"), width: 1.4 },
          ...(many ? [{ label: t("colProperty"), width: 2 }] : []),
          { label: c("person"), width: 2 },
          { label: c("start") },
          { label: c("end") },
          { label: c("break"), kind: "number" as const },
          { label: c("hours"), kind: "number" as const },
          { label: c("department"), width: 2 },
          { label: c("role"), width: 2 },
          { label: c("status"), width: 1.5 },
          { label: c("notes"), width: 3 },
        ],
        rows,
        problems,
        total,
        empty: t("empty"),
      },
    ],
    problemCount: open + draft,
  };
}
