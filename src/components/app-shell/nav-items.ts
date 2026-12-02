import "server-only";
import { getTranslations } from "next-intl/server";
import { can, canSeeSettings, type Workspace } from "@/core/tenancy";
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
  if (m.has("staff") || m.has("training"))
    operations.push({
      href: m.has("staff") ? `${base}/staff` : `${base}/training`,
      label: t("workforce"),
      short: t("short.workforce"),
      icon: "staff",
      match: [`${base}/staff`, `${base}/training`],
    });
  if (m.has("handovers"))
    operations.push({
      href: `${base}/handovers`,
      label: t("incidents"),
      short: t("short.incidents"),
      icon: "handovers",
    });

  const knowledge: NavItem[] = [];
  if (m.has("sop_library"))
    knowledge.push({
      href: `${base}/sops`,
      label: t("knowledge"),
      short: t("short.knowledge"),
      icon: "sops",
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
