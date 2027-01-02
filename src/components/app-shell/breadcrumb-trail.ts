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

/** The page's own way back: where its back link goes and what it is called. */
export type WayBack = { href: string; label: string };

const pathOf = (href: string) => href.split(/[?#]/)[0];

/**
 * The trail with the page's way back in it, so nothing is lost when a computer shows the trail in
 * place of the back link. A step for the same page takes the back link's address (it may name the
 * month or the tab the person came from); a page above a step goes before it; any other page, such
 * as the record this one belongs to, is the last step. Pure.
 */
export function withBack(trail: Crumb[], back: WayBack | null): Crumb[] {
  if (!back) return trail;
  const path = pathOf(back.href);
  if (trail.some((c) => c.href && pathOf(c.href) === path))
    return trail.map((c) => (c.href && pathOf(c.href) === path ? { ...c, href: back.href } : c));
  const below = trail.findIndex((c) => c.href && pathOf(c.href).startsWith(`${path}/`));
  const at = below < 0 ? trail.length : below;
  return [...trail.slice(0, at), back, ...trail.slice(at)];
}
