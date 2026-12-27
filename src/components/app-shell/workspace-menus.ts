import "server-only";
import { cache } from "react";
import { getTranslations } from "next-intl/server";
import { menuPagesFor } from "@/core/department-menu";
import { loadMenuScope } from "@/core/home";
import { menuModules } from "@/core/spa-access";
import type { PermissionKey } from "@/core/permissions";
import { can, type Workspace } from "@/core/tenancy";
import { workforceReportAccess } from "@/core/workforce-reports";
import { buildMenus, menuPagesOf, settingsLinks } from "./menu-map";
import { buildNav } from "./nav-items";
import type { NavItem } from "./nav-link";
import { flattenNav } from "./nav-model";

/**
 * The person's menus in plain words (design 2026-12-23), read by the header, the phone's Menu,
 * All pages, the search box and the path above a page, so they always hold the same pages.
 * Once per request: the header and Home share it.
 */
export const loadMenus = cache(async (ws: Workspace) => {
  const base = `/app/${ws.organisation.slug}`;
  // `scope`: someone limited to their departments (core/home.ts); everything here follows it.
  const [nav, scope, modules, t] = await Promise.all([
    buildNav(ws),
    loadMenuScope(ws),
    menuModules(ws),
    getTranslations("app.menus"),
  ]);
  const gate = {
    modules,
    can: (p: PermissionKey) => can(ws, p),
    workforceReports: workforceReportAccess(ws).any,
  };
  const menus = buildMenus({
    base,
    model: nav,
    gate,
    scope: scope ? menuPagesFor(scope, ws.departmentIds.size) : null,
    t,
  });
  const settings = settingsLinks({ base, model: nav, gate, label: t("integrations") });
  const home: NavItem = { ...nav.pinned[0], label: t("home") };
  /** Every page once: Home and the others outside the menus, the menus' pages, the settings. */
  const pages = [
    home,
    ...flattenNav(nav).filter((p) => p.href !== home.href),
    // The page inside Set-up has its own name; the menu's entry may open the same address.
    ...menus.flatMap(menuPagesOf).flatMap((p) => [...(p.inside ?? []), p]),
    ...settings.filter((p) => !p.external),
  ].filter((p, i, all) => all.findIndex((q) => q.href === p.href) === i);
  return { base, nav, scope, menus, settings, home, pages };
});
