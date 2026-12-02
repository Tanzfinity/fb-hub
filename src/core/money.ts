/** Money helpers. Amounts are stored as integer pence (GBP). */

const GBP = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

/** 1234 → "£12.34". */
export function formatPence(pence: number): string {
  return GBP.format(pence / 100);
}

/**
 * Parses what a person types ("12.50", "£12.5", "30,000") into pence.
 * Returns null for anything that is not a positive amount with at most 2 decimals.
 */
export function poundsToPence(input: string): number | null {
  const clean = input.replace(/[£,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [whole, frac = ""] = clean.split(".");
  const pence = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(pence) && pence > 0 ? pence : null;
}
