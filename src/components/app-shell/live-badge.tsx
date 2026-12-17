"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { ShellBadge, ShellBadges } from "./shell-counts";

/**
 * Counts that arrive after the page: the approvals and Regulatory badges. Since 17/12/2026 the
 * browser reads them with the tab counts, at most once a minute (shell-counts-provider.tsx),
 * instead of the layout reading them on every page. Undefined while loading and null when a
 * count could not be read: no badge, never a wrong 0.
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

/** Which count a menu entry shows once it arrives. */
export type LiveBadge = ShellBadge;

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
  return <LiveItemCount name={item.liveBadge}>{children}</LiveItemCount>;
}

function LiveItemCount({
  name,
  children,
}: {
  name: LiveBadge;
  children: (count: number | undefined) => ReactNode;
}) {
  return <>{children(useLiveCount(name) || undefined)}</>;
}
