import { parsePounds, parseRefund } from "./money";

/** Counting a till: the sums, and reading what was typed. An empty box is not zero: the form asks. */

/** The notes that are counted, by their value in pence. */
export const NOTES = ["5000", "2000", "1000", "500"] as const;
export type Note = (typeof NOTES)[number];

export type TypedCount = {
  notes: Record<Note, string>;
  coins: string;
  card: string;
  paidOut: { what: string; amount: string }[];
  reason: string;
};
export type CountPayload = {
  notes: Record<Note, number>;
  coins_pence: number;
  /** null: no slip, so not known. */
  card_pence: number | null;
  reason: string | null;
  paid_out: { what: string; pence: number }[];
  /** How many payments from this till the page said are a bill already. */
  billed?: number;
};
export type Box = Note | "coins" | "card" | "paidOut";

/** What is in the drawer, and what of it was taken. null while a box is empty. */
export function countTotal(c: {
  notes: Record<Note, number | null>;
  coins: number | null;
  float: number;
}): { counted: number | null; takings: number | null } {
  let sum = c.coins;
  for (const note of NOTES) {
    const n = c.notes[note];
    sum = sum === null || n === null ? null : sum + n * Number(note);
  }
  return { counted: sum, takings: sum === null ? null : sum - c.float };
}

/** A whole number of notes; empty is null, and anything else is undefined. */
export function parseNotes(typed: string): number | null | undefined {
  const text = typed.trim();
  return text === "" ? null : /^\d{1,6}$/.test(text) ? Number(text) : undefined;
}

export type ReadCount =
  | { ok: false; wrong: Box }
  /** `payload` is null while boxes are empty and the person has not said there is nothing in them. */
  | { ok: true; empty: Exclude<Box, "paidOut">[]; payload: CountPayload | null };

export function readCount(typed: TypedCount, emptyIsNone = false): ReadCount {
  const empty: Exclude<Box, "paidOut">[] = [];
  const notes = {} as Record<Note, number>;
  for (const note of NOTES) {
    const n = parseNotes(typed.notes[note]);
    if (n === undefined) return { ok: false, wrong: note };
    if (n === null) empty.push(note);
    notes[note] = n ?? 0;
  }
  const coins = parsePounds(typed.coins);
  if (!coins.ok) return { ok: false, wrong: "coins" };
  if (coins.pence === null) empty.push("coins");
  const card = parseRefund(typed.card);
  if (!card.ok) return { ok: false, wrong: "card" };
  if (card.pence === null) empty.push("card");
  const paid: CountPayload["paid_out"] = [];
  for (const line of typed.paidOut) {
    const what = line.what.trim();
    if (!what && !line.amount.trim()) continue;
    const amount = parsePounds(line.amount);
    if (what.length < 2 || !amount.ok || !amount.pence) return { ok: false, wrong: "paidOut" };
    paid.push({ what, pence: amount.pence });
  }
  if (empty.length && !emptyIsNone) return { ok: true, empty, payload: null };
  return {
    ok: true,
    empty,
    payload: {
      notes,
      coins_pence: coins.pence ?? 0,
      card_pence: card.pence,
      reason: typed.reason.trim() || null,
      paid_out: paid,
    },
  };
}

/** What public.fin_my_tills() returns: the person's own counts, and never a sales figure. */
export type MyCount = {
  notes: Record<string, number>;
  coins_pence: number;
  counted_pence: number;
  float_pence: number;
  card_pence: number | null;
  reason: string | null;
  handed_in_at: string;
  paid_out: { what: string; pence: number }[];
};
export type MyTill = {
  id: string;
  name: string;
  float_pence: number;
  /** Cash on the till report with the float. Only where the business shows it while somebody counts, and once the report is typed. */
  expected_pence?: number;
  /** By anybody. */
  counted: boolean;
  /** How many payments from this till are a bill already, by whoever counted: they are not listed again. */
  billed: number;
  mine: MyCount | null;
};
export type MyTills = {
  /** The trading day that is running: until the business's end of day it is still yesterday. */
  today: string;
  day: string;
  properties: { id: string; name: string; closed: boolean; tills: MyTill[] }[];
};
