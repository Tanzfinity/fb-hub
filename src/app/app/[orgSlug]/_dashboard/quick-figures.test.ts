import { describe, expect, it } from "vitest";
import { quickFigures, type QuickFigure } from "./quick-figures";

const today = "2026-12-08";
const hidden = { data: null, error: "hidden" as const };
const failed = { data: null, error: "failed" as const };
const ok = <T>(data: T) => ({ data, error: null as null });

const pmsRow = (day: string, arrivals: number, departures: number) => ({
  location_id: "l1",
  day,
  arrivals_rooms: arrivals,
  arrivals_guests: arrivals * 2,
  departures_rooms: departures,
  departures_guests: departures * 2,
  departures_left_rooms: 0,
  inhouse_rooms: 30,
  inhouse_guests: 50,
  occupancy_pct: 70,
  source: "practice" as const,
  synced_at: "2026-12-08T06:00:00Z",
});

const shift = (id: string, who: string, from: string, to: string) => ({
  id,
  membership_id: who,
  starts_at: from,
  ends_at: to,
});

const shiftsData = {
  now: "2026-12-08T12:00:00Z",
  timeOn: false,
  shifts: [
    shift("s1", "m1", "2026-12-08T09:00:00Z", "2026-12-08T17:00:00Z"),
    shift("s2", "m2", "2026-12-08T10:00:00Z", "2026-12-08T18:00:00Z"),
    shift("s3", "m3", "2026-12-08T18:00:00Z", "2026-12-08T23:00:00Z"),
  ],
  entries: [],
  openBreaks: new Set<string>(),
  onLeave: new Set<string>(),
};

const base = "/app/x";
const input = (over: Partial<Parameters<typeof quickFigures>[0]> = {}) => ({
  pms: hidden,
  forecasts: hidden,
  shifts: hidden,
  today,
  scopeMode: "one" as const,
  base,
  canManagePms: false,
  ...over,
});
const byKey = (list: QuickFigure[]) => Object.fromEntries(list.map((f) => [f.key, f]));

describe("quickFigures", () => {
  it("always gives the four tiles in board order", () => {
    expect(quickFigures(input()).map((f) => f.key)).toEqual([
      "arrivals",
      "departures",
      "covers",
      "onShift",
    ]);
  });

  it("shows today's PMS arrivals and departures, linking to Today", () => {
    const f = byKey(
      quickFigures(input({ pms: ok([pmsRow("2026-12-07", 9, 9), pmsRow(today, 12, 7)]) })),
    );
    expect(f.arrivals).toMatchObject({ value: 12, missing: null, href: `${base}/today` });
    expect(f.departures).toMatchObject({ value: 7, missing: null, href: `${base}/today` });
  });

  it("keeps a real 0 as 0", () => {
    const f = byKey(quickFigures(input({ pms: ok([pmsRow(today, 0, 0)]) })));
    expect(f.arrivals.value).toBe(0);
    expect(f.arrivals.missing).toBeNull();
  });

  it("says Not connected without the PMS gate, with no number and no link", () => {
    const f = byKey(quickFigures(input()));
    for (const k of ["arrivals", "departures"]) {
      expect(f[k]).toMatchObject({ value: null, missing: "notConnected", href: null });
      expect(f[k].setUpHref).toBeNull();
    }
  });

  it("says Not connected when PMS has no figures for today", () => {
    const f = byKey(quickFigures(input({ pms: ok([pmsRow("2026-12-09", 5, 5)]) })));
    expect(f.arrivals).toMatchObject({ value: null, missing: "notConnected" });
  });

  it("offers Set up only when the PMS gate is open and the person manages the PMS", () => {
    // Gate open (module on, may see figures), no figures for today: Set up for managers.
    const managed = byKey(quickFigures(input({ pms: ok([]), canManagePms: true })));
    expect(managed.arrivals.setUpHref).toBe(`${base}/settings/integrations`);
    expect(managed.departures.setUpHref).toBe(`${base}/settings/integrations`);
    const noFigures = byKey(quickFigures(input({ pms: ok([]), canManagePms: false })));
    expect(noFigures.arrivals.setUpHref).toBeNull();
  });

  it("never offers Set up when the PMS module is off (the integrations page would 404)", () => {
    // settings/integrations calls requireModule("pms"): with the module off the link is dead.
    const off = byKey(quickFigures(input({ pms: hidden, canManagePms: true })));
    for (const k of ["arrivals", "departures"]) {
      expect(off[k]).toMatchObject({ missing: "notConnected", setUpHref: null, href: null });
    }
  });

  it("says Unavailable when a read failed, never a number", () => {
    const f = byKey(quickFigures(input({ pms: failed, forecasts: failed, shifts: failed })));
    for (const k of ["arrivals", "departures", "covers", "onShift"])
      expect(f[k]).toMatchObject({ value: null, missing: "unavailable" });
  });

  it("shows today's forecast covers, or No data", () => {
    const f = byKey(
      quickFigures(
        input({
          forecasts: ok([
            { location_id: "l1", day: today, covers: 80 },
            { location_id: "l2", day: today, covers: 58 },
            { location_id: "l1", day: "2026-12-09", covers: 300 },
          ]),
        }),
      ),
    );
    expect(f.covers).toMatchObject({ value: 138, missing: null, href: `${base}/rota/week-plan` });
    const none = byKey(
      quickFigures(input({ forecasts: ok([{ location_id: "l1", day: today, covers: null }]) })),
    );
    expect(none.covers).toMatchObject({ value: null, missing: "noData" });
    expect(byKey(quickFigures(input())).covers).toMatchObject({
      value: null,
      missing: "noData",
      href: null,
    });
  });

  it("shows on shift as on now / rostered today", () => {
    const f = byKey(quickFigures(input({ shifts: ok(shiftsData) })));
    expect(f.onShift).toMatchObject({
      value: { now: 2, rostered: 3 },
      missing: null,
      href: `${base}/rota?view=day`,
    });
    expect(byKey(quickFigures(input())).onShift).toMatchObject({
      value: null,
      missing: "noData",
      href: null,
    });
  });
});
