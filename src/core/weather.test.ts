import { describe, expect, it } from "vitest";
import { dayWeather, weatherSymbol, WEATHER_KINDS } from "./weather";
import messages from "@/messages/en-GB.json";

describe("weatherSymbol (Met Office significant weather codes)", () => {
  it("maps every code from -1 to 30 to one of our symbols", () => {
    for (let code = -1; code <= 30; code++) {
      expect(WEATHER_KINDS).toContain(weatherSymbol(code));
    }
  });
  it("maps the well-known codes as the Met Office describes them", () => {
    expect(weatherSymbol(0)).toBe("clearNight");
    expect(weatherSymbol(1)).toBe("sunny");
    expect(weatherSymbol(3)).toBe("partlyCloudy");
    expect(weatherSymbol(6)).toBe("fog");
    expect(weatherSymbol(7)).toBe("cloudy");
    expect(weatherSymbol(15)).toBe("heavyRain");
    expect(weatherSymbol(27)).toBe("heavySnow");
    expect(weatherSymbol(30)).toBe("thunder");
  });
  it("returns null for unknown or missing codes", () => {
    expect(weatherSymbol(31)).toBeNull();
    expect(weatherSymbol(-2)).toBeNull();
    expect(weatherSymbol(2.5)).toBeNull();
    expect(weatherSymbol(null)).toBeNull();
  });
  it("every symbol has a label in the messages", () => {
    const kinds = (messages as { weather: { kinds: Record<string, string> } }).weather.kinds;
    for (const k of WEATHER_KINDS) expect(kinds[k]).toBeTruthy();
  });
});

describe("dayWeather", () => {
  const rows = [
    { day: "2026-12-14", symbol_code: 7, max_c: 9.4, min_c: 3.6 },
    { day: "2026-12-15", symbol_code: null, max_c: -0.5, min_c: -4.5 },
    { day: "2026-12-16", symbol_code: null, max_c: null, min_c: null },
  ];
  it("rounds to whole degrees and gives the symbol", () => {
    expect(dayWeather(rows, "2026-12-14")).toEqual({ symbol: "cloudy", max: 9, min: 4 });
  });
  it("rounds halves away from zero and never shows minus zero", () => {
    expect(dayWeather(rows, "2026-12-15")).toEqual({ symbol: null, max: -1, min: -5 });
    expect(
      dayWeather([{ day: "2026-12-17", symbol_code: 1, max_c: -0.4, min_c: 0.4 }], "2026-12-17"),
    ).toEqual({ symbol: "sunny", max: 0, min: 0 });
  });
  it("a missing day, or a day with nothing in it, is null (No data)", () => {
    expect(dayWeather(rows, "2026-12-20")).toBeNull();
    expect(dayWeather(rows, "2026-12-16")).toBeNull();
    expect(dayWeather([], "2026-12-14")).toBeNull();
  });
  it("reads numbers sent as strings (Postgres numeric)", () => {
    expect(
      dayWeather(
        [{ day: "2026-12-14", symbol_code: 12, max_c: "8.6", min_c: "2.2" }],
        "2026-12-14",
      ),
    ).toEqual({ symbol: "lightRain", max: 9, min: 2 });
  });
});

describe("dayWeather wind (owner, 12/12/2026)", () => {
  const row = (wind_mph: number | null, gust_mph: number | null) => [
    { day: "2026-12-14", symbol_code: 7, max_c: 9, min_c: 4, wind_mph, gust_mph },
  ];
  it("is windy when gusts reach 40 mph or the wind reaches 25 mph", () => {
    expect(dayWeather(row(18, 40), "2026-12-14")?.windy).toEqual({ wind: 18, gust: 40 });
    expect(dayWeather(row(25, null), "2026-12-14")?.windy).toEqual({ wind: 25, gust: null });
  });
  it("is not windy below both limits or without wind data", () => {
    expect(dayWeather(row(24, 39), "2026-12-14")?.windy).toBeUndefined();
    expect(dayWeather(row(null, null), "2026-12-14")?.windy).toBeUndefined();
    expect(
      dayWeather([{ day: "2026-12-14", symbol_code: 7, max_c: 9, min_c: 4 }], "2026-12-14"),
    ).toEqual({ symbol: "cloudy", max: 9, min: 4 });
  });
  it("has a label for windy days", () => {
    expect(messages.weather.windGusts).toBe("Windy, gusts {gust} mph.");
    expect(messages.weather.windSpeed).toBe("Windy, wind {wind} mph.");
  });
});
