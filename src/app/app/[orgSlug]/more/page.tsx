import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { MoreMenu } from "@/components/app-shell/more-menu";
import { moreSections } from "@/components/app-shell/more-sections";
import { PageHeader } from "@/components/app-shell/page-header";
import { phoneLooks } from "@/components/app-shell/phone-look";
import { PreferencesCard } from "@/components/app-shell/preferences-card";
import { loadMenus } from "@/components/app-shell/workspace-menus";
import { LegalLinksCard } from "@/components/legal/legal-links-card";
import { PushToggle } from "@/components/push/push-toggle";
import { getWorkspace } from "@/core/tenancy";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app.menus");
  return { title: t("allPages") };
}

/**
 * Every page the person has, under the same menus as the header, with a box to find one. The
 * phone's Menu tab links here until its sheet is ready to open, and "All pages" always does.
 */
export default async function MorePage({ params }: PageProps<"/app/[orgSlug]/more">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  const [{ base, menus, settings, pages }, t, tn] = await Promise.all([
    loadMenus(ws),
    getTranslations("app.menus"),
    getTranslations("app.nav"),
  ]);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader title={t("allPages")} />
      <MoreMenu
        sections={moreSections({ menus, settings, pages, settingsLabel: t("settings") })}
        label={t("allPages")}
        searchHref={`${base}/search`}
        newTab={tn("opensInNewTab")}
        looks={phoneLooks({ menus, settings, pages, raw: t.raw })}
      />
      {ws.user.isAnonymous ? null : <PushToggle />}
      <PreferencesCard />
      <LegalLinksCard />
    </div>
  );
}
