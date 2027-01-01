import { unstable_isUnrecognizedActionError } from "next/navigation";
import { SIGNED_OUT } from "./signed-out";

/**
 * Why a server action can't work from this page, however often it is tried:
 * - `updated`: the page was opened before a release, and the server doesn't know its actions any more;
 * - `signedOut`: the sign-in ended (src/lib/supabase/proxy.ts answers so).
 */
export type Stuck = "updated" | "signedOut";

export const STUCK_EVENT = "fbhub:stuck";

/**
 * Says which of the two it was, and shows the bar with the way on (components/forms/stuck-bar.tsx).
 * For every place that catches the error of a server action; null for any other error.
 */
export function tellStuck(error: unknown): Stuck | null {
  const stuck = unstable_isUnrecognizedActionError(error)
    ? "updated"
    : error instanceof Error && error.message === SIGNED_OUT
      ? "signedOut"
      : null;
  if (stuck && typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent<Stuck>(STUCK_EVENT, { detail: stuck }));
  return stuck;
}
