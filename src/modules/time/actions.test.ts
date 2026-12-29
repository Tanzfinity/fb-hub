import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/** setBreak with the workspace, translations and Supabase client faked (gates and messages only). */
const state = vi.hoisted(() => ({
  permissions: new Set<string>(["time.manage"]),
  entry: null as Record<string, unknown> | null,
  /** Conditions put on the last query, and whether the update still finds the row. */
  where: [] as unknown[][],
  found: true,
  update: vi.fn(),
  rpc: vi.fn(),
  aal: "aal2",
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ publicEnv: { siteUrl: "https://example.test" } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("redirect"), { digest: `NEXT_REDIRECT;${url}` });
  },
  notFound: () => {
    throw Object.assign(new Error("not found"), { digest: "NEXT_NOT_FOUND" });
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", async () => {
  const { ForbiddenError } = await import("@/core/permissions");
  return {
    getWorkspace: async () => ({
      organisation: { id: "org-1", slug: "acme" },
      membershipId: "me",
      user: { aal: state.aal },
      permissions: state.permissions,
      enabledModules: new Set(["time_attendance"]),
    }),
    can: (ws: { permissions: Set<string> }, p: string) => ws.permissions.has(p),
    requirePermission: (ws: { permissions: Set<string> }, p: string) => {
      if (!ws.permissions.has(p)) throw new ForbiddenError(p as never);
    },
  };
});

/** A chainable query: maybeSingle() gives the entry, awaiting gives no breaks. */
function query(table: string) {
  const q: Record<string, unknown> = {
    select: () => q,
    eq: (...a: unknown[]) => (state.where.push(a), q),
    is: (...a: unknown[]) => (state.where.push(a), q),
    maybeSingle: async () => ({ data: state.entry, error: null }),
    update: (values: unknown) => {
      state.update(table, values);
      return q;
    },
    then: (resolve: (v: unknown) => unknown) =>
      resolve({
        data: table === "time_entries" && state.found ? [{ id: "e1" }] : [],
        error: null,
      }),
  };
  return q;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: (table: string) => query(table), rpc: state.rpc }),
}));

const { seenEntry } = await import("./seen-entry");
const { approveEntry, correctEntry, reopenEntry, setBreak } = await import("./actions");
const ENTRY = "11111111-1111-4111-8111-111111111111";

function form(values: Record<string, string>) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  fd.set("entryId", ENTRY);
  // A page that shows the entry as it is now.
  const e = state.entry;
  if (e)
    fd.set(
      "seen",
      seenEntry({
        clockInAt: e.clock_in_at as string,
        clockOutAt: e.clock_out_at as string | null,
        breakMinutesOverride: e.break_minutes_override as number | null,
        managerNote: e.manager_note as string | null,
      }),
    );
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  state.permissions = new Set(["time.manage"]);
  state.update.mockReset();
  state.rpc.mockReset();
  state.aal = "aal2";
  state.where = [];
  state.found = true;
  state.entry = {
    id: ENTRY,
    membership_id: "someone",
    shift_id: null,
    clock_in_at: "2026-12-15T09:00:00Z",
    clock_out_at: "2026-12-15T17:00:00Z",
    break_minutes_override: 30,
    manager_note: null,
    status: "completed",
  };
});

describe("setBreak", () => {
  it("reducing without a note is refused", async () => {
    const result = await setBreak({}, form({ minutes: "0", note: "" }));
    expect(result).toMatchObject({ status: "error", message: messages.time.errors.breakNote });
    expect(state.update).not.toHaveBeenCalled();
  });

  it("reducing with a note saves", async () => {
    const result = await setBreak({}, form({ minutes: "0", note: "Too busy for a break" }));
    expect(result).toMatchObject({ status: "success", message: messages.time.breakSaved });
    expect(state.update).toHaveBeenCalledWith("time_entries", {
      break_minutes_override: 0,
      manager_note: "Too busy for a break",
    });
  });

  it("adding needs no note", async () => {
    const result = await setBreak({}, form({ minutes: "45", note: "" }));
    expect(result).toMatchObject({ status: "success" });
    expect(state.update).toHaveBeenCalledWith("time_entries", { break_minutes_override: 45 });
  });

  it("refuses your own entry", async () => {
    state.entry = { ...state.entry!, membership_id: "me" };
    const result = await setBreak({}, form({ minutes: "45", note: "" }));
    expect(result).toMatchObject({ status: "error" });
    expect(state.update).not.toHaveBeenCalled();
  });

  it("needs time.manage", async () => {
    state.permissions = new Set(["time.clock"]);
    const result = await setBreak({}, form({ minutes: "45", note: "" }));
    expect(result).toMatchObject({ status: "error", message: messages.actions.forbidden });
    expect(state.update).not.toHaveBeenCalled();
  });
});

