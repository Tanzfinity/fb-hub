import "server-only";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import type { Finding, ReportFile } from "@/lib/report-file/model";
import type { Report } from "@/modules/reporting/report";
import { measureSection, reportBase, shortDate, type BuildContext, type Measure } from "./context";

/**
 * Operations summary: checklists, tasks, issues, corrective actions, handovers and briefings.
 * Red: checklists missed or done late, temperatures out of range, corrective actions, tasks
 * and issues still open or overdue now, handovers not acknowledged.
 */
export async function buildOperations(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.operations");
  const m = await getTranslations("reports.csv");
  const { ws, scope } = ctx;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("report_operations", {
    p_organisation_id: ws.organisation.id,
    p_from: scope.from,
    p_to: scope.to,
    p_location_id: scope.location === "all" ? null : (scope.locations[0]?.id ?? null),
  });
  if (error || !data) throw new Error("report_operations failed");
  const r = data as Report;
  const c = r.checklists;
  const missed = Math.max(0, c.due - c.completed);
  const late = Math.max(0, c.completed - c.on_time);
  const unread = Math.max(0, r.handovers.submitted - r.handovers.acknowledged);
  const labels = { measure: t("measure"), value: t("value") };
  const area = (heading: string, items: Measure[]) => measureSection(heading, labels, items);
  const problems =
    missed +
    late +
    r.temperatures.out_of_range +
    r.corrective_actions.open_now +
    r.tasks.overdue_now +
    r.issues.open_now +
    unread;
  const findings: Finding[] = [
    {
      text: t("findChecklists", {
        done: c.completed,
        due: c.due,
        pct: c.due ? Math.round((c.completed / c.due) * 100) : 0,
      }),
    },
  ];
  if (missed || late)
    findings.push({ text: t("findChecklistProblems", { missed, late }), problem: true });
  if (c.most_missed.length)
    findings.push({
      text: t("findMostMissed", { name: c.most_missed[0].name, missed: c.most_missed[0].missed }),
      problem: true,
    });
  if (r.tasks.overdue_now)
    findings.push({ text: t("findOverdue", { count: r.tasks.overdue_now }), problem: true });
  if (r.issues.open_now)
    findings.push({ text: t("findIssuesOpen", { count: r.issues.open_now }), problem: true });
  if (!problems) findings.push({ text: t("findNone") });

  const daily = c.daily.filter((d) => d.due > 0);
  return {
    ...(await reportBase(ctx, {
      title: t("title"),
      about: t("about"),
      glossary: [
        [t("g.missedTerm"), t("g.missed")],
        [t("g.lateTerm"), t("g.late")],
        [t("g.overdueTerm"), t("g.overdue")],
        [t("g.openTerm"), t("g.open")],
        [t("g.excludedTerm"), t("g.excluded")],
      ],
    })),
    findings,
    figures: [
      { label: t("fig.checklists"), value: `${c.completed} / ${c.due}` },
      { label: t("fig.missed"), value: String(missed), problem: missed > 0 },
      {
        label: t("fig.overdue"),
        value: String(r.tasks.overdue_now),
        problem: r.tasks.overdue_now > 0,
      },
      {
        label: t("fig.issuesOpen"),
        value: String(r.issues.open_now),
        problem: r.issues.open_now > 0,
      },
    ],
    sections: [
      area(t("secChecklists"), [
        { label: m("checklistsDue"), value: c.due },
        { label: m("checklistsCompleted"), value: c.completed },
        { label: m("checklistsOnTime"), value: c.on_time },
        { label: t("checklistsMissed"), value: missed, bad: missed > 0 },
        { label: t("checklistsLate"), value: late, bad: late > 0 },
        { label: m("checklistTemperatureReadings"), value: r.temperatures.readings },
        {
          label: m("checklistTemperatureOutOfRange"),
          value: r.temperatures.out_of_range,
          bad: r.temperatures.out_of_range > 0,
        },
      ]),
      {
        heading: t("secMostMissed"),
        columns: [
          { label: t("colChecklist"), width: 3 },
          { label: t("colMissed"), kind: "number" },
          { label: t("colDue"), kind: "number" },
        ],
        rows: c.most_missed.map((x) => [x.name, x.missed, x.due]),
        problems: c.most_missed.map((x) => (x.missed > 0 ? [0, 1] : undefined)),
        empty: t("noneMissed"),
      },
      {
        heading: t("secDaily"),
        columns: [
          { label: t("colDate") },
          { label: m("checklistsDue"), kind: "number" },
          { label: m("checklistsCompleted"), kind: "number" },
          { label: t("colMissed"), kind: "number" },
        ],
        rows: daily.map((d) => [
          shortDate(d.date),
          d.due,
          d.completed,
          Math.max(0, d.due - d.completed),
        ]),
        problems: daily.map((d) => (d.completed < d.due ? [0, 3] : undefined)),
        total: [t("total"), c.due, c.completed, missed],
        totalProblems: missed ? [3] : [],
        empty: t("noChecklists"),
      },
      area(t("secCorrective"), [
        { label: m("correctiveOpened"), value: r.corrective_actions.opened },
        { label: m("correctiveResolved"), value: r.corrective_actions.resolved },
        {
          label: t("correctiveOpenNow"),
          value: r.corrective_actions.open_now,
          bad: r.corrective_actions.open_now > 0,
        },
        { label: m("correctiveMedianHours"), value: r.corrective_actions.median_hours_to_resolve },
      ]),
      area(t("secTasks"), [
        { label: m("tasksCreated"), value: r.tasks.created },
        { label: m("tasksCompleted"), value: r.tasks.completed },
        { label: m("tasksOnTime"), value: r.tasks.completed_on_time },
        { label: m("tasksOverdueNow"), value: r.tasks.overdue_now, bad: r.tasks.overdue_now > 0 },
      ]),
      area(t("secIssues"), [
        { label: m("issuesReported"), value: r.issues.reported },
        { label: m("issuesResolved"), value: r.issues.resolved },
        { label: t("issuesOpenNow"), value: r.issues.open_now, bad: r.issues.open_now > 0 },
        { label: m("issuesMedianHours"), value: r.issues.median_hours_to_resolve },
      ]),
      area(t("secHandovers"), [
        { label: m("handoversSubmitted"), value: r.handovers.submitted },
        { label: m("handoversAcknowledged"), value: r.handovers.acknowledged },
        { label: t("handoversUnread"), value: unread, bad: unread > 0 },
        { label: m("handoversMedianMinutes"), value: r.handovers.median_minutes_to_acknowledge },
        { label: m("briefingsPublished"), value: r.briefings.published },
        { label: m("briefingReads"), value: r.briefings.acknowledgements },
      ]),
    ],
    problemCount: problems,
  };
}
