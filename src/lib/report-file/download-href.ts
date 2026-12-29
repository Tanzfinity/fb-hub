import type { REPORT_FORMATS } from "./model";

/** The address of a page's file: its own address, with or without a query, and the format asked for. */
export function downloadHref(href: string, format: (typeof REPORT_FORMATS)[number]): string {
  const at = href.indexOf("?");
  const path = at < 0 ? href : href.slice(0, at);
  const query = new URLSearchParams(at < 0 ? "" : href.slice(at));
  query.set("format", format);
  return `${path}?${query}`;
}
