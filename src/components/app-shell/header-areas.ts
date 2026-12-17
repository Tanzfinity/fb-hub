import type { NavItem } from "./nav-link";
import type { NavGroupKey, NavModel } from "./nav-model";

/**
 * The area buttons of the header (owner, 12/12/2026; Spa added 15/12/2026; nine areas made seven,
 * with Events on its own, 17/12/2026; design
 * docs/superpowers/specs/2026-12-12-header-menu-redesign-design.md and the Phase A plan
 * docs/superpowers/plans/2026-12-17-phase-a-easy-to-use.md). They regroup the menu domains the nav
 * model already filtered by module and permission, so no page is added or lost here.
 */
export type HeaderAreaKey =
  "operations" | "fnb" | "events" | "rooms" | "people" | "safety" | "reports";

export type HeaderArea = {
  key: HeaderAreaKey;
  label: string;
  icon: string;
  /** The area's pages, in menu order. */
  pages: NavItem[];
  /** Where "Open <area> dashboard" goes. */
  home: NavItem;
};

export const HEADER_AREA_ORDER: readonly HeaderAreaKey[] = [
  "operations",
  "fnb",
  "events",
  "rooms",
  "people",
  "safety",
  "reports",
];

/** Disc colour, dark shade (white text and coloured text sit on/with this) and pale tint. */
export const HEADER_AREA_COLOURS: Record<
  HeaderAreaKey,
  { disc: string; dark: string; tint: string }
> = {
  operations: { disc: "#3A8DDE", dark: "#1F5FA3", tint: "#DCEBFA" },
  fnb: { disc: "#EE6A2C", dark: "#A6400C", tint: "#FFE7DA" },
  // The amber the Briefing area had (Briefings now sit in Operations).
  events: { disc: "#F2A516", dark: "#8A4B06", tint: "#FFF3D6" },
  rooms: { disc: "#139FAD", dark: "#0B6A74", tint: "#D9F3F5" },
  people: { disc: "#8B6CE0", dark: "#5636B0", tint: "#EEE8FC" },
  safety: { disc: "#25A35C", dark: "#176B3C", tint: "#DDF4E6" },
  reports: { disc: "#5B6FE0", dark: "#3446B0", tint: "#E4E8FC" },
};

const ICONS: Record<HeaderAreaKey, string> = {
  operations: "operations",
  fnb: "fnb",
  events: "events",
  rooms: "rooms",
  people: "people",
  safety: "safety",
  reports: "intelligence",
};

/** Which menu domains each header area gathers, in menu order. */
export const HEADER_AREA_SOURCES: Record<HeaderAreaKey, NavGroupKey[]> = {
  operations: ["briefing", "operations"],
  fnb: ["fnb"],
  events: ["events"],
  rooms: ["rooms", "spa"],
  people: ["people", "finance"],
  safety: ["safety", "maintenance"],
  reports: ["intelligence"],
};

/** The domain whose dashboard the area opens; otherwise the first domain the person has. */
const HOME_SOURCE: Partial<Record<HeaderAreaKey, NavGroupKey>> = {
  operations: "operations",
};

/** Pages placed as singles (none today) go to the area that names them, else Operations. */
export function headerAreaOfSingle(item: NavItem): HeaderAreaKey {
  return /\/(reports|areas\/intelligence)(\/|$)/.test(item.href) ? "reports" : "operations";
}

/** The header areas a person sees: areas with no pages for them are left out. */
export function headerAreas(model: NavModel, labels: Record<HeaderAreaKey, string>): HeaderArea[] {
  const areas: HeaderArea[] = [];
  for (const key of HEADER_AREA_ORDER) {
    const entries = HEADER_AREA_SOURCES[key]
      .map((g) => model.entries.find((e) => e.key === g))
      .filter((e) => e !== undefined && e.kind !== "soon");
    const pages: NavItem[] = entries.flatMap((e) =>
      e.kind === "group" ? e.items : [e.page ?? e.item],
    );
    pages.push(...model.singles.filter((s) => headerAreaOfSingle(s) === key));
    if (pages.length === 0) continue;
    const preferred = entries.find((e) => e.key === HOME_SOURCE[key]);
    const home = (preferred ?? entries[0])?.home ?? pages[0];
    areas.push({ key, label: labels[key], icon: ICONS[key], pages, home });
  }
  return areas;
}
