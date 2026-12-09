"use client";

import { createContext, Suspense, use, useContext, type ReactNode } from "react";

/**
 * Counts that arrive after the page: the layout starts the Approvals count and hands the
 * pending result here instead of waiting for it, so the menus and the page show at once and
 * the badge fills in when the count is back (09/12/2026: on a busy database the count could
 * hold up every page). Null means the count could not be read: no badge, never a wrong 0.
 */
const ApprovalsCount = createContext<Promise<number | null> | null>(null);

export function LiveCountsProvider({
  approvals,
  children,
}: {
  approvals: Promise<number | null> | null;
  children: ReactNode;
}) {
  return <ApprovalsCount.Provider value={approvals}>{children}</ApprovalsCount.Provider>;
}

/** Which count a menu entry shows once it arrives. */
export type LiveBadge = "approvals";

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
  if (item.liveBadge !== "approvals") return children(item.badge || undefined);
  return (
    <Suspense fallback={children(undefined)}>
      <ApprovalsBadge>{children}</ApprovalsBadge>
    </Suspense>
  );
}

function ApprovalsBadge({ children }: { children: (count: number | undefined) => ReactNode }) {
  const pending = useContext(ApprovalsCount);
  return <>{children(pending ? use(pending) || undefined : undefined)}</>;
}
