import { getTranslations } from "next-intl/server";
import { SectionTabList } from "@/components/app-shell/section-tab-list";
import { loadMenus } from "@/components/app-shell/workspace-menus";
import type { Workspace } from "@/core/tenancy";

/**
 * Restaurant, Kitchen, Bar & drinks, Prep list and 86 board in one row, as in the approved
 * Kitchen picture. The same pages, words and access rules as the Food & Beverage menu.
 */
export async function FnbTabs({
  ws,
  page,
}: {
  ws: Workspace;
  /** The page these tabs are on, under the workspace: "/kitchen". */
  page: string;
}) {
  const [{ base, menus }, t] = await Promise.all([loadMenus(ws), getTranslations("app.menus")]);
  const pages =
    menus.find((m) => m.key === "fnb")?.columns.find((c) => c.key === "service")?.pages ?? [];
  return (
    <SectionTabList
      label={t("names.fnb")}
      tabs={pages.map((p) => ({ href: p.href, label: p.label, active: p.href === base + page }))}
    />
  );
}
