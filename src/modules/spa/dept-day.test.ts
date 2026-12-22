import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";

vi.mock("server-only", () => ({}));

type Result = { data: unknown; error: { code: string; message: string } | null };
const db = vi.hoisted(() => ({ results: {} as Record<string, unknown>, calls: [] as unknown[][] }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const call: unknown[] = [table];
      db.calls.push(call);
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "not", "gte", "lte", "lt", "gt", "order", "range"])
        b[m] = (...args: unknown[]) => (call.push([m, ...args]), b);
      b.then = (done: (r: Result) => unknown) => done(db.results[table] as Result);
      return b;
    },
  }),
}));

import {
  arrivals,
  clashes,
  diaryHours,
  loadSpaDay,
  spaLinkFor,
  splitCancelled,
  therapistTime,
  type SpaDay,
  type SpaDayAppointment,
  type TherapistShift,
} from "./dept-day";

const FAIL: Result = { data: null, error: { code: "57014", message: "statement timeout" } };
const DAY = "2026-12-22";
const person = (name: string) => ({
  status: "active",
  profile: { full_name: name, preferred_name: null, email: null },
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
  treatment: { name: "Massage" },
  room: { name: "Room 1" },
  ...over,
});
const TABLES = [
  "spa_appointments",
  "spa_therapist_treatments",
  "shifts",
  "spa_closures",
  "spa_opening_hours",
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
  it("makes six calls and keeps active therapists only", async () => {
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
    });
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
    expect(call).toContainEqual(["gte", "starts_at", "2026-10-24T23:00:00.000Z"]);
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
  ...over,
});

describe("therapistTime", () => {
  const time = (d: SpaDay, now = "00:00") => therapistTime(d, at(now))[0];
  const gaps = (d: SpaDay, now?: string) =>
    time(d, now).gaps.map((g) => `${g.from.slice(11, 16)}-${g.to.slice(11, 16)}`);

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
});
