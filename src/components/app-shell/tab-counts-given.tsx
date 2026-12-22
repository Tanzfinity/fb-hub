"use client";

import { useEffect } from "react";
import { shellCounts } from "./shell-counts";
import type { TabSource } from "./tab-counts";

/** Hands the page's own list of open items to the area tabs (see TabCountsFromPage). */
export function TabCountsGiven({ countsUrl, source }: { countsUrl: string; source: TabSource }) {
  useEffect(() => shellCounts.give(countsUrl, source), [countsUrl, source]);
  return null;
}
