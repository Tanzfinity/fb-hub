import "server-only";
import { getTranslations } from "next-intl/server";
import { addDays, isoToLondonLocal } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Finding, ReportFile } from "@/lib/report-file/model";
import type { BuildContext } from "./context";
import { cleaningOutcome, cleaningPeriods } from "./due";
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

const deg = (v: number | string | null) =>
  v === null || v === undefined ? "" : `${Number(v).toLocaleString("en-GB")} °C`;

type Reading = {
  id: string;
  location_id: string;
  equipment_id: string;
  reading_c: number;
  min_c: number | null;
  max_c: number | null;
  in_range: boolean;
  note: string | null;
  action_taken: string | null;
  recorded_by: string | null;
  recorded_at: string;
};

/** Every temperature reading in the period; readings outside the limits in red. */
export async function buildTemperatureLog(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.temperatures");
  const supabase = await createClient();
  const org = ctx.ws.organisation.id;
  const { start, end } = periodIso(ctx);
  const ids = locationIds(ctx);
  const [readings, equipment, names] = await Promise.all([
    ids.length
      ? fetchAll<Reading>((a, b) =>
          supabase
            .from("fs_temperature_logs")
            .select(
              "id, location_id, equipment_id, reading_c, min_c, max_c, in_range, note, action_taken, recorded_by, recorded_at",
            )
            .eq("organisation_id", org)
            .in("location_id", ids)
            .gte("recorded_at", start)
            .lt("recorded_at", end)
            .order("recorded_at")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve({ data: [] as Reading[], error: null }),
    supabase.from("fs_equipment").select("id, name").eq("organisation_id", org),
    nameLookup(ctx),
  ]);
  check("temperature log", readings, equipment);
  const eq = new Map((equipment.data ?? []).map((e) => [e.id, e.name]));
  let out = 0;
  let noAction = 0;
  const rows: ListRow[] = (readings.data ?? []).map((r) => {
    const bad = !r.in_range;
    const missingAction = bad && !r.action_taken?.trim();
    if (bad) out++;
    if (missingAction) noAction++;
    return {
      locationId: r.location_id,
      cells: [
        stamp(r.recorded_at),
        eq.get(r.equipment_id) ?? "",
        deg(r.reading_c),
        r.min_c === null && r.max_c === null
          ? ""
          : t("limits", { min: deg(r.min_c), max: deg(r.max_c) }),
        bad ? t("outOfRange") : t("inRange"),
        missingAction ? t("noAction") : (r.action_taken ?? ""),
        r.note ?? "",
        names(r.recorded_by),
      ],
      bad: bad ? [2, 4, ...(missingAction ? [5] : [])] : undefined,
    };
  });
  const total = rows.length;
  const findings: Finding[] = [{ text: t("findTotal", { count: total }) }];
  if (out) findings.push({ text: t("findOut", { count: out }), problem: true });
  if (noAction) findings.push({ text: t("findNoAction", { count: noAction }), problem: true });
  if (total && !out) findings.push({ text: t("findNone") });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("col.limits"), t("g.limits")],
      [t("outOfRange"), t("g.out")],
      [t("col.action"), t("g.action")],
    ],
    findings,
    figures: [
      { label: t("fig.readings"), value: String(total) },
      { label: t("fig.out"), value: String(out), problem: out > 0 },
      { label: t("fig.noAction"), value: String(noAction), problem: noAction > 0 },
    ],
    tables: [
      {
        heading: t("heading"),
        columns: [
          { label: t("col.recorded"), width: 1.6 },
          { label: t("col.equipment"), width: 2.2 },
          { label: t("col.reading") },
          { label: t("col.limits"), width: 1.6 },
          { label: t("col.result"), width: 1.3 },
          { label: t("col.action"), width: 3 },
          { label: t("col.note"), width: 2 },
          { label: t("col.by"), width: 2 },
        ],
        rows,
        empty: t("empty"),
      },
    ],
    problemCount: out,
  });
}

