import "server-only";
import { getTranslations } from "next-intl/server";
import { canSeeSettings, type Workspace } from "@/core/tenancy";
import type { NavItem } from "./nav-link";

/**
 * Main navigation, derived from enabled modules and permissions so people only
 * see what applies to them. (A convenience — the server and RLS enforce access.)
 */
export async function buildNavItems(ws: Workspace): Promise<NavItem[]> {
  const t = await getTranslations("app.nav");
  const base = `/app/${ws.organisation.slug}`;
  const m = ws.enabledModules;
  const items: NavItem[] = [{ href: base, label: t("today"), icon: "home", exact: true }];
  if (m.has("daily_operations"))
    items.push({ href: `${base}/checklists`, label: t("checklists"), icon: "checklists" });
  if (m.has("tasks")) items.push({ href: `${base}/tasks`, label: t("tasks"), icon: "tasks" });
  if (m.has("handovers"))
    items.push({ href: `${base}/handovers`, label: t("handovers"), icon: "handovers" });
  if (m.has("sop_library"))
    items.push({ href: `${base}/sops`, label: t("procedures"), icon: "sops" });
  if (m.has("training"))
    items.push({ href: `${base}/training`, label: t("training"), icon: "training" });
  if (m.has("staff")) items.push({ href: `${base}/staff`, label: t("staff"), icon: "staff" });
  items.push({ href: `${base}/actions`, label: t("actions"), icon: "actions" });
  items.push({ href: `${base}/notifications`, label: t("notifications"), icon: "bell" });
  if (canSeeSettings(ws))
    items.push({ href: `${base}/settings`, label: t("settings"), icon: "settings" });
  return items;
}
