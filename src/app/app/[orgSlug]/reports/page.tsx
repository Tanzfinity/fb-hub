import { propertyLimits } from "@/core/property-limits";
import { DepartmentLimit } from "@/components/department-limit";
import { reportAccess } from "@/modules/reporting/reports/access";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { getMfaLevel } from "@/core/mfa";
import { getWorkspace } from "@/core/tenancy";
import { formatDate, isoToLondonLocal, londonToday, formatLongDate } from "@/core/time";
import { HubCard } from "@/modules/reporting/components/hub-card";
import Link from "@/components/ui/link";
import { TrendingDown } from "lucide-react";
import { PropertyPicker, scopeQuery } from "@/modules/reporting/components/property-picker";
import { ReportPeriod } from "@/modules/reporting/components/report-period";
import { CALENDAR, type Period } from "@/modules/reporting/report";
import { resolveScope } from "@/modules/reporting/reports/context";
import { GROUPS, REPORTS } from "@/modules/reporting/reports/registry";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("reportsHub");
  return { title: t("title") };
}

const PRESETS: Period[] = [...CALENDAR];

/**
 * The Reports hub: every report this person may open, grouped by task, full width. Each card
 * shows its problem count for the chosen period and property (streamed in), Open (the report
 * on screen) and Download (Excel, CSV, PDF). Which cards appear is each report's own rule; the
 * report page and the download route check it again.
 */
export default async function ReportsHubPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/reports">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const base = `/app/${orgSlug}/reports`;

  // Links from before the hub (the summary's property scope) open the summary as before.
  if (sp.scope !== undefined) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string") q.set(k, v);
    redirect(`${base}/summary?${q.toString()}`);
  }

  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("reportsHub");
  const tp = await getTranslations("performance");
  const showPerformance = ws.enabledModules.has("reporting") && ws.permissions.has("reports.view");
  const scope = await resolveScope(ws, sp);
  const limits = await propertyLimits(ws);
  const generatedAt = new Date();
  // Reports on another department's work here are not offered; opened by link, they say why.
  const shown = REPORTS.filter((r) => r.allowed(ws)).flatMap((def) => {
    const access = reportAccess(def, limits, scope);
    return access.state === "open"
      ? [{ ...def, ctx: { ws, scope: access.scope, generatedAt } }]
      : [];
  });
  const groups = GROUPS.map((g) => ({ key: g, defs: shown.filter((r) => r.group === g) })).filter(
    (g) => g.defs.length,
  );
  const locked = shown.some((r) => r.pay && ws.user.aal !== "aal2");
  const next = encodeURIComponent(base);
  const turnOnHref = locked
    ? (await getMfaLevel()).next === "aal2"
      ? `/verify?next=${next}`
      : `/account/security?next=${next}`
    : "";
  const query = scopeQuery(scope);
  const href = (p: Period) => {
    const q = new URLSearchParams({ period: String(p) });
    if (p === "custom") {
      q.set("from", scope.from);
      q.set("to", scope.to);
    }
    if (scope.location) q.set("location", scope.location);
    return `${base}?${q.toString()}`;
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${scope.propertyLabel}`}
        eyebrow={t("range", { from: formatDate(scope.from), to: formatDate(scope.to) })}
        title={t("title")}
        description={t("description")}
      />

      {limits.failed ? <DepartmentLimit area="report" failed /> : null}
      {groups.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <div className="bg-surface flex flex-wrap items-center gap-2 rounded-2xl p-3 shadow-(--shadow-card)">
              <ReportPeriod
                action={base}
                href={href}
                period={scope.period}
                from={scope.from}
                to={scope.to}
                since={isoToLondonLocal(ws.organisation.created_at).slice(0, 10)}
                today={londonToday()}
                presets={PRESETS}
                hidden={scope.location ? { location: scope.location } : {}}
                idPrefix="hub"
              />
              <PropertyPicker action={base} scope={scope} id="hub-location" />
            </div>
            <p className="text-muted-foreground text-sm">{t("periodNote")}</p>
          </div>

          {showPerformance ? (
            <Link
              href={`${base}/performance`}
              className="bg-surface hover:bg-surface-muted flex items-center gap-3 rounded-2xl p-4 shadow-(--shadow-card)"
            >
              <TrendingDown aria-hidden className="text-primary size-6 shrink-0" />
              <span className="min-w-0">
                <span className="block font-bold">{tp("hubTitle")}</span>
                <span className="text-muted-foreground block text-sm">{tp("hubBody")}</span>
              </span>
              <span className="text-primary ml-auto hidden text-sm font-semibold sm:block">
                {tp("hubOpen")}
              </span>
            </Link>
          ) : null}

          {groups.map((g) => (
            <section
              key={g.key}
              aria-labelledby={`reports-${g.key}`}
              className="flex flex-col gap-3"
            >
              <h2
                id={`reports-${g.key}`}
                className="flex flex-wrap items-baseline gap-x-2 text-base font-bold"
              >
                {t(`groups.${g.key}`)}
                {g.key === "pay" ? (
                  <span className="text-muted-foreground text-[13px] font-normal">
                    {t("payNote")}
                  </span>
                ) : null}
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(280px,1fr))]">
                {g.defs.map((def) => (
                  <HubCard
                    key={def.key}
                    def={def}
                    ctx={def.ctx}
                    query={query}
                    base={base}
                    turnOnHref={turnOnHref}
                  />
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
