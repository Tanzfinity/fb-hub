import "server-only";
import { isGiven } from "@/modules/stock/constants";
import { getTranslations } from "next-intl/server";
import { formatPence } from "@/core/money";
import { isoToLondonLocal } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Finding, ReportFile } from "@/lib/report-file/model";
import type { BuildContext } from "./context";
import { HOUSEKEEPING_REPORT_KINDS, housekeepingWhat } from "./housekeeping-rows";
import {
  SPA_REPORT_SELECT,
  spaSummaryFigures,
  spaTallies,
  spaTotals,
  type SpaReportAppt,
  type SpaSummary,
  type SpaTally,
} from "./spa-rows";
import {
  check,
  day,
  listReport,
  locationIds,
  nameLookup,
  periodIso,
  reportToday,
  stamp,
  type ListRow,
} from "./list";

const OPEN_JOB = ["reported", "assigned", "waiting"];

type Job = {
  id: string;
  location_id: string;
  asset_id: string | null;
  kind: string;
  title: string;
  priority: string;
  status: string;
  assigned_to: string | null;
  contractor: string | null;
  due_on: string | null;
  reported_at: string;
  resolution: string | null;
  fixed_at: string | null;
};

/** Maintenance jobs raised or fixed in the period, and every job still open; overdue in red. */
export async function buildMaintenance(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.maintenance");
  const supabase = await createClient();
  const org = ctx.ws.organisation.id;
  const { start, end } = periodIso(ctx);
  const ids = locationIds(ctx);
  const today = reportToday(ctx);
  const [jobs, costs, assets, names] = await Promise.all([
    ids.length
      ? fetchAll<Job>((a, b) =>
          supabase
            .from("mt_jobs")
            .select(
              "id, location_id, asset_id, kind, title, priority, status, assigned_to, contractor, due_on, reported_at, resolution, fixed_at",
            )
            .eq("organisation_id", org)
            .in("location_id", ids)
            .or(
              `and(reported_at.gte.${start},reported_at.lt.${end}),and(fixed_at.gte.${start},fixed_at.lt.${end}),and(status.in.(${OPEN_JOB.join(",")}),reported_at.lt.${end})`,
            )
            .order("reported_at")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve({ data: [] as Job[], error: null }),
    // What each job cost, kept apart: only the people who manage repairs there read it.
    ids.length
      ? fetchAll<{ job_id: string; cost_pence: number }>((a, b) =>
          supabase
            .from("mt_job_costs")
            .select("job_id, cost_pence")
            .eq("organisation_id", org)
            .in("location_id", ids)
            .is("note_id", null)
            .order("id")
            .range(a, b),
        )
      : Promise.resolve({ data: [], error: null }),
    supabase.from("mt_assets").select("id, name").eq("organisation_id", org),
    nameLookup(ctx),
  ]);
  check("maintenance", jobs, costs, assets);
  const costOf = new Map((costs.data ?? []).map((c) => [c.job_id, c.cost_pence]));
  const asset = new Map((assets.data ?? []).map((a) => [a.id, a.name]));
  let raised = 0;
  let fixed = 0;
  let open = 0;
  let overdue = 0;
  let late = 0;
  let cost = 0;
  const rows: ListRow[] = (jobs.data ?? []).map((j) => {
    if (j.reported_at >= start && j.reported_at < end) raised++;
    const isOpen = OPEN_JOB.includes(j.status);
    const fixedDay = j.fixed_at ? isoToLondonLocal(j.fixed_at).slice(0, 10) : null;
    const isOverdue = isOpen && !!j.due_on && j.due_on < today;
    const isLate = j.status === "fixed" && !!j.due_on && !!fixedDay && fixedDay > j.due_on;
    if (isOpen) open++;
    if (j.status === "fixed") fixed++;
    if (isOverdue) overdue++;
    if (isLate) late++;
    if (j.status === "fixed") cost += costOf.get(j.id) ?? 0;
    const state = isOverdue ? "overdue" : isLate ? "fixedLate" : j.status;
    return {
      locationId: j.location_id,
      cells: [
        stamp(j.reported_at),
        j.title,
        j.asset_id ? (asset.get(j.asset_id) ?? "") : "",
        t(`kind.${j.kind}`),
        t(`priority.${j.priority}`),
        j.due_on ? day(j.due_on) : t("noDue"),
        t(`status.${state}`),
        j.contractor || names(j.assigned_to),
        fixedDay ? day(fixedDay) : "",
        costOf.get(j.id) ?? null,
      ],
      bad: isOverdue ? [5, 6] : isLate ? [6, 8] : undefined,
    };
  });
  const findings: Finding[] = [{ text: t("findTotals", { raised, fixed, open }) }];
  if (overdue) findings.push({ text: t("findOverdue", { count: overdue }), problem: true });
  if (late) findings.push({ text: t("findLate", { count: late }), problem: true });
  if (cost) findings.push({ text: t("findCost", { cost: formatPence(cost) }) });
  if (rows.length && !overdue && !late) findings.push({ text: t("findNone") });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("kind.fault"), t("g.fault")],
      [t("kind.service"), t("g.service")],
      [t("status.overdue"), t("g.overdue")],
      [t("status.waiting"), t("g.waiting")],
    ],
    findings,
    figures: [
      { label: t("fig.raised"), value: String(raised) },
      { label: t("fig.fixed"), value: String(fixed) },
      { label: t("fig.open"), value: String(open) },
      { label: t("fig.overdue"), value: String(overdue), problem: overdue > 0 },
    ],
    tables: [
      {
        heading: t("heading"),
        columns: [
          { label: t("col.reported"), width: 1.6 },
          { label: t("col.job"), width: 3 },
          { label: t("col.asset"), width: 2 },
          { label: t("col.type") },
          { label: t("col.priority") },
          { label: t("col.due"), width: 1.4 },
          { label: t("col.status"), width: 1.3 },
          { label: t("col.who"), width: 2 },
          { label: t("col.fixed"), width: 1.4 },
          { label: t("col.cost"), kind: "pence" as const },
        ],
        rows,
        empty: t("empty"),
      },
    ],
    problemCount: overdue + late,
  });
}

