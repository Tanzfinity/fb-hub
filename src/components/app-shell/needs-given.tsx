"use client";

import { useEffect } from "react";
import { needsStore, type NeedsResult } from "./needs-store";

/** Puts the page's own list of open items in the shared store (see NeedsFromPage). */
export function NeedsGiven({ result }: { result: NeedsResult & { readAt: number } }) {
  useEffect(() => needsStore.give(result), [result]);
  return null;
}
