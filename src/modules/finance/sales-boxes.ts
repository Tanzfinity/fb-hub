import { parsePounds } from "./money";

/** One box of the monthly sales form beside what is saved. All three are written as an amount box shows them. */
export type SalesBox = {
  text: string;
  /** The saved amount that this person has in front of them: the database refuses a save when another one is there. */
  was: string;
  /** Saved by somebody else while this person was typing; shown beside the box. "" is an amount taken away. */
  newer: string | null;
};
export const boxOf = (saved: string): SalesBox => ({ text: saved, was: saved, newer: null });

const same = (typed: string, saved: string) => {
  const a = parsePounds(typed);
  const b = parsePounds(saved);
  return a.ok && b.ok && a.pence === b.pence;
};

/** The page brings another saved amount. Typed words stay; from then on they are compared with the new amount. */
export function serverBox(box: SalesBox, saved: string): SalesBox {
  if (saved === box.was) return box;
  if (box.text === box.was || same(box.text, box.was) || same(box.text, saved)) return boxOf(saved);
  return { text: box.text, was: saved, newer: saved };
}

/** This form saved the box. What was typed while it was saving stays. */
export const savedBox = (box: SalesBox, saved: string): SalesBox =>
  same(box.text, saved) ? boxOf(saved) : { text: box.text, was: saved, newer: null };