type Run = {
  id: string;
  location_id: string;
  template_id: string;
  status: string;
  submitted_at: string | null;
  score_pct: number | null;
  pass_mark: number | null;
  critical_failed: boolean | null;
  passed: boolean | null;
};

/** Audits submitted in the period: score against the pass mark, failed items and actions. */
export async function buildAudits(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.audits");
  const supabase = await createClient();
  const org = ctx.ws.organisation.id;
  const { start, end } = periodIso(ctx);
  const ids = locationIds(ctx);
  const today = reportToday(ctx);
  const [runs, templates, names] = await Promise.all([
    ids.length
      ? fetchAll<Run>((a, b) =>
          supabase
            .from("au_runs")
            .select(
              "id, location_id, template_id, status, submitted_at, score_pct, pass_mark, critical_failed, passed",
            )
            .eq("organisation_id", org)
            .in("location_id", ids)
            .in("status", ["submitted", "approved"])
            .gte("submitted_at", start)
            .lt("submitted_at", end)
            .order("submitted_at")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve({ data: [] as Run[], error: null }),
    supabase.from("au_templates").select("id, name").eq("organisation_id", org),
    nameLookup(ctx),
  ]);
  check("audits", runs, templates);
  const runIds = (runs.data ?? []).map((r) => r.id);
  const none = { data: [], error: null };
  const [answers, actions] = await Promise.all([
    runIds.length
      ? fetchAll<{ id: string; run_id: string }>((a, b) =>
          supabase
            .from("au_answers")
            .select("id, run_id")
            .eq("organisation_id", org)
            .in("run_id", runIds)
            .eq("result", "fail")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve(none),
    runIds.length
      ? fetchAll<{
          id: string;
          run_id: string;
          location_id: string;
          title: string;
          critical: boolean;
          assigned_to: string | null;
          due_on: string | null;
          status: string;
          closed_at: string | null;
        }>((a, b) =>
          supabase
            .from("au_actions")
            .select(
              "id, run_id, location_id, title, critical, assigned_to, due_on, status, closed_at",
            )
            .eq("organisation_id", org)
            .in("run_id", runIds)
            .order("created_at")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve(none),
  ]);
  check("audits", answers, actions);
  const tpl = new Map((templates.data ?? []).map((x) => [x.id, x.name]));
  const failedBy = new Map<string, number>();
  for (const a of answers.data ?? []) failedBy.set(a.run_id, (failedBy.get(a.run_id) ?? 0) + 1);
  const openBy = new Map<string, number>();
  for (const a of actions.data ?? [])
    if (a.status === "open") openBy.set(a.run_id, (openBy.get(a.run_id) ?? 0) + 1);
  const runName = new Map((runs.data ?? []).map((r) => [r.id, tpl.get(r.template_id) ?? ""]));
  let failedAudits = 0;
  let failedItems = 0;
  const scores: number[] = [];
  const rows: ListRow[] = (runs.data ?? []).map((r) => {
    const below = r.score_pct !== null && r.pass_mark !== null && Number(r.score_pct) < r.pass_mark;
    const failed = r.passed === false || below || !!r.critical_failed;
    const items = failedBy.get(r.id) ?? 0;
    if (failed) failedAudits++;
    failedItems += items;
    if (r.score_pct !== null) scores.push(Number(r.score_pct));
    return {
      locationId: r.location_id,
      cells: [
        stamp(r.submitted_at),
        tpl.get(r.template_id) ?? "",
        r.score_pct === null ? null : Number(r.score_pct),
        r.pass_mark,
        failed ? (r.critical_failed ? t("failedCritical") : t("failed")) : t("passed"),
        items,
        openBy.get(r.id) ?? 0,
        t(`status.${r.status}`),
      ],
      bad: [
        ...(below || r.passed === false ? [2] : []),
        ...(failed ? [4] : []),
        ...(items ? [5] : []),
      ],
    };
  });
  let overdue = 0;
  const actionRows: ListRow[] = (actions.data ?? []).map((a) => {
    const isOverdue = a.status === "open" && !!a.due_on && a.due_on < today;
    if (isOverdue) overdue++;
    return {
      locationId: a.location_id,
      cells: [
        a.title,
        runName.get(a.run_id) ?? "",
        a.critical ? t("yes") : t("no"),
        names(a.assigned_to),
        a.due_on ? day(a.due_on) : t("noDue"),
        t(`actionStatus.${isOverdue ? "overdue" : a.status}`),
        stamp(a.closed_at),
      ],
      bad: isOverdue ? [4, 5] : a.critical && a.status === "open" ? [2] : undefined,
    };
  });
  const average = scores.length
    ? Math.round((scores.reduce((s, x) => s + x, 0) / scores.length) * 10) / 10
    : null;
  const findings: Finding[] = [
    {
      text:
        average === null
          ? t("findCount", { count: rows.length })
          : t("findAverage", { count: rows.length, average }),
    },
  ];
  if (failedAudits)
    findings.push({ text: t("findFailed", { count: failedAudits }), problem: true });
  if (failedItems) findings.push({ text: t("findItems", { count: failedItems }), problem: true });
  if (overdue) findings.push({ text: t("findOverdue", { count: overdue }), problem: true });
  if (rows.length && !failedAudits && !failedItems && !overdue)
    findings.push({ text: t("findNone") });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("col.score"), t("g.score")],
      [t("col.passMark"), t("g.passMark")],
      [t("failedCritical"), t("g.critical")],
      [t("col.failedItems"), t("g.failedItems")],
    ],
    findings,
    figures: [
      { label: t("fig.audits"), value: String(rows.length) },
      { label: t("fig.average"), value: average === null ? "—" : `${average}%` },
      { label: t("fig.failed"), value: String(failedAudits), problem: failedAudits > 0 },
      { label: t("fig.overdue"), value: String(overdue), problem: overdue > 0 },
    ],
    tables: [
      {
        heading: t("heading"),
        columns: [
          { label: t("col.date"), width: 1.6 },
          { label: t("col.audit"), width: 3 },
          { label: t("col.score"), kind: "percent" as const },
          { label: t("col.passMark"), kind: "percent" as const },
          { label: t("col.result"), width: 1.6 },
          { label: t("col.failedItems"), kind: "number" as const },
          { label: t("col.openActions"), kind: "number" as const },
          { label: t("col.status") },
        ],
        rows,
        empty: t("empty"),
      },
      {
        heading: t("actionsHeading"),
        columns: [
          { label: t("col.action"), width: 3 },
          { label: t("col.audit"), width: 2.4 },
          { label: t("col.critical") },
          { label: t("col.owner"), width: 2 },
          { label: t("col.due"), width: 1.4 },
          { label: t("col.status"), width: 1.3 },
          { label: t("col.closed"), width: 1.6 },
        ],
        rows: actionRows,
        empty: t("emptyActions"),
      },
    ],
    problemCount: failedAudits + overdue,
  });
}