type Delivery = {
  id: string;
  location_id: string;
  supplier_name: string;
  items: string | null;
  invoice_ref: string | null;
  chilled_temp_c: number | null;
  frozen_temp_c: number | null;
  packaging_ok: boolean | null;
  dates_ok: boolean | null;
  outcome: string;
  issue: string | null;
  recorded_by: string | null;
  recorded_at: string;
};

/** Each delivery checked in the period; rejected or accepted with an issue in red. */
export async function buildDeliveryChecks(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.deliveries");
  const supabase = await createClient();
  const { start, end } = periodIso(ctx);
  const ids = locationIds(ctx);
  const [res, names] = await Promise.all([
    ids.length
      ? fetchAll<Delivery>((a, b) =>
          supabase
            .from("fs_deliveries")
            .select(
              "id, location_id, supplier_name, items, invoice_ref, chilled_temp_c, frozen_temp_c, packaging_ok, dates_ok, outcome, issue, recorded_by, recorded_at",
            )
            .eq("organisation_id", ctx.ws.organisation.id)
            .in("location_id", ids)
            .gte("recorded_at", start)
            .lt("recorded_at", end)
            .order("recorded_at")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve({ data: [] as Delivery[], error: null }),
    nameLookup(ctx),
  ]);
  check("delivery checks", res);
  const yesNo = (v: boolean | null) => (v === null ? "" : v ? t("ok") : t("notOk"));
  let rejected = 0;
  let withIssue = 0;
  const rows: ListRow[] = (res.data ?? []).map((d) => {
    if (d.outcome === "rejected") rejected++;
    if (d.outcome === "accepted_with_issue") withIssue++;
    const bad: number[] = [];
    if (d.packaging_ok === false) bad.push(5);
    if (d.dates_ok === false) bad.push(6);
    if (d.outcome !== "accepted") bad.push(7, 8);
    return {
      locationId: d.location_id,
      cells: [
        stamp(d.recorded_at),
        d.supplier_name,
        [d.items, d.invoice_ref && t("invoice", { ref: d.invoice_ref })]
          .filter(Boolean)
          .join(" · "),
        deg(d.chilled_temp_c),
        deg(d.frozen_temp_c),
        yesNo(d.packaging_ok),
        yesNo(d.dates_ok),
        t(`outcome.${d.outcome}`),
        d.issue ?? "",
        names(d.recorded_by),
      ],
      bad: bad.length ? bad : undefined,
    };
  });
  const total = rows.length;
  const findings: Finding[] = [{ text: t("findTotal", { count: total }) }];
  if (rejected) findings.push({ text: t("findRejected", { count: rejected }), problem: true });
  if (withIssue) findings.push({ text: t("findIssue", { count: withIssue }), problem: true });
  if (total && !rejected && !withIssue) findings.push({ text: t("findNone") });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("outcome.accepted"), t("g.accepted")],
      [t("outcome.accepted_with_issue"), t("g.withIssue")],
      [t("outcome.rejected"), t("g.rejected")],
    ],
    findings,
    figures: [
      { label: t("fig.deliveries"), value: String(total) },
      { label: t("fig.accepted"), value: String(total - rejected - withIssue) },
      { label: t("fig.withIssue"), value: String(withIssue), problem: withIssue > 0 },
      { label: t("fig.rejected"), value: String(rejected), problem: rejected > 0 },
    ],
    tables: [
      {
        heading: t("heading"),
        columns: [
          { label: t("col.received"), width: 1.6 },
          { label: t("col.supplier"), width: 2 },
          { label: t("col.items"), width: 3 },
          { label: t("col.chilled") },
          { label: t("col.frozen") },
          { label: t("col.packaging") },
          { label: t("col.dates") },
          { label: t("col.outcome"), width: 1.6 },
          { label: t("col.issue"), width: 3 },
          { label: t("col.by"), width: 2 },
        ],
        rows,
        empty: t("empty"),
      },
    ],
    problemCount: rejected + withIssue,
  });
}

