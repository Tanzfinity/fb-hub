"use client";

import { useEffect } from "react";
import { markRegulatorySeen } from "../actions";

/**
 * Records the visit after the dashboard has shown (never during the page's own render, which
 * must not write). The header count for view-only people counts from here.
 */
export function MarkSeen({ orgSlug }: { orgSlug: string }) {
  useEffect(() => {
    void markRegulatorySeen(orgSlug);
  }, [orgSlug]);
  return null;
}
