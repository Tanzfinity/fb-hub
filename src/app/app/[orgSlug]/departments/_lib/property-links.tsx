"use client";

import type { MouseEvent, ReactNode } from "react";
import { linkAddress } from "./property-link";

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
    const target = e.target as Element;
    const link = target.closest("a");
    const address = linkAddress(
      { base, deptId, locationId },
      link?.getAttribute("href") ?? null,
      // Set by a diary inside while the click left by a drag may arrive; the diary cancels it.
      target.closest("[data-drag-click]") !== null,
    );
    if (!link || !address) return;
    link.setAttribute("href", address);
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
