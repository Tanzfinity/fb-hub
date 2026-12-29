import { getTranslations } from "next-intl/server";
import { SectionTabList } from "@/components/app-shell/section-tab-list";
import { loadMenus } from "@/components/app-shell/workspace-menus";
import type { Workspace } from "@/core/tenancy";
import { cn } from "@/lib/utils";

/**
 * Restaurant, Kitchen, Bar & drinks, Prep list, 86 board and Refusals log in one row, as in the approved
 * Kitchen picture. The same pages, words and access rules as the Food & Beverage menu. On a staff
 * phone the row above the page already holds them (app-shell.tsx), so it is the only one there.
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
      className={cn("-mt-3 -mb-1", ws.workspaceLevel === "staff" && "hidden md:block")}
      tabs={pages.map((p) => ({ href: p.href, label: p.label, active: p.href === base + page }))}
    />
  );
}
