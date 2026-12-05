import "server-only";
import { getTranslations } from "next-intl/server";
import { can, canSeeSettings, isFrontline, type Workspace } from "@/core/tenancy";
import { canApprove, countApprovals } from "@/components/approvals/approvals";
import type { NavItem } from "./nav-link";

export type NavSection = { label: string; items: NavItem[] };

/**
 * Main navigation, grouped into Operations, Knowledge and Administration and
 * derived from enabled modules and permissions, so people only see what applies
 * to them. (A convenience — the server and RLS enforce access.) Existing URLs are
 * kept; related pages share one entry and are reached through section tabs.
 */
export async function buildNavSections(ws: Workspace): Promise<NavSection[]> {
  const t = await getTranslations("app.nav");
  const base = `/app/${ws.organisation.slug}`;
  const m = ws.enabledModules;

  const operations: NavItem[] = [{ href: base, label: t("overview"), icon: "home", exact: true }];
  // Today: one property's day on one screen, for people who run a shift.
  if (!isFrontline(ws))
    operations.push({ href: `${base}/today`, label: t("today"), icon: "today" });
  if (canApprove(ws))
    operations.push({
      href: `${base}/approvals`,
      label: t("approvals"),
      icon: "approvals",
      badge: (await countApprovals(ws)) || undefined,
    });
  operations.push({
    href: m.has("tasks")
      ? `${base}/tasks`
      : m.has("daily_operations")
        ? `${base}/checklists`
        : `${base}/actions`,
    label: t("workflows"),
    short: t("short.workflows"),
    icon: "tasks",
    match: [`${base}/tasks`, `${base}/checklists`, `${base}/actions`],
  });
  if (m.has("briefings"))
    operations.push({
      href: `${base}/briefings`,
      label: t("briefings"),
      icon: "briefings",
    });
  if (m.has("rota"))
    operations.push({
      href: `${base}/rota`,
      label: t("rota"),
      short: t("short.rota"),
      icon: "rota",
      exclude: [`${base}/rota/timesheets`, `${base}/rota/clocking`],
    });
  if (m.has("time_attendance") && can(ws, "time.clock"))
    operations.push({ href: `${base}/clock`, label: t("clock"), icon: "clock" });
  if (m.has("time_attendance") && can(ws, "time.manage"))
    operations.push({
      href: `${base}/rota/timesheets`,
      label: t("timesheets"),
      icon: "timesheets",
      match: [`${base}/rota/clocking`],
    });
  if (m.has("staff"))
    operations.push({
      href: `${base}/staff`,
      label: t("workforce"),
      short: t("short.workforce"),
      icon: "staff",
    });
  if (m.has("incidents") || m.has("handovers"))
    operations.push({
      href: m.has("incidents") ? `${base}/issues` : `${base}/handovers`,
      label: t("incidents"),
      short: m.has("incidents") ? t("short.issues") : t("short.incidents"),
      icon: m.has("incidents") ? "issues" : "handovers",
      match: [`${base}/issues`, `${base}/handovers`],
    });

  if (m.has("food_safety"))
    operations.push({
      href: `${base}/food-safety`,
      label: t("foodSafety"),
      short: t("short.foodSafety"),
      icon: "foodSafety",
    });

  if (m.has("maintenance"))
    operations.push({
      href: `${base}/maintenance`,
      label: t("maintenance"),
      short: t("short.maintenance"),
      icon: "maintenance",
    });

  if (m.has("audits") && (can(ws, "audits.conduct") || can(ws, "audits.manage")))
    operations.push({
      href: `${base}/audits`,
      label: t("audits"),
      short: t("short.audits"),
      icon: "audits",
    });

  if (m.has("stock") && (can(ws, "stock.count") || can(ws, "stock.manage")))
    operations.push({
      href: `${base}/stock`,
      label: t("stock"),
      short: t("short.stock"),
      icon: "stock",
    });

  // Every member of a business with Events on: people with no events permission only see the
  // function sheets shared with them (the list is filtered by the database).
  if (m.has("events"))
    operations.push({
      href: `${base}/events`,
      label: t("events"),
      short: t("short.events"),
      icon: "events",
    });

  if (m.has("reporting") && can(ws, "reports.view"))
    operations.push({
      href: `${base}/reports`,
      label: t("reports"),
      short: t("short.reports"),
      icon: "reports",
    });

  const knowledge: NavItem[] = [];
  if (m.has("sop_library"))
    knowledge.push({
      href: `${base}/sops`,
      label: t("knowledge"),
      short: t("short.knowledge"),
      icon: "sops",
    });

  if (m.has("allergens"))
    knowledge.push({
      href: `${base}/allergens`,
      label: t("allergens"),
      short: t("short.allergens"),
      icon: "allergens",
    });

  if (
    m.has("assistant") &&
    (can(ws, "assistant.ask") || can(ws, "assistant.copilot") || can(ws, "assistant.manage"))
  )
    knowledge.push({
      href: `${base}/assistant`,
      label: t("assistant"),
      short: t("short.assistant"),
      icon: "assistant",
    });

  const admin: NavItem[] = [];
  if (can(ws, "locations.manage"))
    admin.push({ href: `${base}/settings/locations`, label: t("properties"), icon: "properties" });
  if (canSeeSettings(ws))
    admin.push({
      href: `${base}/settings`,
      label: t("settings"),
      icon: "settings",
      exclude: [`${base}/settings/locations`],
    });

  return [
    { label: t("groups.operations"), items: operations },
    { label: t("groups.knowledge"), items: knowledge },
    { label: t("groups.administration"), items: admin },
  ].filter((s) => s.items.length > 0);
}

/** Flat list, for the phone bar and the More page. */
export async function buildNavItems(ws: Workspace): Promise<NavItem[]> {
  return (await buildNavSections(ws)).flatMap((s) => s.items);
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
      badge: (await countApprovals(ws)) || undefined,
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
