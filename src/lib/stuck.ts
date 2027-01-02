import { unstable_isUnrecognizedActionError } from "next/navigation";
import { OTHER_PERSON, SIGNED_OUT } from "./signed-out";

/**
 * Why a server action can't work from this page, however often it is tried:
 * - `updated`: the page was opened before a release, and the server doesn't know its actions any more;
 * - `signedOut`: the sign-in ended (src/lib/supabase/proxy.ts answers so);
 * - `otherPerson`: somebody else signed in since (src/lib/page-person.ts). Nothing was saved, and it may be sent once the person is back.
 */
export type Stuck = "updated" | "signedOut" | "otherPerson";

export const STUCK_EVENT = "fbhub:stuck";

/** Shows the bar, or with null takes it away. */
export const showStuck = (stuck: Stuck | null) =>
  void window.dispatchEvent(new CustomEvent<Stuck | null>(STUCK_EVENT, { detail: stuck }));

/**
 * Says which it was, and shows the bar with the way on (components/forms/stuck-bar.tsx).
 * For every place that catches the error of a server action; null for any other error.
 */
export function tellStuck(error: unknown): Stuck | null {
  const stuck = unstable_isUnrecognizedActionError(error)
    ? "updated"
    : error instanceof Error && error.message === SIGNED_OUT
      ? "signedOut"
      : error instanceof Error && error.message === OTHER_PERSON
        ? "otherPerson"
        : null;
  if (stuck && typeof window !== "undefined") showStuck(stuck);
  return stuck;
}
