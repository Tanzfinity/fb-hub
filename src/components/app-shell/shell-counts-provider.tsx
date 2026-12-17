"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { LiveCountsProvider } from "./live-badge";
import { shellCounts, type ShellBadge, type ShellBadges } from "./shell-counts";

/**
 * Reads the approvals and Regulatory badges after the page shows, through the shared store
 * (one request with the tab counts, kept for a minute). On the Approvals pages the badge is read
 * afresh on every page change, so it follows the person's own decisions.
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
  const onApprovals = pathname === approvalsPath || pathname.startsWith(`${approvalsPath}/`);
  useEffect(() => {
    if (!names) return;
    let live = true;
    shellCounts
      .badges(countsUrl, names.split(",") as ShellBadge[], { fresh: onApprovals })
      .then((b) => {
        if (live) setValue(b ?? { approvals: null, regulatory: null });
      });
    return () => {
      live = false;
    };
  }, [countsUrl, names, onApprovals, pathname]);
  return <LiveCountsProvider value={value}>{children}</LiveCountsProvider>;
}
