import "server-only";
import { getTranslations } from "next-intl/server";
import { can, canSeeSettings, isFrontline, type Workspace } from "@/core/tenancy";
import { hasDepartmentPages } from "@/core/department-access";
import { reportCatalogue } from "@/core/report-catalogue";
import { showsRegulatory } from "@/core/regulatory-badge";
import { canApprove } from "@/components/approvals/approvals";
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
 * Main navigation: Overview, the hospitality domains (Daily Briefing, Operations, Food &
 * Beverage, People & Workforce, …) and the foot (Properties, Settings, Help), derived from enabled modules and permissions so people only see what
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
    // The Approvals count is not awaited here: the shell streams it into the badge.
    seeSettings: canSeeSettings(ws),
    departments: hasDepartmentPages(ws),
    // Any report card at all; the period does not change which cards there are.
    reports: reportCatalogue(ws, { from: "", to: "" }).length > 0,
    regulatory: showsRegulatory(ws),
    t: (key) => t(key as Parameters<typeof t>[0]),
  });
  // Domains with no module yet are listed as "Soon" only for people who manage the business.
  return shapeNav(items, await navGroupLabels(), { soon: canSeeSettings(ws) });
}

/** The menu groups' names (Briefing, Operations, …), as headings for the More page. */
export async function navGroupLabels(): Promise<Record<NavGroupKey, string>> {
  const t = await getTranslations("app.nav.groups");
  return Object.fromEntries(NAV_GROUPS.map((g) => [g, t(g)])) as Record<NavGroupKey, string>;
}

/** Flat list in menu order, singles included (Help left out), for the Me page. */
export async function buildNavItems(ws: Workspace): Promise<NavItem[]> {
  return flattenNav(await buildNav(ws));
}
