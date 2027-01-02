import { unstable_rethrow } from "next/navigation";
import type { ActionResult } from "@/core/action-result";
import { tellStuck, type Stuck } from "@/lib/stuck";

/** What to say when a server action gave no answer. Keys of `actions` in the messages file. */
export type NoAnswer = "offline" | "lost" | "generic" | Stuck;

export type KeepOptions = {
  /** It only reads, or saves once however often it is sent. */
  repeatable?: boolean;
  /** Said instead of "What you typed is still here…" where nothing was typed. */
  lost?: string;
};

/** How browsers word a request that did not get through (Chrome, Firefox, Safari, Node). */
const NETWORK = /failed to fetch|networkerror|load failed|network|fetch failed|connection/i;

/**
 * - `offline`: nothing was sent, or sending it again changes nothing twice.
 * - `lost`: it may have been saved before the connection went, so look first.
 * - `generic`: an answer came, but not one the app can use (the server failed).
 */
export function noAnswer(error: unknown, sentOnline: boolean, repeatable: boolean): NoAnswer {
  if (!sentOnline) return "offline";
  const text = error instanceof Error ? error.message : "";
  if (isOnline() && !NETWORK.test(text)) return "generic";
  return repeatable ? "offline" : "lost";
}

const isOnline = () => typeof navigator === "undefined" || navigator.onLine !== false;

/**
 * Calls a server action and turns a lost connection into an ordinary refusal. Left alone, the
 * throw would replace the page, and everything typed on it, with "Something went wrong". Next's
 * own throws (a redirect, a page not found) go through. A page from before a release, and a sign-in
 * that ended, get words of their own and the bar with the way on: trying again is no use there.
 */
export async function keepOnLoss<R>(
  call: () => Promise<R>,
  say: (key: NoAnswer) => string,
  { repeatable = false, lost }: KeepOptions = {},
): Promise<R> {
  const sentOnline = isOnline();
  try {
    return await call();
  } catch (error) {
    unstable_rethrow(error);
    const stuck = tellStuck(error);
    const key = stuck ?? noAnswer(error, sentOnline, repeatable);
    const refused: ActionResult & { error: string } = {
      status: "error",
      message: key === "lost" && lost ? lost : say(key),
      // For the forms outside a workspace, which name their error by key.
      error: stuck ? "generic" : "connection",
      ...(key === "updated" ? {} : { retry: true }),
      at: Date.now(),
    };
    return refused as R;
  }
}
