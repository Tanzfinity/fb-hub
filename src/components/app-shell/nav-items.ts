import "server-only";
import { getTranslations } from "next-intl/server";
import { can, canSeeSettings, isFrontline, type Workspace } from "@/core/tenancy";
import { canApprove, countApprovals } from "@/components/approvals/approvals";
import type { NavItem } from "./nav-link";
import {
  flattenNav,
  NAV_GROUPS,
  navItemsFor,
  shapeNav,
  type NavGroupKey,
  type NavModel,
} from "./nav-model";

/**
 * Main navigation: Overview, the menu groups (Briefing, Operations, People, F&B,
 * Rooms, Safety & Compliance), the single pages (Tasks, Approvals, Reports) and
 * the foot, derived from enabled modules and permissions so people only see what
 * applies to them. (A convenience — the server and RLS enforce access.)
 */
export async function buildNav(ws: Workspace): Promise<NavModel> {
  const t = await getTranslations("app.nav");
  const approver = canApprove(ws);
  const items = navItemsFor({
    base: `/app/${ws.organisation.slug}`,
    modules: ws.enabledModules,
    can: (p) => can(ws, p),
    frontline: isFrontline(ws),
    approver,
    approvalsBadge: approver ? ((await countApprovals(ws)) ?? undefined) : undefined,
    seeSettings: canSeeSettings(ws),
    t: (key) => t(key as Parameters<typeof t>[0]),
  });
  return shapeNav(
    items,
    Object.fromEntries(
      NAV_GROUPS.map((g) => [g, t(`groups.${g}` as Parameters<typeof t>[0])]),
    ) as Record<NavGroupKey, string>,
  );
}

/** Flat list in menu order, singles included (Help left out), for the More and Me pages. */
export async function buildNavItems(ws: Workspace): Promise<NavItem[]> {
  return flattenNav(await buildNav(ws));
}

/**
 * Phone tab bar for frontline staff: Home, Tasks, Briefing, Alerts and Me.
 * Everything else stays reachable from the More list on the Me page.
 */
export async function buildStaffTabs(ws: Workspace, unreadCount: number): Promise<NavItem[]> {
  const t = await getTranslations("app.nav");
  const base = `/app/${ws.organisation.slug}`;
  const m = ws.enabledModules;
  const tabs: NavItem[] = [{ href: base, label: t("home"), icon: "home", exact: true }];
  if (m.has("tasks") || m.has("daily_operations"))
    tabs.push({
      href: m.has("tasks") ? `${base}/tasks` : `${base}/checklists`,
      label: t("short.workflows"),
      icon: "tasks",
      match: [`${base}/tasks`, `${base}/checklists`, `${base}/actions`],
    });
  // Shifts matter daily, so Rota takes the tab; today's briefing is on Home.
  if (m.has("rota")) tabs.push({ href: `${base}/rota`, label: t("short.rota"), icon: "rota" });
  else if (m.has("briefings"))
    tabs.push({ href: `${base}/briefings`, label: t("briefing"), icon: "briefings" });
  tabs.push({
    href: `${base}/notifications`,
    label: t("alerts"),
    icon: "bell",
    badge: unreadCount || undefined,
  });
  tabs.push({
    href: `${base}/me`,
    label: t("me"),
    icon: "profile",
    match: [
      `${base}/more`,
      `${base}/issues`,
      `${base}/handovers`,
      `${base}/sops`,
      `${base}/allergens`,
      `${base}/food-safety`,
      `${base}/maintenance`,
      `${base}/audits`,
      `${base}/stock`,
      `${base}/events`,
      `${base}/assistant`,
      `${base}/staff`,
      ...(m.has("rota") ? [`${base}/briefings`] : []),
    ],
  });
  return tabs;
}

/**
 * Phone tab bar for managers: Overview, Briefing, Approvals, Tasks and More.
 * Issues and notifications are one tap away (Overview and the header bell).
 */
export async function buildManagerTabs(ws: Workspace): Promise<NavItem[]> {
  const t = await getTranslations("app.nav");
  const base = `/app/${ws.organisation.slug}`;
  const m = ws.enabledModules;
  const tabs: NavItem[] = [{ href: base, label: t("overviewShort"), icon: "home", exact: true }];
  if (m.has("briefings"))
    tabs.push({ href: `${base}/briefings`, label: t("briefing"), icon: "briefings" });
  if (canApprove(ws))
    tabs.push({
      href: `${base}/approvals`,
      label: t("approvals"),
      icon: "approvals",
      badge: (await countApprovals(ws)) || undefined, // null (read failed) or 0: no badge
    });
  if (m.has("tasks") || m.has("daily_operations"))
    tabs.push({
      href: m.has("tasks") ? `${base}/tasks` : `${base}/checklists`,
      label: t("short.workflows"),
      icon: "tasks",
      match: [`${base}/tasks`, `${base}/checklists`, `${base}/actions`],
    });
  tabs.push({ href: `${base}/more`, label: t("more"), icon: "more" });
  return tabs;
}
