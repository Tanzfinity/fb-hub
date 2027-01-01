import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "./database.types";
import { safeNextPath } from "@/lib/utils";
import { OTHER_PERSON, PAGE_PERSON_HEADER, SIGNED_OUT } from "@/lib/signed-out";
import { REQUESTED_PATH_HEADER, requestedPath } from "@/lib/requested-path";
import {
  REMEMBER_COOKIE,
  SESSION_NEW_COOKIE,
  authCookieOptions,
  holdsSession,
  isHttps,
  isSessionCookie,
  rememberCookieOptions,
  sessionNewOptions,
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
/** What @supabase/ssr sends with a session cookie, so that no cache ever keeps one. */
const NEVER_CACHE = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
  Expires: "0",
  Pragma: "no-cache",
};
/** A token with less time left may be being renewed by the browser at this moment. */
const RENEWAL_MARGIN_SECONDS = 5 * 60;

/**
 * The browser is opening a page: not one of Next.js's own reads, a prefetch, a frame or a fetch.
 * (Next.js hides its own headers from the proxy, so this goes by what the browser says.)
 */
function isPageLoad(request: NextRequest): boolean {
  const h = request.headers;
  if (request.method !== "GET") return false;
  if (`${h.get("sec-purpose") ?? ""}${h.get("purpose") ?? ""}`.includes("prefetch")) return false;
  const dest = h.get("sec-fetch-dest");
  return dest ? dest === "document" : (h.get("accept") ?? "").includes("text/html");
}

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
  const isNew = request.cookies.get(SESSION_NEW_COOKIE)?.value === "1";
  let written = false;
  const noLongerNew = () =>
    response.cookies.set(SESSION_NEW_COOKIE, "", sessionNewOptions(secure, false));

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
          written = true;
          if (isNew) noLongerNew();
          // Renew "Keep me signed in" whenever the sign-in cookie is renewed.
          if (remember && holdsSession(cookiesToSet))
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

  // A session the browser wrote itself: set the same cookies again from here, once, so that Safari
  // keeps them as long as asked (session-cookie.ts). Only on a page load, never over a session
  // renewed in this request, and not close to a renewal: the values sent here must be the newest.
  if (isNew && !written && isPageLoad(request)) {
    const left = Number(data?.claims?.exp ?? 0) - Date.now() / 1000;
    if (user && left > RENEWAL_MARGIN_SECONDS) {
      const sent = request.cookies.getAll();
      const remember = wantsToStaySignedIn(sent);
      const plain = { path: "/", sameSite: "lax" as const, httpOnly: false };
      for (const { name, value } of sent) {
        if (value && isSessionCookie(name, process.env.NEXT_PUBLIC_SUPABASE_URL!))
          response.cookies.set(name, value, authCookieOptions(plain, remember, secure));
      }
      if (remember) response.cookies.set(REMEMBER_COOKIE, "1", rememberCookieOptions(secure));
      for (const [k, v] of Object.entries(NEVER_CACHE)) response.headers.set(k, v);
    }
    if (!user || left > RENEWAL_MARGIN_SECONDS) noLongerNew();
  }

  const path = request.nextUrl.pathname;
  const isProtected = PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));
  const isAuthPage = AUTH_PAGES.includes(path);

  const isAction = request.method === "POST" && request.headers.has("next-action");

  // The page was made for somebody else, who signed out since (a shared tablet): nothing of it may be saved under the name of the
  // person who is signed in now. Before anything else is looked up, so "no access" can't be the answer, which would end the record.
  const pagePerson = request.headers.get(PAGE_PERSON_HEADER);
  if (user && isAction && pagePerson && pagePerson !== user.id)
    return sayToAction(OTHER_PERSON, 409, response);

  if (!user && isProtected) {
    // A form of a page that was open when the sign-in ended: an answer, not a redirect, so that the
    // page stays with what was typed.
    if (isAction) return sayToAction(SIGNED_OUT, 401, response);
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

/** An answer that reaches the page as the error of its action: Next hands the text on only for exactly this type (src/lib/stuck.ts). */
function sayToAction(text: string, status: number, from: NextResponse) {
  const said = new NextResponse(text, {
    status,
    headers: { "Content-Type": "text/plain", "Cache-Control": "private, no-store" },
  });
  from.cookies.getAll().forEach((cookie) => said.cookies.set(cookie));
  return said;
}

function redirectWithCookies(url: URL, from: NextResponse) {
  const redirect = NextResponse.redirect(url);
  from.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  redirect.headers.set("Cache-Control", "private, no-store");
  return redirect;
}
