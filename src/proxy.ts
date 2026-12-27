import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";
import { buildCsp, newNonce } from "@/lib/csp";
import { frameSites, type FramedForm } from "@/lib/frame-sites";

/** The spa booking and events enquiry forms shown inside a business's own website: the only pages that may be framed. */
const FRAMED = /^\/embed\/(spa|events)\/([a-z0-9][a-z0-9-]{1,46}[a-z0-9])$/;

export async function proxy(request: NextRequest) {
  // A fresh nonce for every page: Next.js reads it from the request's CSP header and
  // adds it to its scripts; the layout adds it to the theme script (x-nonce).
  const nonce = newNonce();
  const isDev = process.env.NODE_ENV !== "production";
  const framed = FRAMED.exec(request.nextUrl.pathname);
  if (framed) {
    // A visitor's page: no session to refresh, so no cookie is read or set on someone else's site.
    const sites = await frameSites(framed[1] as FramedForm, framed[2]);
    const framedCsp = buildCsp(nonce, isDev, request.nextUrl.origin, sites);
    const headers = new Headers(request.headers);
    headers.set("x-nonce", nonce);
    headers.set("content-security-policy", framedCsp);
    const page = NextResponse.next({ request: { headers } });
    page.headers.set("Content-Security-Policy", framedCsp);
    return page;
  }
  const csp = buildCsp(nonce, isDev, request.nextUrl.origin);
  const response = await updateSession(request, {
    "x-nonce": nonce,
    "content-security-policy": csp,
  });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    // Everything except Next.js's own files and the files in public/, named one by one or by a
    // folder and shape no page address has. Never skip by file ending alone: `/invite/x.png` is a
    // page, and it would be served without its Content-Security-Policy. src/proxy.test.ts fails
    // when a file is added to public/ and not here.
    "/((?!_next/static/|_next/image$|(?:favicon\\.ico|manifest\\.webmanifest|icon\\.svg|sw\\.js|embed/(?:spa|events)\\.js|auth/panel-lines(?:-sunrise)?\\.svg|backgrounds/[a-z]+-(?:phone|wide)\\.svg|help/[a-z0-9-]+\\.[0-9a-f]{8}\\.webp|phone-icons/(?:light|dark)/[a-z0-9-]+\\.webp|marketing/(?:people|shots)/[a-z0-9-]+\\.webp|integrations/(?:apaleo\\.png|(?:cloudbeds|lightspeed|mews|opera_cloud|square|sumup|xero|zettle|zonal)\\.svg))$).*)",
  ],
};
