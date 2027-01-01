"use client";

import { usePathname } from "next/navigation";
import {
  areaTabs,
  isNavItemActive,
  withOpenSection,
  type NavModel,
  type SectionPages,
} from "./nav-model";
import { SectionTabList } from "./section-tab-list";
import { useNeedsState } from "./needs-provider";

export type AreaTabsLabels = {
  /** The tab for the area's own dashboard, with `{area}` for its short name ("{area} dashboard"). */
  overview: string;
  /** The tab row's name, with `{area}` for the area ("{area} sections"). */
  sections: string;
  /** A tab's count in words, with `{count}` ("{count} to do"). */
  count?: string;
};

/**
 * The sections of the area holding the current page, as one tab row above the page (owner,
 * 11/12/2026): the sidebar lists areas only, so this is how a person moves between an area's
 * sections. Nothing shows outside the areas or for an area with one section.
 */
export function AreaTabs({
  model,
  labels,
  lead,
  names,
  sections = [],
}: {
  model: NavModel;
  /** Starts the row from 768 px (the property picker), on every page. */
  lead?: React.ReactNode;
  /** Short area names by key (the header's: "People"); else the area's full name. */
  names?: Partial<Record<string, string>>;
  labels: AreaTabsLabels;
  /** Sections whose own pages are in this row while one of them is open (staff phones). */
  sections?: readonly SectionPages[];
}) {
  const pathname = usePathname();
  const area = areaTabs(withOpenSection(model, sections, pathname), pathname);
  // Counts come from the person's one shared list; while it loads, or after a failure, none show.
  const state = useNeedsState();
  const known = state.status === "ready" || state.status === "kept" ? state : null;
  const counts = known?.counts ?? {};
  const late = known?.late ?? [];
  const leadBox = lead ? <div className="hidden shrink-0 md:block print:hidden">{lead}</div> : null;
  if (!area) {
    // No tab row on the home and Today pages: the header and hero already open both (owner,
    // 21/12/2026).
    return leadBox ? <div className="-mt-2 mb-4 hidden md:flex">{leadBox}</div> : null;
  }
  const short = names?.[area.key === "intelligence" ? "reports" : area.key] ?? area.label;
  const tabs = area.tabs.map((item) => {
    const dashboard = item.href.includes("/areas/");
    return {
      href: item.href,
      label: dashboard ? labels.overview.replace("{area}", short) : item.label,
      active: dashboard ? pathname === item.href : isNavItemActive(item, pathname),
      count: dashboard ? undefined : counts[item.href],
      late: !dashboard && late.includes(item.href),
      countLabel:
        !dashboard && counts[item.href] && labels.count
          ? labels.count.replace("{count}", String(counts[item.href]))
          : undefined,
    };
  });
  const list = (
    <SectionTabList
      tabs={tabs}
      label={labels.sections.replace("{area}", area.label)}
      className={leadBox ? "min-w-0 flex-1" : "mb-4"}
    />
  );
  return leadBox ? (
    <div className="-mt-2 mb-4 flex items-center gap-3">
      {leadBox}
      {list}
    </div>
  ) : (
    list
  );
}
