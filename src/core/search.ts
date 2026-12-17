/**
 * One search (Phase A2): the kinds of record `public.search_workspace` returns, and where each
 * opens. Pure, so the menu, the jump box and tests can share it. The database call itself is in
 * `search-records.ts` (server only).
 */

export const SEARCH_KINDS = [
  "tasks",
  "procedures",
  "checklists",
  "events",
  "maintenance",
  "issues",
  "stock_items",
  "suppliers",
  "audits",
  "treatments",
  "rooms",
  "licences",
] as const;

export type SearchKind = (typeof SEARCH_KINDS)[number];

export type SearchHrefOptions = {
  /** Can open checklist templates (checklists.manage); others go to today's checklists. */
  manageChecklists: boolean;
  /** Stock is on; suppliers otherwise open in Food safety. */
  stock: boolean;
};

export const isSearchKind = (k: string): k is SearchKind =>
  (SEARCH_KINDS as readonly string[]).includes(k);

/** Where a search result opens. Hiding a link is not a control: each page checks access itself. */
export function searchHref(
  kind: SearchKind,
  id: string,
  base: string,
  opts: SearchHrefOptions,
): string {
  const e = encodeURIComponent(id);
  switch (kind) {
    case "tasks":
      return `${base}/tasks/${e}`;
    case "procedures":
      return `${base}/sops/${e}`;
    case "checklists":
      return opts.manageChecklists ? `${base}/checklists/templates/${e}` : `${base}/checklists`;
    case "events":
      return `${base}/events/${e}`;
    case "maintenance":
      return `${base}/maintenance/${e}`;
    case "issues":
      return `${base}/issues/${e}`;
    case "stock_items":
      return `${base}/stock/items/${e}`;
    case "suppliers":
      return opts.stock ? `${base}/stock/suppliers/${e}` : `${base}/food-safety/suppliers/${e}`;
    case "audits":
      return `${base}/audits/templates/${e}`;
    case "treatments":
      return `${base}/spa/treatments`;
    case "rooms":
      return `${base}/housekeeping/rooms/${e}`;
    case "licences":
      return `${base}/regulatory/licences/${e}`;
  }
}
