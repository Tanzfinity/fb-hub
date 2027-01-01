import "server-only";
import { getTranslations } from "next-intl/server";
import { formatPence } from "@/core/money";
import { listFormerPeople, listTeam } from "@/core/people";
import { addDays, isoToLondonLocal } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Cell, Finding, ReportFile } from "@/lib/report-file/model";
import { can } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { coversWholeProperty } from "@/modules/rota/scope";
import { mondayOf, weekBounds } from "@/modules/rota/week";
import { workedHours } from "@/modules/rota/working-time";
import type { BuildContext } from "./context";
import { check, day, listReport, locationIds, type ListRow } from "./list";

/** Types that count as absence (red): sickness, no-shows and unauthorised or unplanned absence. */
const isAbsence = (t: { system_key: string | null; attendance_kind: string | null }) =>
  t.attendance_kind !== null ||
  ["sick", "unauthorised", "no_show", "absence"].includes(t.system_key ?? "");

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;

type Leave = {
  id: string;
  membership_id: string;
  leave_type_id: string | null;
  starts_on: string;
  ends_on: string;
  status: string;
  note: string | null;
};

/**
 * Leave and absence overlapping the period: holiday and other leave as recorded, sickness and
 * unauthorised absence in red, plus each person's working days lost (absence_report).
 */
export async function buildLeave(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.leave");
  const supabase = await createClient();
  const org = ctx.ws.organisation.id;
  const { from, to } = ctx.scope;
  const [leave, types, lost, team, former] = await Promise.all([
    fetchAll<Leave>((a, b) =>
      supabase
        .from("leave_requests")
        .select("id, membership_id, leave_type_id, starts_on, ends_on, status, note")
        .eq("organisation_id", org)
        .in("status", ["approved", "pending", "clarification_requested"])
        .lte("starts_on", to)
        .gte("ends_on", from)
        .order("starts_on")
        .order("id")
        .range(a, b),
    ),
    supabase
      .from("leave_types")
      .select("id, name, system_key, attendance_kind, pay_type")
      .eq("organisation_id", org),
    supabase.rpc("absence_report", { p_org: org, p_from: from, p_to: to }),
    listTeam(ctx.ws),
    listFormerPeople(ctx.ws),
  ]);
  check("leave", leave, types, lost);
  const type = new Map((types.data ?? []).map((x) => [x.id, x]));
  const name = new Map([...former, ...team].map((p) => [p.membershipId, p.name]));
  let holidayDays = 0;
  let absences = 0;
  let pending = 0;
  const rows: ListRow[] = (leave.data ?? [])
    .map((l) => {
      const lt = l.leave_type_id ? type.get(l.leave_type_id) : undefined;
      const absence = lt ? isAbsence(lt) : false;
      const inPeriod = daysBetween(
        l.starts_on > from ? l.starts_on : from,
        l.ends_on < to ? l.ends_on : to,
      );
      const approved = l.status === "approved";
      if (!approved) pending++;
      else if (absence) absences++;
      else if (lt?.system_key === "holiday") holidayDays += inPeriod;
      return {
        locationId: null,
        sort: `${name.get(l.membership_id) ?? ""}|${l.starts_on}`,
        cells: [
          name.get(l.membership_id) ?? t("formerMember"),
          lt?.name ?? "",
          day(l.starts_on),
          day(l.ends_on),
          inPeriod,
          approved ? t("approved") : t("waiting"),
          l.note ?? "",
        ] as Cell[],
        bad: approved && absence ? [1] : undefined,
      };
    })
    .sort((a, b) => a.sort.localeCompare(b.sort, "en-GB"));
  const lostRows: ListRow[] = (lost.data ?? []).map((r) => ({
    locationId: null,
    cells: [r.full_name, r.type_name, r.occurrences, r.days],
    bad: [1, 2, 3],
  }));
  const lostDays = (lost.data ?? []).reduce((s, r) => s + Number(r.days), 0);
  const findings: Finding[] = [{ text: t("findHoliday", { days: holidayDays }) }];
  if (absences)
    findings.push({ text: t("findAbsence", { count: absences, days: lostDays }), problem: true });
  if (pending) findings.push({ text: t("findPending", { count: pending }) });
  if (rows.length && !absences) findings.push({ text: t("findNone") });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    usesProperty: false,
    glossary: [
      [t("col.daysInPeriod"), t("g.daysInPeriod")],
      [t("col.daysLost"), t("g.daysLost")],
      [t("g.absenceTerm"), t("g.absence")],
    ],
    findings,
    figures: [
      { label: t("fig.holiday"), value: String(holidayDays) },
      { label: t("fig.absences"), value: String(absences), problem: absences > 0 },
      { label: t("fig.daysLost"), value: String(lostDays), problem: lostDays > 0 },
      { label: t("fig.pending"), value: String(pending) },
    ],
    tables: [
      {
        heading: t("heading"),
        columns: [
          { label: t("col.person"), width: 2.2 },
          { label: t("col.type"), width: 2 },
          { label: t("col.from"), width: 1.4 },
          { label: t("col.to"), width: 1.4 },
          { label: t("col.daysInPeriod"), kind: "number" as const },
          { label: t("col.status"), width: 1.6 },
          { label: t("col.note"), width: 3 },
        ],
        rows,
        empty: t("empty"),
      },
      {
        heading: t("lostHeading"),
        columns: [
          { label: t("col.person"), width: 2.2 },
          { label: t("col.type"), width: 2 },
          { label: t("col.occasions"), kind: "number" as const },
          { label: t("col.daysLost"), kind: "number" as const },
        ],
        rows: lostRows,
        empty: t("emptyLost"),
      },
    ],
    problemCount: absences,
  });
}

