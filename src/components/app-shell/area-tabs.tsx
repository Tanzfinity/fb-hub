"use client";

import { usePathname } from "next/navigation";
import { areaTabs, isNavItemActive, type NavModel } from "./nav-model";
import { SectionTabList } from "./section-tab-list";

export type AreaTabsLabels = {
  /** The tab for the area's own dashboard ("Overview"). */
  overview: string;
  /** The tab row's name, with `{area}` for the area ("{area} sections"). */
  sections: string;
};

/**
 * The sections of the area holding the current page, as one tab row above the page (owner,
 * 11/12/2026): the sidebar lists areas only, so this is how a person moves between an area's
 * sections. Nothing shows outside the areas or for an area with one section.
 */
export function AreaTabs({ model, labels }: { model: NavModel; labels: AreaTabsLabels }) {
  const pathname = usePathname();
  const area = areaTabs(model, pathname);
  if (!area) return null;
  const tabs = area.tabs.map((item) => {
    const dashboard = item.href.includes("/areas/");
    return {
      href: item.href,
      label: dashboard ? labels.overview : item.label,
      active: dashboard ? pathname === item.href : isNavItemActive(item, pathname),
    };
  });
  return (
    <SectionTabList
      tabs={tabs}
      label={labels.sections.replace("{area}", area.label)}
      className="-mt-2 mb-4"
    />
  );
}