describe("correctEntry", () => {
  const times = { clockIn: "2026-10-25T01:10", clockOut: "2026-10-25T07:00", note: "Checked" };

  it("leaves the times that were not changed exactly as they were clocked", async () => {
    // Clocked in at 01:10 before the clocks went back; the form shows 01:10 for both passes.
    state.entry = {
      ...state.entry!,
      clock_in_at: "2026-10-25T00:10:42.5+00:00",
      clock_out_at: "2026-10-25T07:00:09+00:00",
      break_minutes_override: null,
    };
    const result = await correctEntry({}, form({ ...times, breakMinutes: "0" }));
    expect(result).toMatchObject({ status: "success" });
    expect(state.update).toHaveBeenCalledWith("time_entries", {
      clock_in_at: "2026-10-25T00:10:42.5+00:00",
      clock_out_at: "2026-10-25T07:00:09+00:00",
      break_minutes_override: null,
      manager_note: "Checked",
    });
  });

  it("saves what was changed", async () => {
    await correctEntry(
      {},
      form({
        ...times,
        clockIn: "2026-12-15T08:00",
        clockOut: "2026-12-15T16:00",
        breakMinutes: "45",
      }),
    );
    expect(state.update).toHaveBeenCalledWith("time_entries", {
      clock_in_at: "2026-12-15T08:00:00.000Z",
      clock_out_at: "2026-12-15T16:00:00.000Z",
      break_minutes_override: 45,
      manager_note: "Checked",
    });
  });
});

describe("two managers with the same entry open", () => {
  const correction = {
    clockIn: "2026-12-15T09:00",
    clockOut: "2026-12-15T17:00",
    breakMinutes: "30",
    note: "",
  };
  const changed = { status: "error", message: messages.time.errors.changedSince };

  it.each([
    ["the finish", { clock_out_at: "2026-12-15T20:00:00Z" }],
    ["the break", { break_minutes_override: 0 }],
    ["the note", { manager_note: "Stayed for the late party" }],
  ])("a colleague's change of %s is not written over by an older page", async (_, theirs) => {
    const old = form(correction);
    const oldBreak = form({ minutes: "45", note: "" });
    state.entry = { ...state.entry!, ...theirs };
    expect(await correctEntry({}, old)).toMatchObject(changed);
    expect(await setBreak({}, oldBreak)).toMatchObject(changed);
    expect(state.update).not.toHaveBeenCalled();
  });

  it("a page that does not say what it showed is refused", async () => {
    expect(await correctEntry({}, form({ ...correction, seen: "" }))).toMatchObject(changed);
    expect(await setBreak({}, form({ minutes: "45", note: "", seen: "" }))).toMatchObject(changed);
    expect(state.update).not.toHaveBeenCalled();
  });

  it("the save itself asks for the entry as it was, for two presses at the same moment", async () => {
    state.found = false;
    expect(await correctEntry({}, form({ ...correction, note: "Mine" }))).toMatchObject(changed);
    expect(state.where).toEqual(
      expect.arrayContaining([
        ["clock_in_at", "2026-12-15T09:00:00Z"],
        ["clock_out_at", "2026-12-15T17:00:00Z"],
        ["break_minutes_override", 30],
        ["manager_note", null],
      ]),
    );
  });
});

describe("approveEntry", () => {
  it("approves only the times the approver saw", async () => {
    const old = form({});
    state.entry = { ...state.entry!, clock_out_at: "2026-12-15T20:00:00Z" };
    expect(await approveEntry({}, old)).toMatchObject({
      status: "error",
      message: messages.time.errors.changedSince,
    });
    expect(state.update).not.toHaveBeenCalled();
    expect(await approveEntry({}, form({}))).toMatchObject({ status: "success" });
    expect(state.update).toHaveBeenCalledWith("time_entries", { status: "approved" });
    expect(state.where).toEqual(expect.arrayContaining([["clock_out_at", "2026-12-15T20:00:00Z"]]));
  });

  it("only finished time can be approved", async () => {
    state.entry = { ...state.entry!, status: "approved" };
    expect(await approveEntry({}, form({}))).toMatchObject({ status: "error" });
    expect(state.update).not.toHaveBeenCalled();
  });
});

describe("the night the clocks go forward", () => {
  it("refuses a time that did not exist instead of moving it an hour", async () => {
    const result = await correctEntry(
      {},
      form({
        clockIn: "2027-03-27T18:00",
        clockOut: "2027-03-28T01:30",
        breakMinutes: "0",
        note: "Checked",
      }),
    );
    expect(result).toMatchObject({ status: "error", message: messages.time.errors.noSuchTime });
    expect(state.update).not.toHaveBeenCalled();
  });
});

describe("reopenEntry", () => {
  beforeEach(() => {
    state.permissions = new Set(["time.manage", "pay.manage"]);
  });

  it("needs pay access, two-step sign-in and a reason", async () => {
    expect(await reopenEntry({}, form({ reason: "no" }))).toMatchObject({
      message: messages.time.errors.reopenReason,
    });
    state.aal = "aal1";
    expect(await reopenEntry({}, form({ reason: "Wrong break" }))).toMatchObject({
      message: messages.time.errors.reopenTwoStep,
    });
    state.permissions = new Set(["time.manage"]);
    expect(await reopenEntry({}, form({ reason: "Wrong break" }))).toMatchObject({
      message: messages.actions.forbidden,
    });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("says when the time was already in a payroll download", async () => {
    state.rpc.mockResolvedValue({ data: "2026-12-28T10:00:00Z", error: null });
    const result = await reopenEntry({}, form({ reason: " Wrong break " }));
    expect(state.rpc).toHaveBeenCalledWith("reopen_timesheet_entry", {
      p_entry: ENTRY,
      p_reason: "Wrong break",
    });
    expect(result).toMatchObject({ status: "success" });
    expect(result.message).toContain("28/12/2026");
    state.rpc.mockResolvedValue({ data: null, error: null });
    expect(await reopenEntry({}, form({ reason: "Wrong break" }))).toMatchObject({
      message: messages.time.entryReopened,
    });
  });
});
