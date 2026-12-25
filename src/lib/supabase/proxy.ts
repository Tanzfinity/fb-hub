import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "./database.types";
import { safeNextPath } from "@/lib/utils";
import { REQUESTED_PATH_HEADER, requestedPath } from "@/lib/requested-path";
import {
  REMEMBER_COOKIE,
  authCookieOptions,
  isHttps,
  rememberCookieOptions,
  wantsToStaySignedIn,
} from "./session-cookie";

const PROTECTED_PREFIXES = [
  "/app",
  "/onboarding",
  "/admin",
  "/clock",
  "/suspended",
  "/account",
  "/verify",
];
const AUTH_PAGES = ["/sign-in", "/sign-up", "/forgot-password"];

/**
 * Refreshes the Supabase session cookie on every request and performs
 * coarse route protection. This is a convenience redirect only — real
 * authorisation happens in server code and in Row Level Security.
 */
export async function updateSession(
  request: NextRequest,
  extraHeaders: Record<string, string> = {},
) {
  // Passes the (possibly refreshed) cookies and the extra headers on to the page.
  const next = () => {
    const headers = new Headers(request.headers);
    for (const [k, v] of Object.entries(extraHeaders)) headers.set(k, v);
    // Always set here, so a value sent by the browser never gets through.
    headers.set(REQUESTED_PATH_HEADER, requestedPath(request.nextUrl));
    return NextResponse.next({ request: { headers } });
  };
  let response = next();
  const secure = isHttps(request.headers);

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = next();
          const remember = wantsToStaySignedIn(request.cookies.getAll());
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, authCookieOptions(options, remember, secure)),
          );
          // Renew "Keep me signed in" whenever the sign-in cookie is renewed.
          const writing = cookiesToSet.some((c) => c.value && c.options?.maxAge !== 0);
          if (remember && writing)
            response.cookies.set(REMEMBER_COOKIE, "1", rememberCookieOptions(secure));
          Object.entries(headers ?? {}).forEach(([key, value]) => response.headers.set(key, value));
        },
      },
    },
  );

  // Do not add code between client creation and getClaims(): it refreshes the
  // session when needed and verifies the token locally (no Auth server call).
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims?.sub
    ? { id: data.claims.sub, is_anonymous: Boolean(data.claims.is_anonymous) }
    : null;

  const path = request.nextUrl.pathname;
  const isProtected = PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));
  const isAuthPage = AUTH_PAGES.includes(path);

  if (!user && isProtected) {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in";
    url.search = "";
    url.searchParams.set("next", path + request.nextUrl.search);
    return redirectWithCookies(url, response);
  }

  // Demo visitors (anonymous sessions) may still open sign-in and sign-up.
  if (user && !user.is_anonymous && isAuthPage) {
    const next = request.nextUrl.searchParams.get("next");
    return redirectWithCookies(new URL(safeNextPath(next), request.url), response);
  }

  return response;
}

function redirectWithCookies(url: URL, from: NextResponse) {
  const redirect = NextResponse.redirect(url);
  from.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  redirect.headers.set("Cache-Control", "private, no-store");
  return redirect;
}
