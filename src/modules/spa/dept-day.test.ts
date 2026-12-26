import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";

vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));

type Result = { data: unknown; error: { code: string; message: string } | null };
const db = vi.hoisted(() => ({ results: {} as Record<string, unknown>, calls: [] as unknown[][] }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const call: unknown[] = [table];
      db.calls.push(call);
      const b: Record<string, unknown> = {};
      for (const m of [
        "select",
        "eq",
        "not",
        "gte",
        "lte",
        "lt",
        "gt",
        "order",
        "range",
        "maybeSingle",
      ])
        b[m] = (...args: unknown[]) => (call.push([m, ...args]), b);
      b.then = (done: (r: Result) => unknown) => done(db.results[table] as Result);
      return b;
    },
    rpc: (name: string, args: unknown) => {
      db.calls.push([name, args]);
      return Promise.resolve(db.results[name]);
    },
  }),
}));

import {
  arrivals,
  diaryHours,
  loadSpaDay,
  spaLinkFor,
  splitCancelled,
  therapistTime,
  type SpaDay,
  type SpaDayAppointment,
  type TherapistShift,
} from "./dept-day";
import { clashes, missesTherapist, withNeeds } from "./diary";

const FAIL: Result = { data: null, error: { code: "57014", message: "statement timeout" } };
const DAY = "2026-12-22";
const person = (name: string) => ({
  status: "active",
  profile: { full_name: name, preferred_name: null },
});

function ws(permissions = ["spa.view", "rota.view"], modules = ["spa", "rota"]): Workspace {
  return {
    organisation: { id: "org" },
    permissions: new Set(permissions),
    enabledModules: new Set(modules),
    assignedLocationIds: new Set(["loc-b"]),
  } as unknown as Workspace;
}
const apptRow = (over: Record<string, unknown> = {}) => ({
  id: "a1",
  starts_at: `${DAY}T10:00:00+00:00`,
  ends_at: `${DAY}T11:00:00+00:00`,
  status: "booked",
  source: "manual",
  clash: false,
  therapist_id: "p1",
  room_id: "r1",
  treatment_id: "t1",
  unmapped_code: null,
  guest_name: "Guest One",
  booking_id: "b1",
  turnover_minutes: 10,
  therapist: person("Alex"),
  booking: { confirmed_at: `${DAY}T08:00:00+00:00` },
  treatment: { name: "Massage", needs_therapist: true },
  room: { name: "Room 1" },
  ...over,
});
const frame = (over: Record<string, unknown> = {}) => ({
  id: "loc",
  spa_blocks: [],
  spa_rooms: [],
  spa_treatments: [],
  spa_opening_hours: [],
  spa_closures: [],
  ...over,
});
const TABLES = [
  "spa_appointments",
  "spa_therapist_treatments",
  "shifts",
  "locations",
  "leave_requests",
];