/** May this person see pay figures now (pay.manage with a two-step session)? */
const payAccess = (ctx: BuildContext) =>
  ctx.ws.enabledModules.has("hr_pay") && ctx.ws.permissions.has("pay.manage") && twoStepOk(ctx.ws);

/**
 * Rota hours (and, with pay access, rota cost) for each week and property against the budget
 * set on the rota. Whole weeks that overlap the period; over budget in red.
 */
export async function buildLabourBudget(ctx: BuildContext): Promise<ReportFile> {
  const t = await getTranslations("reportScreens.labourBudget");
  const td = await getTranslations("rota.departmentLimits");
  const supabase = await createClient();
  const org = ctx.ws.organisation.id;
  const ids = locationIds(ctx);
  const first = mondayOf(ctx.scope.from);
  const last = mondayOf(ctx.scope.to);
  const weeks: string[] = [];
  for (let w = first; w <= last; w = addDays(w, 7)) weeks.push(w);
  const withCost = payAccess(ctx);
  // Budgets are for people who plan the whole property. For anyone else the row says so: it is
  // not a week without a budget.
  const seesBudget = (loc: string) =>
    can(ctx.ws, "rota.manage") && coversWholeProperty(ctx.ws, loc);
  const hidden = ids.some((id) => !seesBudget(id));
  const none = { data: [], error: null };
  const [shifts, budgets] = await Promise.all([
    ids.length
      ? fetchAll<{
          id: string;
          location_id: string;
          starts_at: string;
          ends_at: string;
          break_minutes: number;
        }>((a, b) =>
          supabase
            .from("shifts")
            .select("id, location_id, starts_at, ends_at, break_minutes")
            .eq("organisation_id", org)
            .in("location_id", ids)
            .gte("starts_at", weekBounds(first).startIso)
            .lt("starts_at", weekBounds(addDays(last, 7)).startIso)
            .order("starts_at")
            .order("id")
            .range(a, b),
        )
      : Promise.resolve(none),
    ids.length
      ? supabase
          .from("rota_budgets")
          .select("location_id, week_start, hours_budget, cost_budget_pence")
          .eq("organisation_id", org)
          .in("location_id", ids)
          .gte("week_start", first)
          .lte("week_start", last)
      : Promise.resolve(none),
  ]);
  check("labour budget", shifts, budgets);
  const hours = new Map<string, number>();
  for (const s of shifts.data ?? []) {
    const key = `${s.location_id}|${mondayOf(isoToLondonLocal(s.starts_at).slice(0, 10))}`;
    const h = workedHours({
      startsAt: s.starts_at,
      endsAt: s.ends_at,
      breakMinutes: s.break_minutes,
    });
    hours.set(key, (hours.get(key) ?? 0) + h);
  }
  const cost = new Map<string, number>();
  if (withCost) {
    // labour_cost takes up to a month at a time: ask in four-week blocks per property.
    const calls: Promise<void>[] = [];
    for (const loc of ids) {
      for (let i = 0; i < weeks.length; i += 4) {
        const from = weeks[i]!;
        const to = addDays(weeks[Math.min(i + 3, weeks.length - 1)]!, 6);
        calls.push(
          (async () => {
            const r = await supabase.rpc("labour_cost", {
              p_org: org,
              p_location: loc,
              p_from: from,
              p_to: to,
            });
            check("labour budget", r);
            for (const d of r.data ?? []) {
              const key = `${loc}|${mondayOf(d.work_date)}`;
              cost.set(key, (cost.get(key) ?? 0) + Number(d.cost_pence));
            }
          })(),
        );
      }
    }
    await Promise.all(calls);
  }
  type Budget = { hours_budget: number | null; cost_budget_pence: number | null };
  const budget = new Map<string, Budget>(
    (budgets.data ?? []).map((b) => [`${b.location_id}|${b.week_start}`, b as Budget]),
  );
  const round = (h: number) => Math.round(h * 100) / 100;
  let overHours = 0;
  let overCost = 0;
  let noBudget = 0;
  let totalHours = 0;
  let totalHoursBudget = 0;
  const rows: ListRow[] = [];
  for (const w of weeks) {
    for (const loc of ids) {
      const key = `${loc}|${w}`;
      const h = round(hours.get(key) ?? 0);
      const b = budget.get(key);
      const hb =
        b?.hours_budget === null || b?.hours_budget === undefined ? null : Number(b.hours_budget);
      const c = withCost ? (cost.get(key) ?? 0) : null;
      const cb = b?.cost_budget_pence ?? null;
      const hOver = hb !== null && h > hb;
      const cOver = c !== null && cb !== null && c > Number(cb);
      if (hOver) overHours++;
      if (cOver) overCost++;
      const visible = seesBudget(loc);
      const unset = visible ? t("noBudget") : td("notShown");
      if (visible && hb === null && cb === null) noBudget++;
      totalHours += h;
      if (hb !== null) totalHoursBudget += hb;
      const bad = [...(hOver ? [1, 3] : []), ...(cOver ? [4, 6] : [])];
      rows.push({
        locationId: loc,
        cells: [
          t("week", { from: day(w), to: day(addDays(w, 6)) }),
          h,
          hb ?? unset,
          hb === null ? "" : round(h - hb),
          ...(withCost
            ? [c, cb === null ? unset : Number(cb), cb === null ? "" : c! - Number(cb)]
            : []),
          !visible
            ? td("notShown")
            : hOver || cOver
              ? t("over")
              : hb === null && cb === null
                ? t("notSet")
                : t("within"),
        ],
        bad: bad.length ? [...bad, withCost ? 7 : 4] : undefined,
      });
    }
  }
  const findings: Finding[] = [
    { text: t("findHours", { hours: round(totalHours), weeks: weeks.length }) },
  ];
  if (overHours) findings.push({ text: t("findOverHours", { count: overHours }), problem: true });
  if (overCost) findings.push({ text: t("findOverCost", { count: overCost }), problem: true });
  if (noBudget) findings.push({ text: t("findNoBudget", { count: noBudget }) });
  if (!withCost) findings.push({ text: t("findNoCost") });
  if (hidden) findings.push({ text: td("report") });
  if (!hidden && rows.length && !overHours && !overCost && noBudget < rows.length)
    findings.push({ text: t("findNone") });
  return listReport(ctx, {
    title: t("title"),
    about: t("about"),
    glossary: [
      [t("col.rotaHours"), t("g.rotaHours")],
      [t("col.hoursBudget"), t("g.budget")],
      [t("col.hoursDiff"), t("g.diff")],
      ...(withCost ? ([[t("col.rotaCost"), t("g.rotaCost")]] as [string, string][]) : []),
    ],
    findings,
    figures: [
      { label: t("fig.hours"), value: round(totalHours).toLocaleString("en-GB") },
      {
        label: t("fig.budget"),
        value: totalHoursBudget ? round(totalHoursBudget).toLocaleString("en-GB") : "—",
      },
      { label: t("fig.overHours"), value: String(overHours), problem: overHours > 0 },
      ...(withCost
        ? [
            {
              label: t("fig.cost"),
              value: formatPence([...cost.values()].reduce((s, x) => s + x, 0)),
            },
            { label: t("fig.overCost"), value: String(overCost), problem: overCost > 0 },
          ]
        : []),
    ],
    tables: [
      {
        heading: t("heading"),
        columns: [
          { label: t("col.week"), width: 2.6 },
          { label: t("col.rotaHours"), kind: "number" as const },
          { label: t("col.hoursBudget"), kind: "number" as const },
          { label: t("col.hoursDiff"), kind: "number" as const },
          ...(withCost
            ? [
                { label: t("col.rotaCost"), kind: "pence" as const },
                { label: t("col.costBudget"), kind: "pence" as const },
                { label: t("col.costDiff"), kind: "pence" as const },
              ]
            : []),
          { label: t("col.result"), width: 1.4 },
        ],
        rows,
        empty: t("empty"),
      },
    ],
    problemCount: overHours + overCost,
    footnote: withCost ? undefined : t("footnoteNoCost"),
  });
}
