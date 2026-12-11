import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { buildNav, navGroupLabels } from "@/components/app-shell/nav-items";
import { moreSections } from "@/components/app-shell/more-sections";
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
 * Every page in the menu, under its group heading, with a box to find one: the phone bar's
 * fifth tab, since the bar itself shows only the main destinations.
 */
export default async function MorePage({ params }: PageProps<"/app/[orgSlug]/more">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("app.nav");
  const [nav, groupLabels] = await Promise.all([buildNav(ws), navGroupLabels()]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader title={t("more")} />
      <MoreMenu
        sections={moreSections(nav, groupLabels, t.raw("areaOverviewOf") as string)}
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
