import { formatPence } from "@/core/money";

/** A bill beside its delivery. Pure; the database works out the same amounts and is what counts (fin_bill_checks). */

/** Quantities as decimals and prices in pence, as text: prices have up to four decimals of a penny. */
export type CheckLine = {
  /** Null without an order. */
  ordered: string | null;
  /** The price it was ordered at, or the usual one without an order. */
  price: string;
  arrived: string;
  billed: string;
  billedPrice: string;
};
export type Checked = {
  ordered: number | null;
  arrived: number;
  billed: number;
  /** Billed and not arrived, at the price on the bill. Below zero: more arrived than was billed. */
  short: number;
  /** The price on the bill beside the expected one, for what arrived. */
  dearer: number;
  difference: number;
};

const [ZERO, TWO, SCALE] = [0, 2, 10_000].map(BigInt);
/** "12.5" as ten-thousandths; null for anything that is not an amount yet. */
function exact(v: string): bigint | null {
  const m = /^(\d{1,9})(?:\.(\d{1,4})\d*)?$/.exec(v.trim());
  return m ? BigInt(m[1]) * SCALE + BigInt((m[2] ?? "").padEnd(4, "0")) : null;
}
/** Halves go away from zero, as in the database. */
function divide(a: bigint, b: bigint): number {
  const q = ((a < ZERO ? -a : a) * TWO + b) / (b * TWO);
  return Number(a < ZERO ? -q : q);
}
const times = (q: bigint, p: bigint) => divide(q * p, SCALE * SCALE);

function checkLine(l: CheckLine): Checked | null {
  const [price, arrived, billed, at] = [l.price, l.arrived, l.billed, l.billedPrice].map(exact);
  if (price === null || arrived === null || !billed || at === null) return null;
  const ordered = l.ordered === null ? null : exact(l.ordered);
  const net = times(billed, at);
  const expected = times(arrived, price);
  const short = divide(BigInt(net) * (billed - arrived), billed);
  return {
    ordered: ordered === null ? null : times(ordered, price),
    arrived: expected,
    billed: net,
    short,
    dearer: net - expected - short,
    difference: net - expected,
  };
}

/** Each line, or null where a figure is not typed yet, and their total. */
export function checkBill(rows: CheckLine[]): {
  lines: (Checked | null)[];
  total: Checked;
  /** What the bill has to be for these lines: a bill can be rounded by line or in total (private.fin_lines_total). */
  least: number;
} {
  const lines = rows.map(checkLine);
  const whole = rows.reduce(
    (a, r, i) => (lines[i] ? a + exact(r.billed)! * exact(r.billedPrice)! : a),
    ZERO,
  );
  const known = lines.filter((l) => l !== null);
  const sum = (key: "arrived" | "billed" | "short" | "dearer" | "difference") =>
    known.reduce((a, l) => a + l[key], 0);
  return {
    lines,
    least: Math.min(sum("billed"), divide(whole, SCALE * SCALE)),
    total: {
      ordered: known.some((l) => l.ordered !== null)
        ? known.reduce((a, l) => a + (l.ordered ?? 0), 0)
        : null,
      arrived: sum("arrived"),
      billed: sum("billed"),
      short: sum("short"),
      dearer: sum("dearer"),
      difference: sum("difference"),
    },
  };
}

/** A price of one unit: "£6.50", and with its part-pennies where it has them, "£0.004". */
export function unitPrice(pence: string): string {
  const v = exact(pence) ?? ZERO;
  const part = (v % SCALE).toString().padStart(4, "0").replace(/0+$/, "");
  const whole = formatPence(Number(v / SCALE));
  return part ? `${whole}${part}` : whole;
}

/** Pounds as typed, in pence as text with up to four decimals; null when it is not a price. */
export function unitPounds(typed: string): string | null {
  const m = /^(\d{1,7})(?:\.(\d{1,6}))?$/.exec(typed.replace(/[£,\s]/g, ""));
  if (!m) return null;
  const digits = (m[2] ?? "").padEnd(6, "0");
  const whole = `${m[1]}${digits.slice(0, 2)}`.replace(/^0+(?=\d)/, "");
  const part = digits.slice(2).replace(/0+$/, "");
  return part ? `${whole}.${part}` : whole;
}

export type Claim = {
  id: string;
  part: "short" | "price";
  pence: number;
  asked_on?: string;
  /** The credit note that closed it. */
  joined?: string | null;
  /** Why nobody asks any more. */
  dropped?: string | null;
  dropped_in?: string | null;
};
type Decided = {
  line_id: string;
  short_pence: number;
  price_pence: number;
  decision: string | null;
  claims: Claim[];
};
export type Difference<T> = { line: T; part: "short" | "price"; pence: number; claim?: Claim };

/** What a person is asked about: billed too much by more than `askOver`, and anything that was decided already. */
export function differences<T extends Decided>(rows: T[], askOver: number): Difference<T>[] {
  return rows.flatMap((line) =>
    (["short", "price"] as const).flatMap((part) => {
      const all = part === "short" ? line.short_pence : line.price_pence;
      const claims = line.claims.filter((c) => c.part === part);
      // A credit can come in part: what is not in yet is what there is to do.
      const claim = claims.find((c) => !c.joined) ?? claims[0];
      const back = claims.reduce((a, c) => (c !== claim && c.joined ? a + c.pence : a), 0);
      const pence = all - back;
      const asked = pence > askOver || !!claim || (part === "price" && line.decision !== null);
      return pence > 0 && asked ? [{ line, part, pence, claim }] : [];
    }),
  );
}

/** Whatever the spaces and capitals, as private.fin_same_words(). */
const words = (v: string) => v.replace(/\s/g, "").toLowerCase();

/** What a bill of this supplier and property can be for. A delivery without a supplier can be anybody's. */
export const joinable = <T extends { supplier: string | null; location_id: string }>(
  rows: T[],
  supplier: string,
  place: string,
): T[] =>
  words(supplier) && place
    ? rows.filter(
        (r) =>
          r.location_id === place && (r.supplier === null || words(r.supplier) === words(supplier)),
      )
    : [];

const QUANTITY = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 3 });
/** "18.000" from the database as "18". */
export const quantityWords = (q: string | number) => QUANTITY.format(Number(q));

/** What the bill costs the business now: not what was billed and never came, unless nobody asks for it back. */
export function costOf(net: number, rows: Decided[]): number {
  return rows.reduce((sum, l) => {
    const dropped = l.claims.reduce(
      (a, c) => (c.part === "short" && c.dropped ? a + c.pence : a),
      0,
    );
    return sum - Math.max(0, l.short_pence - dropped);
  }, net);
}
