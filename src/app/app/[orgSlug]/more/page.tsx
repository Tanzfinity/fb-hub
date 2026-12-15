import type { Metadata } from "next";
import { formatLongDate } from "@/core/time";
import { getTranslations } from "next-intl/server";
import { buildNav, navGroupLabels } from "@/components/app-shell/nav-items";
import { moreAreaSections } from "@/components/app-shell/more-sections";
import { HEADER_AREA_ORDER, type HeaderAreaKey } from "@/components/app-shell/header-areas";
import { MoreMenu } from "@/components/app-shell/more-menu";
import { PreferencesCard } from "@/components/app-shell/preferences-card";
import { PageHeader } from "@/components/app-shell/page-header";
import { PushToggle } from "@/components/push/push-toggle";
import { LegalLinksCard } from "@/components/legal/legal-links-card";
import { getWorkspace } from "@/core/tenancy";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app.nav");
  return { title: t("more") };
}

/**
 * Every page in the menu, under the header area it sits in, with a box to find one: the phone bar's
 * fifth tab, since the bar itself shows only the main destinations.
 */
export default async function MorePage({ params }: PageProps<"/app/[orgSlug]/more">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  const [t, th] = await Promise.all([getTranslations("app.nav"), getTranslations("app.header")]);
  const [nav, groupLabels] = await Promise.all([buildNav(ws), navGroupLabels()]);
  // Grouped like the header's 8 areas (owner, 12/12/2026); the same pages, only regrouped.
  const areaNames = Object.fromEntries(
    HEADER_AREA_ORDER.map((k) => [k, th(`areaNames.${k}`)]),
  ) as Record<HeaderAreaKey, string>;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader kicker={formatLongDate(new Date())} title={t("more")} />
      <MoreMenu
        sections={moreAreaSections(nav, areaNames, groupLabels, t.raw("areaOverviewOf") as string)}
        label={t("more")}
        searchHref={`/app/${ws.organisation.slug}/search`}
        newTab={t("opensInNewTab")}
      />
      {ws.user.isAnonymous ? null : <PushToggle />}
      <PreferencesCard />
      <LegalLinksCard />
    </div>
  );
}