type RoomEvent = {
  id: string;
  room_id: string;
  kind: string;
  to_value: string | null;
  mt_job_id: string | null;
  note: string | null;
  actor_id: string | null;
  at: string;
};

/** Rooms cleaned and inspected in the period; sent back and cleaned after check-in in red. */
export async function buildHousekeeping(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.housekeeping");
  const supabase = await createClient();
  const org = ctx.ws.organisation.id;
  const { start, end } = periodIso(ctx);
  const ids = locationIds(ctx);
  const none = { data: [], error: null };
  const [rooms, settings, names] = await Promise.all([
    ids.length
      ? fetchAll<{ id: string; location_id: string; number: string }>((a, b) =>
          supabase
            .from("hk_rooms")
            .select("id, location_id, number")
            .eq("organisation_id", org)
            .in("location_id", ids)
            .order("id")
            .range(a, b),
        )
      : Promise.resolve(none),
    ids.length
      ? supabase
          .from("hk_settings")
          .select("location_id, check_in_time")
          .eq("organisation_id", org)
          .in("location_id", ids)
      : Promise.resolve(none),
    nameLookup(ctx),
  ]);
  check("housekeeping", rooms, settings);
  const room = new Map((rooms.data ?? []).map((r) => [r.id, r]));
  const roomIds = [...room.keys()];
  const events = roomIds.length
    ? await fetchAll<RoomEvent>((a, b) =>
        supabase
          .from("hk_room_events")
          .select("id, room_id, kind, to_value, mt_job_id, note, actor_id, at")
          .eq("organisation_id", org)
          .in("room_id", roomIds)
          .in("kind", [...HOUSEKEEPING_REPORT_KINDS])
          .gte("at", start)
          .lt("at", end)
          .order("at")
          .order("id")
          .range(a, b),
      )
    : none;
  check("housekeeping", events);
  const checkIn = new Map(
    (settings.data ?? []).map((s) => [s.location_id, s.check_in_time as string | null]),
  );
  const counts = { cleaned: 0, inspected: 0, sentBack: 0, late: 0, outOfOrder: 0 };
  const rows: ListRow[] = (events.data ?? []).map((e) => {
    const r = room.get(e.room_id);
    const local = isoToLondonLocal(e.at);
    const limit = r ? checkIn.get(r.location_id) : null;
    const late = e.kind === "clean_finished" && !!limit && local.slice(11, 16) > limit.slice(0, 5);
    if (e.kind === "clean_finished") counts.cleaned++;
    if (e.kind === "inspected") counts.inspected++;
    if (e.kind === "sent_back") counts.sentBack++;
    if (late) counts.late++;
    if (e.kind === "service" && e.to_value === "out_of_order") counts.outOfOrder++;
    const what = housekeepingWhat(e, late ? limit!.slice(0, 5) : null);
    return {
      locationId: r?.location_id ?? null,
      cells: [
        stamp(e.at),
        r?.number ?? "",
        t(what.key, { time: late ? limit!.slice(0, 5) : "" }),
        names(e.actor_id),
        e.note ?? "",
      ],
      bad: what.bad ? [2] : undefined,
    };
  });
  const findings: Finding[] = [
    { text: t("findTotals", { cleaned: counts.cleaned, inspected: counts.inspected }) },
  ];
  if (counts.sentBack)
    findings.push({ text: t("findSentBack", { count: counts.sentBack }), problem: true });
  if (counts.late) findings.push({ text: t("findLate", { count: counts.late }), problem: true });
  if (counts.outOfOrder)
    findings.push({ text: t("findOutOfOrder", { count: counts.outOfOrder }), problem: true });
  if (rows.length && !counts.sentBack && !counts.late && !counts.outOfOrder)
    findings.push({ text: t("findNone") });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("event.inspected"), t("g.inspected")],
      [t("event.sent_back"), t("g.sentBack")],
      [t("g.lateTerm"), t("g.late")],
      [t("event.outOfOrder"), t("g.outOfOrder")],
    ],
    findings,
    figures: [
      { label: t("fig.cleaned"), value: String(counts.cleaned) },
      { label: t("fig.inspected"), value: String(counts.inspected) },
      { label: t("fig.sentBack"), value: String(counts.sentBack), problem: counts.sentBack > 0 },
      { label: t("fig.late"), value: String(counts.late), problem: counts.late > 0 },
      {
        label: t("fig.outOfOrder"),
        value: String(counts.outOfOrder),
        problem: counts.outOfOrder > 0,
      },
    ],
    tables: [
      {
        heading: t("heading"),
        columns: [
          { label: t("col.when"), width: 1.6 },
          { label: t("col.room") },
          { label: t("col.what"), width: 2.6 },
          { label: t("col.by"), width: 2 },
          { label: t("col.note"), width: 3 },
        ],
        rows,
        empty: t("empty"),
      },
    ],
    problemCount: counts.sentBack + counts.late + counts.outOfOrder,
  });
}

