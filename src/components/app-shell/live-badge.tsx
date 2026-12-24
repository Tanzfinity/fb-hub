"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { ShellBadge, ShellBadges } from "./shell-counts";
import { useWorkCount } from "./work-count";

/**
 * The Regulatory badge, which arrives after the page: the browser reads it at most once a minute
 * (shell-counts-provider.tsx). Undefined while loading and null when it could not be read: no
 * badge, never a wrong 0.
 */
const LiveCounts = createContext<ShellBadges>({});

export function LiveCountsProvider({
  value,
  children,
}: {
  value: ShellBadges;
  children: ReactNode;
}) {
  return <LiveCounts.Provider value={value}>{children}</LiveCounts.Provider>;
}

/** One live count: undefined while it loads, null when it could not be read. */
export function useLiveCount(name: ShellBadge): number | null | undefined {
  return useContext(LiveCounts)[name];
}

/** Which count a menu entry shows once it arrives: the person's work, or a shell badge. */
export type LiveBadge = "work" | ShellBadge;

/**
 * Renders a menu entry's count: its fixed `badge`, or for a live badge the count once it
 * arrives (nothing while it loads). `children` draws the count, given undefined for none.
 */
export function ItemCount({
  item,
  children,
}: {
  item: { badge?: number; liveBadge?: LiveBadge };
  children: (count: number | undefined) => ReactNode;
}) {
  if (!item.liveBadge) return children(item.badge || undefined);
  if (item.liveBadge === "work") return <WorkItemCount>{children}</WorkItemCount>;
  return <LiveItemCount name={item.liveBadge}>{children}</LiveItemCount>;
}

function WorkItemCount({ children }: { children: (count: number | undefined) => ReactNode }) {
  return <>{children(useWorkCount() || undefined)}</>;
}

function LiveItemCount({
  name,
  children,
}: {
  name: ShellBadge;
  children: (count: number | undefined) => ReactNode;
}) {
  return <>{children(useLiveCount(name) || undefined)}</>;
}
