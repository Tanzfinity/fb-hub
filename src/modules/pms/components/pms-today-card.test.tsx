import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import type { DayFigures } from "../format";
import { PmsDayLine } from "./pms-day-line";
import { PmsTodayCard } from "./pms-today-card";

const NOW = Date.parse("2026-12-06T15:00:00Z");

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

function wrap(node: React.ReactNode) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      {node}
    </NextIntlClientProvider>,
  );
}

function card(props: Partial<React.ComponentProps<typeof PmsTodayCard>> = {}) {
  const figures = props.figures === undefined ? day() : props.figures;
  return wrap(
    <PmsTodayCard
      figures={figures}
      tomorrow={day({ day: "2026-12-07", arrivals_rooms: 7 })}
      practice={false}
      syncedAt={figures?.synced_at ?? null}
      now={NOW}
      {...props}
    />,
  );
}

describe("PmsTodayCard", () => {
  it("shows today's figures, occupancy and tomorrow's arrivals", () => {
    const html = card();
    expect(html).toContain("Arrivals today");
    expect(html).toContain("In house");
    expect(html).toContain("72%");
    expect(html).toContain("Arrivals tomorrow");
    expect(html).not.toContain("Practice figures");
  });

  it("shows departures today with the rooms still to leave", () => {
    const html = card();
    expect(html).toContain("Departures today");
    expect(html).toContain("of which still to leave");
  });

  it("labels practice figures", () => {
    expect(card({ practice: true })).toContain("Practice figures");
  });

  it("shows the sync time in London, and 'Last updated HH:mm' once older than 3 hours", () => {
    expect(card()).toContain("14:30");
    expect(card()).not.toContain("Last updated");
    // 10:15 UTC in December is 10:15 in London; 4h45 before NOW.
    const old = day({ synced_at: "2026-12-06T10:15:00Z" });
    expect(card({ figures: old, syncedAt: old.synced_at })).toContain("Last updated 10:15");
  });

  it("asks for rooms to sell when occupancy is missing; the link only for pms.manage", () => {
    const missing = day({ occupancy_pct: null });
    const plain = card({ figures: missing });
    expect(plain).toContain("Add rooms to sell to see occupancy");
    expect(plain).not.toContain("/settings/integrations");
    const linked = card({ figures: missing, settingsHref: "/app/oakmere/settings/integrations" });
    expect(linked).toContain('href="/app/oakmere/settings/integrations"');
  });

  it("says 'No figures yet' without figures", () => {
    const html = card({ figures: null, tomorrow: null, syncedAt: null });
    expect(html).toContain("No figures yet");
    expect(html).not.toContain("Arrivals today");
  });
});

describe("PmsDayLine", () => {
  it("reads 'In house 54 · Arr 12 · Dep 9 · 72%' with a full sentence for screen readers", () => {
    const html = wrap(<PmsDayLine figures={day()} practice={false} now={NOW} />);
    expect(html).toContain("In house 54 · Arr 12 · Dep 9 · 72%");
    expect(html).toContain("Synced 14:30.");
    expect(html).toContain('class="sr-only"');
    expect(html).toContain("54 rooms in house");
    expect(html).not.toContain("Practice");
  });

  it("leaves out the percentage when occupancy is missing", () => {
    const html = wrap(
      <PmsDayLine figures={day({ occupancy_pct: null })} practice={false} now={NOW} />,
    );
    expect(html).toContain("In house 54 · Arr 12 · Dep 9<");
    expect(html).not.toContain("%");
  });

  it("marks practice figures, in full for screen readers", () => {
    const html = wrap(<PmsDayLine figures={day()} practice now={NOW} />);
    expect(html).toContain("Practice");
    expect(html).toContain("Practice figures");
    expect(html).toContain("<svg"); // icon plus word
  });

  it("gives an earlier-day sync its date, in the sentence and the tooltip", () => {
    const old = day({ synced_at: "2026-12-05T22:40:00Z" });
    const html = wrap(<PmsDayLine figures={old} practice={false} now={NOW} />);
    expect(html).toContain("Last updated 05/12/2026, 22:40.");
    expect(html).toContain('title="Synced 05/12/2026, 22:40"');
  });

  it("renders nothing without figures", () => {
    expect(wrap(<PmsDayLine figures={null} practice={false} />)).toBe("");
  });
});
