"use client";

import { CountPill } from "@/components/app-shell/count-pill";
import { ItemCount, type LiveBadge } from "@/components/app-shell/live-badge";

/**
 * A section tile's count: the same number its menu entry shows (a fixed badge, or the live
 * Approvals count once it arrives). Nothing while loading or when the count could not be read.
 */
export function SectionCount({ item }: { item: { badge?: number; liveBadge?: LiveBadge } }) {
  return (
    <ItemCount item={item}>
      {(n) =>
        n ? (
          <>
            <span className="sr-only"> ({n})</span>
            <span aria-hidden className="ml-auto">
              <CountPill count={n} />
            </span>
          </>
        ) : null
      }
    </ItemCount>
  );
}