beforeEach(() => {
  db.calls = [];
  db.results = Object.fromEntries(TABLES.map((t) => [t, { data: [], error: null }]));
  db.results.spa_appointments = { data: [apptRow()], error: null };
  db.results.spa_therapist_treatments = {
    data: [
      { membership_id: "p1", member: person("Alex") },
      { membership_id: "p1", member: person("Alex") },
      { membership_id: "p2", member: person("Bea") },
      { membership_id: "p3", member: { ...person("Left"), status: "suspended" } },
    ],
    error: null,
  };
  db.results.locations = { data: frame(), error: null };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("spaLinkFor", () => {
  const link = (location_id: string, own: string | null) => ({
    location_id,
    department: { location_id: own },
  });
  it("prefers the department's own property, then an assigned one, then the first", async () => {
    db.results.spa_settings = {
      data: [link("loc-a", "loc-c"), link("loc-b", "loc-c"), link("loc-c", "loc-c")],
      error: null,
    };
    expect(await spaLinkFor(ws(), "d")).toEqual({ ok: true, locationId: "loc-c" });
    db.results.spa_settings = { data: [link("loc-a", null), link("loc-b", null)], error: null };
    expect(await spaLinkFor(ws(), "d")).toEqual({ ok: true, locationId: "loc-b" });
    db.results.spa_settings = { data: [link("loc-a", null)], error: null };
    expect(await spaLinkFor(ws(), "d")).toEqual({ ok: true, locationId: "loc-a" });
  });

  it("tells not a spa apart from a failed read, and asks nothing without spa access", async () => {
    db.results.spa_settings = { data: [], error: null };
    expect(await spaLinkFor(ws(), "d")).toEqual({ ok: true, locationId: null });
    db.results.spa_settings = FAIL;
    expect(await spaLinkFor(ws(), "d")).toEqual({ ok: false });
    db.calls = [];
    expect(await spaLinkFor(ws(["rota.view"]), "d")).toEqual({ ok: true, locationId: null });
    expect(db.calls).toEqual([]);
  });
});

describe("loadSpaDay", () => {
  it("makes five calls and keeps active therapists only", async () => {
    const { data } = await loadSpaDay(ws(), "loc", DAY);
    expect(db.calls.map((c) => c[0]).sort()).toEqual([...TABLES].sort());
    expect(data?.therapists).toEqual([
      { id: "p1", name: "Alex" },
      { id: "p2", name: "Bea" },
    ]);
    expect(data?.appointments[0]).toMatchObject({
      bookingId: "b1",
      turnoverMinutes: 10,
      therapistName: "Alex",
      treatmentName: "Massage",
      roomName: "Room 1",
      confirmed: true,
      needsTherapist: true,
    });
  });

  it("reads blocked time, rooms, today's hours and closures in one request", async () => {
    // DAY is a Tuesday (weekday 2).
    db.results.locations = {
      data: frame({
        spa_blocks: [{ id: "k", room_id: "r1", therapist_id: null, starts_at: "x", ends_at: "y" }],
        spa_rooms: [
          { id: "r2", name: "Thermal", kind: "thermal", capacity: 8, archived_at: null },
          { id: "r1", name: "Birch", kind: "treatment", capacity: 1, archived_at: null },
          { id: "old", name: "Attic", kind: "treatment", capacity: 1, archived_at: "2026-01-01" },
        ],
        spa_opening_hours: [
          { weekday: 2, opens: "09:00:00", closes: "18:00:00" },
          { weekday: 3, opens: "10:00:00", closes: "18:00:00" },
        ],
        spa_closures: [{ on_date: DAY }],
      }),
      error: null,
    };
    const { data } = await loadSpaDay(ws(), "loc", DAY);
    expect(data?.blocks.map((b) => b.id)).toEqual(["k"]);
    expect(data?.rooms.map((r) => r.name)).toEqual(["Birch", "Thermal"]);
    expect(data?.openHours).toEqual([{ opens: "09:00", closes: "18:00" }]);
    expect(data?.closed).toBe(true);
    const call = db.calls.find((c) => c[0] === "locations");
    expect(call).toContainEqual(["gt", "spa_blocks.ends_at", "2026-12-22T00:00:00.000Z"]);
    expect(call).toContainEqual(["lt", "spa_blocks.starts_at", "2026-12-23T00:00:00.000Z"]);
  });

  it.each(TABLES)("is failed when %s cannot be read", async (table) => {
    db.results[table] = FAIL;
    expect(await loadSpaDay(ws(), "loc", DAY)).toEqual({ data: null, error: "failed" });
  });

  it("is hidden, with no query, without the module or a spa permission", async () => {
    expect((await loadSpaDay(ws(["rota.view"]), "loc", DAY)).error).toBe("hidden");
    expect((await loadSpaDay(ws(["spa.view"], ["rota"]), "loc", DAY)).error).toBe("hidden");
    expect(db.calls).toEqual([]);
  });

  it("never claims there are no shifts for someone who cannot see the rota", async () => {
    const { data } = await loadSpaDay(ws(["spa.view"]), "loc", DAY);
    expect(data?.shifts).toBeNull();
    expect(db.calls.map((c) => c[0])).not.toContain("shifts");
  });

  it("shows a therapist from another property as away, by their days only", async () => {
    const rows = [
      { membership_id: "p2", kind: "leave", starts_on: DAY, ends_on: DAY },
      { membership_id: "p1", kind: "unavailable", weekday: 2 },
      { membership_id: "someone", kind: "leave", starts_on: DAY, ends_on: DAY },
    ];
    db.results.rota_visitors_away = { data: rows, error: null };
    const planner = ws(["spa.view", "rota.view", "rota.manage"]);
    const { data } = await loadSpaDay(planner, "loc", DAY);
    expect([...(data?.onLeave ?? [])]).toEqual(["p2"]);
    expect(db.calls).toContainEqual([
      "rota_visitors_away",
      { p_org: "org", p_from: DAY, p_to: DAY },
    ]);
    db.results.rota_visitors_away = FAIL;
    expect(await loadSpaDay({ ...planner }, "loc", DAY)).toEqual({ data: null, error: "failed" });
  });

  it("asks for no health answers, contact details, notes or prices", async () => {
    await loadSpaDay(ws(), "loc", DAY);
    const asked = db.calls.flatMap((c) =>
      c.filter((x) => Array.isArray(x) && x[0] === "select").map((x) => (x as string[])[1]),
    );
    expect(asked.join()).not.toMatch(/consult|consent|answer|phone|guest_email|note|price|\*/);
  });

  it("adds a therapist with an appointment today who is no longer linked, by name", async () => {
    db.results.spa_appointments = {
      data: [apptRow({ therapist_id: "p3", therapist: person("Left") })],
      error: null,
    };
    const { data } = await loadSpaDay(ws(), "loc", DAY);
    expect(data?.therapists.at(-1)).toEqual({ id: "p3", name: "Left" });
  });

  it("drops the shifts of people who are not therapists here", async () => {
    const s = (id: string, membership_id: string) => ({
      id,
      membership_id,
      starts_at: `${DAY}T09:00:00+00:00`,
      ends_at: `${DAY}T17:00:00+00:00`,
      break_minutes: 0,
      break_start: null,
      status: "published",
    });
    db.results.shifts = { data: [s("s1", "p1"), s("s2", "chef")], error: null };
    const { data } = await loadSpaDay(ws(), "loc", DAY);
    expect(data?.shifts?.map((x) => x.id)).toEqual(["s1"]);
  });

  it("asks for the London day when the clocks change", async () => {
    await loadSpaDay(ws(), "loc", "2026-10-25");
    const call = db.calls.find((c) => c[0] === "spa_appointments");
    // Ends after the day starts: also a booking that began the evening before.
    expect(call).toContainEqual(["gt", "ends_at", "2026-10-24T23:00:00.000Z"]);
    expect(call).toContainEqual(["lt", "starts_at", "2026-10-26T00:00:00.000Z"]);
  });
});

const appt = (
  id: string,
  from: string,
  to: string,
  over: Partial<SpaDayAppointment> = {},
): SpaDayAppointment => ({
  id,
  starts_at: `${DAY}T${from}:00Z`,
  ends_at: `${DAY}T${to}:00Z`,
  status: "booked",
  source: "manual",
  clash: false,
  therapist_id: "p1",
  room_id: "r1",
  treatment_id: "t1",
  unmapped_code: null,
  guest_name: "Guest",
  booking_id: id,
  turnover_minutes: 0,
  confirmed: false,
  needsTherapist: true,
  bookingId: id,
  turnoverMinutes: 0,
  therapistName: "Alex",
  treatmentName: "Massage",
  roomName: "Room 1",
  ...over,
});
const at = (hhmm: string) => Date.parse(`${DAY}T${hhmm}:00Z`);

describe("arrivals", () => {
  it("splits late from next, once per booking, and leaves out arrived and cancelled ones", () => {
    const list = [
      appt("late", "09:30", "10:30"),
      appt("couple-1", "11:00", "12:00", { bookingId: "c" }),
      appt("couple-2", "12:00", "13:00", { bookingId: "c" }),
      appt("in", "09:00", "10:30", { status: "checked_in", bookingId: "x" }),
      appt("in-later", "11:00", "12:00", { bookingId: "x" }),
      appt("off", "11:00", "12:00", { status: "cancelled" }),
      appt("missed", "09:00", "10:00", { status: "no_show" }),
    ];
    const { next, late } = arrivals(list, at("10:00"));
    expect(late.map((a) => [a.appointment.id, a.lateMinutes])).toEqual([["late", 30]]);
    expect(next.map((a) => a.appointment.id)).toEqual(["couple-1"]);
  });

  it("leaves out a booking that began the evening before", () => {
    const began = new Date(at("00:00") - 45 * 60_000).toISOString();
    const over = appt("over", "00:00", "00:15", { starts_at: began });
    expect(arrivals([over], at("10:00"))).toEqual({ next: [], late: [] });
  });

  it("is not late at the very start", () => {
    expect(arrivals([appt("a", "10:00", "11:00")], at("10:00")).late).toEqual([]);
  });
});

describe("clashes", () => {
  it("names every problem and ignores cancelled bookings", () => {
    expect(
      clashes([
        appt("ok", "09:00", "10:00"),
        appt("bad", "09:00", "10:00", { clash: true, therapist_id: null, room_id: null }),
        appt("code", "09:00", "10:00", { unmapped_code: "X1" }),
        appt("off", "09:00", "10:00", { clash: true, status: "cancelled" }),
      ]).map((c) => [c.appointment.id, c.problems]),
    ).toEqual([
      ["bad", ["clash", "noTherapist", "noRoom"]],
      ["code", ["unmapped"]],
    ]);
  });
});

describe("missesTherapist", () => {
  it("does not ask for a therapist for a session that has none", () => {
    expect(missesTherapist({ therapist_id: null })).toBe(true);
    expect(missesTherapist({ therapist_id: null, needsTherapist: false })).toBe(false);
    expect(missesTherapist({ therapist_id: "p1" })).toBe(false);
  });

  it("knows from the spa's treatments which bookings need a therapist", () => {
    const list = [
      appt("thermal", "09:00", "10:00", { therapist_id: null, treatment_id: "session" }),
      appt("massage", "09:00", "10:00", { therapist_id: null, treatment_id: "t1" }),
      appt("unmatched", "09:00", "10:00", { therapist_id: null, treatment_id: null }),
    ];
    const treatments = [
      { id: "session", needsTherapist: false },
      { id: "t1", needsTherapist: true },
    ];
    expect(clashes(withNeeds(list, treatments)).map((c) => c.appointment.id)).toEqual([
      "massage",
      "unmatched",
    ]);
  });
});

describe("splitCancelled", () => {
  it("keeps cancelled and no-show apart", () => {
    const { live, cancelled } = splitCancelled([
      appt("a", "09:00", "10:00"),
      appt("b", "09:00", "10:00", { status: "cancelled" }),
      appt("c", "09:00", "10:00", { status: "no_show" }),
    ]);
    expect([live.map((a) => a.id), cancelled.map((a) => a.id)]).toEqual([["a"], ["b", "c"]]);
  });
});

const shift = (from: string, to: string, over: Partial<TherapistShift> = {}): TherapistShift => ({
  id: "s",
  therapistId: "p1",
  startsAt: `${DAY}T${from}:00Z`,
  endsAt: `${DAY}T${to}:00Z`,
  breakMinutes: 0,
  breakStart: null,
  draft: false,
  ...over,
});
const spaDay = (over: Partial<SpaDay> = {}): SpaDay => ({
  day: DAY,
  appointments: [],
  therapists: [{ id: "p1", name: "Alex" }],
  shifts: [shift("09:00", "17:00")],
  onLeave: new Set(),
  closed: false,
  openHours: null,
  blocks: [],
  rooms: [],
  treatments: [],
  ...over,
});

describe("therapistTime", () => {
  const time = (d: SpaDay, now = "00:00") => therapistTime(d, at(now))[0];
  const gaps = (d: SpaDay, now?: string) =>
    time(d, now).gaps.map((g) => `${g.from.slice(11, 16)}-${g.to.slice(11, 16)}`);

  it("takes the therapist's own blocked time out, not another's", () => {
    const block = (id: string, therapist_id: string, from: string, to: string) => ({
      id,
      therapist_id,
      room_id: null,
      starts_at: `${DAY}T${from}:00Z`,
      ends_at: `${DAY}T${to}:00Z`,
      reason: null,
    });
    const d = spaDay({
      blocks: [block("k1", "p1", "12:00", "13:00"), block("k2", "p2", "14:00", "15:00")],
    });
    expect(gaps(d)).toEqual(["09:00-12:00", "13:00-17:00"]);
  });

  it("takes out blocked time that began the night before or goes on past midnight", () => {
    const block = (id: string, starts_at: string, ends_at: string) => ({
      id,
      therapist_id: "p1",
      room_id: null,
      starts_at,
      ends_at,
      reason: null,
    });
    const d = spaDay({
      blocks: [
        block("k1", "2026-12-21T22:00:00Z", `${DAY}T10:00:00Z`),
        block("k2", `${DAY}T16:00:00Z`, "2026-12-23T02:00:00Z"),
      ],
    });
    expect(gaps(d)).toEqual(["10:00-16:00"]);
  });

  it("takes appointments, turnover and the planned break out of the shift", () => {
    const d = spaDay({
      appointments: [appt("a", "10:00", "11:00", { turnoverMinutes: 15 })],
      shifts: [shift("09:00", "17:00", { breakMinutes: 30, breakStart: "13:00" })],
    });
    expect(gaps(d)).toEqual(["09:00-10:00", "11:15-13:00", "13:30-17:00"]);
  });

  it("frees the time of a cancelled booking", () => {
    const d = spaDay({ appointments: [appt("a", "10:00", "11:00", { status: "cancelled" })] });
    expect(gaps(d)).toEqual(["09:00-17:00"]);
  });

  it("starts from now, inside opening hours, and leaves out slivers", () => {
    const d = spaDay({
      appointments: [appt("a", "14:10", "15:00")],
      openHours: [{ opens: "10:00", closes: "16:00" }],
    });
    expect(gaps(d, "14:00")).toEqual(["15:00-16:00"]);
  });

  it("joins no time between two shifts", () => {
    expect(gaps(spaDay({ shifts: [shift("09:00", "12:00"), shift("15:00", "17:00")] }))).toEqual([
      "09:00-12:00",
      "15:00-17:00",
    ]);
  });

  it("reports a break with no time set instead of guessing", () => {
    const d = spaDay({ shifts: [shift("09:00", "17:00", { breakMinutes: 30 })] });
    expect(time(d)).toMatchObject({ gaps: [expect.anything()], untimedBreak: 30 });
  });

  it.each([
    ["noShift", { shifts: [] }],
    ["unpublished", { shifts: [shift("09:00", "17:00", { draft: true })] }],
    ["onLeave", { onLeave: new Set(["p1"]) }],
    ["closed", { closed: true }],
    ["closed", { openHours: [] }],
    ["rotaHidden", { shifts: null }],
  ])("says %s, never free all day", (state, over) => {
    expect(time(spaDay(over as Partial<SpaDay>))).toMatchObject({ state, gaps: [] });
  });

  it("uses London time in summer", () => {
    const summer = "2026-07-01";
    const d = spaDay({
      day: summer,
      openHours: [{ opens: "10:00", closes: "12:00" }],
      shifts: [shift("", "", { startsAt: `${summer}T08:00:00Z`, endsAt: `${summer}T16:00:00Z` })],
    });
    expect(therapistTime(d, 0)[0].gaps).toEqual([
      { from: `${summer}T09:00:00.000Z`, to: `${summer}T11:00:00.000Z` },
    ]);
  });
});

describe("diaryHours", () => {
  it("is 08:00 to 20:00, stretched to fit bookings and shifts, up to midnight", () => {
    expect(diaryHours(spaDay(), [])).toEqual({ dayStart: "08:00", dayEnd: "20:00" });
    expect(
      diaryHours(spaDay({ shifts: [shift("06:30", "17:00")] }), [
        { ...appt("a", "23:00", "23:30"), ends_at: "2026-12-23T00:30:00Z" },
      ]),
    ).toEqual({ dayStart: "06:00", dayEnd: "24:00" });
    expect(diaryHours(spaDay(), [appt("a", "20:00", "21:15")]).dayEnd).toBe("22:00");
  });
  it("is stretched for blocked time only when none of it would show", () => {
    const hours = (starts_at: string, ends_at: string, day = DAY) => {
      const block = { id: "k", room_id: "r", therapist_id: null, reason: null, starts_at, ends_at };
      const h = diaryHours({ ...spaDay({ blocks: [block] }), day }, []);
      return `${h.dayStart}-${h.dayEnd}`;
    };
    expect(hours(`${DAY}T22:00:00Z`, "2026-12-23T02:00:00Z")).toBe("08:00-24:00");
    expect(hours(`${DAY}T22:00:00Z`, "2026-12-23T02:00:00Z", "2026-12-23")).toBe("00:00-20:00");
    expect(hours(`${DAY}T06:30:00Z`, `${DAY}T08:00:00Z`)).toBe("06:00-20:00");
    expect(hours(`${DAY}T00:00:00Z`, "2026-12-23T00:00:00Z")).toBe("08:00-20:00");
    expect(hours(`${DAY}T19:00:00Z`, "2026-12-23T06:00:00Z")).toBe("08:00-20:00");
  });
});
