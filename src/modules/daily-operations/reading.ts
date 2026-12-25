/** What a person typed for a reading, as a number. Null when it is not one, so the page can say so. */
export function parseReading(input: string): number | null {
  const text = input
    .trim()
    .replace(/\s*°\s*C?$/i, "")
    .replace("−", "-")
    .replace(",", ".");
  return /^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(text) ? Number(text) : null;
}
