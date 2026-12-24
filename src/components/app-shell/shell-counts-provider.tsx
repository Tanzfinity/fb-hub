"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { LiveCountsProvider } from "./live-badge";
import { shellCounts, type ShellBadge, type ShellBadges } from "./shell-counts";

/**
 * Reads the Regulatory badge after the page shows, through the shared store (kept for a minute per
 * business). The red number is not here: it comes from the person's work list (needs-provider.tsx).
 */
export function ShellCountsProvider({
  countsUrl,
  badges,
  children,
}: {
  /** The tab-counts GET address (`/app/<org>/tab-counts`). */
  countsUrl: string;
  /** The badges this person may see (the server checks again). */
  badges: ShellBadge[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [value, setValue] = useState<ShellBadges>({});
  const names = badges.join(",");
  // Nothing of someone who has signed out is left for the next person on the device.
  useEffect(() => () => shellCounts.clear(), []);
  useEffect(() => {
    if (!names) return;
    let live = true;
    shellCounts.badges(countsUrl, names.split(",") as ShellBadge[]).then((b) => {
      if (live) setValue(b ?? { regulatory: null });
    });
    return () => {
      live = false;
    };
  }, [countsUrl, names, pathname]);
  return <LiveCountsProvider value={value}>{children}</LiveCountsProvider>;
}