type EventRow = {
  id: string;
  location_id: string;
  title: string;
  event_type: string | null;
  status: string;
  starts_at: string;
  guests: number | null;
  final_guests: number | null;
  final_numbers_due: string | null;
};

/** Events in the period: covers, final numbers and their tasks; overdue items in red. */
export async function buildEvents(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.events");
  const supabase = await createClient();
  const org = ctx.ws.organisation.id;
  const { start, end } = periodIso(ctx);
  const ids = locationIds(ctx);
  const today = reportToday(ctx);
  const res = ids.length
    ? await fetchAll<EventRow>((a, b) =>
        supabase
          .from("ev_events")
          .select(
            "id, location_id, title, event_type, status, starts_at, guests, final_guests, final_numbers_due",
          )
          .eq("organisation_id", org)
          .in("location_id", ids)
          .gte("starts_at", start)
          .lt("starts_at", end)
          .order("starts_at")
          .order("id")
          .range(a, b),
      )
    : { data: [] as EventRow[], error: null };
  check("events", res);
  const evIds = (res.data ?? []).map((e) => e.id);
  const tasks = evIds.length
    ? await fetchAll<{
        id: string;
        event_id: string;
        due_on: string | null;
        done_at: string | null;
      }>((a, b) =>
        supabase
          .from("ev_tasks")
          .select("id, event_id, due_on, done_at")
          .eq("organisation_id", org)
          .in("event_id", evIds)
          .order("id")
          .range(a, b),
      )
    : { data: [], error: null };
  check("events", tasks);
  const open = new Map<string, number>();
  const late = new Map<string, number>();
  for (const x of tasks.data ?? []) {
    if (x.done_at) continue;
    open.set(x.event_id, (open.get(x.event_id) ?? 0) + 1);
    if (x.due_on && x.due_on < today) late.set(x.event_id, (late.get(x.event_id) ?? 0) + 1);
  }
  let held = 0;
  let covers = 0;
  let overdueTasks = 0;
  let missingNumbers = 0;
  const rows: ListRow[] = (res.data ?? []).map((e) => {
    const live = e.status !== "cancelled";
    const guests = e.final_guests ?? e.guests ?? 0;
    if (live) {
      held++;
      covers += guests;
    }
    const lateTasks = live ? (late.get(e.id) ?? 0) : 0;
    const noNumbers =
      live && e.final_guests === null && !!e.final_numbers_due && e.final_numbers_due < today;
    overdueTasks += lateTasks;
    if (noNumbers) missingNumbers++;
    return {
      locationId: e.location_id,
      cells: [
        stamp(e.starts_at),
        e.title,
        e.event_type ?? "",
        t(`status.${e.status}`),
        e.guests,
        noNumbers ? t("numbersOverdue") : e.final_guests,
        live ? (open.get(e.id) ?? 0) : 0,
        lateTasks,
      ],
      bad: [...(noNumbers ? [5] : []), ...(lateTasks ? [7] : [])],
    };
  });
  const findings: Finding[] = [{ text: t("findTotals", { count: held, covers }) }];
  if (overdueTasks) findings.push({ text: t("findTasks", { count: overdueTasks }), problem: true });
  if (missingNumbers)
    findings.push({ text: t("findNumbers", { count: missingNumbers }), problem: true });
  if (rows.length && !overdueTasks && !missingNumbers) findings.push({ text: t("findNone") });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("col.covers"), t("g.covers")],
      [t("col.final"), t("g.final")],
      [t("col.overdueTasks"), t("g.overdueTasks")],
    ],
    findings,
    figures: [
      { label: t("fig.events"), value: String(held) },
      { label: t("fig.covers"), value: covers.toLocaleString("en-GB") },
      { label: t("fig.overdueTasks"), value: String(overdueTasks), problem: overdueTasks > 0 },
      { label: t("fig.numbers"), value: String(missingNumbers), problem: missingNumbers > 0 },
    ],
    tables: [
      {
        heading: t("heading"),
        columns: [
          { label: t("col.starts"), width: 1.6 },
          { label: t("col.event"), width: 3 },
          { label: t("col.type"), width: 1.4 },
          { label: t("col.status") },
          { label: t("col.covers"), kind: "number" as const },
          { label: t("col.final"), width: 1.4 },
          { label: t("col.openTasks"), kind: "number" as const },
          { label: t("col.overdueTasks"), kind: "number" as const },
        ],
        rows,
        empty: t("empty"),
      },
    ],
    problemCount: overdueTasks + missingNumbers,
  });
}

