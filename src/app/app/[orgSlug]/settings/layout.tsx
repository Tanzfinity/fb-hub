import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { SettingsNav, type SettingsNavItem } from "@/components/app-shell/settings-nav";
import { canSeeSettings, getWorkspace } from "@/core/tenancy";
import { settingsPages } from "@/core/settings-pages";
import { formatLongDate } from "@/core/time";

export default async function SettingsLayout({
  children,
  params,
}: LayoutProps<"/app/[orgSlug]/settings">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (!canSeeSettings(workspace)) notFound();
  const t = await getTranslations("settings");

  const items: SettingsNavItem[] = settingsPages(workspace, {
    organisation: t("nav.organisation"),
    locations: t("nav.locations"),
    people: t("nav.people"),
    roles: t("nav.roles"),
    modules: t("nav.modules"),
    integrations: t("nav.integrations"),
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader kicker={formatLongDate(new Date())} title={t("title")} />
      <SettingsNav items={items} label={t("title")} />
      {children}
    </div>
  );
}
