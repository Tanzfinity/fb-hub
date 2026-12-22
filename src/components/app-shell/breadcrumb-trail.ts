import type { NavItem } from "./nav-link";
import { isDepartmentPage, isNavItemActive, sectionsOf, type NavModel } from "./nav-model";

export type Crumb = { label: string; href: string };

/**
 * The trail above a page below an area's first level (Phase A3): the area, then the menu page
 * the current address sits under (left out where it repeats the area's name). Empty on a menu
 * page itself, on an area's dashboard and outside the menu. The page's own name is added by the
 * component. Pure; built from the menu, so detail pages need no edits.
 */
export function trailFor(model: NavModel, pathname: string): Crumb[] {
  // A department's page is a home of its own, with its own way back.
  if (isDepartmentPage(pathname)) return [];
  const candidates: { area: Crumb | null; item: NavItem }[] = [];
  for (const entry of model.entries) {
    if (entry.kind === "soon") continue;
    const area = {
      label: entry.kind === "group" ? entry.label : entry.home.label,
      href: entry.home.href,
    };
    for (const item of sectionsOf(entry)) candidates.push({ area, item });
  }
  for (const item of [...model.pinned, ...model.singles, ...model.footer])
    if (!item.external) candidates.push({ area: null, item });

  // The menu page the address sits under; the longest address wins (/rota/planning over /rota).
  const match = candidates
    .filter((c) => isNavItemActive(c.item, pathname))
    .sort((a, b) => b.item.href.length - a.item.href.length)[0];
  // Settings and Help have their own section menus and titles, so a trail would only repeat them.
  if (!match || pathname === match.item.href || model.footer.includes(match.item)) return [];

  const section = { label: match.item.label, href: match.item.href };
  const trail: Crumb[] = [];
  if (match.area && match.area.href !== section.href) trail.push(match.area);
  if (!match.area || match.area.label !== section.label || !trail.length) trail.push(section);
  return trail;
}
