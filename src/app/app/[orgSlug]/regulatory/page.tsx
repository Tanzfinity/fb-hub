import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/data-table";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { TableScroll } from "@/components/ui/table-scroll";
import { TintBox } from "@/components/ui/tint-box";
import { ForbiddenError } from "@/core/permissions";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { AreaRow } from "@/modules/regulatory/components/area-row";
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
          <Button asChild variant="secondary">
            <Link href={`${base}/settings`}>{t("settings.link")}</Link>
          </Button>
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
      <div className="text-muted-foreground flex flex-col gap-1 text-sm">
        <p>{t("notLegalAdvice")}</p>
        <p>{t("licence")}</p>
      </div>
      {tab === "licences" ? (
        <ListRows title={t("tabs.licences")}>
          {[
            { href: `${base}/licences`, title: t("tabs.licences") },
            ...(can(ws, "regulatory.protect")
              ? [{ href: `${base}/martyns-law`, title: t("martynsLaw.card") }]
              : []),
          ].map((row) => (
            <ListRow key={row.href} {...row} />
          ))}
        </ListRows>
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
            <TintBox heading="h2" tone="peach" title={t("areas.title")} count={data.cards.length}>
              <TableScroll label={t("areas.title")}>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("areas.area")}</TableHead>
                      <TableHead>{t("areas.newest")}</TableHead>
                      <TableHead>{t("areas.lastChecked")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.cards.map((card) => (
                      <AreaRow
                        key={card.category}
                        card={card}
                        href={`${base}/${card.category}`}
                        lastSuccessAt={data.health.lastSuccessAt}
                        now={new Date()}
                      />
                    ))}
                  </TableBody>
                </Table>
              </TableScroll>
            </TintBox>
          ) : (
            <ListRows title={t("tabs.library")} count={data.libraryCounts.size}>
              {[...data.libraryCounts].map(([category, count]) => (
                <ListRow
                  key={category}
                  href={`${base}/${category}?tab=library`}
                  title={t(`categories.${category}`)}
                  trailing={
                    <span className={count ? "font-bold" : "text-muted-foreground"}>
                      {t("library.documents", { count })}
                    </span>
                  }
                />
              ))}
            </ListRows>
          )}
        </>
      )}
    </div>
  );
}
