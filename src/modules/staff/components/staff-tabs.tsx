import { getTranslations } from "next-intl/server";
import { SettingsNav } from "@/components/app-shell/settings-nav";
import { can, type Workspace } from "@/core/tenancy";

/** Section navigation for Staff: team, skills matrix and (for managers) onboarding steps. */
export async function StaffTabs({ ws }: { ws: Workspace }) {
  const t = await getTranslations("staff");
  const base = `/app/${ws.organisation.slug}/staff`;
  const items = [
    { href: base, label: t("tabs.team"), exact: true },
    { href: `${base}/skills`, label: t("tabs.skills") },
    ...(can(ws, "staff.manage")
      ? [{ href: `${base}/onboarding`, label: t("tabs.onboarding") }]
      : []),
  ];
  return <SettingsNav items={items} label={t("title")} />;
}
