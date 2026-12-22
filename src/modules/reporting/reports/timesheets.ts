import "server-only";
import { getTranslations } from "next-intl/server";
import type { Finding, ReportFile } from "@/lib/report-file/model";
import { loadTimesheetRange } from "@/modules/time/data";
import type { Flag } from "@/modules/time/attendance";
import { reportBase, shortDate, type BuildContext } from "./context";
import { timesheetSection } from "./timesheets-core";

/** Timesheets for the period: clock times against the rota, problems in red. */
export async function buildTimesheets(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.timesheets");
  const tf = await getTranslations("time.flags");
  const { scope, ws } = ctx;
  const blocks = await Promise.all(
    scope.locations.map(async (l) => {
      const d = await loadTimesheetRange(ws, l.id, scope.from, scope.to);
      if (d.failed.any) throw new Error("timesheets report failed");
      return { property: l.name, rows: d.rows, noShows: d.noShows, names: d.names };
    }),
  );
  const flag = (f: Flag) =>
    f.kind === "outside"
      ? f.metres === null
        ? tf("outsideUnknown")
        : tf("outside", {
            distance: f.metres >= 1000 ? `${(f.metres / 1000).toFixed(1)} km` : `${f.metres} m`,
          })
      : "minutes" in f
        ? tf(f.kind, { minutes: f.minutes })
        : tf(f.kind);
  const { section, counts } = timesheetSection(
    blocks.map((b) => ({ ...b, property: blocks.length > 1 ? b.property : null })),
    {
      columns: {
        date: t("col.date"),
        person: t("col.person"),
        property: t("col.property"),
        shift: t("col.shift"),
        clockIn: t("col.clockIn"),
        clockOut: t("col.clockOut"),
        breaks: t("col.breaks"),
        hours: t("col.hours"),
        problem: t("col.problem"),
      },
      notOnRota: tf("unplanned"),
      missedClockIn: t("missedClockIn"),
      flag,
      day: shortDate,
      total: (shifts) => t("total", { shifts }),
      problems: (count) => t("problemCount", { count }),
      empty: t("empty"),
    },
  );
  const hours = Math.round((counts.minutes / 60) * 10) / 10;
  const findings: Finding[] = [t("findWorked", { shifts: counts.shifts, hours })].map((text) => ({
    text,
  }));
  if (counts.problemRows) {
    const parts = [
      counts.late && t("partLate", { count: counts.late }),
      counts.missed && t("partMissed", { count: counts.missed }),
      counts.longBreak && t("partLongBreak", { count: counts.longBreak }),
      counts.early && t("partEarly", { count: counts.early }),
      counts.notClockedOut && t("partNotOut", { count: counts.notClockedOut }),
      counts.other && t("partOther", { count: counts.other }),
    ].filter(Boolean);
    findings.push({
      text: t("findProblems", { count: counts.problemRows, parts: parts.join(", ") }),
      problem: true,
    });
    const ok = counts.shifts + counts.missed - counts.problemRows;
    const all = counts.shifts + counts.missed;
    findings.push({ text: t("findOk", { ok, pct: all ? Math.round((ok / all) * 100) : 0 }) });
  } else {
    findings.push({ text: t("findNone") });
  }
  return {
    ...(await reportBase(ctx, {
      title: t("title"),
      about: t("about"),
      glossary: [
        [t("g.lateTerm"), t("g.late")],
        [t("g.missedTerm"), t("g.missed")],
        [t("g.longBreakTerm"), t("g.longBreak")],
        [t("g.earlyTerm"), t("g.early")],
        [t("g.hoursTerm"), t("g.hours")],
        [t("g.excludedTerm"), t("g.excluded")],
      ],
    })),
    findings,
    figures: [
      { label: t("fig.shifts"), value: counts.shifts.toLocaleString("en-GB") },
      { label: t("fig.hours"), value: hours.toLocaleString("en-GB") },
      { label: t("fig.late"), value: String(counts.late), problem: counts.late > 0 },
      { label: t("fig.missed"), value: String(counts.missed), problem: counts.missed > 0 },
      { label: t("fig.longBreak"), value: String(counts.longBreak), problem: counts.longBreak > 0 },
    ],
    sections: [{ ...section, heading: t("tableHeading") }],
    problemCount: counts.problemRows,
  };
}
