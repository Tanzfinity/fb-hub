import { describe, expect, it } from "vitest";
import { parseDaily } from "./parse";

// Shape of the Met Office Global Spot daily reply (GeoJSON, one feature per point).
const sample = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [-0.1276, 51.5072, 11] },
      properties: {
        requestPointDistance: 120.5,
        modelRunDate: "2026-12-14T09:00Z",
        timeSeries: [
          {
            time: "2026-12-13T00:00Z",
            nightMinScreenTemperature: 2.9,
            nightSignificantWeatherCode: 2,
          },
          {
            time: "2026-12-14T00:00Z",
            dayMaxScreenTemperature: 9.4,
            nightMinScreenTemperature: 3.6,
            daySignificantWeatherCode: 7,
            nightSignificantWeatherCode: 12,
          },
          {
            time: "2026-12-15T00:00Z",
            dayMaxScreenTemperature: 7.04,
            nightMinScreenTemperature: -1.25,
            daySignificantWeatherCode: 15,
          },
        ],
      },
    },
  ],
};

describe("parseDaily (Met Office Global Spot daily reply)", () => {
  it("reads one entry per day: day symbol, day max and night min", () => {
    expect(parseDaily(sample)).toEqual([
      { day: "2026-12-13", symbol: 2, max: null, min: 2.9, wind: null, gust: null },
      { day: "2026-12-14", symbol: 7, max: 9.4, min: 3.6, wind: null, gust: null },
      { day: "2026-12-15", symbol: 15, max: 7, min: -1.3, wind: null, gust: null },
    ]);
  });

  it("drops values outside the ranges the database accepts", () => {
    const bad = {
      features: [
        {
          properties: {
            timeSeries: [
              {
                time: "2026-12-14T00:00Z",
                daySignificantWeatherCode: 31,
                dayMaxScreenTemperature: 99,
              },
              {
                time: "2026-12-15T00:00Z",
                daySignificantWeatherCode: 4.5,
                nightMinScreenTemperature: "3",
              },
            ],
          },
        },
      ],
    };
    expect(parseDaily(bad)).toEqual([
      { day: "2026-12-14", symbol: null, max: null, min: null, wind: null, gust: null },
      { day: "2026-12-15", symbol: null, max: null, min: null, wind: null, gust: null },
    ]);
  });

  it("skips entries without a valid date, keeps the first of a repeated day and at most 8 days", () => {
    const days = Array.from({ length: 12 }, (_, i) => ({
      time: `2026-12-${String(10 + i).padStart(2, "0")}T00:00Z`,
      daySignificantWeatherCode: 1,
    }));
    const reply = {
      features: [
        {
          properties: {
            timeSeries: [{ time: "nonsense" }, { daySignificantWeatherCode: 1 }, ...days, days[0]],
          },
        },
      ],
    };
    const out = parseDaily(reply);
    expect(out).toHaveLength(8);
    expect(out[0].day).toBe("2026-12-10");
    expect(new Set(out.map((d) => d.day)).size).toBe(8);
  });

  it("returns nothing for a reply that is not the expected shape", () => {
    expect(parseDaily(null)).toEqual([]);
    expect(parseDaily({})).toEqual([]);
    expect(parseDaily({ features: [{}] })).toEqual([]);
    expect(parseDaily("text")).toEqual([]);
  });
});

describe("parseDaily wind (owner, 12/12/2026)", () => {
  it("reads midday wind speed and the strongest gust in m/s and gives whole mph", () => {
    const reply = {
      features: [
        {
          properties: {
            timeSeries: [
              {
                time: "2026-12-14T00:00Z",
                daySignificantWeatherCode: 7,
                midday10MWindSpeed: 8.05,
                max10mWindGust: 18.3,
              },
              { time: "2026-12-15T00:00Z", midday10MWindSpeed: 4, midday10MWindGust: 9 },
              { time: "2026-12-16T00:00Z", midday10MWindSpeed: -1, max10mWindGust: 500 },
            ],
          },
        },
      ],
    };
    expect(parseDaily(reply).map((d) => [d.wind, d.gust])).toEqual([
      [18, 41],
      [9, 20],
      [null, null],
    ]);
  });
});
