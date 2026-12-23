import { describe, expect, it, vi } from "vitest";
import type { Supabase } from "@/core/server-action";
import type { Workspace } from "@/core/tenancy";

vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));

import { loadAppointment, loadBookingOf, loadTherapists } from "./data";

type Result = { data: unknown; error?: { code: string; message: string } | null };
const FAILED: Result = { data: null, error: { code: "57014", message: "statement timeout" } };
const APPT = { id: "a1", location_id: "l1", treatment_id: "t1", room_id: null, therapist_id: null };
const TREATMENT = { id: "t1", name: "Massage", minutes: 60, needs_consultation: true };

/** A stand-in client: each table (and the status function) answers with the given result. */
function client(results: Record<string, Result>): Supabase {
  const query = (name: string) => {
    const result = { error: null, ...(results[name] ?? { data: null }) };
    const q: Record<string, unknown> = {
      then: (done: (r: Result) => unknown) => Promise.resolve(result).then(done),
    };
    for (const m of ["select", "eq", "in", "order", "limit", "range", "maybeSingle"])
      q[m] = () => q;
    return q;
  };
  return { from: query, rpc: query } as unknown as Supabase;
}
const ws = { organisation: { id: "o1" } } as unknown as Workspace;
const load = (over: Record<string, Result> = {}) =>
  loadAppointment(
    ws,
    client({
      spa_appointments: { data: APPT },
      spa_treatments: { data: TREATMENT },
      spa_consult_status: { data: "entered" },
      ...over,
    }),
    "a1",
  );

describe("loadAppointment", () => {
  it("returns the stage when every read works", async () => {
    expect(await load()).toMatchObject({ consultStatus: "entered", treatment: TREATMENT });
  });

  it("says not needed only when the database said so", async () => {
    const item = await load({
      spa_treatments: { data: { ...TREATMENT, needs_consultation: false } },
      spa_consult_status: { data: "not_needed" },
    });
    expect(item).toMatchObject({ consultStatus: "not_needed", treatmentFailed: false });
  });

  it("reports an unknown status when the status read fails", async () => {
    expect(await load({ spa_consult_status: FAILED })).toMatchObject({ consultStatus: "unknown" });
  });

  it("reports an unknown status when the status comes back empty", async () => {
    expect(await load({ spa_consult_status: { data: null } })).toMatchObject({
      consultStatus: "unknown",
    });
  });

  it("reports an unknown status when the treatment read fails", async () => {
    expect(
      await load({ spa_treatments: FAILED, spa_consult_status: { data: "not_needed" } }),
    ).toMatchObject({ consultStatus: "unknown", treatmentFailed: true });
  });

  it("treats a treatment that is set but not returned as a failed read", async () => {
    expect(await load({ spa_treatments: { data: null } })).toMatchObject({
      consultStatus: "unknown",
      treatmentFailed: true,
    });
  });

  it("does not report a failure for an imported appointment without a treatment", async () => {
    const item = await load({
      spa_appointments: { data: { ...APPT, treatment_id: null } },
      spa_consult_status: { data: "not_needed" },
    });
    expect(item).toMatchObject({ consultStatus: "not_needed", treatmentFailed: false });
  });

  it("tells a failed appointment read apart from a missing appointment", async () => {
    expect(await load({ spa_appointments: FAILED })).toBe("failed");
    expect(await load({ spa_appointments: { data: null } })).toBeNull();
  });

  it("reports no failed reads when everything loads, even with nothing recorded", async () => {
    expect(await load()).toMatchObject({
      failed: {
        consents: false,
        history: false,
        settings: false,
        consentForm: false,
        questions: false,
        room: false,
        therapist: false,
        names: false,
      },
    });
  });

  it.each([
    ["spa_consents", "consents"],
    ["spa_appointment_events", "history"],
    ["spa_settings", "settings"],
    ["spa_consent_form_versions", "consentForm"],
    ["spa_consult_form_versions", "questions"],
  ])("names only the read that failed: %s", async (table, key) => {
    const item = await load({ [table]: FAILED });
    if (!item || item === "failed") throw new Error("no appointment");
    expect(Object.entries(item.failed).filter(([, f]) => f)).toEqual([[key, true]]);
  });

  const placed = {
    spa_appointments: { data: { ...APPT, room_id: "r1", therapist_id: "m1" } },
    spa_rooms: { data: { id: "r1", name: "Room 1" } },
    memberships: { data: { user_id: "u1" } },
    profiles: { data: [{ id: "u1", full_name: "Ana", preferred_name: null }] },
  };

  it("returns the room and therapist when they load", async () => {
    expect(await load(placed)).toMatchObject({
      room: { name: "Room 1" },
      therapistName: "Ana",
      failed: { room: false, therapist: false },
    });
  });

  it.each([
    ["spa_rooms", { room: true, therapist: false }],
    ["memberships", { room: false, therapist: true }],
    ["profiles", { room: false, therapist: true }],
  ])("reports a set room or therapist as failed, not unset: %s", async (table, failed) => {
    expect(await load({ ...placed, [table]: FAILED })).toMatchObject({ failed });
  });

  it("reports failed names in the history and consent record", async () => {
    const item = await load({
      spa_consents: { data: [{ id: "c1", given: true, recorded_by: "u1" }] },
      profiles: FAILED,
    });
    expect(item).toMatchObject({ failed: { names: true, consents: false } });
  });
});

describe("loadBookingOf", () => {
  it("tells a failed read apart from a booking that is not there or not visible", async () => {
    const read = (r: Result) => loadBookingOf(ws, client({ spa_bookings: r }), "b1");
    const booking = { id: "b1", ref: "SPA-1", status: "confirmed", confirmed_at: null };
    expect(await read({ data: booking })).toEqual({ booking, failed: false });
    expect(await read({ data: null })).toEqual({ booking: null, failed: false });
    expect(await read(FAILED)).toEqual({ booking: null, failed: true });
  });
});

describe("loadTherapists", () => {
  it("fails when the names fail, so nobody picks from a list of dashes", async () => {
    const results = {
      spa_therapist_treatments: { data: [{ membership_id: "m1", treatment_id: "t1" }] },
      memberships: { data: [{ id: "m1", user_id: "u1" }] },
      profiles: { data: [] },
    };
    expect(await loadTherapists(ws, client(results))).toMatchObject({ failed: false });
    expect(await loadTherapists(ws, client({ ...results, profiles: FAILED }))).toMatchObject({
      failed: true,
    });
  });
});
