import type { Menu } from "./menu-map";
import { menuPagesOf } from "./menu-map";
import type { NavItem } from "./nav-link";
import { pageIcon, type PhoneIconKey } from "./phone-icon-map";
import type { MenuView } from "./phone-menu-state";

export type Tile = {
  key: string;
  label: string;
  icon: PhoneIconKey;
  /** Where the tile goes; with `opens`, only until JavaScript has loaded. */
  href: string;
  /** The list it opens on the phone instead of a page. */
  opens: MenuView | null;
};

const EVERY = 12;

/**
 * The manager's tiles (owner's pictures, 27/12/2026): the person's areas in the menu's order, then
 * Departments, Settings and All pages. An area with one page opens that page. An area with nothing
 * in it is not in `menus`, so it has no tile. Pure.
 */
export function managerTiles(
  menus: readonly Menu[],
  rest: { settings: string; allPages: NavItem },
): Tile[] {
  const departments = menus.flatMap(menuPagesOf).find((p) => p.page === "departments");
  return [
    ...menus.map((m): Tile => {
      const pages = menuPagesOf(m);
      const only = pages.length === 1 ? pages[0] : null;
      return {
        key: m.key,
        label: m.label,
        icon: m.key,
        href: only ? only.href : rest.allPages.href,
        opens: only ? null : m.key,
      };
    }),
    ...(departments
      ? [
          {
            key: "departments",
            label: departments.label,
            icon: "departments" as const,
            href: departments.href,
            opens: null,
          },
        ]
      : []),
    {
      key: "settings",
      label: rest.settings,
      icon: "settings",
      href: rest.allPages.href,
      opens: "settings",
    },
    {
      key: "allpages",
      label: rest.allPages.label,
      icon: "allpages",
      href: rest.allPages.href,
      opens: null,
    },
  ];
}

/** The staff tiles in the pictures' order, by address under the workspace. */
const STAFF_ORDER = [
  "/clock",
  "/tasks",
  "/briefings",
  "/handovers",
  "/requests",
  "/allergens/check",
  "/sops",
  "/issues",
  "/eighty-six",
];

/** Joined or moved up in the menus on 29/12/2026: last, so no older tile moves to All pages. */
const STAFF_LAST = ["/departments", "/bar/refusals"];

/**
 * The staff tiles: the pictures' nine that the person has, then any other page of theirs that is
 * not a tab. More than twelve: eleven and "All pages". `labels` gives the pictures' shorter names.
 */
export function staffTiles(input: {
  base: string;
  menus: readonly Menu[];
  /** Addresses that already have a tab. */
  tabs: readonly string[];
  labels: Partial<Record<string, string>>;
  allPages: NavItem;
}): Tile[] {
  const { base, labels, allPages } = input;
  const area = new Map(input.menus.flatMap((m) => menuPagesOf(m).map((p) => [p.href, m.key])));
  const pages = input.menus
    .flatMap(menuPagesOf)
    .filter((p, i, all) => all.findIndex((q) => q.href === p.href) === i)
    .filter((p) => !input.tabs.some((t) => p.href === t));
  const rank = (p: NavItem) => {
    const path = p.href.slice(base.length);
    if (STAFF_LAST.includes(path)) return STAFF_ORDER.length + 1;
    const at = STAFF_ORDER.indexOf(path);
    return at < 0 ? STAFF_ORDER.length : at;
  };
  const tiles = [...pages]
    .sort((a, b) => rank(a) - rank(b))
    .map((p): Tile => ({
      key: p.page ?? p.href,
      label: labels[p.page ?? ""] ?? p.label,
      icon: pageIcon(p.page, area.get(p.href) ?? "allpages"),
      href: p.href,
      opens: null,
    }));
  if (tiles.length <= EVERY) return tiles;
  return [
    ...tiles.slice(0, EVERY - 1),
    {
      key: "allpages",
      label: allPages.label,
      icon: "allpages",
      href: allPages.href,
      opens: null,
    },
  ];
}
