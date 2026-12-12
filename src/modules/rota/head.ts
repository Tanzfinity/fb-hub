/**
 * Small pieces of the rota page head (FINAL-rota board, owner 12/12/2026): the line under the
 * title, the department pills and the week's publish state. Pure, so server and client share them.
 */

/** "Week of 14/12/2026 · Oakmere Brasserie · Draft" (the status is left out when there is none). */
export function rotaHeadLine(parts: { week: string; site: string; status: string | null }) {
  return [parts.week, parts.site, parts.status].filter(Boolean).join(" · ");
}

/**
 * The department filter after tapping a pill: from "all", only that department; otherwise the
 * pill is added or removed, and an empty choice is "all" again. "none" is the no-department pill.
 */
export function pillParam(f: { all: boolean; ids: string[]; none: boolean }, id: string) {
  const ids = f.all ? [] : f.ids;
  let none = f.all ? false : f.none;
  let next = ids;
  if (id === "none") none = !none;
  else next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
  const parts = [...next, ...(none ? ["none"] : [])];
  return parts.length ? parts.join(",") : "all";
}

export type WeekState = "published" | "changed" | "draft" | "empty";

/** Where the week stands: all published, published with edits, only drafts, or nothing yet. */
export function weekState(pub: {
  drafts: number;
  changed: number;
  removed: number;
  published: number;
}): WeekState {
  const toPublish = pub.drafts + pub.changed + pub.removed;
  if (toPublish === 0) return pub.published ? "published" : "empty";
  return pub.published + pub.changed > 0 || pub.removed > 0 ? "changed" : "draft";
}

/** A department row's figures: its name, how many people and their hours (one decimal). */
export function groupLine(name: string, people: number, hours: number) {
  return { name, people, hours: Math.round(hours * 10) / 10 };
}

/** A shift box shows only its time; its title and accessible name add the job, department and state. */
export function shiftName(time: string, details: (string | null | undefined)[]) {
  return [time, ...details.filter(Boolean)].join(", ");
}
