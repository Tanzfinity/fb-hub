"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { needsStore, type NeedsState } from "./needs-store";

type Setup = { url: string; shared: boolean };
const NeedsContext = createContext<Setup>({ url: "", shared: false });

/**
 * Tells the shell and the page where the person's Action Centre items are read from.
 * `shared`: the header dropdowns and tab counts use the one shared read (people whose home is
 * their department); for everyone else they work as before.
 */
export function NeedsProvider({
  url,
  shared,
  children,
}: Setup & {
  children: ReactNode;
}) {
  // Cleanups run before the next page's effects: nothing of one business, or of someone who has
  // signed out, is left for the next.
  useEffect(() => () => needsStore.clear(), [url]);
  const value = useMemo(() => ({ url, shared }), [url, shared]);
  return <NeedsContext.Provider value={value}>{children}</NeedsContext.Provider>;
}

export type SharedNeeds = {
  /** What is known now: idle, pending, ready (items, counts, late) or failed. */
  state: NeedsState;
  /** Whether the header and tabs use this store for the person. */
  shared: boolean;
  /** Reads the items unless they are being read or were read in the last minute (`fresh`: always). */
  ensure: (opts?: { fresh?: boolean }) => Promise<void>;
  /** "Try again". */
  retry: () => Promise<void>;
};

const idle: NeedsState = { status: "idle" };

export function useSharedNeeds(): SharedNeeds {
  const { url, shared } = useContext(NeedsContext);
  const state = useSyncExternalStore(needsStore.subscribe, needsStore.get, () => idle);
  const ensure = useCallback(
    (opts?: { fresh?: boolean }) => (url ? needsStore.ensure(url, opts) : Promise.resolve()),
    [url],
  );
  const retry = useCallback(() => ensure({ fresh: true }), [ensure]);
  return useMemo(() => ({ state, shared, ensure, retry }), [state, shared, ensure, retry]);
}
