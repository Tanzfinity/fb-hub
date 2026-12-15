"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { areaTabs, isNavItemActive, type NavModel } from "./nav-model";
import { SectionTabList } from "./section-tab-list";
import type { TabCountsResult } from "./tab-counts";

export type AreaTabsLabels = {
  /** The tab for the area's own dashboard, with `{area}` for its short name ("{area} dashboard"). */
  overview: string;
  /** The tab row's name, with `{area}` for the area ("{area} sections"). */
  sections: string;
  /** A tab's count in words, with `{count}` ("{count} to do"). */
  count?: string;
};

/** Counts are read at most once a minute per area, to spare the database. */
const COUNTS_FRESH_MS = 60_000;
const cache = new Map<string, { at: number; counts: TabCountsResult }>();

/**
 * Reads the counts from the GET route (`?h=` per tab). A plain request, not a server action, so a
 * slow count never queues in front of a save (Next.js runs a page's actions one at a time).
 */
export async function fetchTabCounts(
  url: string,
  hrefs: string[],
  get: typeof fetch = fetch,
): Promise<TabCountsResult | null> {
  const q = new URLSearchParams();
  for (const h of hrefs) q.append("h", h);
  const res = await get(`${url}?${q.toString()}`, { cache: "no-store" });
  if (!res.ok) return null;
  return (await res.json()) as TabCountsResult | null;
}

/** The counts for one area's tabs: from the cache while fresh, else read (null on failure). */
async function readCounts(
  key: string,
  load: (hrefs: string[]) => Promise<TabCountsResult | null>,
): Promise<TabCountsResult | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < COUNTS_FRESH_MS) return hit.counts;
  try {
    const counts = await load(key.split("|").filter((h) => !h.includes("/areas/")));
    if (counts) cache.set(key, { at: Date.now(), counts });
    return counts;
  } catch {
    return null;
  }
}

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
  const [{ counts, late }, setCounts] = useState<TabCountsResult>({ counts: {}, late: [] });
  useEffect(() => {
    if (!key || !countsUrl) return;
    let live = true;
    readCounts(key, (hrefs) => fetchTabCounts(countsUrl, hrefs)).then((c) => {
      if (live && c) setCounts(c);
    });
    return () => {
      live = false;
    };
  }, [key, countsUrl]);
  const leadBox = lead ? <div className="hidden shrink-0 md:block print:hidden">{lead}</div> : null;
  if (!area) return leadBox ? <div className="-mt-2 mb-4 hidden md:flex">{leadBox}</div> : null;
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
      className={leadBox ? "min-w-0 flex-1" : "-mt-2 mb-4"}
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
