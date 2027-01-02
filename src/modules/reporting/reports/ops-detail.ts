import "server-only";
import { getTranslations } from "next-intl/server";
import { isoToLondonLocal } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Finding, ReportFile } from "@/lib/report-file/model";
import type { BuildContext } from "./context";
import { checklistOutcome, checklistsDue, type DueTemplate } from "./due";
import {
  check,
  day,
  listReport,
  locationIds,
  nameLookup,
  periodIso,
  stamp,
  type ListRow,
} from "./list";

const nowLocal = (ctx: BuildContext) => isoToLondonLocal(ctx.generatedAt.toISOString());

/** Each scheduled checklist due in the period: on time, late or missed (late and missed in red). */
export async function buildChecklists(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.checklists");
  const supabase = await createClient();
  const org = ctx.ws.organisation.id;
  const ids = locationIds(ctx);
  const [templates, runs, names] = await Promise.all([
    supabase
      .from("checklist_templates")
      .select(
        "id, name, location_id, frequency, weekdays, due_time, current_version_id, created_at, archived_at",
      )
      .eq("organisation_id", org)
      .in("frequency", ["daily", "weekly"]),
    ids.length
      ? fetchAll<{
          id: string;
          template_id: string;
          location_id: string;
          run_date: string;
          status: string;
          completed_at: string | null;
          completed_by: string | null;
        }>((a, b) =>
          supabase
            .from("checklist_runs")
            .select("id, template_id, location_id, run_date, status, completed_at, completed_by")
            .eq("organisation_id", org)
            .eq("is_scheduled", true)
            .in("location_id", ids)
            .gte("run_date", ctx.scope.from)
            .lte("run_date", ctx.scope.to)
            .order("run_date")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve({ data: [], error: null }),
    nameLookup(ctx),
  ]);
  check("checklists", templates, runs);
  const tpl = new Map((templates.data ?? []).map((x) => [x.id, x]));
  const runBy = new Map(
    (runs.data ?? []).map((r) => [`${r.template_id}|${r.location_id}|${r.run_date}`, r]),
  );
  const now = nowLocal(ctx);
  const counts = { onTime: 0, late: 0, missed: 0, notDue: 0 };
  const missedBy = new Map<string, number>();
  const rows: ListRow[] = [];
  for (const d of checklistsDue(
    (templates.data ?? []) as DueTemplate[],
    ids,
    ctx.scope.from,
    ctx.scope.to,
  )) {
    const run = runBy.get(`${d.templateId}|${d.locationId}|${d.day}`);
    const done = run?.status === "completed" && run.completed_at;
    const outcome = checklistOutcome(
      d.day,
      d.dueTime,
      done ? isoToLondonLocal(run.completed_at!).slice(0, 16) : null,
      now,
    );
    counts[outcome]++;
    const name = tpl.get(d.templateId)?.name ?? "";
    if (outcome === "missed") missedBy.set(name, (missedBy.get(name) ?? 0) + 1);
    rows.push({
      locationId: d.locationId,
      cells: [
        day(d.day),
        name,
        d.dueTime ? d.dueTime.slice(0, 5) : t("anyTime"),
        done ? stamp(run.completed_at) : run ? t("started") : "",
        done ? names(run.completed_by, true) : "",
        t(`outcome.${outcome}`),
      ],
      bad: outcome === "late" ? [3, 5] : outcome === "missed" ? [5] : undefined,
    });
  }
  const due = counts.onTime + counts.late + counts.missed;
  const findings: Finding[] = [
    { text: t("findDue", { due, onTime: counts.onTime, notDue: counts.notDue }) },
  ];
  if (counts.late) findings.push({ text: t("findLate", { count: counts.late }), problem: true });
  if (counts.missed) {
    const worst = [...missedBy].sort((a, b) => b[1] - a[1])[0]!;
    findings.push({
      text: t("findMissed", { count: counts.missed, name: worst[0], times: worst[1] }),
      problem: true,
    });
  }
  if (due && !counts.late && !counts.missed) findings.push({ text: t("findNone") });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("outcome.onTime"), t("g.onTime")],
      [t("outcome.late"), t("g.late")],
      [t("outcome.missed"), t("g.missed")],
      [t("outcome.notDue"), t("g.notDue")],
    ],
    findings,
    figures: [
      { label: t("fig.due"), value: String(due) },
      { label: t("fig.onTime"), value: String(counts.onTime) },
      { label: t("fig.late"), value: String(counts.late), problem: counts.late > 0 },
      { label: t("fig.missed"), value: String(counts.missed), problem: counts.missed > 0 },
    ],
    tables: [
      {
        heading: t("heading"),
        columns: [
          { label: t("col.date"), width: 1.4 },
          { label: t("col.checklist"), width: 3 },
          { label: t("col.dueBy") },
          { label: t("col.completed"), width: 1.6 },
          { label: t("col.by"), width: 2 },
          { label: t("col.result"), width: 1.4 },
        ],
        rows,
        empty: t("empty"),
      },
    ],
    problemCount: counts.late + counts.missed,
  });
}

