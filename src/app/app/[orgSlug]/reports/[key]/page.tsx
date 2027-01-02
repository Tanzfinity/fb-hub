import { propertyLimits } from "@/core/property-limits";
import { DepartmentLimit } from "@/components/department-limit";
import { reportAccess } from "@/modules/reporting/reports/access";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { getMfaLevel } from "@/core/mfa";
import { getWorkspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { isoToLondonLocal, londonToday } from "@/core/time";
import type { ReportFile, ReportFormat } from "@/lib/report-file/model";
import { ReportPeriod } from "@/modules/reporting/components/report-period";
import { PropertyPicker, scopeQuery } from "@/modules/reporting/components/property-picker";
import { ReportView } from "@/modules/reporting/components/report-view";
import { CALENDAR, type Period } from "@/modules/reporting/report";
import { resolveScope } from "@/modules/reporting/reports/context";
import { checkPeriod, ReportBusy, ReportTooLong } from "@/modules/reporting/reports/covers";
import { findReport } from "@/modules/reporting/reports/registry";
import { PrintButton } from "@/modules/time/components/print-button";

const FORMATS: ReportFormat[] = ["xlsx", "csv", "pdf"];
const PRESETS: Period[] = [...CALENDAR];

export async function generateMetadata({
  params,
}: PageProps<"/app/[orgSlug]/reports/[key]">): Promise<Metadata> {
  const { key } = await params;
  const t = await getTranslations("reportScreens");
  return findReport(key)
    ? { title: t(`names.${key}` as Parameters<typeof t>[0]) }
    : { title: t("common.notFound") };
}

/**
 * One report on screen for the chosen period and property, with Print and Download
 * (Excel, CSV, PDF). The same builder makes the screen and the file. Access is the
 * report's own rule; Pay reports also need a two-step (aal2) session.
 */
export default async function ReportScreen({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/reports/[key]">) {
  const { orgSlug, key } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const def = findReport(key);
  if (!def || !def.allowed(ws)) notFound();
  const t = await getTranslations("reportScreens");
  const th = await getTranslations("reportsHub");
  const name = t(`names.${key}` as Parameters<typeof t>[0]);
  const base = `/app/${orgSlug}/reports`;
  const here = `${base}/${key}`;

  if (def.pay && !twoStepOk(ws)) {
    const next = encodeURIComponent(here);
    const turnOn =
      (await getMfaLevel()).next === "aal2"
        ? `/verify?next=${next}`
        : `/account/security?next=${next}`;
    return (
      <div className="flex flex-col gap-6">
        <PageHeader back={{ href: base, label: th("title") }} title={name} />
        <div role="note" className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>{th(def.group === "finance" ? "lockedFinance" : "locked")}</span>
          <Link
            href={turnOn}
            className="text-accent-text inline-flex min-h-11 items-center font-bold underline underline-offset-4"
          >
            {th("turnOn")}
          </Link>
        </div>
      </div>
    );
  }

  const asked = await resolveScope(ws, sp);
  const access = reportAccess(def, await propertyLimits(ws), asked);
  if (access.state !== "open") {
    // Refused, not empty: the figures exist, or could not be checked.
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          back={{ href: `${base}?${scopeQuery(asked)}`, label: th("title") }}
          title={name}
        />
        <DepartmentLimit area="report" failed={access.state === "failed"} />
        <PropertyPicker action={here} scope={asked} id="report-location" />
      </div>
    );
  }
  const scope = access.scope;
  let report: ReportFile | null = null;
  let refused = t("common.busy");
  try {
    checkPeriod(def.maxDays, scope.from, scope.to);
    report = await def.build({ ws, scope, generatedAt: new Date() });
  } catch (error) {
    if (error instanceof ReportTooLong)
      refused = error.maxDays ? t("common.tooLong", { days: error.maxDays }) : t("common.tooMany");
    else if (!(error instanceof ReportBusy)) throw error;
  }

  const query = (extra: Record<string, string>) => scopeQuery(scope, extra);
  const href = (p: Period) => {
    const q = new URLSearchParams({ period: String(p) });
    if (p === "custom") {
      q.set("from", scope.from);
      q.set("to", scope.to);
    }
    if (scope.location) q.set("location", scope.location);
    return `${here}?${q.toString()}`;
  };
  const since = isoToLondonLocal(ws.organisation.created_at).slice(0, 10);
  const today = londonToday();
  const formatLabel = (f: ReportFormat) => th(`formats.${f}`);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `${base}?${query({})}`, label: th("title") }}
        title={report?.title ?? name}
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <PrintButton label={t("common.print")} />
            <details className="group relative">
              <summary
                className={cn(
                  buttonVariants({ variant: "secondary" }),
                  "cursor-pointer list-none [&::-webkit-details-marker]:hidden",
                )}
              >
                {th("download")}
              </summary>
              <ul className="border-border bg-surface absolute top-full right-0 z-20 mt-1.5 min-w-44 rounded-(--radius-box) border p-1 shadow-lg max-sm:right-auto max-sm:left-0">
                {FORMATS.map((f) => (
                  <li key={f}>
                    <a
                      href={`${here}/download?${query({ format: f })}`}
                      download
                      aria-label={th("downloadAs", { name, format: formatLabel(f) })}
                      className="hover:bg-surface-muted flex min-h-11 items-center justify-between gap-3 rounded-md px-3 text-base"
                    >
                      {formatLabel(f)}
                      <span className="text-muted-foreground text-sm">.{f}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          </div>
        }
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 print:hidden">
        {def.usesPeriod ? (
          <ReportPeriod
            action={here}
            href={href}
            period={scope.period}
            from={scope.from}
            to={scope.to}
            since={since}
            today={today}
            presets={PRESETS}
            hidden={scope.location ? { location: scope.location } : {}}
            idPrefix="report"
          />
        ) : (
          <p className="text-muted-foreground">{t("common.currentState")}</p>
        )}
        {def.scoped === false ? null : (
          <PropertyPicker action={here} scope={scope} id="report-location" />
        )}
      </div>
      {report ? (
        <ReportView report={report} problemWord={t("common.problem")} />
      ) : (
        <Alert tone="warning">{refused}</Alert>
      )}
    </div>
  );
}
