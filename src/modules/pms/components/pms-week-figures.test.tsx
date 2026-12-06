import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import type { DayFigures } from "../format";
import { PmsWeekFigures } from "./pms-week-figures";

const NOW = Date.parse("2026-12-06T15:00:00Z");
const DAYS = [
  { date: "2026-12-06", label: "Sun 06/12/2026" },
  { date: "2026-12-07", label: "Mon 07/12/2026" },
];

function day(overrides: Partial<DayFigures> = {}): DayFigures {
  return {
    location_id: "11111111-1111-4111-8111-111111111111",
    day: "2026-12-06",
    arrivals_rooms: 12,
    arrivals_guests: 20,
    departures_rooms: 9,
    departures_guests: 15,
    departures_left_rooms: 4,
    inhouse_rooms: 54,
    inhouse_guests: 90,
    occupancy_pct: 72.4,
    source: "rezlynx",
    synced_at: "2026-12-06T14:30:00Z",
    ...overrides,
  };
}

function render(figures: DayFigures[]) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      <PmsWeekFigures days={DAYS} figures={figures} now={NOW} />
    </NextIntlClientProvider>,
  );
}

describe("PmsWeekFigures (week plan)", () => {
  it("shows each day's arrivals, departures, in house and occupancy with a visible sync time", () => {
    const html = render([day()]);
    expect(html).toContain("Sun 06/12/2026");
    expect(html).toContain("Arrivals");
    expect(html).toContain("Departures");
    expect(html).toContain("In house");
    expect(html).toContain("72%");
    expect(html).toContain("Synced 14:30");
    expect(html).not.toContain("Practice figures");
  });

  it("shows 'Last updated' with the date for an earlier-day sync", () => {
    const html = render([day({ synced_at: "2026-12-05T22:40:00Z" })]);
    expect(html).toContain("Last updated 05/12/2026, 22:40");
  });

  it("shows the full 'Practice figures' label for practice days", () => {
    expect(render([day({ source: "practice" })])).toContain("Practice figures");
  });

  it("asks for rooms to sell when occupancy is missing", () => {
    const html = render([day({ occupancy_pct: null })]);
    expect(html).not.toContain("%");
    expect(html).toContain("Add rooms to sell to see occupancy");
  });

  it("says 'No figures yet' on a day without figures", () => {
    const html = render([day()]);
    expect(html).toContain("Mon 07/12/2026");
    expect(html).toContain("No figures yet");
  });
});
