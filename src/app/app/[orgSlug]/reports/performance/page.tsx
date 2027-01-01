import { propertyLimits } from "@/core/property-limits";
import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { DateSteps } from "@/components/ui/date-steps";
import { LinkTabs } from "@/components/ui/link-tabs";
import type { BoxTone } from "@/components/ui/tint-box";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { getCurrentProperty } from "@/core/properties";
import { formatDate, londonToday } from "@/core/time";
import {
  figureStates,
  openFigures,
  performanceCan,
  type MeasureKey,
} from "@/modules/reporting/performance/figures";
import { loadPerformance } from "@/modules/reporting/performance/load";
import {
  resolvePerformancePeriod,
  stepPeriod,
  type Period,
  type PeriodKind,
} from "@/modules/reporting/performance/periods";
import { PerformanceBlock } from "@/modules/reporting/performance/components/performance-block";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("performance");
  return { title: t("title") };
}

const TONES: BoxTone[] = ["mauve", "cream", "peach"];

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const STEP_WORDS = {
  week: ["previousWeek", "nextWeek"],
  month: ["previousMonth", "nextMonth"],
  year: ["previousYear", "nextYear"],
} as const;

/**
 * Performance summary: five figures per site and for the whole business, for a week, month or
 * year, against the period before and the same period last year. Worked out when opened
 * (public.performance_summary, which checks access and leaves out what this person may not see).
 */
export default async function PerformanceSummaryPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/reports/performance">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "reporting");
  if (!can(ws, "reports.view")) notFound();
  const t = await getTranslations("performance");
  const td = await getTranslations("common.dates");
  const tm = await getTranslations("common.months");

  const periods = resolvePerformancePeriod({
    kind: one(sp.period),
    start: one(sp.start),
    soFar: one(sp.sofar) === "1",
    today: londonToday(),
  });
  const { current } = periods;
  const { properties } = await getCurrentProperty(ws);
  const data = await loadPerformance(ws, properties, periods);

  const base = `/app/${ws.organisation.slug}`;
  const here = (kind: PeriodKind, opts: { start?: string; soFar?: boolean } = {}) => {
    const q = new URLSearchParams({ period: kind });
    if (opts.start) q.set("start", opts.start);
    if (opts.soFar) q.set("sofar", "1");
    return `${base}/reports/performance?${q.toString()}`;
  };
  const title = (p: Period) =>
    p.kind === "week"
      ? t("weekTitle", { week: p.isoWeek, year: p.isoYear })
      : p.kind === "month"
        ? new Intl.DateTimeFormat("en-GB", {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          }).format(new Date(`${p.from}T00:00:00Z`))
        : String(p.isoYear);
  const limits = await propertyLimits(ws);
  const states = figureStates({
    can: performanceCan(ws, limits),
    module: (k) => ws.enabledModules.has(k as never),
    orgModule: (k) => ws.orgModules.has(k as never),
    aal2: twoStepOk(ws),
  });
  const report = (key: string) =>
    `${base}/reports/${key}?period=custom&from=${current.from}&to=${current.to}`;
  const pages: Partial<Record<MeasureKey, string>> = {
    labour: report("labour-cost"),
    labourPct: report("labour-cost"),
    sickDays: `${base}/staff/pay/sickness`,
    sicknessCost: `${base}/staff/pay/sickness`,
    waste: `${base}/stock/waste`,
    complaints: report("issues"),
    checksMissed: report("checklists"),
  };
  // Only links that open: never one to "Page not found".
  const canOpen = openFigures(states, (k) => ws.enabledModules.has(k as never));
  const links = Object.fromEntries(
    Object.entries(pages).filter(([k]) => canOpen.has(k as MeasureKey)),
  ) as typeof pages;
  const kinds: PeriodKind[] = ["week", "month", "year"];
  const prevYear = data.lastYear;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("description")} />

      <div className="flex flex-col gap-x-6 gap-y-3 sm:flex-row sm:flex-wrap sm:items-center">
        <LinkTabs
          label={t("kindLabel")}
          tabs={kinds.map((k) => ({
            href: here(k, { soFar: current.soFar }),
            label: t(`kinds.${k}`),
            active: k === current.kind,
          }))}
        />
        <LinkTabs
          label={t("soFarLabel")}
          tabs={[
            { href: here(current.kind), label: t("complete"), active: !current.soFar },
            { href: here(current.kind, { soFar: true }), label: t("soFar"), active: current.soFar },
          ]}
        />
        <DateSteps
          className="sm:ml-auto"
          previous={{
            href: here(current.kind, { start: stepPeriod(current, -1) }),
            label: td(STEP_WORDS[current.kind][0]),
          }}
          next={
            periods.canGoForward
              ? {
                  href: here(current.kind, { start: stepPeriod(current, 1) }),
                  label: td(STEP_WORDS[current.kind][1]),
                }
              : null
          }
          now={
            periods.canGoForward
              ? { href: here(current.kind, { soFar: current.soFar }), label: tm("latest") }
              : null
          }
        >
          <span className="block">{title(current)}</span>
          <span className="text-muted-foreground block text-sm font-normal">
            {t("range", { from: formatDate(current.from), to: formatDate(current.to) })}
          </span>
        </DateSteps>
      </div>

      {limits.failed ? <DepartmentLimit area="report" failed /> : null}
      {properties.length === 0 ? (
        <p className="text-muted-foreground">{t("noSites")}</p>
      ) : (
        <>
          {data.current.sites.length > 1 ? (
            <PerformanceBlock
              title={t("business")}
              tone="peach"
              headingId="perf-total"
              current={data.current.total}
              previous={data.previous.total}
              lastYear={prevYear ? prevYear.total : current.kind === "year" ? undefined : null}
              states={states}
              links={links}
            />
          ) : null}
          {data.current.sites.map((s, i) => (
            <PerformanceBlock
              key={s.locationId}
              tone={TONES[i % TONES.length]}
              title={s.name}
              headingId={`perf-${s.locationId}`}
              current={s}
              previous={data.previous.sites.find((p) => p.locationId === s.locationId) ?? null}
              lastYear={
                prevYear
                  ? (prevYear.sites.find((p) => p.locationId === s.locationId) ?? null)
                  : current.kind === "year"
                    ? undefined
                    : null
              }
              states={states}
              links={links}
            />
          ))}
        </>
      )}

      <p className="text-muted-foreground text-sm">{t("footer")}</p>
    </div>
  );
}
