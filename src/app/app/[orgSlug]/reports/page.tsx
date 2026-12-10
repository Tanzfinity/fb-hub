import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ReportCard, type ReportCardText } from "@/components/reports/report-card";
import { getMfaLevel } from "@/core/mfa";
import { reportCatalogue } from "@/core/report-catalogue";
import { getWorkspace } from "@/core/tenancy";
import { formatDate, isoToLondonLocal, londonToday } from "@/core/time";
import type { ReportFormat } from "@/lib/report-file/model";
import { ReportPeriod } from "@/modules/reporting/components/report-period";
import { resolvePeriod, type Period } from "@/modules/reporting/report";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("reportsHub");
  return { title: t("title") };
}

const FORMATS: ReportFormat[] = ["xlsx", "csv", "pdf"];

/**
 * The Reports hub: every report this person may open or download, grouped by task.
 * A Core page (no module gate): which cards appear is decided by reportCatalogue(),
 * which mirrors each download route's own checks. The routes check again.
 */
export default async function ReportsHubPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/reports">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const base = `/app/${orgSlug}/reports`;

  // Links from before the hub (the summary's property scope) open the summary as before.
  if (sp.scope !== undefined || sp.location !== undefined) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string") q.set(k, v);
    redirect(`${base}/summary?${q.toString()}`);
  }

  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("reportsHub");
  const today = londonToday();
  const since = isoToLondonLocal(ws.organisation.created_at).slice(0, 10);
  const { period, from, to } = resolvePeriod(sp, today, since);
  const groups = reportCatalogue(ws, { from, to });

  const locked = groups.some((g) => g.cards.some((c) => c.locked));
  const next = encodeURIComponent(base);
  const turnOnHref = locked
    ? (await getMfaLevel()).next === "aal2"
      ? `/verify?next=${next}`
      : `/account/security?next=${next}`
    : "";

  const href = (p: Period) => {
    const q = new URLSearchParams({ period: String(p) });
    if (p === "custom") {
      q.set("from", from);
      q.set("to", to);
    }
    return `${base}?${q.toString()}`;
  };

  const textFor = (key: string): ReportCardText => {
    const name = t(`cards.${key}.name` as Parameters<typeof t>[0]);
    return {
      name,
      purpose: t(`cards.${key}.purpose` as Parameters<typeof t>[0]),
      uses: t(`cards.${key}.uses` as Parameters<typeof t>[0]),
      open: t("open"),
      openLabel: t("openLabel", { name }),
      download: t("download"),
      downloadLabel: t("downloadLabel", { name }),
      formats: Object.fromEntries(
        FORMATS.map((f) => {
          const label = t(`formats.${f}`);
          return [f, { label, aria: t("downloadAs", { name, format: label }) }];
        }),
      ) as ReportCardText["formats"],
      locked: t("locked"),
      turnOn: t("turnOn"),
    };
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`${ws.organisation.name} · ${t("range", { from: formatDate(from), to: formatDate(to) })}`}
        title={t("title")}
        description={t("description")}
      />

      {groups.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <>
          {groups.some((g) => g.cards.some((c) => c.usesPeriod)) ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <ReportPeriod
                  action={base}
                  href={href}
                  period={period}
                  from={from}
                  to={to}
                  since={since}
                  today={today}
                  idPrefix="hub"
                />
              </div>
              <p className="text-muted-foreground text-sm">{t("periodNote")}</p>
            </div>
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
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(250px,1fr))]">
                {g.cards.map((c) => (
                  <ReportCard
                    key={c.key}
                    report={c}
                    text={textFor(c.key)}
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
