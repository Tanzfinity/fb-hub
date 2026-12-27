/** Typed amounts in Finance. Whole pence without VAT; the database accepts up to £1,000,000,000. */
export const MAX_PENCE = 100_000_000_000;

export type Parsed = { ok: true; pence: number | null } | { ok: false };

/**
 * What a person typed, in pence. Empty is null ("not entered") and £0 is an amount: the two are never mixed.
 * Commas or spaces only where thousands go, so "12,50" and "12 50" are refused, not read as £1,250.
 */
export function parsePounds(typed: string | null | undefined): Parsed {
  const text = (typed ?? "").trim().replace(/^£\s*/, "");
  if (text === "") return (typed ?? "").includes("£") ? { ok: false } : { ok: true, pence: null };
  const match = /^(\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:\s\d{3})+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return { ok: false };
  const pence =
    Number(match[1].replace(/[,\s]/g, "")) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return pence <= MAX_PENCE ? { ok: true, pence } : { ok: false };
}

/** An amount that may be below zero: "-12.50" where more was refunded than sold. A minus alone is no amount. */
export function parseRefund(typed: string | null | undefined): Parsed {
  const text = (typed ?? "").trim();
  if (!/^[-\u2212]/.test(text)) return parsePounds(text);
  const read = parsePounds(text.slice(1));
  if (!read.ok || read.pence === null) return { ok: false };
  return { ok: true, pence: read.pence ? -read.pence : 0 };
}

/** The value of an amount box: "1240.50", "-12.50", empty when nothing is entered. */
export function penceToInput(pence: number | null): string {
  if (pence === null) return "";
  const whole = Math.abs(pence);
  return `${pence < 0 ? "-" : ""}${Math.floor(whole / 100)}.${String(whole % 100).padStart(2, "0")}`;
}

/** A per cent that a person typed ("4", "2.5", "71.25%") in hundredths; empty is null. */
export function parsePercent(
  typed: string | null | undefined,
): { ok: true; bp: number | null } | { ok: false } {
  const text = (typed ?? "").trim().replace(/\s*%$/, "");
  if (text === "") return (typed ?? "").includes("%") ? { ok: false } : { ok: true, bp: null };
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return { ok: false };
  const bp = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return bp <= 10_000 ? { ok: true, bp } : { ok: false };
}
export const bpToInput = (bp: number | null) => (bp === null ? "" : String(bp / 100));
