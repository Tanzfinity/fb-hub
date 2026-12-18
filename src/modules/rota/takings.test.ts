import { describe, expect, it } from "vitest";
import { byDay, parsePounds, sourceLabel, streamsToShow, type SalesDay } from "./takings";

const row = (over: Partial<SalesDay>): SalesDay => ({
  location_id: "L1",
  day: "2026-12-14",
  stream: "food_drink",
  net_pence: 100,
  covers: null,
  transactions: null,
  sources: ["manual"],
  typed_ignored: false,
  ...over,
});

describe("sourceLabel", () => {
  it("says typed in when only a person entered it", () => {
    expect(sourceLabel(["manual"])).toEqual({ kind: "typed" });
  });
  it("names the real systems, ignoring a typed figure set aside", () => {
    expect(sourceLabel(["manual", "square", "rezlynx"])).toEqual({
      kind: "system",
      providers: ["rezlynx", "square"],
    });
  });
  it("calls test providers practice data, never a real till", () => {
    expect(sourceLabel(["mock_epos"])).toEqual({ kind: "practice", providers: ["mock_epos"] });
  });
  it("a real system beside a test one is still a real system", () => {
    expect(sourceLabel(["mock_epos", "square"])).toEqual({
      kind: "system",
      providers: ["square"],
    });
  });
});

describe("parsePounds", () => {
  it("reads pounds and pence, with £ and commas", () => {
    expect(parsePounds("£1,234.5")).toBe(123450);
    expect(parsePounds("12")).toBe(1200);
  });
  it("allows a closed day of zero", () => {
    expect(parsePounds("0")).toBe(0);
    expect(parsePounds("0.00")).toBe(0);
  });
  it("treats an empty box as no figure", () => {
    expect(parsePounds(null)).toBeNull();
    expect(parsePounds("  ")).toBeNull();
  });
  it("refuses negative, three decimals, words and too large", () => {
    for (const bad of ["-5", "1.234", "ten", "1e5", "1000000001"])
      expect(parsePounds(bad)).toBeUndefined();
  });
});

describe("byDay and streamsToShow", () => {
  const rows = [
    row({}),
    row({ stream: "rooms", sources: ["rezlynx"] }),
    row({ location_id: "L2", stream: "spa" }),
    row({ day: "2026-12-15", net_pence: 50 }),
  ];
  it("groups one site's figures by day and stream", () => {
    const map = byDay(rows, "L1");
    expect(map.get("2026-12-14")?.get("rooms")?.sources).toEqual(["rezlynx"]);
    expect(map.get("2026-12-15")?.get("food_drink")?.net_pence).toBe(50);
    expect(map.get("2026-12-14")?.has("spa")).toBe(false);
  });
  it("always shows food and drink, then any stream the site has, in a fixed order", () => {
    expect(streamsToShow(rows, "L1")).toEqual(["food_drink", "rooms"]);
    expect(streamsToShow([], "L1")).toEqual(["food_drink"]);
    expect(streamsToShow(rows, "L2")).toEqual(["food_drink", "spa"]);
  });
});
