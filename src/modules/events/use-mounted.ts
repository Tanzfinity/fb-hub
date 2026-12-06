"use client";

import { useSyncExternalStore } from "react";

/** True once the page's JavaScript is running; false in the server HTML and while hydrating. */
export function useMounted(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}