type TaskRow = {
  id: string;
  location_id: string | null;
  title: string;
  priority: string;
  due_at: string | null;
  assignee_id: string | null;
  status: string;
  completed_at: string | null;
  created_at: string;
};

/** Tasks created, due or completed in the period, and every task still overdue. */
export async function buildTasks(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.tasks");
  const supabase = await createClient();
  const { start, end } = periodIso(ctx);
  const ids = locationIds(ctx);
  const nowIso = ctx.generatedAt.toISOString();
  const [res, names] = await Promise.all([
    ids.length
      ? fetchAll<TaskRow>((a, b) =>
          supabase
            .from("tasks")
            .select(
              "id, location_id, title, priority, due_at, assignee_id, status, completed_at, created_at",
            )
            .eq("organisation_id", ctx.ws.organisation.id)
            .in("location_id", ids)
            .or(
              `and(created_at.gte.${start},created_at.lt.${end}),and(due_at.gte.${start},due_at.lt.${end}),and(completed_at.gte.${start},completed_at.lt.${end}),and(status.eq.open,due_at.lt.${end})`,
            )
            .order("created_at")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve({ data: [] as TaskRow[], error: null }),
    nameLookup(ctx),
  ]);
  check("tasks", res);
  const tasks = res.data ?? [];
  let created = 0;
  let completed = 0;
  let overdue = 0;
  let lateDone = 0;
  const rows: ListRow[] = tasks.map((x) => {
    if (x.created_at >= start && x.created_at < end) created++;
    const isOverdue = x.status === "open" && !!x.due_at && x.due_at < nowIso;
    const isLate =
      x.status === "done" && !!x.due_at && !!x.completed_at && x.completed_at > x.due_at;
    if (x.status === "done") completed++;
    if (isOverdue) overdue++;
    if (isLate) lateDone++;
    const state = isOverdue ? "overdue" : isLate ? "doneLate" : x.status;
    return {
      locationId: x.location_id,
      cells: [
        x.title,
        t(`priority.${x.priority}`),
        x.due_at ? stamp(x.due_at) : t("noDue"),
        x.assignee_id ? names(x.assignee_id) : t("unassigned"),
        t(`status.${state}`),
        stamp(x.completed_at),
        day(x.created_at),
      ],
      bad: isOverdue ? [2, 4] : isLate ? [4, 5] : undefined,
    };
  });
  const findings: Finding[] = [
    { text: t("findTotals", { count: tasks.length, created, completed }) },
  ];
  if (overdue) findings.push({ text: t("findOverdue", { count: overdue }), problem: true });
  if (lateDone) findings.push({ text: t("findLate", { count: lateDone }), problem: true });
  if (tasks.length && !overdue && !lateDone) findings.push({ text: t("findNone") });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("status.overdue"), t("g.overdue")],
      [t("status.doneLate"), t("g.doneLate")],
    ],
    findings,
    figures: [
      { label: t("fig.created"), value: String(created) },
      { label: t("fig.completed"), value: String(completed) },
      { label: t("fig.overdue"), value: String(overdue), problem: overdue > 0 },
      { label: t("fig.late"), value: String(lateDone), problem: lateDone > 0 },
    ],
    tables: [
      {
        heading: t("heading"),
        columns: [
          { label: t("col.task"), width: 3 },
          { label: t("col.priority") },
          { label: t("col.due"), width: 1.6 },
          { label: t("col.assigned"), width: 2 },
          { label: t("col.status"), width: 1.3 },
          { label: t("col.completed"), width: 1.6 },
          { label: t("col.created"), width: 1.4 },
        ],
        rows,
        empty: t("empty"),
      },
    ],
    problemCount: overdue + lateDone,
  });
}

