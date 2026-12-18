import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { FileBadge, Library, ShieldAlert } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ForbiddenError } from "@/core/permissions";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { AreaCard } from "@/modules/regulatory/components/area-card";
import { MarkSeen } from "@/modules/regulatory/components/mark-seen";
import { loadDashboard, type Dashboard } from "@/modules/regulatory/queries";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("regulatory");
  return { title: t("title") };
}

const TABS = ["feed", "library", "licences"] as const;
type Tab = (typeof TABS)[number];

/**
 * Regulatory Intelligence: the Feed (newest official items per area), the Library (what is in
 * force, per area) and the business's own licences. Taventra verifies the facts; the business
 * decides what applies. Never legal advice.
 */
export default async function RegulatoryPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/regulatory">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "regulatory_intelligence");
  if (!can(ws, "regulatory.view")) throw new ForbiddenError("regulatory.view");
  const t = await getTranslations("regulatory");
  const base = `/app/${ws.organisation.slug}/regulatory`;
  const tab: Tab = TABS.find((x) => x === sp.tab) ?? "feed";

  let data: Dashboard | null = null;
  if (tab !== "licences") data = await loadDashboard().catch(() => null);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Link
            href={`${base}/settings`}
            className="text-accent-text inline-flex min-h-11 items-center text-sm font-semibold hover:underline"
          >
            {t("settings.link")}
          </Link>
        }
      />
      {tab === "feed" ? <MarkSeen orgSlug={ws.organisation.slug} /> : null}
      <LinkTabs
        label={t("tabs.label")}
        tabs={TABS.map((x) => ({
          href: x === "feed" ? base : `${base}?tab=${x}`,
          label: t(`tabs.${x}`),
          active: x === tab,
        }))}
      />
      {tab === "licences" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Card className="flex flex-col items-start gap-3 p-5">
            <FileBadge className="text-accent-text size-6" aria-hidden />
            <Link
              href={`${base}/licences`}
              className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
            >
              {t("tabs.licences")}
            </Link>
          </Card>
          {can(ws, "regulatory.protect") ? (
            <Card className="flex flex-col items-start gap-3 p-5">
              <ShieldAlert className="text-accent-text size-6" aria-hidden />
              <Link
                href={`${base}/martyns-law`}
                className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
              >
                {t("martynsLaw.card")}
              </Link>
            </Card>
          ) : null}
        </div>
      ) : !data ? (
        <Alert tone="danger">{t("loadError")}</Alert>
      ) : (
        <>
          {data.health.working === 0 ? (
            <Alert tone="info" title={t("comingSoon.title")} live={false}>
              {t("comingSoon.body")}
            </Alert>
          ) : null}
          <p className="text-muted-foreground text-sm">
            <span className="text-foreground font-semibold">{t("health.label")}: </span>
            {data.health.working === 0 && data.health.failing === 0
              ? t("health.none")
              : t("health.summary", {
                  working: data.health.working,
                  failing: data.health.failing,
                  date: data.health.lastSuccessAt
                    ? formatDateTime(data.health.lastSuccessAt)
                    : t("health.never"),
                })}
          </p>
          {tab === "feed" ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {data.cards.map((card) => (
                <AreaCard
                  key={card.category}
                  card={card}
                  href={`${base}/${card.category}`}
                  lastSuccessAt={data.health.lastSuccessAt}
                  now={new Date()}
                />
              ))}
            </div>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {[...data.libraryCounts].map(([category, count]) => (
                <li key={category}>
                  <Card className="flex h-full flex-col gap-2 p-5">
                    <Library className="text-accent-text size-5" aria-hidden />
                    <h2 className="text-base font-bold">
                      <Link
                        href={`${base}/${category}?tab=library`}
                        className="hover:text-accent-text inline-flex min-h-11 items-center hover:underline"
                      >
                        {t(`categories.${category}`)}
                      </Link>
                    </h2>
                    <p className="text-muted-foreground text-sm">
                      {t("library.documents", { count })}
                    </p>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <p className="text-muted-foreground text-xs">{t("notLegalAdvice")}</p>
      <p className="text-muted-foreground text-xs">{t("licence")}</p>
    </div>
  );
}
