// Taventra Hub · reads the Met Office Global Spot daily reply (GeoJSON) into the rows that
// public.weather_store() takes. Shared by the weather-sync Edge Function and its Vitest tests.
// Fields used per timeSeries entry: time (ISO, midnight UTC of the day), daySignificantWeatherCode
// (else nightSignificantWeatherCode), dayMaxScreenTemperature and nightMinScreenTemperature.
// Anything outside the ranges the database accepts becomes null rather than failing the site.

export type DailyRow = {
  day: string;
  symbol: number | null;
  max: number | null;
  min: number | null;
};

const MAX_DAYS = 8;
const DAY = /^(\d{4}-\d{2}-\d{2})T/;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function symbol(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= -1 && v <= 30 ? v : null;
}

/** One decimal place, halves away from zero (as Postgres round() does). */
function temperature(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v < -60 || v > 60) return null;
  return (Math.sign(v) * Math.round(Math.abs(v) * 10)) / 10;
}

export function parseDaily(reply: unknown): DailyRow[] {
  if (!isObject(reply) || !Array.isArray(reply.features)) return [];
  const feature = reply.features[0];
  if (!isObject(feature) || !isObject(feature.properties)) return [];
  const series = feature.properties.timeSeries;
  if (!Array.isArray(series)) return [];

  const out: DailyRow[] = [];
  const seen = new Set<string>();
  for (const entry of series) {
    if (out.length >= MAX_DAYS) break;
    if (!isObject(entry) || typeof entry.time !== "string") continue;
    const day = DAY.exec(entry.time)?.[1];
    if (!day || Number.isNaN(Date.parse(day)) || seen.has(day)) continue;
    seen.add(day);
    out.push({
      day,
      symbol: symbol(entry.daySignificantWeatherCode) ?? symbol(entry.nightSignificantWeatherCode),
      max: temperature(entry.dayMaxScreenTemperature),
      min: temperature(entry.nightMinScreenTemperature),
    });
  }
  return out;
}
