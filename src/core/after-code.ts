import { safeNextPath } from "@/lib/utils";

/** Addresses inside a business that give a file or data, not a page (after-code.test.ts checks the list). */
const NOT_A_PAGE = /^(needs|tab-counts|(.+\/)?([a-z]+-)?export|(.+\/)?download)$/;

/**
 * Where the code page goes once the code is right: the page asked for, when it is a safe address
 * on this site. A download would start and leave the code page on the screen, and a data address
 * would show raw data, so those become the business's home.
 */
export function afterCodePath(asked: unknown): string {
  const path = safeNextPath(asked);
  const { pathname } = new URL(path, "http://internal.invalid");
  if (/^\/(api|auth|verify)(\/|$)/.test(pathname)) return "/app";
  const [, slug, rest] = /^\/app\/([^/]+)\/(.+?)\/*$/.exec(pathname) ?? [];
  if (!rest) return path;
  let inside = rest;
  try {
    inside = decodeURIComponent(rest);
  } catch {
    // Not a valid encoding: no route of ours, so leave it to "Page not found".
  }
  return NOT_A_PAGE.test(inside) ? `/app/${slug}` : path;
}