type Movement = {
  id: string;
  location_id: string;
  item_id: string;
  kind: string;
  quantity_change: number;
  reason: string | null;
  note: string | null;
  recorded_by: string | null;
  occurred_at: string;
};

/** Stocktakes, waste, count differences and deliveries in the period; losses in red. */
export async function buildStock(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.stock");
  const supabase = await createClient();
  const org = ctx.ws.organisation.id;
  const { start, end } = periodIso(ctx);
  const ids = locationIds(ctx);
  const none = { data: [], error: null };
  const [takes, moves, items, names, money] = await Promise.all([
    ids.length
      ? fetchAll<{
          id: string;
          location_id: string;
          category: string | null;
          status: string;
          submitted_at: string | null;
          submitted_by: string | null;
          items_counted: number | null;
          items_not_counted: number | null;
        }>((a, b) =>
          supabase
            .from("st_stocktakes")
            .select(
              "id, location_id, category, status, submitted_at, submitted_by, items_counted, items_not_counted",
            )
            .eq("organisation_id", org)
            .in("location_id", ids)
            .in("status", ["submitted", "approved"])
            .gte("submitted_at", start)
            .lt("submitted_at", end)
            .order("submitted_at")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve(none),
    ids.length
      ? fetchAll<Movement>((a, b) =>
          supabase
            .from("st_movements")
            .select(
              "id, location_id, item_id, kind, quantity_change, reason, note, recorded_by, occurred_at",
            )
            .eq("organisation_id", org)
            .in("location_id", ids)
            .in("kind", ["waste", "count", "delivery", "adjustment"])
            .gte("occurred_at", start)
            .lt("occurred_at", end)
            .order("occurred_at")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve(none),
    fetchAll<{ id: string; name: string; unit: string | null }>((a, b) =>
      supabase
        .from("st_items")
        .select("id, name, unit")
        .eq("organisation_id", org)
        .order("id")
        .range(a, b),
    ),
    nameLookup(ctx),
    // Money: item costs are not readable directly, so the totals come from report_stock
    // (Reporting and reports.view; without it the report shows quantities only).
    ids.length
      ? supabase.rpc("report_stock", {
          p_org: org,
          p_from: ctx.scope.from,
          p_to: ctx.scope.to,
          p_location: ids.length === 1 ? ids[0]! : undefined,
        })
      : Promise.resolve({ data: null, error: null }),
  ]);
  check("stock", takes, moves, items);
  type StockTotals = {
    location_id: string;
    waste_pence: number;
    variance_pence: number;
    delivered_pence: number;
  };
  const totals = (
    (money.error ? null : (money.data as { properties?: StockTotals[] } | null))?.properties ?? []
  ).filter((p) => ids.includes(p.location_id));
  const hasMoney = !money.error && money.data !== null;
  const sumOf = (k: keyof Omit<StockTotals, "location_id">) =>
    totals.reduce((s, p) => s + Number(p[k] ?? 0), 0);
  const item = new Map((items.data ?? []).map((i) => [i.id, i]));
  const qty = (m: Movement) => {
    const i = item.get(m.item_id);
    const q = Math.abs(Number(m.quantity_change)).toLocaleString("en-GB");
    return i?.unit ? `${q} ${i.unit}` : q;
  };
  let notCounted = 0;
  const takeRows: ListRow[] = (takes.data ?? []).map((s) => {
    const missing = s.items_not_counted ?? 0;
    if (missing) notCounted++;
    return {
      locationId: s.location_id,
      cells: [
        stamp(s.submitted_at),
        s.category ?? t("allCategories"),
        names(s.submitted_by, Boolean(s.submitted_at)),
        s.items_counted ?? 0,
        missing,
        t(`status.${s.status}`),
      ],
      bad: missing ? [4] : undefined,
    };
  });
  const moveRow = (m: Movement, bad: boolean, signed = false): ListRow => {
    return {
      locationId: m.location_id,
      cells: [
        stamp(m.occurred_at),
        item.get(m.item_id)?.name ?? "",
        signed && Number(m.quantity_change) > 0 ? `+${qty(m)}` : signed ? `−${qty(m)}` : qty(m),
        m.reason ? t(`reason.${m.reason}`) : "",
        m.note ?? "",
        names(m.recorded_by, true),
      ],
      bad: bad ? [2] : undefined,
    };
  };
  // An adjustment is a correction or a move, and not listed here, unless goods went back to a supplier.
  const returns = (moves.data ?? []).filter((m) => m.reason === "supplier_return");
  const list = (moves.data ?? []).filter((m) => m.kind !== "adjustment");
  const waste = list.filter((m) => m.kind === "waste" && !isGiven(m.reason));
  const given = list.filter((m) => m.kind === "waste" && isGiven(m.reason));
  const diffs = list.filter((m) => m.kind === "count" && Number(m.quantity_change) !== 0);
  const deliveries = list.filter((m) => m.kind === "delivery");
  const wasteValue = sumOf("waste_pence");
  const varianceValue = sumOf("variance_pence");
  const moveColumns = (qtyLabel: string) => [
    { label: t("col.when"), width: 1.6 },
    { label: t("col.item"), width: 2.6 },
    { label: qtyLabel },
    { label: t("col.reason"), width: 1.6 },
    { label: t("col.note"), width: 2.4 },
    { label: t("col.by"), width: 2 },
  ];
  const findings: Finding[] = [
    { text: t("findTakes", { count: takeRows.length, deliveries: deliveries.length }) },
  ];
  if (waste.length)
    findings.push({
      text: hasMoney
        ? t("findWaste", { count: waste.length, value: formatPence(wasteValue) })
        : t("findWasteCount", { count: waste.length }),
      problem: true,
    });
  if (diffs.length)
    findings.push({
      text: hasMoney
        ? t("findDiffs", { count: diffs.length, value: formatPence(varianceValue) })
        : t("findDiffsCount", { count: diffs.length }),
      problem: true,
    });
  if (notCounted)
    findings.push({ text: t("findNotCounted", { count: notCounted }), problem: true });
  if (takeRows.length + list.length && !waste.length && !diffs.length && !notCounted)
    findings.push({ text: t("findNone") });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("g.wasteTerm"), t("g.waste")],
      [t("g.diffTerm"), t("g.diff")],
      [t("fig.waste"), t("g.value")],
    ],
    findings,
    figures: [
      { label: t("fig.stocktakes"), value: String(takeRows.length) },
      {
        label: hasMoney ? t("fig.waste") : t("fig.wasteRecords"),
        value: hasMoney ? formatPence(wasteValue) : String(waste.length),
        problem: waste.length > 0,
      },
      { label: t("fig.diffs"), value: String(diffs.length), problem: diffs.length > 0 },
      { label: t("fig.deliveries"), value: String(deliveries.length) },
      ...(hasMoney
        ? [{ label: t("fig.delivered"), value: formatPence(sumOf("delivered_pence")) }]
        : []),
    ],
    tables: [
      {
        heading: t("takesHeading"),
        columns: [
          { label: t("col.when"), width: 1.6 },
          { label: t("col.category"), width: 2 },
          { label: t("col.by"), width: 2 },
          { label: t("col.counted"), kind: "number" as const },
          { label: t("col.notCounted"), kind: "number" as const },
          { label: t("col.status") },
        ],
        rows: takeRows,
        empty: t("emptyTakes"),
      },
      {
        heading: t("wasteHeading"),
        columns: moveColumns(t("col.quantity")),
        rows: waste.map((m) => moveRow(m, true)),
        empty: t("emptyWaste"),
      },
      {
        heading: t("diffsHeading"),
        columns: moveColumns(t("col.difference")),
        rows: diffs.map((m) => moveRow(m, true, true)),
        empty: t("emptyDiffs"),
      },
      {
        heading: t("deliveriesHeading"),
        columns: moveColumns(t("col.quantity")),
        rows: deliveries.map((m) => moveRow(m, false)),
        empty: t("emptyDeliveries"),
      },
      ...(returns.length
        ? [
            {
              heading: t("returnsHeading"),
              columns: moveColumns(t("col.quantity")),
              rows: returns.map((m) => moveRow(m, false)),
              empty: "",
            },
          ]
        : []),
      ...(given.length
        ? [
            {
              heading: t("givenHeading"),
              columns: moveColumns(t("col.quantity")),
              rows: given.map((m) => moveRow(m, false)),
              empty: "",
            },
          ]
        : []),
    ],
    problemCount: waste.length + diffs.length + notCounted,
  });
}

