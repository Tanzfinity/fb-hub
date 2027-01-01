import { propertyLimits } from "@/core/property-limits";
import { Suspense } from "react";
import { BoxRow } from "@/components/ui/box-row";
import { TintBox, type BoxTone } from "@/components/ui/tint-box";
import { loadMenuScope } from "@/core/home";
import { getPropertyScope } from "@/core/properties";
import { ChangeHere } from "@/components/site/change-here";
import { DepartmentLimit } from "@/components/department-limit";
import { reportAccess } from "@/modules/reporting/reports/access";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { getMfaLevel } from "@/core/mfa";
import { can, getWorkspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { formatDate, isoToLondonLocal, londonToday } from "@/core/time";
import { ReportRow } from "@/modules/reporting/components/report-row";
import { PropertyPicker, scopeQuery } from "@/modules/reporting/components/property-picker";
import { ReportPeriod } from "@/modules/reporting/components/report-period";
import { CALENDAR, type Period } from "@/modules/reporting/report";
import { resolveScope } from "@/modules/reporting/reports/context";
import { GROUPS, REPORTS } from "@/modules/reporting/reports/registry";
import { FigureBox, FigureBoxWaiting, figureBoxes } from "./_parts/area-figures";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("reportsHub");
  return { title: t("title") };
}

const PRESETS: Period[] = [...CALENDAR];

const TONES: BoxTone[] = ["peach", "mauve", "cream"];

/**
 * Reports: every report this person may open, one box per group and one row per report (from
 * 768 px a soft card each, `raised.css`), with its
 * problem count for the chosen period and property (streamed in), Open (the report on screen) and
 * Download (Excel, CSV, PDF). Which reports appear is each report's own rule; the report page and
 * the download route check it again. "Figures by area" holds today's figures of the area
 * dashboards, which are no longer in the menus (design 2026-12-23): above the reports on a
 * computer, after them on a phone.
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
  const [limits, menuScope, property] = await Promise.all([
    propertyLimits(ws),
    loadMenuScope(ws),
    getPropertyScope(ws),
  ]);
  // Those figures cover the whole property, so not for someone limited to their departments.
  const figures = menuScope === null ? figureBoxes(ws) : [];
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
  const locked = shown.some((r) => r.pay && !twoStepOk(ws));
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
    <div className="flex flex-col gap-[22px]">
      <PageHeader title={t("title")} />

      {limits.failed ? <DepartmentLimit area="report" failed /> : null}
      {figures.length ? (
        <section
          aria-labelledby="reports-figures"
          className="flex flex-col gap-3 max-md:order-last"
        >
          <h2 id="reports-figures" className="text-[17px] font-bold">
            {t("figures")}
            <span className="text-muted-foreground ml-2 text-base font-normal">
              {t("figuresFor", {
                property:
                  property.mode === "all"
                    ? t("allProperties")
                    : (property.current?.name ?? ws.organisation.name),
              })}
            </span>
          </h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {figures.map((box) => (
              <Suspense key={box.menu} fallback={<FigureBoxWaiting box={box} />}>
                <FigureBox ws={ws} scope={property} today={londonToday()} box={box} />
              </Suspense>
            ))}
          </div>
        </section>
      ) : null}

      {groups.length === 0 && can(ws, "modules.manage") ? (
        <ChangeHere link={t("openModules")} href={`/app/${ws.organisation.slug}/settings/modules`}>
          {t("emptyYou")}
        </ChangeHere>
      ) : groups.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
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
            <p className="text-muted-foreground">
              {t("range", { from: formatDate(scope.from), to: formatDate(scope.to) })}
            </p>
          </div>
          {groups.map((g, i) => (
            <TintBox
              key={g.key}
              raised={false}
              data-reports={g.key}
              data-tone={TONES[i % TONES.length]}
              title={t(`groups.${g.key}`)}
              count={g.defs.length + (i === 0 && showPerformance ? 1 : 0)}
              tone={TONES[i % TONES.length]}
            >
              <ul className="border-border border-t">
                {i === 0 && showPerformance ? (
                  <BoxRow
                    href={`${base}/performance`}
                    title={tp("hubTitle")}
                    sub={tp("hubBody")}
                    word={null}
                    open={t("open")}
                  />
                ) : null}
                {g.defs.map((def) => (
                  <ReportRow
                    key={def.key}
                    def={def}
                    ctx={def.ctx}
                    query={query}
                    base={base}
                    turnOnHref={turnOnHref}
                  />
                ))}
              </ul>
            </TintBox>
          ))}
        </>
      )}
    </div>
  );
}
