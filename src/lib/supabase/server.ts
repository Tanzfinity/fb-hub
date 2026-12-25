import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { publicEnv } from "@/lib/env";
import type { Database } from "./database.types";
import { CALLS_AT_ONCE, limitCalls } from "./limit-calls";
import {
  REMEMBER_COOKIE,
  SESSION_NEW_COOKIE,
  authCookieOptions,
  holdsSession,
  isHttps,
  rememberCookieOptions,
  wantsToStaySignedIn,
} from "./session-cookie";

/**
 * One queue per page being rendered (React `cache`), so one person's slow page never holds up
 * another's. Outside a page render (actions, route handlers) each client has its own queue.
 */
const pageFetch = cache(() => limitCalls(CALLS_AT_ONCE, (...a) => fetch(...a)));

/**
 * Waits until the page's other database calls are done (at most `QUIET_LIMIT_MS`), so one heavy
 * read does not compete with every light one for the small database. For streamed parts only:
 * never await it above a Suspense boundary.
 */
export const afterOtherCalls = (): Promise<void> => pageFetch().quiet();

/**
 * Supabase client for Server Components, Server Actions and Route Handlers.
 * Uses the publishable key + the user's session cookie, so every query runs
 * as the signed-in user and is filtered by Row Level Security.
 * Create a new client per request; never share across requests.
 * "Keep me signed in" is the choice stored in the `fbhub-remember` cookie (session-cookie.ts).
 */
export async function createClient() {
  const cookieStore = await cookies();
  const secure = isHttps(await headers());

  return createServerClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      global: { fetch: pageFetch() },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            const remember = wantsToStaySignedIn(cookieStore.getAll());
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, authCookieOptions(options, remember, secure)),
            );
            // Renew the choice along with a new sign-in cookie (or clear it).
            // Sign-out only removes cookies, so it never renews the choice.
            const writing = holdsSession(cookiesToSet);
            if (remember && writing)
              cookieStore.set(REMEMBER_COOKIE, "1", rememberCookieOptions(secure));
            else if (cookieStore.get(REMEMBER_COOKIE)) cookieStore.delete(REMEMBER_COOKIE);
            // The server has written or removed the session itself: nothing left to set again.
            if (cookieStore.get(SESSION_NEW_COOKIE)) cookieStore.delete(SESSION_NEW_COOKIE);
          } catch {
            // Called from a Server Component, where cookies are read-only.
            // The proxy refreshes the session, so this is safe to ignore.
          }
        },
      },
    },
  );
}
