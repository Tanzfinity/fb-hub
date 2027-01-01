import { propertyLimits } from "@/core/property-limits";
import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import { LinkTabs } from "@/components/ui/link-tabs";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { BoxBody, FactRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { getCurrentProperty } from "@/core/properties";
import { addDays, formatDate, isoToLondonLocal, londonToday } from "@/core/time";
import { percent, resolvePeriod, type Period, type Report } from "@/modules/reporting/report";
import { DailyChart } from "@/modules/reporting/components/daily-chart";
import { ReportPeriod } from "@/modules/reporting/components/report-period";
import {
  ComparisonCard,
  FiguresTable,
  foodSafetyFigures,
  labourFigures,
  type ComparisonRow,
  type CostState,
  type FigureGroup,
  type FigureRow,
} from "@/modules/reporting/components/insight-cards";
import {
  daysIn,
  labourMeasures,
  previousPeriod,
  sumFoodSafety,
  sumLabour,
  type FoodSafetyRow,
  type LabourRow,
  type SalesFigure,
  withActualSales,
} from "@/modules/reporting/insights";

/** Most properties shown side by side; more would make the table unreadable. */
const MAX_COMPARE = 12;

const TABS = ["operations", "food", "team", "costs"] as const;
type Tab = (typeof TABS)[number];

import { AuditReportCard, type AuditReport } from "@/modules/audits/components/audit-report-card";
import { StockReportCard, type StockReport } from "@/modules/stock/components/stock-report-card";
import {
  EventsReportCard,
  type EventsReport,
} from "@/modules/events/components/events-report-card";
import {
  EnquiriesReportCard,
  type EnquiriesReport,
} from "@/modules/events/components/enquiries-report-card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("reports");
  return { title: t("title") };
}

