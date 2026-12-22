"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { LiveCountsProvider } from "./live-badge";
import { badgesFresh, shellCounts, type ShellBadge, type ShellBadges } from "./shell-counts";

/**
 * Reads the approvals and Regulatory badges after the page shows, through the shared store
 * (kept for a minute per business). On the Approvals pages, and on the first page after them,
 * the badges are read afresh, so the approvals badge follows the person's own decisions.
 */
export function ShellCountsProvider({
  countsUrl,
  badges,
  approvalsPath,
  children,
}: {
  /** The tab-counts GET address (`/app/<org>/tab-counts`). */
  countsUrl: string;
  /** The badges this person may see (the server checks again). */
  badges: ShellBadge[];
  /** `/app/<org>/approvals`. */
  approvalsPath: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [value, setValue] = useState<ShellBadges>({});
  const names = badges.join(",");
  // Nothing of someone who has signed out is left for the next person on the device.
  useEffect(() => () => shellCounts.clear(), []);
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    const fresh = badgesFresh(previous.current, pathname, approvalsPath);
    previous.current = pathname;
    if (!names) return;
    let live = true;
    shellCounts.badges(countsUrl, names.split(",") as ShellBadge[], { fresh }).then((b) => {
      if (live) setValue(b ?? { approvals: null, regulatory: null });
    });
    return () => {
      live = false;
    };
  }, [countsUrl, names, approvalsPath, pathname]);
  return <LiveCountsProvider value={value}>{children}</LiveCountsProvider>;
}
