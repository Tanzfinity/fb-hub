import { describe, expect, it } from "vitest";
import { todaysPlan } from "./plan";

const today = "2026-12-08";
const base = "/app/x";
const hidden = { data: null, error: "hidden" as const };
const failed = { data: null, error: "failed" as const };
const ok = <T>(data: T) => ({ data, error: null as null });

const check = (over: Partial<Record<string, unknown>> = {}) => ({
  template_id: "t1",
  template_name: "Opening checks",
  category: "opening",
  location_id: "l1",
  location_name: "Kitchen",
  due_time: "10:00:00",
  run_id: null,
  run_status: null,
  is_overdue: false,
  version_id: "v1",
  ...over,
});

const event = (
  id: string,
  startsAt: string,
  guests: number,
  finalGuests: number | null = null,
) => ({
  id,
  title: `Event ${id}`,
  starts_at: startsAt,
  event_type: "dinner",
  guests,
  final_guests: finalGuests,
  status: "confirmed",
});

const shiftsOf = (starts: string[]) => ({
  now: "2026-12-08T12:00:00Z",
  timeOn: false,
  shifts: starts.map((s, i) => ({
    id: `s${i}`,
    membership_id: `m${i}`,
    starts_at: s,
    ends_at: "2026-12-08T23:00:00Z",
  })),
  entries: [],
  openBreaks: new Set<string>(),
  onLeave: new Set<string>(),
});

const input = (over: Partial<Parameters<typeof todaysPlan>[0]> = {}) => ({
  checks: hidden,
  events: hidden,
  shifts: hidden,
  today,
  base,
  showWhere: false,
  ...over,
});

describe("todaysPlan", () => {
  it("is empty with nothing loaded, and not failed", () => {
    expect(todaysPlan(input())).toEqual({ items: [], failed: false });
  });

  it("lists timed checks with their due time, done state and the checklists link", () => {
    const { items } = todaysPlan(
      input({
        checks: ok([
          check(),
          check({
            template_id: "t2",
            template_name: "Closing",
            due_time: "22:30:00",
            run_status: "completed",
          }),
          check({ template_id: "t3", template_name: "Any time", due_time: null }),
        ]),
      }),
    );
    expect(items).toEqual([
      expect.objectContaining({
        kind: "check",
        time: "10:00",
        title: "Opening checks",
        done: false,
        href: `${base}/checklists`,
      }),
      expect.objectContaining({ kind: "check", time: "22:30", title: "Closing", done: true }),
    ]);
  });

  it("names the property only when asked (more than one in scope)", () => {
    expect(todaysPlan(input({ checks: ok([check()]) })).items[0]).toMatchObject({ where: null });
    expect(todaysPlan(input({ checks: ok([check()]), showWhere: true })).items[0]).toMatchObject({
      where: "Kitchen",
    });
  });

  it("lists today's events at their London start time with final numbers when given", () => {
    // 18:00 UTC in December is 18:00 London; the final number wins over the booked one.
    const { items } = todaysPlan(
      input({ events: ok([event("e1", "2026-12-08T18:00:00Z", 120, 138)]) }),
    );
    expect(items).toEqual([
      expect.objectContaining({
        kind: "event",
        time: "18:00",
        title: "Event e1",
        guests: 138,
        href: `${base}/events/e1`,
      }),
    ]);
  });

  it("groups shifts starting today by start time, leaving out overnight ones from yesterday", () => {
    const { items } = todaysPlan(
      input({
        shifts: ok(
          shiftsOf([
            "2026-12-07T22:00:00Z",
            "2026-12-08T09:00:00Z",
            "2026-12-08T09:00:00Z",
            "2026-12-08T17:00:00Z",
          ]),
        ),
      }),
    );
    expect(items).toEqual([
      expect.objectContaining({
        kind: "shifts",
        time: "09:00",
        count: 2,
        href: `${base}/rota?view=day`,
      }),
      expect.objectContaining({ kind: "shifts", time: "17:00", count: 1 }),
    ]);
  });

  it("puts everything in time order", () => {
    const { items } = todaysPlan(
      input({
        checks: ok([check({ due_time: "14:00:00" })]),
        events: ok([event("e1", "2026-12-08T12:00:00Z", 40)]),
        shifts: ok(shiftsOf(["2026-12-08T08:00:00Z"])),
      }),
    );
    expect(items.map((i) => i.time)).toEqual(["08:00", "12:00", "14:00"]);
  });

  it("says a read failed, never inventing items for it", () => {
    const out = todaysPlan(input({ checks: failed, events: ok([]), shifts: hidden }));
    expect(out).toEqual({ items: [], failed: true });
  });
});
