// Taventra Hub · Met Office weather helpers (rota plan Stage D).
// Forecast rows come from public.weather_forecasts, written by the weather-sync Edge Function.
// Codes are the Met Office significant weather codes -1 to 30 (Global Spot) [A: confirm on the
// first live run]. Labels live in messages under weather.kinds.

export const WEATHER_KINDS = [
  "clearNight",
  "sunny",
  "partlyCloudyNight",
  "partlyCloudy",
  "mist",
  "fog",
  "cloudy",
  "overcast",
  "lightShower",
  "drizzle",
  "lightRain",
  "heavyShower",
  "heavyRain",
  "sleet",
  "hail",
  "lightSnow",
  "heavySnow",
  "thunder",
] as const;
export type WeatherKind = (typeof WEATHER_KINDS)[number];

// Index = code + 1 (code -1 is "trace rain").
const BY_CODE: readonly WeatherKind[] = [
  "drizzle", // -1 trace rain
  "clearNight", // 0
  "sunny", // 1
  "partlyCloudyNight", // 2
  "partlyCloudy", // 3
  "cloudy", // 4 not used by the Met Office
  "mist", // 5
  "fog", // 6
  "cloudy", // 7
  "overcast", // 8
  "lightShower", // 9 night
  "lightShower", // 10 day
  "drizzle", // 11
  "lightRain", // 12
  "heavyShower", // 13 night
  "heavyShower", // 14 day
  "heavyRain", // 15
  "sleet", // 16 shower night
  "sleet", // 17 shower day
  "sleet", // 18
  "hail", // 19 shower night
  "hail", // 20 shower day
  "hail", // 21
  "lightSnow", // 22 shower night
  "lightSnow", // 23 shower day
  "lightSnow", // 24
  "heavySnow", // 25 shower night
  "heavySnow", // 26 shower day
  "heavySnow", // 27
  "thunder", // 28 shower night
  "thunder", // 29 shower day
  "thunder", // 30
];

export function weatherSymbol(code: number | null | undefined): WeatherKind | null {
  if (typeof code !== "number" || !Number.isInteger(code) || code < -1 || code > 30) return null;
  return BY_CODE[code + 1];
}

export type ForecastRow = {
  day: string;
  symbol_code: number | null;
  max_c: number | string | null;
  min_c: number | string | null;
};
export type DayWeather = { symbol: WeatherKind | null; max: number | null; min: number | null };

/** Whole degrees, halves away from zero, never -0. */
function degrees(v: number | string | null): number | null {
  if (v === null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return null;
  const r = Math.sign(n) * Math.round(Math.abs(n));
  return r === 0 ? 0 : r;
}

export function dayWeather(rows: readonly ForecastRow[], day: string): DayWeather | null {
  const row = rows.find((r) => r.day === day);
  if (!row) return null;
  const out = {
    symbol: weatherSymbol(row.symbol_code),
    max: degrees(row.max_c),
    min: degrees(row.min_c),
  };
  return out.symbol === null && out.max === null && out.min === null ? null : out;
}
