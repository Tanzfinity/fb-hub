"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "./database.types";
import {
  REMEMBER_COOKIE,
  SESSION_NEW_COOKIE,
  authCookieOptions,
  holdsSession,
  rememberCookieOptions,
  sessionNewOptions,
  wantsToStaySignedIn,
  type CookieOptionsLike,
} from "./session-cookie";

function readCookies(): { name: string; value: string }[] {
  if (typeof document === "undefined" || !document.cookie) return [];
  return document.cookie.split("; ").map((pair) => {
    const i = pair.indexOf("=");
    const name = i < 0 ? pair : pair.slice(0, i);
    const raw = i < 0 ? "" : pair.slice(i + 1);
    let value = raw;
    try {
      value = decodeURIComponent(raw);
    } catch {
      // Leave a value that is not URI-encoded as it is.
    }
    return { name, value };
  });
}

function writeCookie(name: string, value: string, options: CookieOptionsLike) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${String(options.path ?? "/")}`];
  if (typeof options.maxAge === "number") parts.push(`Max-Age=${options.maxAge}`);
  if (options.expires instanceof Date) parts.push(`Expires=${options.expires.toUTCString()}`);
  if (typeof options.domain === "string") parts.push(`Domain=${options.domain}`);
  const sameSite = options.sameSite;
  if (typeof sameSite === "string") parts.push(`SameSite=${sameSite}`);
  else if (sameSite === true) parts.push("SameSite=Strict");
  if (options.secure) parts.push("Secure");
  document.cookie = parts.join("; ");
}

const onHttps = () => window.location.protocol === "https:";

/** Keeps the "Keep me signed in" choice. Call it before signing in: the sign-in cookie goes by it. */
export function rememberSignIn(remember: boolean) {
  const options = rememberCookieOptions(onHttps());
  writeCookie(REMEMBER_COOKIE, remember ? "1" : "", remember ? options : { ...options, maxAge: 0 });
}

/**
 * Browser Supabase client (publishable key + the user's session cookie).
 * Used only where the browser must talk to Supabase directly, e.g. uploading
 * evidence photos to private storage, signing in or finishing two-step sign-in. Row Level
 * Security applies. It writes the sign-in cookie with the same lifetime rules as
 * the server ("Keep me signed in", session-cookie.ts).
 */
export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => readCookies(),
        setAll: (cookiesToSet) => {
          const remember = wantsToStaySignedIn(readCookies());
          cookiesToSet.forEach(({ name, value, options }) =>
            writeCookie(
              name,
              value,
              authCookieOptions(options as CookieOptionsLike, remember, onHttps()),
            ),
          );
          // Asks the server to set these again on the next page load, or no longer to.
          const fresh = holdsSession(cookiesToSet);
          writeCookie(SESSION_NEW_COOKIE, fresh ? "1" : "", sessionNewOptions(onHttps(), fresh));
        },
      },
    },
  );
}
