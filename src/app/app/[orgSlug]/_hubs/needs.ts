import { formatClock, formatDate } from "@/core/time";
import { describeLimits, formatCelsius } from "@/modules/food-safety/format";
import type { EquipmentToday, HubData } from "./load";
import type { HubKind } from "./plan";

/** One row of "Needs you here": what is late, open or wrong now, and where to deal with it. */
export type NeedRow = {
  id: string;
  href: string;
  title: string;
  meta?: string;
  word: string;
  /** Red: late, out of range, missed or serious. */
  alert: boolean;
};

type Words = (key: string, values?: Record<string, string | number>) => string;

/** When the run of readings outside the limits began, or null when the last one was inside. */
export function outSince(readings: EquipmentToday["readings"]): string | null {
  const back = readings.findIndex((r) => r.in_range);
  return (back < 0 ? readings : readings.slice(0, back)).at(-1)?.recorded_at ?? null;
}

/** Built only from what the hub already read, so it holds nothing the person cannot open. */
export function needRows(input: {
  data: Pick<HubData, "plan" | "checks" | "issues" | "equipment" | "cleaningMissed" | "deliveries">;
  kind: HubKind;
  base: string;
  /** Today in London, YYYY-MM-DD. */
  today: string;
  /** Words under `app.hubs`. */
  t: Words;
  limits: { range: string; below: string; above: string };
}): NeedRow[] {
  const { data, kind, base, today, t, limits } = input;
  const rows: NeedRow[] = [];
  for (const c of data.checks?.rows ?? []) {
    // The bar's other set-up checks have no box of their own, so they show here until done.
    if (c.done || (!c.overdue && kind !== "bar")) continue;
    rows.push({
      id: `check-${c.id}`,
      href: `${base}/checklists`,
      title: c.name,
      meta: t(kind === "bar" && c.own ? "cards.barChecks.title" : "cards.checks.title"),
      word: t(c.overdue ? "status.overdue" : "status.toDo"),
      alert: c.overdue,
    });
  }
  for (const e of data.equipment) {
    const since = outSince(e.readings);
    if (!since) continue;
    const limit = describeLimits(e.min_c, e.max_c, limits);
    rows.push({
      id: `equipment-${e.id}`,
      href: `${base}/food-safety`,
      title: `${e.name}: ${formatCelsius(e.readings[0].reading_c)}`,
      meta: limit ? t("limit", { limit }) : undefined,
      word: t("cards.eightySix.since", { time: formatClock(since) }),
      alert: true,
    });
  }
  for (const c of data.cleaningMissed)
    rows.push({
      id: `cleaning-${c.id}`,
      href: `${base}/food-safety/cleaning`,
      title: c.title,
      meta: c.area ?? t("cards.cleaning.title"),
      word: t("missedWord"),
      alert: true,
    });
  for (const d of data.deliveries ?? []) {
    if (!d.problem) continue;
    rows.push({
      id: `delivery-${d.id}`,
      href: `${base}/food-safety/deliveries`,
      title: d.label,
      meta: t("cards.deliveries.title"),
      word: t("cards.deliveries.problem"),
      alert: true,
    });
  }
  for (const i of data.issues ?? [])
    rows.push({
      id: `issue-${i.id}`,
      href: `${base}/issues/${i.id}`,
      title: i.title,
      meta: t("openIssue"),
      word:
        formatDate(i.reported_at) === formatDate(today)
          ? formatClock(i.reported_at)
          : formatDate(i.reported_at),
      alert: i.severity === "high" || i.severity === "critical",
    });
  return rows;
}
