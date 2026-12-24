"use client";

import { workCount } from "@/core/my-work";
import { countText } from "./count-pill";
import { useNeedsState } from "./needs-provider";
import type { NeedsState } from "./needs-store";

/** The red number for what is known now: undefined (no number) until the list is here. */
export function workCountOf(state: NeedsState): number | undefined {
  if (state.status === "kept") return state.count;
  return state.status === "ready" ? workCount(state.items, state.at) : undefined;
}

/** How many things need the person, from the one shared list. */
export function useWorkCount(): number | undefined {
  return workCountOf(useNeedsState());
}

/** The list could not be read: said as such, so it never looks like nothing to do. */
export const useWorkFailed = () => useNeedsState().status === "failed";

/** The red number beside "My work": nothing at 0, "99+" above 99. The link says it in words. */
export function WorkCount({ count }: { count: number | undefined }) {
  return count ? (
    <span
      className="bg-count text-count-foreground rounded-full px-2 text-center text-sm leading-[1.45] font-bold tabular-nums"
      aria-hidden
    >
      {countText(count)}
    </span>
  ) : null;
}
