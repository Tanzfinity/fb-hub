import { getTranslations } from "next-intl/server";
import { SectionTabList } from "@/components/app-shell/section-tab-list";

/** "Modules | Departments" tabs on the Settings → Modules pages. */
export async function ModulesTabs({ orgSlug }: { orgSlug: string }) {
  const t = await getTranslations("settings.modules");
  const base = `/app/${orgSlug}/settings/modules`;
  return (
    <SectionTabList
      label={t("tabsLabel")}
      tabs={[
        { href: base, label: t("tabModules"), exact: true },
        { href: `${base}/departments`, label: t("tabDepartments") },
      ]}
    />
  );
}
