import { filterPages } from "./jump-filter";
import { menuPagesOf, type Menu } from "./menu-map";
import type { NavItem } from "./nav-link";

/** One list on the All pages page: a menu, the settings, or (first, no heading) the rest. */
export type MoreSection = { key: string; label?: string; items: NavItem[] };

/**
 * Every page as the All pages page lists it: those outside the menus (Home, My work), each menu
 * under its name, then the settings with Help. The same menus as the header.
 */
export function moreSections(input: {
  menus: Menu[];
  settings: NavItem[];
  /** Every page the person has (workspace-menus.ts). */
  pages: NavItem[];
  settingsLabel: string;
}): MoreSection[] {
  const { menus, settings, pages, settingsLabel } = input;
  const placed = new Set([...menus.flatMap(menuPagesOf), ...settings].map((p) => p.href));
  return [
    {
      key: "first",
      // Home does the job of the old Today page; its address, pins and search still open it.
      items: pages.filter((p) => !placed.has(p.href) && !p.href.endsWith("/today")),
    },
    ...menus.map((m) => ({ key: m.key, label: m.label, items: menuPagesOf(m) })),
    { key: "settings", label: settingsLabel, items: settings },
  ].filter((s) => s.items.length > 0);
}

/**
 * The sections with only the pages matching what was typed (a page's name, or its menu's name,
 * as in the search box), kept in order under their headings. Empty sections drop out.
 */
export function filterMoreSections(sections: MoreSection[], query: string): MoreSection[] {
  if (!query.trim()) return sections;
  const all = sections.flatMap((s) =>
    s.items.map((i) => ({ label: i.label, href: i.href, group: s.label })),
  );
  const found = new Set(filterPages(all, query, all.length).map((p) => p.href));
  return sections
    .map((s) => ({ ...s, items: s.items.filter((i) => found.has(i.href)) }))
    .filter((s) => s.items.length > 0);
}
