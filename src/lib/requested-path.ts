import { safeNextPath } from "./utils";

/** Request header holding the address asked for; the proxy sets it, layouts read it. */
export const REQUESTED_PATH_HEADER = "x-requested-path";

/** The path and query of a request, without Next.js's own `_rsc` marker. */
export function requestedPath(url: { pathname: string; search: string }): string {
  const q = new URLSearchParams(url.search);
  if (!q.has("_rsc")) return url.pathname + url.search;
  q.delete("_rsc");
  const rest = q.toString();
  return rest ? `${url.pathname}?${rest}` : url.pathname;
}

/**
 * `asked` when it is a page of the workspace at `base` (`/app/<org>`) on this site, else `base`.
 * Other sites (`//evil.com`, `/\evil.com`), control characters and paths that climb out of the
 * workspace (`/app/x/../../account`) all give `base`.
 */
export function workspacePathOr(asked: unknown, base: string): string {
  const path = safeNextPath(asked, base);
  const { pathname } = new URL(path, "http://internal.invalid");
  return pathname === base || pathname.startsWith(`${base}/`) ? path : base;
}
