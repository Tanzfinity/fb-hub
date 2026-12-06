import { describe, expect, it } from "vitest";
import { figuresByDay, isStale, occupancyLabel, showTodayCard, syncTime } from "./format";

describe("occupancyLabel", () => {
  it("is null when there is no occupancy (rooms to sell missing)", () => {
    expect(occupancyLabel(null)).toBeNull();
  });

  it("rounds to a whole percent", () => {
    expect(occupancyLabel(72.4)).toBe("72%");
    expect(occupancyLabel(72.5)).toBe("73%");
    expect(occupancyLabel(0)).toBe("0%");
    expect(occupancyLabel(100)).toBe("100%");
  });
});

describe("isStale", () => {
  const now = Date.parse("2026-12-06T15:00:00Z");

  it("is false up to 3 hours old", () => {
    expect(isStale("2026-12-06T12:00:00Z", now)).toBe(false);
    expect(isStale("2026-12-06T14:59:00Z", now)).toBe(false);
  });

  it("is true when more than 3 hours old", () => {
    expect(isStale("2026-12-06T11:59:00Z", now)).toBe(true);
  });
});

describe("figuresByDay", () => {
  it("keys rows by their London date", () => {
    const rows = [
      { day: "2026-12-06", x: 1 },
      { day: "2026-12-07", x: 2 },
    ];
    const map = figuresByDay(rows);
    expect(map.get("2026-12-07")?.x).toBe(2);
    expect(map.get("2026-12-08")).toBeUndefined();
  });
});

describe("syncTime", () => {
  const now = Date.parse("2026-12-06T15:00:00Z");

  it("is HH:mm in London on the same day", () => {
    expect(syncTime("2026-12-06T10:15:00Z", now)).toBe("10:15");
  });

  it("adds the date when the sync was on an earlier day", () => {
    expect(syncTime("2026-12-05T22:40:00Z", now)).toBe("05/12/2026, 22:40");
  });

  it("uses London summer time", () => {
    const summer = Date.parse("2026-07-01T15:00:00Z");
    expect(syncTime("2026-07-01T08:05:00Z", summer)).toBe("09:05");
  });
});

describe("showTodayCard", () => {
  it("is hidden on a property with no figures for people who cannot set up the hotel system", () => {
    expect(showTodayCard([], false)).toBe(false);
  });

  it("shows the empty card, with its settings link, to people who can set it up", () => {
    expect(showTodayCard([], true)).toBe(true);
  });

  it("shows whenever there are figures", () => {
    expect(showTodayCard([{ day: "2026-12-06" }], false)).toBe(true);
  });

  it("is hidden when the figures could not be read", () => {
    expect(showTodayCard(null, true)).toBe(false);
  });
});
