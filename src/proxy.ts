import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";
import { buildCsp, newNonce } from "@/lib/csp";

export async function proxy(request: NextRequest) {
  // A fresh nonce for every page: Next.js reads it from the request's CSP header and
  // adds it to its scripts; the layout adds it to the theme script (x-nonce).
  const nonce = newNonce();
  const csp = buildCsp(nonce, process.env.NODE_ENV !== "production", request.nextUrl.origin);
  const response = await updateSession(request, {
    "x-nonce": nonce,
    "content-security-policy": csp,
  });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    // Everything except static assets and image optimisation.
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|icon.svg|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
