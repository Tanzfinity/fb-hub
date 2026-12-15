import type { NavItem } from "./nav-link";
import type { NavGroupKey, NavModel } from "./nav-model";

/**
 * The area buttons of the header (owner, 12/12/2026; Spa added 15/12/2026; design
 * docs/superpowers/specs/2026-12-12-header-menu-redesign-design.md). They regroup the menu domains
 * the nav model already filtered by module and permission, so no page is added or lost here.
 */
export type HeaderAreaKey =
  "briefing" | "operations" | "fnb" | "people" | "safety" | "rooms" | "spa" | "finance" | "reports";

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
  "briefing",
  "operations",
  "fnb",
  "people",
  "safety",
  "rooms",
  "spa",
  "finance",
  "reports",
];

/** Disc colour, dark shade (white text and coloured text sit on/with this) and pale tint. */
export const HEADER_AREA_COLOURS: Record<
  HeaderAreaKey,
  { disc: string; dark: string; tint: string }
> = {
  briefing: { disc: "#F2A516", dark: "#8A4B06", tint: "#FFF3D6" },
  operations: { disc: "#3A8DDE", dark: "#1F5FA3", tint: "#DCEBFA" },
  fnb: { disc: "#EE6A2C", dark: "#A6400C", tint: "#FFE7DA" },
  people: { disc: "#8B6CE0", dark: "#5636B0", tint: "#EEE8FC" },
  safety: { disc: "#25A35C", dark: "#176B3C", tint: "#DDF4E6" },
  rooms: { disc: "#139FAD", dark: "#0B6A74", tint: "#D9F3F5" },
  spa: { disc: "#4E9A78", dark: "#24644A", tint: "#DFF1E7" },
  finance: { disc: "#D14D8A", dark: "#9C2B62", tint: "#FCE4EF" },
  reports: { disc: "#5B6FE0", dark: "#3446B0", tint: "#E4E8FC" },
};

const ICONS: Record<HeaderAreaKey, string> = {
  briefing: "briefing",
  operations: "operations",
  fnb: "fnb",
  people: "people",
  safety: "safety",
  rooms: "rooms",
  spa: "spa",
  finance: "finance",
  reports: "intelligence",
};

/** Which header area each menu domain belongs to; the first listed domain gives the dashboard. */
export const HEADER_AREA_SOURCES: Record<HeaderAreaKey, NavGroupKey[]> = {
  briefing: ["briefing"],
  operations: ["operations"],
  fnb: ["fnb"],
  people: ["people"],
  safety: ["safety", "maintenance"],
  rooms: ["rooms"],
  spa: ["spa"],
  finance: ["finance"],
  reports: ["intelligence"],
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
    const home = entries[0]?.home ?? pages[0];
    areas.push({ key, label: labels[key], icon: ICONS[key], pages, home });
  }
  return areas;
}
