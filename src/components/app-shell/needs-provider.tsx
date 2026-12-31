"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { needsStore, type NeedsState } from "./needs-store";
import { needsReadFor } from "./tab-counts";

const NeedsContext = createContext("");

/**
 * The shell's one read of the person's Action Centre items, for the red number and the staff
 * tabs: after the page has drawn, at most once in five minutes and never on a timer. Pages that read the
 * list themselves hand it over instead (NeedsFromPage), so no page view reads it twice.
 */
export function NeedsProvider({
  url,
  owner,
  children,
}: {
  url: string;
  /** The business and person (their membership), so one person's number never shows for another. */
  owner: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  // Cleanups run before the next page's effects: nothing of one business, or of someone who has
  // signed out, is left for the next.
  useEffect(() => {
    needsStore.begin(owner);
    return () => needsStore.clear();
  }, [owner]);
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    const read = needsReadFor(previous.current, pathname);
    previous.current = pathname;
    if (read !== "none") void needsStore.ensure(url, { fresh: read === "fresh" });
  }, [url, pathname]);
  return <NeedsContext.Provider value={url}>{children}</NeedsContext.Provider>;
}

export type SharedNeeds = {
  /** What is known now: idle, pending, ready (items, counts, late) or failed. */
  state: NeedsState;
  /** Reads the items unless they are being read or were read in the last five minutes (`fresh`: always). */
  ensure: (opts?: { fresh?: boolean }) => Promise<void>;
  /** "Try again". */
  retry: () => Promise<void>;
};

const idle: NeedsState = { status: "idle" };

/** What the shared store holds now. */
export function useNeedsState(): NeedsState {
  return useSyncExternalStore(needsStore.subscribe, needsStore.get, () => idle);
}

export function useSharedNeeds(): SharedNeeds {
  const url = useContext(NeedsContext);
  const state = useNeedsState();
  const ensure = useCallback(
    (opts?: { fresh?: boolean }) => (url ? needsStore.ensure(url, opts) : Promise.resolve()),
    [url],
  );
  const retry = useCallback(() => ensure({ fresh: true }), [ensure]);
  return useMemo(() => ({ state, ensure, retry }), [state, ensure, retry]);
}