/**
 * Spa appointments starting in the period: counts by status and hours booked, by therapist and
 * by treatment room. Counts only: the report never reads a guest name, stay reference or
 * anything from a consultation. No-shows are in red.
 */
export async function buildSpa(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.spa");
  const supabase = await createClient();
  const org = ctx.ws.organisation.id;
  const { start, end } = periodIso(ctx);
  const ids = locationIds(ctx);
  const none = { data: [], error: null };
  const [appts, rooms, members, names, summary] = await Promise.all([
    ids.length
      ? fetchAll<SpaReportAppt>((a, b) =>
          supabase
            .from("spa_appointments")
            .select(SPA_REPORT_SELECT)
            .eq("organisation_id", org)
            .in("location_id", ids)
            .gte("starts_at", start)
            .lt("starts_at", end)
            .order("starts_at")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve(none),
    ids.length
      ? supabase
          .from("spa_rooms")
          .select("id, location_id, name")
          .eq("organisation_id", org)
          .in("location_id", ids)
      : Promise.resolve(none),
    fetchAll<{ id: string; user_id: string }>((a, b) =>
      supabase
        .from("memberships")
        .select("id, user_id")
        .eq("organisation_id", org)
        .order("id")
        .range(a, b),
    ),
    nameLookup(ctx),
    ids.length
      ? supabase.rpc("spa_booking_summary", {
          p_org: org,
          p_locations: ids,
          p_from: ctx.scope.from,
          p_to: ctx.scope.to,
        })
      : Promise.resolve({ data: null, error: null }),
  ]);
  check("spa", appts, rooms, members, summary);
  const sums = summary.data ? spaSummaryFigures(summary.data as unknown as SpaSummary) : [];
  const rows = (appts.data ?? []) as SpaReportAppt[];
  const roomOf = new Map(
    ((rooms.data ?? []) as { id: string; location_id: string; name: string }[]).map((r) => [
      r.id,
      r,
    ]),
  );
  const userOf = new Map(
    ((members.data ?? []) as { id: string; user_id: string }[]).map((m) => [m.id, m.user_id]),
  );
  const hours = (minutes: number) => (minutes / 60).toFixed(1);
  const tallyRows = (
    list: SpaTally[],
    label: (k: string | null) => string,
    loc: (k: string | null) => string | null,
  ): ListRow[] =>
    list.map((x) => ({
      locationId: loc(x.key),
      cells: [
        label(x.key),
        String(x.booked),
        String(x.completed),
        String(x.cancelled),
        String(x.noShow),
        hours(x.minutes),
      ],
      bad: x.noShow ? [4] : undefined,
    }));
  const columns = (first: string) => [
    { label: first, width: 2.4 },
    { label: t("col.booked") },
    { label: t("col.completed") },
    { label: t("col.cancelled") },
    { label: t("col.noShow") },
    { label: t("col.hours") },
  ];
  const totals = spaTotals(rows);
  const findings: Finding[] = [
    {
      text: t("findTotals", {
        booked: totals.booked,
        completed: totals.completed,
        hours: hours(totals.minutes),
      }),
    },
  ];
  if (totals.noShow)
    findings.push({ text: t("findNoShow", { count: totals.noShow }), problem: true });
  if (totals.cancelled) findings.push({ text: t("findCancelled", { count: totals.cancelled }) });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("col.hours"), t("g.hours")],
      [t("col.noShow"), t("g.noShow")],
      [t("unassigned"), t("g.unassigned")],
      ...(sums.length
        ? [
            [t("fig.revenueNet"), t("g.revenueNet")],
            [t("fig.roomUse"), t("g.roomUse")],
            [t("fig.therapistUse.shifts"), t("g.therapistUse")],
          ]
        : []),
    ] as [string, string][],
    findings,
    figures: [
      { label: t("fig.booked"), value: String(totals.booked) },
      { label: t("fig.completed"), value: String(totals.completed) },
      { label: t("fig.cancelled"), value: String(totals.cancelled) },
      { label: t("fig.noShow"), value: String(totals.noShow), problem: totals.noShow > 0 },
      { label: t("fig.hours"), value: hours(totals.minutes) },
      ...sums.map((f) => ({
        label:
          f.key === "therapistUse" ? t(`fig.therapistUse.${f.basis ?? "none"}`) : t(`fig.${f.key}`),
        value: f.value,
        problem: f.problem,
      })),
    ],
    tables: [
      {
        heading: t("byTherapist"),
        columns: columns(t("col.therapist")),
        rows: tallyRows(
          spaTallies(rows, "therapist_id"),
          (k) => (k ? names(userOf.get(k) ?? null) || t("former") : t("unassigned")),
          () => null,
        ),
        empty: t("empty"),
      },
      {
        heading: t("byRoom"),
        columns: columns(t("col.room")),
        rows: tallyRows(
          spaTallies(rows, "room_id"),
          (k) => (k ? (roomOf.get(k)?.name ?? "") : t("unassigned")),
          (k) => (k ? (roomOf.get(k)?.location_id ?? null) : null),
        ),
        empty: t("empty"),
      },
    ],
    problemCount: totals.noShow,
  });
}
