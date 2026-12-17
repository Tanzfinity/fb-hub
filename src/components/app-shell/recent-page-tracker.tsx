"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { rememberPage } from "./recent-pages";

/**
 * Notes each menu page the person opens, for "Recent" in the jump box (Phase A1, 17/12/2026).
 * Only addresses that are menu pages are kept, in this browser only. Renders nothing.
 */
export function RecentPageTracker({ orgSlug, hrefs }: { orgSlug: string; hrefs: string[] }) {
  const pathname = usePathname();
  const known = hrefs.includes(pathname);
  useEffect(() => {
    if (known) rememberPage(orgSlug, pathname);
  }, [known, orgSlug, pathname]);
  return null;
}
