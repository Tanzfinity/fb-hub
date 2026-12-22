"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { areaTabs, isNavItemActive, type NavModel } from "./nav-model";
import { SectionTabList } from "./section-tab-list";
import { pageReadsActionCentre, type TabCountsResult } from "./tab-counts";
import { shellCounts } from "./shell-counts";
import { useSharedNeeds } from "./needs-provider";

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
  countsUrl,
  lead,
  names,
}: {
  model: NavModel;
  /** Starts the row from 768 px (the property picker), on every page. */
  lead?: React.ReactNode;
  /** Short area names by key (the header's: "People"); else the area's full name. */
  names?: Partial<Record<string, string>>;
  labels: AreaTabsLabels;
  /** The GET address for open Action Centre items per tab (and the late tabs), read after the page shows. */
  countsUrl?: string;
}) {
  const pathname = usePathname();
  const area = areaTabs(model, pathname);
  const key = area ? area.tabs.map((i) => i.href).join("|") : "";
  const [own, setCounts] = useState<TabCountsResult>({ counts: {}, late: [] });
  // People whose home is their department: one read shared with the header dropdowns, and none at
  // all where the page reads the Action Centre itself. A failed read shows no count, never 0.
  const { state, shared, ensure } = useSharedNeeds();
  const readsItself = pageReadsActionCentre(pathname);
  const askShared = shared && !!key && !readsItself;
  useEffect(() => {
    if (askShared) void ensure();
  }, [askShared, ensure, pathname]);
  const { counts, late } = !shared
    ? own
    : state.status === "ready"
      ? state
      : { counts: {} as Record<string, number>, late: [] };
  useEffect(() => {
    if (!key || !countsUrl || shared) return;
    let live = true;
    // Through the shared store: one list a minute for every area (shell-counts.ts). The area's own dashboard tab has no count.
    const hrefs = key.split("|").filter((h) => !h.includes("/areas/"));
    const show = (c: TabCountsResult | null) => {
      if (live && c) setCounts(c);
    };
    const stop = shellCounts.onGiven(() => show(shellCounts.known(countsUrl, hrefs)));
    // A page that reads the Action Centre itself gives its list to the tabs (TabCountsFromPage).
    if (readsItself) show(shellCounts.known(countsUrl, hrefs));
    else void shellCounts.tabs(countsUrl, hrefs).then(show);
    return () => {
      live = false;
      stop();
    };
  }, [key, countsUrl, shared, readsItself]);
  // 12b (17/12/2026): the tabs sit in a white rounded bar under the area cards.
  const TAB_BAR = "bg-surface shadow-card mb-4 rounded-2xl border border-(--card-edge) px-1.5";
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
      className={leadBox ? "min-w-0 flex-1" : TAB_BAR}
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
