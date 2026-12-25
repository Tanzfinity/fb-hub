/**
 * How long the sign-in cookie lasts (Phase 8E, owner decision 05/12/2026).
 *
 * By default the Supabase sign-in cookie is a browser-session cookie: it goes when
 * the browser is closed. If the person ticks "Keep me signed in", it lasts 30 days
 * and is renewed whenever the session is refreshed while they use Taventra Hub.
 * The choice itself is kept in `fbhub-remember` (readable by the browser client,
 * which also writes the sign-in cookie, e.g. after a two-step sign-in code).
 *
 * @supabase/ssr always asks for a 400-day max-age, so every client passes its
 * cookie options through `authCookieOptions()`. Removals (max-age 0) are left alone.
 * On https both cookies are Secure (never sent over http); on http, i.e. local use, they are not,
 * or sign-in would fail. HttpOnly stays off: the browser client reads the sign-in cookie.
 * Shared by server, proxy and browser code: no server-only imports here.
 */

export const REMEMBER_COOKIE = "fbhub-remember";
export const REMEMBER_DAYS = 30;
export const REMEMBER_MAX_AGE = REMEMBER_DAYS * 24 * 60 * 60;

/**
 * "The browser wrote the sign-in cookie itself." Safari keeps a cookie written by a page for
 * 7 days at most, whatever it asks for, but not one set by the server. So the browser client
 * leaves this mark, and on the next page load the proxy sets the same cookies again and removes
 * it. It lasts an hour, like the session's token: after that the proxy renews the session anyway.
 */
export const SESSION_NEW_COOKIE = "fbhub-session-new";
export const sessionNewOptions = (secure: boolean, keep = true) => ({
  path: "/",
  sameSite: "lax" as const,
  httpOnly: false,
  secure,
  // A removal says it twice: Next.js drops "Max-Age=0" when it copies cookies onto a redirect.
  ...(keep ? { maxAge: 60 * 60 } : { maxAge: 0, expires: new Date(0) }),
});

/** Whether cookies being written hold a session, rather than remove one. */
export const holdsSession = (cookies: { value: string; options?: { maxAge?: number } }[]) =>
  cookies.some((c) => c.value && c.options?.maxAge !== 0);

/** The Supabase session cookie of this project, whole or in numbered parts. */
export function isSessionCookie(name: string, supabaseUrl: string): boolean {
  const key = `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
  return name === key || (name.startsWith(`${key}.`) && /^\d+$/.test(name.slice(key.length + 1)));
}

export type CookieOptionsLike = {
  maxAge?: number;
  expires?: Date;
  [key: string]: unknown;
};

/** True when the cookie list says the person chose "Keep me signed in". */
export function wantsToStaySignedIn(cookies: { name: string; value: string }[]): boolean {
  return cookies.some((c) => c.name === REMEMBER_COOKIE && c.value === "1");
}

/** Whether the visitor's own connection is https (the host's proxy speaks http to the app). */
export function isHttps(headers: Headers): boolean {
  return headers.get("x-forwarded-proto")?.split(",")[0].trim() === "https";
}

/** The options to write a Supabase auth cookie with, given the person's choice and the connection. */
export function authCookieOptions<T extends CookieOptionsLike>(
  options: T | undefined,
  remember: boolean,
  secure: boolean,
): T & { secure: boolean } {
  const o = { ...(options ?? {}), secure } as T & { secure: boolean };
  // A removal (sign-out, or an old chunk being cleared): keep it as it is.
  if (o.maxAge === 0 || (o.expires instanceof Date && o.expires.getTime() <= Date.now())) return o;
  if (remember) {
    delete o.expires;
    o.maxAge = REMEMBER_MAX_AGE;
    return o;
  }
  // Session cookie: no max-age and no expiry date.
  delete o.maxAge;
  delete o.expires;
  return o;
}

/** Options for the `fbhub-remember` cookie itself. */
export const rememberCookieOptions = (secure: boolean) => ({
  path: "/",
  sameSite: "lax" as const,
  httpOnly: false,
  secure,
  maxAge: REMEMBER_MAX_AGE,
});
