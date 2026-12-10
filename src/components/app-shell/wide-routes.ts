/**
 * Workspace pages that use the full width beside the sidebar. Everything else keeps the
 * 1280 px column (ordinary forms, lists and content read badly when stretched). Only genuinely
 * data-dense boards and tables belong here; each entry says why. Paths are relative to
 * `/app/<orgSlug>`. `exact` means the page itself only, not its sub-pages (which are forms
 * and detail pages that keep the cap).
 */
const WIDE: { path: string; exact: boolean; why: string }[] = [
  {
    path: "/rota",
    exact: true,
    why: "The rota board: a week of days by every person, with shift blocks",
  },
  { path: "/rota/range", exact: false, why: "Date-range rota: many days side by side" },
  {
    path: "/rota/timesheets",
    exact: false,
    why: "Timesheets: one row per person with a column per day and totals",
  },
  {
    path: "/allergens/chart",
    exact: false,
    why: "Allergen chart: dishes down the side, fourteen allergens across",
  },
  {
    path: "/reports",
    exact: false,
    why: "Reports: the hub's cards across the screen, and wide report tables (owner, 10/12/2026)",
  },
  { path: "/staff/reports", exact: false, why: "Staff reports: wide tables of people and figures" },
];

/** True when `pathname` (e.g. `/app/oakmere/rota`) is a data-dense page that may use the full width. */
export function isWideRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const match = /^\/app\/[^/]+(\/.*)?$/.exec(pathname);
  if (!match) return false;
  const rest = (match[1] ?? "").replace(/\/+$/, "");
  return WIDE.some((r) =>
    r.exact ? rest === r.path : rest === r.path || rest.startsWith(`${r.path}/`),
  );
}