/** Every cleaning task's periods in the report period: done, done late or missed. */
export async function buildCleaning(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.cleaning");
  const supabase = await createClient();
  const org = ctx.ws.organisation.id;
  const ids = locationIds(ctx);
  const { from, to } = ctx.scope;
  const empty = { data: [], error: null };
  const [tasks, signoffs, names] = await Promise.all([
    ids.length
      ? supabase
          .from("fs_cleaning_tasks")
          .select("id, location_id, title, area, frequency, starts_on, archived_at")
          .eq("organisation_id", org)
          .in("location_id", ids)
          .lte("starts_on", to)
          .order("title")
      : Promise.resolve(empty),
    ids.length
      ? fetchAll<{
          task_id: string;
          period_start: string;
          late: boolean;
          note: string | null;
          signed_by: string | null;
          signed_at: string;
        }>((a, b) =>
          supabase
            .from("fs_cleaning_signoffs")
            .select("id, task_id, period_start, late, note, signed_by, signed_at")
            .eq("organisation_id", org)
            .in("location_id", ids)
            // A weekly or monthly period can start before the report period does.
            .gte("period_start", addDays(from, -31))
            .lte("period_start", to)
            .order("period_start")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve(empty),
    nameLookup(ctx),
  ]);
  check("cleaning", tasks, signoffs);
  const signed = new Map(
    (signoffs.data ?? []).map((s) => [`${s.task_id}|${s.period_start}`, s] as const),
  );
  const today = reportToday(ctx);
  const counts = { done: 0, late: 0, missed: 0, due: 0 };
  const rows: (ListRow & { sort: string })[] = [];
  for (const task of tasks.data ?? []) {
    const archived = task.archived_at ? isoToLondonLocal(task.archived_at).slice(0, 10) : null;
    for (const p of cleaningPeriods(task.frequency, task.starts_on, from, to)) {
      if (archived && archived <= p.start) continue;
      const s = signed.get(`${task.id}|${p.start}`) ?? null;
      const outcome = cleaningOutcome(s, p.end, today);
      counts[outcome]++;
      rows.push({
        sort: `${p.start}|${task.title}`,
        locationId: task.location_id,
        cells: [
          p.start === p.end ? day(p.start) : t("range", { from: day(p.start), to: day(p.end) }),
          task.title,
          task.area ?? "",
          t(`frequency.${task.frequency}`),
          t(`outcome.${outcome}`),
          s ? names(s.signed_by) : "",
          s ? stamp(s.signed_at) : "",
          s?.note ?? "",
        ],
        bad: outcome === "late" ? [4, 6] : outcome === "missed" ? [4] : undefined,
      });
    }
  }
  rows.sort((a, b) => a.sort.localeCompare(b.sort, "en-GB"));
  const findings: Finding[] = [
    { text: t("findTotal", { count: rows.length, done: counts.done + counts.late }) },
  ];
  if (counts.missed)
    findings.push({ text: t("findMissed", { count: counts.missed }), problem: true });
  if (counts.late) findings.push({ text: t("findLate", { count: counts.late }), problem: true });
  if (rows.length && !counts.missed && !counts.late) findings.push({ text: t("findNone") });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("outcome.late"), t("g.late")],
      [t("outcome.missed"), t("g.missed")],
      [t("outcome.due"), t("g.due")],
    ],
    findings,
    figures: [
      { label: t("fig.due"), value: String(rows.length) },
      { label: t("fig.done"), value: String(counts.done) },
      { label: t("fig.late"), value: String(counts.late), problem: counts.late > 0 },
      { label: t("fig.missed"), value: String(counts.missed), problem: counts.missed > 0 },
    ],
    tables: [
      {
        heading: t("heading"),
        columns: [
          { label: t("col.period"), width: 2.2 },
          { label: t("col.task"), width: 3 },
          { label: t("col.area"), width: 1.6 },
          { label: t("col.frequency") },
          { label: t("col.result"), width: 1.3 },
          { label: t("col.by"), width: 2 },
          { label: t("col.signedAt"), width: 1.6 },
          { label: t("col.note"), width: 2 },
        ],
        rows,
        empty: t("empty"),
      },
    ],
    problemCount: counts.missed + counts.late,
  });
}
