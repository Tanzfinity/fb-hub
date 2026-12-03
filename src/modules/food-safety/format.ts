/**
 * Parses a temperature typed by a person: "3.5", "-18", "3,5", " 63 °C".
 * Returns a number rounded to one decimal place, or null if it is not a
 * plausible reading (-50°C to 150°C).
 */
export function parseTemperature(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value)
    .replace(/°\s*c?$/i, "")
    .replace(/c$/i, "")
    .trim()
    .replace(",", ".")
    .replace(/[−–]/g, "-");
  if (!/^-?\d{1,3}(\.\d+)?$/.test(text)) return null;
  const n = Math.round(Number(text) * 10) / 10;
  if (!Number.isFinite(n) || n < -50 || n > 150) return null;
  return n;
}

/** Same rule as the database: inside the limits, with either limit optional. */
export function isInRange(reading: number, min: number | null, max: number | null): boolean {
  return (min === null || reading >= min) && (max === null || reading <= max);
}

/** "0°C to 5°C", "5°C or below", "63°C or above", or "" with no limits. */
export function describeLimits(
  min: number | null,
  max: number | null,
  words: { range: string; below: string; above: string },
): string {
  const fmt = (n: number) => `${formatCelsius(n)}`;
  if (min !== null && max !== null)
    return words.range.replace("{min}", fmt(min)).replace("{max}", fmt(max));
  if (max !== null) return words.below.replace("{max}", fmt(max));
  if (min !== null) return words.above.replace("{min}", fmt(min));
  return "";
}

/** 3.5 → "3.5°C", -18 → "−18°C" (true minus sign, one decimal only when needed). */
export function formatCelsius(n: number | string | null | undefined): string {
  if (n === null || n === undefined || n === "") return "";
  const v = Number(n);
  if (!Number.isFinite(v)) return "";
  const text = Number.isInteger(v) ? String(Math.abs(v)) : Math.abs(v).toFixed(1);
  return `${v < 0 ? "−" : ""}${text}°C`;
}

/** Monday of the ISO week containing a YYYY-MM-DD date. */
export function weekStart(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const offset = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - offset);
  return d.toISOString().slice(0, 10);
}

/** Days between two YYYY-MM-DD dates (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round(
    (Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / (24 * 3600 * 1000),
  );
}
