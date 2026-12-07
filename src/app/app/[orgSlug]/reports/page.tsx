import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { HeroCard } from "@/components/ui/hero-card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form-controls";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { addDays, formatDate, isoToLondonLocal, londonToday } from "@/core/time";
import { cn } from "@/lib/utils";
import {
  PERIODS,
  percent,
  resolvePeriod,
  type Period,
  type Report,
} from "@/modules/reporting/report";
import { DailyChart } from "@/modules/reporting/components/daily-chart";
import { Stat } from "@/modules/reporting/components/stat";
import {
  ComparisonCard,
  FoodSafetyCard,
  LabourCard,
  TrendsCard,
  type ComparisonRow,
  type CostState,
  type TrendRow,
} from "@/modules/reporting/components/insight-cards";
import {
  daysIn,
  foodSafetyMeasures,
  labourMeasures,
  previousPeriod,
  sumFoodSafety,
  sumLabour,
  type FoodSafetyRow,
  type LabourRow,
} from "@/modules/reporting/insights";

/** Most properties shown side by side; more would make the table unreadable. */
const MAX_COMPARE = 12;

import { AuditReportCard, type AuditReport } from "@/modules/audits/components/audit-report-card";
import { StockReportCard, type StockReport } from "@/modules/stock/components/stock-report-card";
import {
  EventsReportCard,
  type EventsReport,
} from "@/modules/events/components/events-report-card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("reports");
  return { title: t("title") };
}