type IssueRow = {
  id: string;
  location_id: string;
  title: string;
  kind: string;
  severity: string;
  status: string;
  reported_by: string | null;
  reported_at: string;
  resolved_at: string | null;
  resolution_notes: string | null;
};

/** Issues reported or resolved in the period, and every issue still open (in red). */
export async function buildIssues(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.issues");
  const supabase = await createClient();
  const { start, end } = periodIso(ctx);
  const ids = locationIds(ctx);
  const [res, names] = await Promise.all([
    ids.length
      ? fetchAll<IssueRow>((a, b) =>
          supabase
            .from("incident_reports")
            .select(
              "id, location_id, title, kind, severity, status, reported_by, reported_at, resolved_at, resolution_notes",
            )
            .eq("organisation_id", ctx.ws.organisation.id)
            .in("location_id", ids)
            .or(
              `and(reported_at.gte.${start},reported_at.lt.${end}),and(resolved_at.gte.${start},resolved_at.lt.${end}),and(status.neq.resolved,reported_at.lt.${end})`,
            )
            .order("reported_at")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve({ data: [] as IssueRow[], error: null }),
    nameLookup(ctx),
  ]);
  check("issues", res);
  const issues = res.data ?? [];
  let reported = 0;
  let resolved = 0;
  let open = 0;
  const rows: ListRow[] = issues.map((x) => {
    if (x.reported_at >= start && x.reported_at < end) reported++;
    const isOpen = x.status !== "resolved";
    if (isOpen) open++;
    else resolved++;
    return {
      locationId: x.location_id,
      cells: [
        stamp(x.reported_at),
        x.title,
        t(`kind.${x.kind}`),
        t(`severity.${x.severity}`),
        names(x.reported_by, true),
        isOpen ? t("stillOpen", { status: t(`status.${x.status}`) }) : t("status.resolved"),
        stamp(x.resolved_at),
        x.resolution_notes ?? "",
      ],
      bad: isOpen ? [5] : undefined,
    };
  });
  const findings: Finding[] = [{ text: t("findTotals", { reported, resolved }) }];
  if (open) findings.push({ text: t("findOpen", { count: open }), problem: true });
  if (issues.length && !open) findings.push({ text: t("findNone") });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("g.openTerm"), t("g.open")],
      [t("col.severity"), t("g.severity")],
    ],
    findings,
    figures: [
      { label: t("fig.reported"), value: String(reported) },
      { label: t("fig.resolved"), value: String(resolved) },
      { label: t("fig.open"), value: String(open), problem: open > 0 },
    ],
    tables: [
      {
        heading: t("heading"),
        columns: [
          { label: t("col.reported"), width: 1.6 },
          { label: t("col.issue"), width: 3 },
          { label: t("col.type"), width: 1.3 },
          { label: t("col.severity") },
          { label: t("col.by"), width: 2 },
          { label: t("col.status"), width: 1.5 },
          { label: t("col.resolved"), width: 1.6 },
          { label: t("col.howFixed"), width: 3 },
        ],
        rows,
        empty: t("empty"),
      },
    ],
    problemCount: open,
  });
}

