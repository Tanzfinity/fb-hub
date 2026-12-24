import { getTranslations } from "next-intl/server";
import { SectionTabList } from "@/components/app-shell/section-tab-list";
import { can, type Workspace } from "@/core/tenancy";

/** "Roles | Job positions" on the two pages about what people do. Positions need people.view. */
export async function RolesTabs({ ws }: { ws: Workspace }) {
  if (!can(ws, "people.view")) return null;
  const t = await getTranslations("settings.roles");
  const base = `/app/${ws.organisation.slug}/settings/roles`;
  return (
    <SectionTabList
      label={t("tabsLabel")}
      tabs={[
        { href: base, label: t("listTitle"), exact: true },
        { href: `${base}/positions`, label: t("positionsLink") },
      ]}
    />
  );
}
