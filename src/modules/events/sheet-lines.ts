/** Function sheet line drafts: pure helpers shared by the sheet and template editors. */
import type { DietaryNeed, SheetLine, SheetSection } from "./constants";

export type LineDraft = {
  key: number;
  /** Present for lines already saved (lets the database keep a priced line's price). */
  id?: string;
  /** True when the line carries a price the editor cannot see. */
  priced?: boolean;
  section: SheetSection;
  at_time: string;
  description: string;
  quantity: string;
  price: string;
  notes: string;
};

export type LineProblem = { code: "quantity" | "price" | "pricedDescription"; line: string };

export type LinePayload = {
  /** Sent for saved lines: the database recognises them (and keeps a priced line's price). */
  id?: string;
  section: SheetSection;
  at_time: string | null;
  description: string;
  quantity: number | null;
  unit_price_pence: number | null;
  notes: string | null;
};

const MONEY = /^\d{1,6}(\.\d{1,2})?$/;
const WHOLE = /^\d{1,6}$/;

/** Pounds typed in a form to pence: null when empty, NaN when not a valid amount. */
export function toPence(value: string): number | null {
  const v = value.trim().replace(/^£/, "").replace(/,/g, "");
  if (v === "") return null;
  if (!MONEY.test(v)) return Number.NaN;
  const [whole, frac = ""] = v.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

/** Whole number from a form field: null when empty, NaN when not a whole number. */
export function toWhole(value: string): number | null {
  const v = value.trim().replace(/,/g, "");
  if (v === "") return null;
  return WHOLE.test(v) ? Number(v) : Number.NaN;
}

/** Moves one item by `by` places; returns the same list when it would fall off either end. */
export function move<T>(list: T[], index: number, by: number): T[] {
  const to = index + by;
  if (to < 0 || to >= list.length) return list;
  const copy = [...list];
  [copy[index], copy[to]] = [copy[to], copy[index]];
  return copy;
}

/** Saved lines as editable drafts, keyed 1..n. */
export function linesToDrafts(lines: SheetLine[]): LineDraft[] {
  return lines.map((l, i) => ({
    key: i + 1,
    id: l.id,
    priced: l.priced,
    section: l.section,
    at_time: l.at_time ?? "",
    description: l.description,
    quantity: l.quantity === null ? "" : String(l.quantity),
    price: l.unit_price_pence === null ? "" : (l.unit_price_pence / 100).toFixed(2),
    notes: l.notes ?? "",
  }));
}

/**
 * Lines to save (those without a description are dropped) and any values that are not valid.
 * With `lockPriced` (sheet writers), clearing a priced line's description is a problem rather
 * than a silent removal the database would refuse; `line` is then the line's number.
 */
export function draftsToPayload(
  drafts: LineDraft[],
  options: { lockPriced?: boolean } = {},
): {
  lines: LinePayload[];
  problems: LineProblem[];
} {
  const problems: LineProblem[] = [];
  drafts.forEach((l, i) => {
    if (isLineLocked(l, options.lockPriced ?? false) && l.description.trim() === "") {
      problems.push({ code: "pricedDescription", line: String(i + 1) });
    }
  });
  const lines = drafts
    .filter((l) => l.description.trim() !== "")
    .map((l) => {
      const quantity = toWhole(l.quantity);
      const price = toPence(l.price);
      if (Number.isNaN(quantity)) problems.push({ code: "quantity", line: l.description });
      if (Number.isNaN(price)) problems.push({ code: "price", line: l.description });
      return {
        ...(l.id ? { id: l.id } : {}),
        section: l.section,
        at_time: l.at_time || null,
        description: l.description.trim(),
        quantity: Number.isNaN(quantity) ? null : quantity,
        unit_price_pence: Number.isNaN(price) ? null : price,
        notes: l.notes.trim() || null,
      };
    });
  return { lines, problems };
}

/** A priced line a non-manager cannot delete or re-quantify (the database enforces it too). */
export function isLineLocked(line: Pick<LineDraft, "priced">, lockPriced: boolean): boolean {
  return lockPriced && line.priced === true;
}

/** Key for the next added line. */
export function nextLineKey(drafts: LineDraft[]): number {
  return drafts.reduce((max, l) => Math.max(max, l.key), 0) + 1;
}

/**
 * What the sheet editor page shows. A failed load must never show an empty editor: saving it
 * would send no lines and the database would delete every stored line.
 */
export function editorView(state: {
  loadFailed: boolean;
  closed: boolean;
}): "error" | "closed" | "editor" {
  if (state.loadFailed) return "error";
  return state.closed ? "closed" : "editor";
}

/** Each saved line as the page showed it, by id: a save is refused when a colleague changed one since. */
export function seenLines(lines: readonly SheetLine[]): string {
  return JSON.stringify(
    Object.fromEntries(
      lines.map((l) => [
        l.id,
        [l.section, l.at_time, l.description, l.quantity, l.notes, l.unit_price_pence],
      ]),
    ),
  );
}

/** The dietary needs as the page showed them: a save is refused when a colleague changed them since. */
export function seenDietary(needs: readonly DietaryNeed[]): string {
  return JSON.stringify(needs.map((d) => [d.guest_label, d.guests, d.requirement, d.allergens]));
}