/** Handovers written in the period and who read them; briefings and how many read them. */
export async function buildHandovers(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.handovers");
  const supabase = await createClient();
  const org = ctx.ws.organisation.id;
  const { start, end } = periodIso(ctx);
  const ids = locationIds(ctx);
  const showHandovers = ctx.ws.enabledModules.has("handovers");
  const showBriefings = ctx.ws.enabledModules.has("briefings");
  const empty = { data: [], error: null };
  const [handovers, briefings, names] = await Promise.all([
    showHandovers && ids.length
      ? fetchAll<{
          id: string;
          location_id: string;
          shift_label: string | null;
          author_id: string | null;
          submitted_at: string;
          acknowledged_by: string | null;
          acknowledged_at: string | null;
        }>((a, b) =>
          supabase
            .from("handovers")
            .select(
              "id, location_id, shift_label, author_id, submitted_at, acknowledged_by, acknowledged_at",
            )
            .eq("organisation_id", org)
            .in("location_id", ids)
            .gte("submitted_at", start)
            .lt("submitted_at", end)
            .order("submitted_at")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve(empty),
    showBriefings && ids.length
      ? fetchAll<{
          id: string;
          location_id: string | null;
          briefing_date: string;
          title: string;
          requires_ack: boolean;
          published_by: string | null;
          published_at: string | null;
        }>((a, b) =>
          supabase
            .from("briefings")
            .select(
              "id, location_id, briefing_date, title, requires_ack, published_by, published_at",
            )
            .eq("organisation_id", org)
            .in("location_id", ids)
            .not("published_at", "is", null)
            .gte("briefing_date", ctx.scope.from)
            .lte("briefing_date", ctx.scope.to)
            .order("briefing_date")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve(empty),
    nameLookup(ctx),
  ]);
  check("handovers", handovers, briefings);
  const bIds = (briefings.data ?? []).map((b) => b.id);
  const acks = bIds.length
    ? await fetchAll<{ briefing_id: string; user_id: string }>((a, b) =>
        supabase
          .from("briefing_acknowledgements")
          .select("briefing_id, user_id")
          .eq("organisation_id", org)
          .in("briefing_id", bIds)
          .order("briefing_id")
          .order("user_id")
          .range(a, b),
      )
    : { data: [], error: null };
  check("briefings", acks);
  const readers = new Map<string, string[]>();
  for (const a of acks.data ?? []) {
    readers.set(a.briefing_id, [...(readers.get(a.briefing_id) ?? []), names(a.user_id)]);
  }
  let unread = 0;
  const hRows: ListRow[] = (handovers.data ?? []).map((h) => {
    const read = !!h.acknowledged_at;
    if (!read) unread++;
    return {
      locationId: h.location_id,
      cells: [
        stamp(h.submitted_at),
        h.shift_label ?? "",
        names(h.author_id, true),
        read ? names(h.acknowledged_by, true) : t("notRead"),
        stamp(h.acknowledged_at),
      ],
      bad: read ? undefined : [3],
    };
  });
  let unreadBriefings = 0;
  const bRows: ListRow[] = (briefings.data ?? []).map((b) => {
    const who = (readers.get(b.id) ?? []).filter(Boolean).sort();
    const missing = b.requires_ack && who.length === 0;
    if (missing) unreadBriefings++;
    return {
      locationId: b.location_id,
      cells: [
        day(b.briefing_date),
        b.title,
        names(b.published_by, true),
        b.requires_ack ? t("yes") : t("no"),
        who.length,
        who.length ? who.join(", ") : b.requires_ack ? t("nobodyYet") : "",
      ],
      bad: missing ? [4, 5] : undefined,
    };
  });
  const findings: Finding[] = [];
  if (showHandovers) findings.push({ text: t("findHandovers", { count: hRows.length }) });
  if (unread) findings.push({ text: t("findUnread", { count: unread }), problem: true });
  if (showBriefings) findings.push({ text: t("findBriefings", { count: bRows.length }) });
  if (unreadBriefings)
    findings.push({ text: t("findUnreadBriefings", { count: unreadBriefings }), problem: true });
  if (hRows.length + bRows.length && !unread && !unreadBriefings)
    findings.push({ text: t("findNone") });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("g.readTerm"), t("g.read")],
      [t("col.needsReading"), t("g.needsReading")],
    ],
    findings,
    figures: [
      ...(showHandovers
        ? [
            { label: t("fig.handovers"), value: String(hRows.length) },
            { label: t("fig.unread"), value: String(unread), problem: unread > 0 },
          ]
        : []),
      ...(showBriefings
        ? [
            { label: t("fig.briefings"), value: String(bRows.length) },
            {
              label: t("fig.unreadBriefings"),
              value: String(unreadBriefings),
              problem: unreadBriefings > 0,
            },
          ]
        : []),
    ],
    tables: [
      ...(showHandovers
        ? [
            {
              heading: t("handoversHeading"),
              columns: [
                { label: t("col.written"), width: 1.6 },
                { label: t("col.shift"), width: 1.5 },
                { label: t("col.writtenBy"), width: 2 },
                { label: t("col.readBy"), width: 2 },
                { label: t("col.readAt"), width: 1.6 },
              ],
              rows: hRows,
              empty: t("emptyHandovers"),
            },
          ]
        : []),
      ...(showBriefings
        ? [
            {
              heading: t("briefingsHeading"),
              columns: [
                { label: t("col.date"), width: 1.4 },
                { label: t("col.briefing"), width: 3 },
                { label: t("col.publishedBy"), width: 2 },
                { label: t("col.needsReading") },
                { label: t("col.readCount"), kind: "number" as const },
                { label: t("col.readers"), width: 4 },
              ],
              rows: bRows,
              empty: t("emptyBriefings"),
            },
          ]
        : []),
    ],
    problemCount: unread + unreadBriefings,
  });
}

