import "server-only";
import { getTranslations } from "next-intl/server";
import { workspaceCovers } from "@/core/department-limits";
import { workforceReportAccess } from "@/core/workforce-reports";
import type { AttendanceRow, OvertimeRow, TrainingRow } from "@/core/workforce-report-file";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Finding, ReportFile, Section } from "@/lib/report-file/model";
import { reportBase, type BuildContext } from "./context";

const h = (minutes: number) => Math.round((minutes / 60) * 100) / 100;

/**
 * Attendance by person (late, left early, no-shows, absences), weeks over contracted hours,
 * and training shifts. Red: late, early, no-shows and hours over contract. Recorded absences
 * (leave, sickness) are expected, so they are not red.
 */
export async function buildAttendance(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.attendance");
  const tw = await getTranslations("reportFile.workforce");
  const { ws, scope } = ctx;
  const access = workforceReportAccess(ws);
  const supabase = await createClient();
  const attendanceOn = access.attendance && scope.locations.length > 0;
  // The database gives a department's manager only their own departments: say so.
  const ownDepartments =
    attendanceOn &&
    scope.locations.some((l) => workspaceCovers(ws, "whole_property", l.id) !== true);
  const perLocation = attendanceOn
    ? await Promise.all(
        scope.locations.map(async (loc) => {
          const [att, over] = await Promise.all([
            supabase.rpc("attendance_summary", {
              p_location: loc.id,
              p_from: scope.from,
              p_to: scope.to,
            }),
            fetchAll<OvertimeRow>((a, b) =>
              supabase
                .rpc("overtime_summary", { p_location: loc.id, p_from: scope.from, p_to: scope.to })
                .order("week_start")
                .order("full_name")
                .order("membership_id")
                .range(a, b),
            ),
          ]);
          if (att.error || over.error) throw new Error("attendance report failed");
          return {
            loc,
            attendance: (att.data ?? []) as AttendanceRow[],
            overtime: ((over.data ?? []) as OvertimeRow[]).filter(
              (r) =>
                r.contracted_hours !== null && r.worked_minutes > Number(r.contracted_hours) * 60,
            ),
          };
        }),
      )
    : [];
  const [training, departments] = await Promise.all([
    access.training
      ? fetchAll<TrainingRow>((a, b) =>
          supabase
            .rpc("training_report", {
              p_org: ws.organisation.id,
              p_from: scope.from,
              p_to: scope.to,
            })
            .order("work_date")
            .order("full_name")
            .order("shift_id")
            .range(a, b),
        )
      : Promise.resolve({ data: [] as TrainingRow[], error: null }),
    supabase.from("departments").select("id, name").eq("organisation_id", ws.organisation.id),
  ]);
  if (training.error || departments.error) throw new Error("attendance report failed");
  const deptName = new Map((departments.data ?? []).map((d) => [d.id, d.name]));

  const sum = (k: "late_count" | "early_count" | "no_shows" | "recorded_absences" | "shifts") =>
    perLocation.reduce((a, p) => a + p.attendance.reduce((b, r) => b + Number(r[k] || 0), 0), 0);
  const late = sum("late_count");
  const early = sum("early_count");
  const noShows = sum("no_shows");
  const shifts = sum("shifts");
  const overWeeks = perLocation.reduce((a, p) => a + p.overtime.length, 0);
  const problems = late + early + noShows + overWeeks;
  const many = perLocation.length > 1;
  const sections: Section[] = [];
  for (const p of perLocation) {
    const rows = [...p.attendance].sort(
      (a, b) =>
        b.no_shows + b.late_count + b.early_count - (a.no_shows + a.late_count + a.early_count) ||
        a.full_name.localeCompare(b.full_name, "en-GB"),
    );
    sections.push({
      heading: many ? `${t("secAttendance")} – ${p.loc.name}` : t("secAttendance"),
      empty: tw("none"),
      columns: [
        { label: tw("person"), width: 2.5 },
        { label: tw("shifts"), kind: "number" },
        { label: tw("late"), kind: "number" },
        { label: tw("lateMinutes"), kind: "number" },
        { label: tw("early"), kind: "number" },
        { label: tw("noShows"), kind: "number" },
        { label: tw("absences"), kind: "number" },
      ],
      rows: rows.map((r) => [
        r.full_name,
        r.shifts,
        r.late_count,
        r.late_minutes,
        r.early_count,
        r.no_shows,
        r.recorded_absences,
      ]),
      problems: rows.map((r) => {
        const cols = [
          ...(r.late_count ? [2, 3] : []),
          ...(r.early_count ? [4] : []),
          ...(r.no_shows ? [5] : []),
        ];
        return cols.length ? [0, ...cols] : undefined;
      }),
    });
    sections.push({
      heading: many ? `${t("secOvertime")} – ${p.loc.name}` : t("secOvertime"),
      empty: t("noOvertime"),
      columns: [
        { label: tw("person"), width: 2.5 },
        { label: tw("weekOf") },
        { label: tw("worked"), kind: "number" },
        { label: tw("contracted"), kind: "number" },
        { label: tw("over"), kind: "number" },
      ],
      rows: p.overtime.map((r) => [
        r.full_name,
        formatDate(r.week_start),
        h(r.worked_minutes),
        Number(r.contracted_hours),
        h(r.worked_minutes - Number(r.contracted_hours) * 60),
      ]),
      problems: p.overtime.map(() => [0, 4]),
    });
  }
  if (access.training)
    sections.push({
      heading: t("secTraining"),
      empty: tw("none"),
      columns: [
        { label: tw("date") },
        { label: tw("person"), width: 2.5 },
        { label: tw("department"), width: 2 },
        { label: tw("rotaHours"), kind: "number" },
        { label: tw("clockedHours"), kind: "number" },
      ],
      rows: (training.data ?? []).map((r) => [
        formatDate(r.work_date),
        r.full_name,
        r.department_id ? (deptName.get(r.department_id) ?? "") : "",
        h(r.rota_minutes),
        r.worked_minutes === null ? null : h(r.worked_minutes),
      ]),
    });

  const findings: Finding[] = [];
  if (ownDepartments) findings.push({ text: t("ownDepartments") });
  if (attendanceOn) {
    findings.push({ text: t("findShifts", { count: shifts }) });
    if (late) findings.push({ text: t("findLate", { count: late }), problem: true });
    if (early) findings.push({ text: t("findEarly", { count: early }), problem: true });
    if (noShows) findings.push({ text: t("findNoShows", { count: noShows }), problem: true });
    if (overWeeks) findings.push({ text: t("findOver", { count: overWeeks }), problem: true });
    if (!problems) findings.push({ text: t("findNone") });
  }
  if (access.training)
    findings.push({ text: t("findTraining", { count: training.data?.length ?? 0 }) });
  return {
    ...(await reportBase(ctx, {
      title: t("title"),
      about: t("about"),
      usesProperty: attendanceOn,
      glossary: [
        [tw("late"), t("g.late")],
        [tw("early"), t("g.early")],
        [tw("noShows"), t("g.noShow")],
        [tw("absences"), t("g.absences")],
        [tw("over"), t("g.over")],
      ],
    })),
    findings,
    figures: attendanceOn
      ? [
          { label: tw("shifts"), value: String(shifts) },
          { label: tw("late"), value: String(late), problem: late > 0 },
          { label: tw("noShows"), value: String(noShows), problem: noShows > 0 },
          { label: t("fig.over"), value: String(overWeeks), problem: overWeeks > 0 },
        ]
      : undefined,
    sections,
    problemCount: problems,
  };
}
