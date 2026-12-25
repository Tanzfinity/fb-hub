import "server-only";
import { getTranslations } from "next-intl/server";
import { can, canSeeSettings, isFrontline, type Workspace } from "@/core/tenancy";
import { hasDepartmentPages } from "@/core/department-access";
import { reportCatalogue } from "@/core/report-catalogue";
import { showsRegulatory } from "@/core/regulatory-badge";
import { canApprove } from "@/components/approvals/approvals";
import { menuPagesFor } from "@/core/department-menu";
import { menuModules } from "@/core/spa-access";
import { homeDepartmentIds, loadMenuScope } from "@/core/home";
import type { NavItem } from "./nav-link";
import {
  flattenNav,
  narrowNav,
  NAV_GROUPS,
  navItemsFor,
  shapeNav,
  type NavGroupKey,
  type NavModel,
} from "./nav-model";

/**
 * Main navigation: Overview, the hospitality domains (Daily Briefing, Operations, Food &
 * Beverage, People & Workforce, …) and the foot (Properties, Settings, Help), derived from enabled modules and permissions so people only see what
 * applies to them. Someone limited to their departments gets only the pages that fit them. (A convenience — the server and RLS enforce access.)
 */
export async function buildNav(ws: Workspace): Promise<NavModel> {
  const [t, td, scope, modules] = await Promise.all([
    getTranslations("app.nav"),
    getTranslations("departmentNav"),
    loadMenuScope(ws),
    menuModules(ws),
  ]);
  const base = `/app/${ws.organisation.slug}`;
  const approver = canApprove(ws);
  const items = navItemsFor({
    base,
    modules,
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
  if (scope) {
    const narrowed = narrowNav(items, {
      base,
      pages: menuPagesFor(scope, ws.departmentIds.size),
      homeLabel: td("home"),
      departmentIds: homeDepartmentIds(ws),
    });
    return shapeNav(narrowed, await navGroupLabels());
  }
  // Domains with no module yet are listed as "Soon" only for people who manage the business.
  const model = shapeNav(items, await navGroupLabels(), { soon: canSeeSettings(ws) });
  // A spa that is there but closed to them is not "Soon".
  if (modules === ws.enabledModules) return model;
  return {
    ...model,
    entries: model.entries.filter((e) => !(e.kind === "soon" && e.key === "spa")),
  };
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
