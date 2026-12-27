import type { ToDoItem } from "./summaries";

/** Pure parts of the staff's cards on a phone. */

/** The to-do card: how many of each, and where it goes (Tasks only when nothing else is due). */
export function toDoCard(
  items: readonly ToDoItem[],
  has: { checklists: boolean; tasks: boolean },
  base: string,
): { total: number; checklists: number | null; tasks: number | null; href: string } {
  const checklists = items.filter((i) => i.kind === "checklist").length;
  const tasks = items.length - checklists;
  return {
    total: items.length,
    checklists: has.checklists ? checklists : null,
    tasks: has.tasks ? tasks : null,
    href: has.checklists && (checklists || !tasks) ? `${base}/checklists` : `${base}/tasks`,
  };
}

type Briefing = { id: string; title: string; requires_ack: boolean };

/**
 * The briefing card: the one to read (those still to confirm come first), how many others, and the
 * page to open. One briefing, or one left to confirm, opens itself, where its button is.
 */
export function briefingCard(
  todays: readonly Briefing[],
  acked: ReadonlyMap<string, unknown>,
  base: string,
): { title: string | null; more: number; toConfirm: number; href: string } {
  const toConfirm = todays.filter((b) => b.requires_ack && !acked.has(b.id));
  const first = toConfirm[0] ?? todays[0];
  const one = todays.length === 1 || toConfirm.length === 1;
  return {
    title: first?.title ?? null,
    more: Math.max(todays.length - 1, 0),
    toConfirm: toConfirm.length,
    href: first && one ? `${base}/briefings/${first.id}` : `${base}/briefings`,
  };
}
