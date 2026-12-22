"use client";

import type { MouseEvent, ReactNode } from "react";
import { safeTarget, viaProperty } from "./property-link";

/**
 * Sends every link inside through the property switch as it is used. The address is changed just
 * before the browser follows it, so a new tab, a middle click and the keyboard all work, and
 * hovering or prefetching never switches anything.
 */
export function PropertyLinks({
  base,
  deptId,
  locationId,
  children,
}: {
  base: string;
  deptId: string;
  locationId: string;
  children: ReactNode;
}) {
  const redirect = (e: MouseEvent) => {
    const link = (e.target as Element).closest("a");
    const to = safeTarget(base, link?.getAttribute("href") ?? null);
    if (!link || !to) return;
    link.setAttribute("href", viaProperty(base, deptId, locationId, to));
    // The browser follows the link itself; the in-app router would go to the old address.
    e.stopPropagation();
  };
  return (
    <div
      className="contents"
      onClickCapture={redirect}
      onAuxClickCapture={redirect}
      onContextMenuCapture={redirect}
    >
      {children}
    </div>
  );
}