export default async function ReportsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/reports">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "reporting");
  if (!can(ws, "reports.view")) notFound();
  const t = await getTranslations("reports");
  const ti = await getTranslations("incidents");
  const m = ws.enabledModules;
  const base = `/app/${ws.organisation.slug}/reports`;

  const scope = sp.scope === "all" ? "all" : "property";
  const { current, properties } = await getCurrentProperty(ws);
  const locationId = scope === "property" ? (current?.id ?? null) : null;
  const today = londonToday();
  // Reports go back to the day the business started using Taventra Hub.
  const since = isoToLondonLocal(ws.organisation.created_at).slice(0, 10);
  const { period, from, to } = resolvePeriod(sp, today, since);

  const supabase = await createClient();
  const org = ws.organisation.id;
  // The period before, of the same length, for trends (none before the business started).
  const prevRange = previousPeriod(from, to);
  const prev = prevRange.to >= since ? prevRange : null;
  const showLabour = m.has("rota");
  const showFood = m.has("food_safety");
  const showAudits = m.has("audits");
  const showStock = m.has("stock") && can(ws, "stock.manage");
  const showEvents = m.has("events") && can(ws, "events.manage");
  // Labour cost needs pay access and a two-step sign-in; the pay function covers up to 93 days.
  const payAllowed = can(ws, "pay.manage") && m.has("time_attendance");
  const costState: CostState["kind"] =
    !showLabour || !payAllowed
      ? "hidden"
      : ws.user.aal !== "aal2"
        ? "verify"
        : daysIn(from, to) > 93
          ? "tooLong"
          : "shown";
  const visibleIds = new Set(properties.map((p) => p.id));
  const compareProps =
    scope === "all" && properties.length > 1 ? properties.slice(0, MAX_COMPARE) : [];

  const ops = (f: string, tt: string, loc: string | null) =>
    supabase
      .rpc("report_operations", { p_organisation_id: org, p_from: f, p_to: tt, p_location_id: loc })
      .then(({ data, error }) => (error ? null : (data as Report)));
  const labour = (f: string, tt: string) =>
    supabase
      .rpc("report_labour", { p_org: org, p_from: f, p_to: tt, p_location: locationId })
      .then(({ data, error }) => (error ? null : (data as LabourRow[])));
  const food = (f: string, tt: string) =>
    supabase
      .rpc("report_food_safety", { p_org: org, p_from: f, p_to: tt, p_location: locationId })
      .then(({ data, error }) => (error ? null : (data as FoodSafetyRow[])));

  const audits = (f: string, tt: string) =>
    supabase
      .rpc("report_audits", { p_org: org, p_from: f, p_to: tt, p_location: locationId })
      .then(({ data, error }) => (error ? null : (data as AuditReport)));
  // Score trend: the past 12 months, whatever period is chosen.
  const trendFrom = [addDays(today, -365), since].sort()[1];

  const [r, rPrev, lab, labPrev, fs, fsPrev, costRows, perProperty, au, auTrend, stock, events] =
    await Promise.all([
      ops(from, to, locationId),
      prev ? ops(prev.from, prev.to, locationId) : null,
      showLabour ? labour(from, to) : null,
      showLabour && prev ? labour(prev.from, prev.to) : null,
      showFood ? food(from, to) : null,
      showFood && prev ? food(prev.from, prev.to) : null,
      costState === "shown"
        ? supabase
            .rpc("labour_cost_breakdown", { p_org: org, p_from: from, p_to: to })
            .then(({ data, error }) => (error ? null : data))
        : null,
      Promise.all(compareProps.map((p) => ops(from, to, p.id))),
      showAudits ? audits(from, to) : null,
      showAudits ? audits(trendFrom, today) : null,
      showStock
        ? supabase
            .rpc("report_stock", { p_org: org, p_from: from, p_to: to, p_location: locationId })
            .then(({ data, error }) => (error ? null : (data as StockReport)))
        : null,
      showEvents
        ? supabase
            .rpc("report_events", { p_org: org, p_from: from, p_to: to, p_location: locationId })
            .then(({ data, error }) => (error ? null : (data as EventsReport)))
        : null,
    ]);

  // Only the properties this person works at (the SQL already applies access to every figure).
  const mine = <R extends { location_id: string }>(rows: R[] | null) =>
    rows ? rows.filter((x) => visibleIds.has(x.location_id)) : null;
  const labRows = mine(lab);
  const fsRows = mine(fs);
  const labTotal = labRows ? sumLabour(labRows) : null;
  const labPrevTotal = mine(labPrev) ? sumLabour(mine(labPrev)!) : null;
  const fsTotal = fsRows ? sumFoodSafety(fsRows) : null;
  const fsPrevTotal = mine(fsPrev) ? sumFoodSafety(mine(fsPrev)!) : null;
  const cost: CostState =
    costState === "shown"
      ? costRows
        ? {
            kind: "shown",
            pence: costRows
              .filter((c) =>
                locationId ? c.location_id === locationId : visibleIds.has(c.location_id),
              )
              .reduce((a, c) => a + c.cost_pence, 0),
          }
        : { kind: "hidden" }
      : { kind: costState };

  const trendRows: TrendRow[] = [];
  if (r && rPrev) {
    const add = (row: TrendRow) => trendRows.push(row);
    if (m.has("daily_operations")) {
      add({
        key: "cl",
        label: t("checklists.completed"),
        unit: "pct",
        goodWhen: "up",
        current: percent(r.checklists.completed, r.checklists.due),
        previous: percent(rPrev.checklists.completed, rPrev.checklists.due),
      });
      add({
        key: "clt",
        label: t("checklists.onTime"),
        unit: "pct",
        goodWhen: "up",
        current: percent(r.checklists.on_time, r.checklists.due),
        previous: percent(rPrev.checklists.on_time, rPrev.checklists.due),
      });
    }
    if (fsTotal && fsPrevTotal) {
      const a = foodSafetyMeasures(fsTotal);
      const b = foodSafetyMeasures(fsPrevTotal);
      add({
        key: "eq",
        label: t("foodSafety.equipmentChecked"),
        unit: "pct",
        goodWhen: "up",
        current: a.loggedPercent,
        previous: b.loggedPercent,
      });
      add({
        key: "oor",
        label: t("foodSafety.outOfRange"),
        unit: "count",
        goodWhen: "down",
        current: fsTotal.out_of_range,
        previous: fsPrevTotal.out_of_range,
      });
      add({
        key: "cln",
        label: t("foodSafety.cleaning"),
        unit: "pct",
        goodWhen: "up",
        current: a.cleaningPercent,
        previous: b.cleaningPercent,
      });
    }
    if (m.has("tasks")) {
      add({
        key: "tk",
        label: t("tasks.completed"),
        unit: "count",
        goodWhen: "up",
        current: r.tasks.completed,
        previous: rPrev.tasks.completed,
      });
      add({
        key: "tkt",
        label: t("tasks.onTime"),
        unit: "pct",
        goodWhen: "up",
        current: percent(r.tasks.completed_on_time, r.tasks.completed_with_due),
        previous: percent(rPrev.tasks.completed_on_time, rPrev.tasks.completed_with_due),
      });
    }
    if (m.has("incidents")) {
      add({
        key: "is",
        label: t("issues.reported"),
        unit: "count",
        goodWhen: "neutral",
        current: r.issues.reported,
        previous: rPrev.issues.reported,
      });
      add({
        key: "ist",
        label: t("issues.resolveTime"),
        unit: "hours",
        goodWhen: "down",
        current: r.issues.median_hours_to_resolve,
        previous: rPrev.issues.median_hours_to_resolve,
      });
    }
    if (m.has("handovers")) {
      add({
        key: "ho",
        label: t("handovers.acknowledged"),
        unit: "pct",
        goodWhen: "up",
        current: percent(r.handovers.acknowledged, r.handovers.submitted),
        previous: percent(rPrev.handovers.acknowledged, rPrev.handovers.submitted),
      });
    }
    if (labTotal && labPrevTotal) {
      const a = labourMeasures(labTotal);
      const b = labourMeasures(labPrevTotal);
      add({
        key: "lp",
        label: t("labour.planned"),
        unit: "hours",
        goodWhen: "neutral",
        current: a.plannedHours,
        previous: b.plannedHours,
      });
      add({
        key: "lw",
        label: t("labour.worked"),
        unit: "hours",
        goodWhen: "neutral",
        current: a.workedHours,
        previous: b.workedHours,
      });
      add({
        key: "ls",
        label: t("labour.salesPerHour"),
        unit: "money",
        goodWhen: "up",
        current: a.salesPerHourPence,
        previous: b.salesPerHourPence,
      });
    }
  }

  const comparison: ComparisonRow[] = compareProps.map((p, i) => ({
    id: p.id,
    name: p.name,
    ops: perProperty[i] ?? null,
    labour: labRows?.find((x) => x.location_id === p.id) ?? null,
    foodSafety: fsRows?.find((x) => x.location_id === p.id) ?? null,
  }));

  const query = (p: Period, s: string) => {
    const q = new URLSearchParams({ period: String(p) });
    if (p === "custom") {
      q.set("from", from);
      q.set("to", to);
    }
    if (s === "all") q.set("scope", "all");
    return q.toString();
  };
  const href = (p: Period, s: string) => `${base}?${query(p, s)}`;
  const pct = (n: number | null) => (n === null ? "—" : `${n}%`);
  const hours = (n: number | null) => (n === null ? "—" : t("hours", { n }));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={ws.organisation.name}
        title={t("title")}
        description={t("description")}
        actions={
          r ? (
            <Button asChild variant="secondary">
              <a href={`${base}/export?${query(period, scope)}`} download>
                <Download aria-hidden />
                {t("download")}
              </a>
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("filters")}>
        {([...PERIODS, "all"] as const).map((p) => (
          <Link
            key={p}
            href={href(p, scope)}
            aria-current={p === period ? "page" : undefined}
            className={cn(
              "border-border flex h-9 items-center rounded-full border px-4 text-sm font-medium",
              p === period
                ? "bg-hero text-hero-foreground border-transparent font-bold"
                : "hover:bg-surface-muted",
            )}
          >
            {p === "all" ? t("sinceStart") : t("lastDays", { n: p })}
          </Link>
        ))}
        <details className="group relative">
          <summary
            aria-current={period === "custom" ? "page" : undefined}
            className={cn(
              "border-border flex h-9 cursor-pointer list-none items-center rounded-full border px-4 text-sm font-medium [&::-webkit-details-marker]:hidden",
              period === "custom"
                ? "bg-hero text-hero-foreground border-transparent font-bold"
                : "hover:bg-surface-muted",
            )}
          >
            {period === "custom" ? `${formatDate(from)} – ${formatDate(to)}` : t("customDates")}
          </summary>
          <form
            method="get"
            action={base}
            className="border-border bg-surface absolute top-full left-0 z-20 mt-2 flex w-max max-w-[calc(100vw-2rem)] flex-wrap items-end gap-3 rounded-lg border p-3 shadow-lg"
          >
            <input type="hidden" name="period" value="custom" />
            {scope === "all" ? <input type="hidden" name="scope" value="all" /> : null}
            <div className="flex flex-col gap-1">
              <Label htmlFor="report-from">{t("from")}</Label>
              <Input
                id="report-from"
                name="from"
                type="date"
                required
                min={since}
                max={today}
                defaultValue={from}
                className="h-10"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="report-to">{t("to")}</Label>
              <Input
                id="report-to"
                name="to"
                type="date"
                required
                min={since}
                max={today}
                defaultValue={to}
                className="h-10"
              />
            </div>
            <Button type="submit" size="sm">
              {t("show")}
            </Button>
          </form>
        </details>
        {properties.length > 1 ? (
          <span className="flex gap-2 sm:ml-auto">
            {(["property", "all"] as const).map((s) => (
              <Link
                key={s}
                href={href(period, s)}
                aria-current={s === scope ? "page" : undefined}
                className={cn(
                  "border-border flex h-9 items-center rounded-full border px-4 text-sm font-medium",
                  s === scope
                    ? "bg-ink text-ink-foreground border-transparent"
                    : "hover:bg-surface-muted",
                )}
              >
                {s === "all" ? t("allProperties") : (current?.name ?? t("thisProperty"))}
              </Link>
            ))}
          </span>
        ) : null}
      </div>

      <p className="text-muted-foreground text-sm">
        {t("periodNote", { from: formatDate(r?.from ?? from), to: formatDate(to) })}{" "}
        {t("sinceNote", { date: formatDate(since) })}
      </p>

      {r && m.has("daily_operations") ? (
        <HeroCard
          title={t("hero.title")}
          period={
            period === "custom"
              ? `${formatDate(from)} – ${formatDate(to)}`
              : period === "all"
                ? t("sinceStart")
                : t("lastDays", { n: period })
          }
          value={pct(percent(r.checklists.completed, r.checklists.due))}
          note={t("hero.note", { done: r.checklists.completed, due: r.checklists.due })}
          href="#checklists"
          linkLabel={t("hero.link")}
          className="max-w-xl"
        />
      ) : null}

      {!r ? (
        <Alert tone="warning">{t("error")}</Alert>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
          <TrendsCard
            rows={trendRows}
            previous={rPrev && prev ? prev : null}
            partial={!!prev && prev.from < since}
          />
          {comparison.length > 1 ? (
            <ComparisonCard
              rows={comparison}
              show={{
                checklists: m.has("daily_operations"),
                issues: m.has("incidents"),
                labour: !!labRows,
                foodSafety: !!fsRows,
              }}
            />
          ) : null}
          {labTotal ? <LabourCard row={labTotal} cost={cost} /> : null}
          {fsTotal ? <FoodSafetyCard row={fsTotal} /> : null}
          {au ? (
            <AuditReportCard
              period={{ ...au, properties: mine(au.properties) ?? [] }}
              trend={auTrend ? { ...auTrend, trend: mine(auTrend.trend) ?? [] } : null}
            />
          ) : null}
          {stock ? (
            <StockReportCard report={{ ...stock, properties: mine(stock.properties) ?? [] }} />
          ) : null}
          {events ? (
            <EventsReportCard report={{ ...events, properties: mine(events.properties) ?? [] }} />
          ) : null}
          {m.has("daily_operations") ? (
            <Card id="checklists" className="scroll-mt-24 lg:col-span-2">
              <CardHeader>
                <CardTitle>{t("checklists.title")}</CardTitle>
                <CardDescription>{t("checklists.hint")}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-6">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Stat
                    label={t("checklists.onTime")}
                    value={pct(percent(r.checklists.on_time, r.checklists.due))}
                  />
                  <Stat
                    label={t("temperatures.outOfRange")}
                    value={String(r.temperatures.out_of_range)}
                    note={t("temperatures.ofReadings", { n: r.temperatures.readings })}
                  />
                  <Stat
                    label={t("corrective.resolveTime")}
                    value={hours(r.corrective_actions.median_hours_to_resolve)}
                    note={t("corrective.counts", {
                      opened: r.corrective_actions.opened,
                      open: r.corrective_actions.open_now,
                    })}
                  />
                </div>
                <DailyChart
                  days={r.checklists.daily}
                  labels={{
                    chartLabel: (g) => t(`checklists.chartTitle.${g}`),
                    period: (g, start, end) => (g === "week" ? t("weekOf", { start, end }) : start),
                    tooltip: (d) =>
                      t("checklists.tooltip", {
                        period: d.period,
                        done: d.completed,
                        due: d.due,
                        pct: d.pct ?? 0,
                      }),
                    noneDue: t("checklists.noneDue"),
                    tableToggle: t("showTable"),
                    date: (g) => t(`table.${g}`),
                    due: t("table.due"),
                    done: t("table.done"),
                    rate: t("table.rate"),
                  }}
                />
                {r.checklists.most_missed.length ? (
                  <div>
                    <h3 className="mb-2 text-sm font-semibold">{t("checklists.mostMissed")}</h3>
                    <ul className="flex flex-col gap-1 text-sm">
                      {r.checklists.most_missed.map((x) => (
                        <li key={x.name} className="flex justify-between gap-3">
                          <span>{x.name}</span>
                          <span className="text-muted-foreground tabular-nums">
                            {t("missedOf", { missed: x.missed, due: x.due })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {m.has("tasks") ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("tasks.title")}</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3">
                <Stat
                  label={t("tasks.completed")}
                  value={String(r.tasks.completed)}
                  note={t("tasks.created", { n: r.tasks.created })}
                />
                <Stat
                  label={t("tasks.onTime")}
                  value={pct(percent(r.tasks.completed_on_time, r.tasks.completed_with_due))}
                />
                <Stat label={t("tasks.overdueNow")} value={String(r.tasks.overdue_now)} />
              </CardContent>
            </Card>
          ) : null}

          {m.has("incidents") ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("issues.title")}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-3">
                  <Stat
                    label={t("issues.reported")}
                    value={String(r.issues.reported)}
                    note={t("issues.resolved", { n: r.issues.resolved })}
                  />
                  <Stat
                    label={t("issues.resolveTime")}
                    value={hours(r.issues.median_hours_to_resolve)}
                    note={t("issues.openNow", { n: r.issues.open_now })}
                  />
                </div>
                {Object.keys(r.issues.by_kind).length ? (
                  <table className="w-full text-sm">
                    <caption className="text-muted-foreground mb-1 text-left text-xs">
                      {t("issues.byKind")}
                    </caption>
                    <tbody>
                      {Object.entries(r.issues.by_kind)
                        .sort((a, b) => b[1] - a[1])
                        .map(([k, n]) => (
                          <tr key={k} className="border-border border-t">
                            <td className="py-1">{ti(`kinds.${k}`)}</td>
                            <td className="py-1 text-right tabular-nums">{n}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {m.has("handovers") ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("handovers.title")}</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3">
                <Stat
                  label={t("handovers.acknowledged")}
                  value={pct(percent(r.handovers.acknowledged, r.handovers.submitted))}
                  note={t("ofDue", { done: r.handovers.acknowledged, due: r.handovers.submitted })}
                />
                <Stat
                  label={t("handovers.ackTime")}
                  value={
                    r.handovers.median_minutes_to_acknowledge === null
                      ? "—"
                      : t("minutes", { n: r.handovers.median_minutes_to_acknowledge })
                  }
                />
              </CardContent>
            </Card>
          ) : null}

          {m.has("briefings") ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("briefings.title")}</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3">
                <Stat label={t("briefings.published")} value={String(r.briefings.published)} />
                <Stat label={t("briefings.reads")} value={String(r.briefings.acknowledgements)} />
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
      <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
    </div>
  );
}
