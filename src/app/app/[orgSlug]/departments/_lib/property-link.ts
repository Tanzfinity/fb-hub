/**
 * The rota, diary, stock and other pages show the property chosen in the header, so a link to
 * them from a department at another property goes through `/departments/<id>/open`, which
 * switches to the department's own property first. Pure address rules, shared by both ends.
 */

/** The address that switches to `locationId`, then goes on to `to`. */
export function viaProperty(base: string, deptId: string, locationId: string, to: string): string {
  return `${base}/departments/${deptId}/open?${new URLSearchParams({ at: locationId, to })}`;
}

/**
 * `to` as a page of this business on this site, or null. Only a path under the workspace is
 * accepted: never another site, another business or the switching address itself.
 */
export function safeTarget(base: string, to: string | null): string | null {
  if (!to || !to.startsWith(`${base}/`)) return null;
  const site = "https://site.invalid";
  let url: URL;
  try {
    url = new URL(to, site);
  } catch {
    return null;
  }
  // After "..", backslashes and the like are worked out.
  if (url.origin !== site || !url.pathname.startsWith(`${base}/`)) return null;
  if (/^\/departments\/[^/]+\/open\/?$/.test(url.pathname.slice(base.length))) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * The address a link must have as it is used, or null to leave the click alone: links that go
 * elsewhere, and the click that dragging a booking leaves behind (`dragged`), which is not a
 * click on the link at all. A link already rewritten keeps its address: it still has to reach
 * the browser rather than the in-app router, which knows only the old one.
 */
export function linkAddress(
  at: { base: string; deptId: string; locationId: string },
  href: string | null,
  dragged: boolean,
): string | null {
  if (dragged) return null;
  if (href?.startsWith(`${at.base}/departments/${at.deptId}/open?`)) return href;
  const to = safeTarget(at.base, href);
  return to && viaProperty(at.base, at.deptId, at.locationId, to);
}
