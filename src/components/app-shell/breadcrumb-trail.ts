import { menuFor, type Menu } from "./menu-map";
import { isDepartmentPage } from "./nav-model";

/** A step above the page. A menu has no page of its own, so its step is a word without a link. */
export type Crumb = { label: string; href?: string };

/**
 * The trail above a page that is not itself in the menus: the menu, then the menu page the
 * address sits under. Empty on a menu page and outside the menus. The page's own name is added by
 * the component. Pure; built from the menus, so detail pages need no edits.
 */
export function trailFor(menus: Menu[], pathname: string): Crumb[] {
  // A department's page is a home of its own, with its own way back.
  if (isDepartmentPage(pathname)) return [];
  const at = menuFor(menus, pathname);
  if (!at || at.page.href === pathname) return [];
  const page = { label: at.page.label, href: at.page.href };
  return at.menu.label === page.label ? [page] : [{ label: at.menu.label }, page];
}
