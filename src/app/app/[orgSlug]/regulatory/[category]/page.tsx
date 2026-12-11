import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ForbiddenError } from "@/core/permissions";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { isRegCategory } from "@/modules/regulatory/categories";
import { WorkspaceFilterForm } from "@/modules/regulatory/components/filters";
import { ItemList } from "@/modules/regulatory/components/item-list";
import { parsePage, parseWorkspaceFilters, type WorkspaceTab } from "@/modules/regulatory/filters";
import { loadAreaItems, loadObligations } from "@/modules/regulatory/items";

export async function generateMetadata({
  params,
}: PageProps<"/app/[orgSlug]/regulatory/[category]">): Promise<Metadata> {
  const { category } = await params;
  const t = await getTranslations("regulatory");
  return { title: isRegCategory(category) ? t(`categories.${category}`) : t("title") };
}

/**
 * An area's workspace: its Library (documents in force), its Updates and the business's
 * obligations; Licensing & Premises adds the business's licences.
 */
export default async function AreaWorkspacePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/regulatory/[category]">) {
  const { orgSlug, category } = await params;
  if (!isRegCategory(category)) notFound();
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "regulatory_intelligence");
  if (!can(ws, "regulatory.view")) throw new ForbiddenError("regulatory.view");
  const t = await getTranslations("regulatory");
  const root = `/app/${ws.organisation.slug}/regulatory`;
  const base = `${root}/${category}`;
  const area = t(`categories.${category}`);

  const filters = parseWorkspaceFilters(sp);
  const tabs: WorkspaceTab[] =
    category === "licensing"
      ? ["library", "updates", "obligations", "licences"]
      : ["library", "updates", "obligations"];
  const tab: WorkspaceTab = filters.tab && tabs.includes(filters.tab) ? filters.tab : "library";
  const page = parsePage(sp.page);

  const query = (extra: Record<string, string>) => {
    const p = new URLSearchParams();
    if (filters.q) p.set("q", filters.q);
    if (filters.nation) p.set("nation", filters.nation);
    if (filters.type) p.set("type", filters.type);
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return `${base}?${p.toString()}`;
  };

  const list =
    tab === "library" || tab === "updates"
      ? await loadAreaItems(category, tab, filters, page).catch(() => null)
      : undefined;
  const obligations =
    tab === "obligations" ? await loadObligations(ws, { category }).catch(() => null) : undefined;
  const failed = list === null || obligations === null;
  const filtered = Boolean(filters.q || filters.nation || filters.type);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={area}
        description={t("workspace.description")}
        back={{ href: root, label: t("workspace.back") }}
      />
      <LinkTabs
        label={t("workspace.tabsLabel", { area })}
        tabs={tabs.map((x) => ({
          href: `${base}?tab=${x}`,
          label: t(`workspace.tabs.${x}`),
          active: x === tab,
        }))}
      />
      {failed ? (
        <Alert tone="danger">{t("loadError")}</Alert>
      ) : list ? (
        <>
          <WorkspaceFilterForm action={base} tab={tab} filters={filters} />
          {list.items.length === 0 ? (
            <Card>
              <EmptyState
                title={
                  filtered
                    ? t("workspace.emptyFiltered")
                    : tab === "library"
                      ? t("workspace.emptyLibrary")
                      : t("workspace.emptyUpdates")
                }
              />
            </Card>
          ) : (
            <ItemList items={list.items} itemHref={`${root}/item`} />
          )}
          {page > 1 || list.hasMore ? (
            <nav
              aria-label={t("workspace.page", { page })}
              className="flex items-center justify-between gap-3"
            >
              {page > 1 ? (
                <Link
                  href={query({ tab, page: String(page - 1) })}
                  className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
                >
                  {t("workspace.previous")}
                </Link>
              ) : (
                <span />
              )}
              {list.hasMore ? (
                <Link
                  href={query({ tab, page: String(page + 1) })}
                  className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
                >
                  {t("workspace.next")}
                </Link>
              ) : null}
            </nav>
          ) : null}
        </>
      ) : obligations ? (
        obligations.length === 0 ? (
          <Card>
            <EmptyState
              title={t("workspace.emptyObligations")}
              body={t("workspace.obligationsHint")}
            />
          </Card>
        ) : (
          <ul className="flex flex-col gap-3">
            {obligations.map((o) => (
              <li key={o.id}>
                <Card className="flex flex-col gap-2 p-4">
                  <p className="text-[15px] font-semibold">{o.requirement}</p>
                  <p className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <Link
                      href={`${root}/item/${o.item_id}`}
                      className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
                    >
                      {o.item_title}
                    </Link>
                    {o.review_due ? (
                      <span>{t("workspace.reviewDue", { date: formatDate(o.review_due) })}</span>
                    ) : null}
                    <Badge tone={o.status === "action_required" ? "warning" : "neutral"}>
                      {t(`workspace.obligationStatus.${o.status}`)}
                    </Badge>
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        )
      ) : (
        <Card className="p-5">
          <Link
            href={`${root}/licences`}
            className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
          >
            {t("workspace.licencesLink")}
          </Link>
        </Card>
      )}
      <p className="text-muted-foreground text-xs">{t("notLegalAdvice")}</p>
      <p className="text-muted-foreground text-xs">{t("licence")}</p>
    </div>
  );
}
