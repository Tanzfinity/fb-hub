import type { NavItem } from "./nav-link";
import { filterPages, type JumpItem } from "./jump-filter";
import { sectionsOf, type NavGroupKey, type NavModel } from "./nav-model";

/**
 * One list on the More page. Only the menu groups carry a heading; Overview, the single pages
 * (Tasks, Approvals, Reports) and the foot (Properties, Settings, Help) stand on their own.
 */
export type MoreSection = {
  key: "pinned" | NavGroupKey | "single" | "footer";
  label?: string;
  items: NavItem[];
};

/**
 * The whole menu as the More page lists it: Overview, each group under its heading (one-page
 * groups too), the single pages, then the foot with Help. Read straight from the menu model, so
 * it holds exactly what the sidebar shows (`flattenNav` with Help). Given `overview` ("{area}
 * overview"), an area with its own dashboard lists it first, before its sections (owner, 11/12/2026).
 */
export function moreSections(
  model: NavModel,
  groupLabels: Record<NavGroupKey, string>,
  overview?: string,
): MoreSection[] {
  const sections: MoreSection[] = [
    { key: "pinned", items: model.pinned },
    ...model.entries.map((e) => ({
      key: e.key,
      label: groupLabels[e.key],
      items:
        e.kind === "soon"
          ? []
          : overview
            ? sectionsOf(e).map((i) =>
                i === e.home ? { ...i, label: overview.replace("{area}", groupLabels[e.key]) } : i,
              )
            : e.kind === "link"
              ? [e.item]
              : e.items,
    })),
    { key: "single", items: model.singles },
    { key: "footer", items: model.footer },
  ];
  return sections.filter((s) => s.items.length > 0);
}

/**
 * The sections with only the pages matching what was typed (a page's name, or its group's
 * name, as in the jump box), kept in menu order under their headings. Empty sections drop out.
 */
export function filterMoreSections(sections: MoreSection[], query: string): MoreSection[] {
  if (!query.trim()) return sections;
  const all = pagesOf(sections);
  const found = new Set(filterPages(all, query, all.length).map((p) => p.href));
  return sections
    .map((s) => ({ ...s, items: s.items.filter((i) => found.has(i.href)) }))
    .filter((s) => s.items.length > 0);
}

/** Each page in the sections with its heading as its group, for `filterPages`. */
function pagesOf(sections: MoreSection[]): JumpItem[] {
  return sections.flatMap((s) =>
    s.items.map((i) => ({ label: i.label, href: i.href, group: s.label })),
  );
}

/**
 * The jump box's pages: the menu in order (Help left out), each with its group's name, one-page
 * groups included, so a word finds the same pages here as on the More page.
 */
export function jumpPages(
  model: NavModel,
  groupLabels: Record<NavGroupKey, string>,
  overview?: string,
): JumpItem[] {
  const sections = moreSections(model, groupLabels, overview).map((s) => ({
    ...s,
    items: s.items.filter((i) => !i.external),
  }));
  return pagesOf(sections);
}