type ActionRow = {
  id: string;
  location_id: string | null;
  source_type: string;
  title: string;
  details: string | null;
  status: string;
  due_at: string | null;
  resolution: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
};

/** Corrective actions raised or fixed in the period, and every one still open. */
export async function buildCorrectiveActions(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.correctiveActions");
  const supabase = await createClient();
  const { start, end } = periodIso(ctx);
  const ids = locationIds(ctx);
  const nowIso = ctx.generatedAt.toISOString();
  const [res, names] = await Promise.all([
    ids.length
      ? fetchAll<ActionRow>((a, b) =>
          supabase
            .from("corrective_actions")
            .select(
              "id, location_id, source_type, title, details, status, due_at, resolution, resolved_by, resolved_at, created_at",
            )
            .eq("organisation_id", ctx.ws.organisation.id)
            .in("location_id", ids)
            .or(
              `and(created_at.gte.${start},created_at.lt.${end}),and(resolved_at.gte.${start},resolved_at.lt.${end}),and(status.eq.open,created_at.lt.${end})`,
            )
            .order("created_at")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve({ data: [] as ActionRow[], error: null }),
    nameLookup(ctx),
  ]);
  check("corrective actions", res);
  const list = res.data ?? [];
  let fixed = 0;
  let open = 0;
  let overdue = 0;
  let late = 0;
  const rows: ListRow[] = list.map((x) => {
    const isOpen = x.status === "open";
    const isOverdue = isOpen && !!x.due_at && x.due_at < nowIso;
    const isLate = !isOpen && !!x.due_at && !!x.resolved_at && x.resolved_at > x.due_at;
    if (isOpen) open++;
    else fixed++;
    if (isOverdue) overdue++;
    if (isLate) late++;
    const state = isOverdue ? "overdue" : isLate ? "fixedLate" : isOpen ? "open" : "fixed";
    return {
      locationId: x.location_id,
      cells: [
        stamp(x.created_at),
        x.details ? `${x.title}: ${x.details}` : x.title,
        t(`source.${x.source_type}`),
        x.due_at ? stamp(x.due_at) : t("noDue"),
        t(`status.${state}`),
        x.resolution ?? "",
        names(x.resolved_by, Boolean(x.resolved_at)),
        stamp(x.resolved_at),
      ],
      bad: isOverdue ? [3, 4] : isLate ? [4, 7] : undefined,
    };
  });
  const findings: Finding[] = [{ text: t("findTotals", { count: list.length, fixed, open }) }];
  if (overdue) findings.push({ text: t("findOverdue", { count: overdue }), problem: true });
  if (late) findings.push({ text: t("findLate", { count: late }), problem: true });
  if (list.length && !overdue && !late) findings.push({ text: t("findNone") });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("status.overdue"), t("g.overdue")],
      [t("status.fixedLate"), t("g.fixedLate")],
      [t("col.source"), t("g.source")],
    ],
    findings,
    figures: [
      { label: t("fig.raised"), value: String(list.length) },
      { label: t("fig.fixed"), value: String(fixed) },
      { label: t("fig.overdue"), value: String(overdue), problem: overdue > 0 },
      { label: t("fig.late"), value: String(late), problem: late > 0 },
    ],
    tables: [
      {
        heading: t("heading"),
        columns: [
          { label: t("col.raised"), width: 1.6 },
          { label: t("col.what"), width: 4 },
          { label: t("col.source"), width: 1.3 },
          { label: t("col.due"), width: 1.6 },
          { label: t("col.status"), width: 1.3 },
          { label: t("col.how"), width: 3 },
          { label: t("col.by"), width: 2 },
          { label: t("col.fixedOn"), width: 1.6 },
        ],
        rows,
        empty: t("empty"),
      },
    ],
    problemCount: overdue + late,
  });
}