export default async function ReportsSummaryPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/reports/summary">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "reporting");
  if (!can(ws, "reports.view")) notFound();
  const t = await getTranslations("reports");
  const th = await getTranslations("reportsHub");
  const tl = await getTranslations("departmentLimits");
  const ti = await getTranslations("incidents");
  const m = ws.enabledModules;
  const reports = `/app/${ws.organisation.slug}/reports`;
  const base = `${reports}/summary`;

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
  const limits = await propertyLimits(ws);
  const showStock = m.has("stock") && can(ws, "stock.manage") && limits.covers("stock", locationId);
  const showEvents =
    m.has("events") && can(ws, "events.manage") && limits.covers("events", locationId);
  // Labour cost needs pay access and a two-step sign-in; the pay function covers up to 93 days.
  const payAllowed = can(ws, "pay.manage") && m.has("time_attendance");
  const costState: CostState["kind"] =
    !showLabour || !payAllowed
      ? "hidden"
      : !twoStepOk(ws)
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

  // Takings for the labour % (people with takings.manage; RLS limits the sites). Started
  // here so it runs alongside the reports below; a failure falls back to the forecast.
  const takings = (f: string, tt: string) =>
    fetchAll<SalesFigure>((a, b) =>
      supabase.rpc("sales_daily", { p_org: org, p_from: f, p_to: tt }).range(a, b),
    ).then(({ data, error }) => (error ? [] : (data ?? [])));
  const showTakings =
    showLabour && can(ws, "takings.manage") && limits.covers("whole_property", locationId);
  const salesNow = showTakings ? takings(from, to) : Promise.resolve([] as SalesFigure[]);
  const salesPrev =
    showTakings && prev ? takings(prev.from, prev.to) : Promise.resolve([] as SalesFigure[]);

  const [
    r,
    rPrev,
    lab,
    labPrev,
    fs,
    fsPrev,
    costRows,
    perProperty,
    au,
    auTrend,
    stock,
    events,
    enquiries,
  ] = await Promise.all([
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
    showEvents
      ? supabase
          .rpc("report_event_enquiries", {
            p_org: org,
            p_from: from,
            p_to: to,
            p_location: locationId,
          })
          .then(({ data, error }) => (error ? null : (data as EnquiriesReport)))
      : null,
  ]);

  // Only the properties this person works at (the SQL already applies access to every figure).
  const mine = <R extends { location_id: string }>(rows: R[] | null) =>
    rows ? rows.filter((x) => visibleIds.has(x.location_id)) : null;
  const [sales, sales0] = await Promise.all([salesNow, salesPrev]);
  const labRows = mine(lab) ? withActualSales(mine(lab)!, sales) : null;
  const fsRows = mine(fs);
  const labTotal = labRows ? sumLabour(labRows) : null;
  const labPrevTotal = mine(labPrev) ? sumLabour(withActualSales(mine(labPrev)!, sales0)) : null;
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

  // Every figure once, in the table of the part it belongs to.
  const groups: FigureGroup[] = [];
  if (r) {
    const add = (key: string, title: string, rows: FigureRow[]) =>
      groups.push({ key, title, rows });
    if (m.has("daily_operations"))
      add("checklists", t("checklists.title"), [
        {
          key: "cl",
          label: t("checklists.completed"),
          note: t("hero.note", { done: r.checklists.completed, due: r.checklists.due }),
          unit: "pct",
          goodWhen: "up",
          current: percent(r.checklists.completed, r.checklists.due),
          previous: rPrev && percent(rPrev.checklists.completed, rPrev.checklists.due),
        },
        {
          key: "clt",
          label: t("checklists.onTime"),
          unit: "pct",
          goodWhen: "up",
          current: percent(r.checklists.on_time, r.checklists.due),
          previous: rPrev && percent(rPrev.checklists.on_time, rPrev.checklists.due),
        },
        {
          key: "temp",
          label: t("temperatures.outOfRange"),
          note: t("temperatures.ofReadings", { n: r.temperatures.readings }),
          unit: "count",
          alert: r.temperatures.out_of_range > 0,
          current: r.temperatures.out_of_range,
        },
        {
          key: "fix",
          label: t("corrective.resolveTime"),
          note: t("corrective.counts", {
            opened: r.corrective_actions.opened,
            open: r.corrective_actions.open_now,
          }),
          unit: "hours",
          current: r.corrective_actions.median_hours_to_resolve,
        },
      ]);
    if (m.has("tasks"))
      add("tasks", t("tasks.title"), [
        {
          key: "tk",
          label: t("tasks.completed"),
          note: t("tasks.created", { n: r.tasks.created }),
          unit: "count",
          goodWhen: "up",
          current: r.tasks.completed,
          previous: rPrev?.tasks.completed,
        },
        {
          key: "tkt",
          label: t("tasks.onTime"),
          unit: "pct",
          goodWhen: "up",
          current: percent(r.tasks.completed_on_time, r.tasks.completed_with_due),
          previous: rPrev && percent(rPrev.tasks.completed_on_time, rPrev.tasks.completed_with_due),
        },
        {
          key: "tko",
          label: t("tasks.overdueNow"),
          unit: "count",
          alert: r.tasks.overdue_now > 0,
          current: r.tasks.overdue_now,
        },
      ]);
    if (m.has("incidents"))
      add("issues", t("issues.title"), [
        {
          key: "is",
          label: t("issues.reported"),
          note: t("issues.resolved", { n: r.issues.resolved }),
          unit: "count",
          goodWhen: "neutral",
          current: r.issues.reported,
          previous: rPrev?.issues.reported,
        },
        {
          key: "ist",
          label: t("issues.resolveTime"),
          note: t("issues.openNow", { n: r.issues.open_now }),
          unit: "hours",
          goodWhen: "down",
          current: r.issues.median_hours_to_resolve,
          previous: rPrev?.issues.median_hours_to_resolve,
        },
      ]);
    if (m.has("handovers"))
      add("handovers", t("handovers.title"), [
        {
          key: "ho",
          label: t("handovers.acknowledged"),
          note: t("ofDue", { done: r.handovers.acknowledged, due: r.handovers.submitted }),
          unit: "pct",
          goodWhen: "up",
          current: percent(r.handovers.acknowledged, r.handovers.submitted),
          previous: rPrev && percent(rPrev.handovers.acknowledged, rPrev.handovers.submitted),
        },
        {
          key: "hot",
          label: t("handovers.ackTime"),
          unit: "minutes",
          current: r.handovers.median_minutes_to_acknowledge,
        },
      ]);
    if (m.has("briefings"))
      add("briefings", t("briefings.title"), [
        {
          key: "br",
          label: t("briefings.published"),
          unit: "count",
          current: r.briefings.published,
        },
        {
          key: "brr",
          label: t("briefings.reads"),
          unit: "count",
          current: r.briefings.acknowledgements,
        },
      ]);
  }
  const labFigures = labTotal ? await labourFigures(labTotal, labPrevTotal, cost) : null;
  const foodFigures = fsTotal ? await foodSafetyFigures(fsTotal, fsPrevTotal) : null;

  const tabs = TABS.filter(
    (x) =>
      x === "operations" ||
      (x === "food" && (showFood || showAudits)) ||
      (x === "team" && showLabour) ||
      (x === "costs" && (showLabour || showStock || showEvents)),
  );
  const tab: Tab = tabs.find((x) => x === sp.tab) ?? "operations";
  const figures = {
    previous: rPrev && prev ? prev : null,
    partial: !!prev && prev.from < since,
  };

  const comparison: ComparisonRow[] = compareProps.map((p, i) => ({
    id: p.id,
    name: p.name,
    ops: perProperty[i] ?? null,
    labour: labRows?.find((x) => x.location_id === p.id) ?? null,
    foodSafety: fsRows?.find((x) => x.location_id === p.id) ?? null,
  }));

  const query = (p: Period, s: string, part?: Tab) => {
    const q = new URLSearchParams({ period: String(p) });
    if (p === "custom") {
      q.set("from", from);
      q.set("to", to);
    }
    if (s === "all") q.set("scope", "all");
    if (part && part !== "operations") q.set("tab", part);
    return q.toString();
  };
  const href = (p: Period, s: string, part: Tab = tab) => `${base}?${query(p, s, part)}`;
  const labourNotes = labTotal ? labourMeasures(labTotal) : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: reports, label: th("title") }}
        title={t("title")}
        description={t("periodNote", { from: formatDate(r?.from ?? from), to: formatDate(to) })}
        actions={
          r ? (
            <Button asChild variant="secondary">
              <a href={`${reports}/export?${query(period, scope)}`} download>
                {t("download")}
              </a>
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("filters")}>
        <ReportPeriod
          action={base}
          href={(p) => href(p, scope)}
          period={period}
          from={from}
          to={to}
          since={since}
          today={today}
          hidden={{
            ...(scope === "all" ? { scope: "all" } : {}),
            ...(tab === "operations" ? {} : { tab }),
          }}
        />
        {properties.length > 1 ? (
          <LinkTabs
            className="sm:ml-auto"
            label={t("scopeLabel")}
            tabs={(["property", "all"] as const).map((s) => ({
              href: href(period, s),
              label: s === "all" ? t("allProperties") : (current?.name ?? t("thisProperty")),
              active: s === scope,
            }))}
          />
        ) : null}
      </div>

      {tabs.length > 1 ? (
        <LinkTabs
          label={t("tabs.label")}
          tabs={tabs.map((x) => ({
            href: href(period, scope, x),
            label: t(`tabs.${x}`),
            active: x === tab,
          }))}
        />
      ) : null}

      {limits.failed ? <DepartmentLimit area="report" failed /> : null}
      {(showStock && !stock) || (showEvents && !events) ? (
        <Alert tone="danger">{tl("loadFailed")}</Alert>
      ) : null}
      {!r ? (
        <Alert tone="warning">{t("error")}</Alert>
      ) : tab === "operations" ? (
        <>
          {groups.length ? (
            <FiguresTable title={t("figuresTitle")} groups={groups} {...figures}>
              {m.has("daily_operations") ? <p>{t("checklists.hint")}</p> : null}
            </FiguresTable>
          ) : null}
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
          {m.has("daily_operations") ? (
            <TintBox
              id="checklists"
              heading="h2"
              title={t("checklists.overTime")}
              tone="mauve"
              className="scroll-mt-24"
            >
              <BoxBody className="gap-6">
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
                    <h3 className="font-bold">{t("checklists.mostMissed")}</h3>
                    <ul className="divide-border divide-y">
                      {r.checklists.most_missed.map((x) => (
                        <li key={x.name} className="flex justify-between gap-3 py-2">
                          <span>{x.name}</span>
                          <span className="font-bold tabular-nums">
                            {t("missedOf", { missed: x.missed, due: x.due })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </BoxBody>
            </TintBox>
          ) : null}
          {m.has("incidents") && Object.keys(r.issues.by_kind).length ? (
            <TintBox heading="h2" title={t("issues.byKind")} tone="cream">
              <FactRows
                facts={Object.entries(r.issues.by_kind)
                  .sort((a, b) => b[1] - a[1])
                  .map(([k, n]) => ({ label: ti(`kinds.${k}`), value: n }))}
              />
            </TintBox>
          ) : null}
        </>
      ) : tab === "food" ? (
        <>
          {foodFigures ? (
            <FiguresTable
              title={t("foodSafety.title")}
              groups={[{ key: "food", rows: foodFigures }]}
              {...figures}
            >
              <p>{t("foodSafety.hint")}</p>
              <p>{t("foodSafety.disclaimer")}</p>
            </FiguresTable>
          ) : showFood ? (
            <Alert tone="warning">{t("error")}</Alert>
          ) : null}
          {au ? (
            <AuditReportCard
              period={{ ...au, properties: mine(au.properties) ?? [] }}
              trend={auTrend ? { ...auTrend, trend: mine(auTrend.trend) ?? [] } : null}
            />
          ) : showAudits ? (
            <Alert tone="warning">{t("error")}</Alert>
          ) : null}
        </>
      ) : (
        <>
          {labFigures ? (
            <FiguresTable
              title={tab === "team" ? t("tabs.team") : t("labour.title")}
              groups={[
                { key: "labour", rows: tab === "team" ? labFigures.team : labFigures.costs },
              ]}
              {...figures}
            >
              {tab === "costs" && cost.kind === "verify" ? (
                <Alert tone="info">{t("labour.costVerify")}</Alert>
              ) : tab === "costs" && cost.kind === "tooLong" ? (
                <Alert tone="info">{t("labour.costTooLong")}</Alert>
              ) : null}
              <p>{t("labour.hint")}</p>
              <p>
                {tab === "costs"
                  ? `${labourNotes?.usesWorked ? t("labour.perHourWorked") : t("labour.perHourPlanned")} `
                  : ""}
                {t("labour.visibility")}
              </p>
            </FiguresTable>
          ) : showLabour ? (
            <Alert tone="warning">{t("error")}</Alert>
          ) : null}
          {tab === "costs" && stock ? (
            <StockReportCard report={{ ...stock, properties: mine(stock.properties) ?? [] }} />
          ) : null}
          {tab === "costs" && events ? (
            <EventsReportCard report={{ ...events, properties: mine(events.properties) ?? [] }} />
          ) : null}
          {tab === "costs" && enquiries?.months.length ? (
            <EnquiriesReportCard report={enquiries} />
          ) : null}
        </>
      )}
      <p className="text-muted-foreground text-sm">
        {t("sinceNote", { date: formatDate(since) })} {t("disclaimer")}
      </p>
    </div>
  );
}
