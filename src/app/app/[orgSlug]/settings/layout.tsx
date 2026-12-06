import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { SettingsNav, type SettingsNavItem } from "@/components/app-shell/settings-nav";
import { can, canSeeSettings, getWorkspace } from "@/core/tenancy";

export default async function SettingsLayout({
  children,
  params,
}: LayoutProps<"/app/[orgSlug]/settings">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (!canSeeSettings(workspace)) notFound();
  const t = await getTranslations("settings");
  const base = `/app/${workspace.organisation.slug}/settings`;

  const items: SettingsNavItem[] = [{ href: base, label: t("nav.organisation"), exact: true }];
  if (can(workspace, "locations.manage") || can(workspace, "org.manage")) {
    items.push({ href: `${base}/locations`, label: t("nav.locations") });
  }
  if (can(workspace, "people.view")) items.push({ href: `${base}/people`, label: t("nav.people") });
  if (can(workspace, "roles.manage") || can(workspace, "people.view")) {
    items.push({ href: `${base}/roles`, label: t("nav.roles") });
  }
  if (can(workspace, "modules.manage") || can(workspace, "org.manage")) {
    items.push({ href: `${base}/modules`, label: t("nav.modules") });
  }
  if (workspace.enabledModules.has("pms") && can(workspace, "pms.manage")) {
    items.push({ href: `${base}/integrations`, label: t("nav.integrations") });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <p className="eyebrow">{workspace.organisation.name}</p>
        <h1 className="text-[26px] font-bold tracking-tight sm:text-[28px]">{t("title")}</h1>
      </div>
      <SettingsNav items={items} label={t("title")} />
      {children}
    </div>
  );
}
