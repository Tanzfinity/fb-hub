import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/**
 * The rota checks that only read (the first look in "Review and save" and in
 * "Publish") must not refresh the page: a refresh makes the server re-render
 * the whole workspace in the same response, which kept the dialog on
 * "Checking the rota…" for more than 10 seconds on the free database.
 */
const revalidatePath = vi.hoisted(() => vi.fn());
const db = vi.hoisted(() => ({
  planner: false,
  away: { data: [], error: null } as { data: unknown[] | null; error: { code: string } | null },
  tables: {} as Record<string, unknown[]>,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", () => ({
  getWorkspace: async () => ({
    organisation: { id: "00000000-0000-4000-8000-000000000001", slug: "acme" },
    permissions: new Set(["rota.manage"]),
    enabledModules: new Set(["rota"]),
    membershipId: "00000000-0000-4000-8000-000000000009",
    departmentIds: new Set(),
    wholePropertyLocationIds: new Set(["00000000-0000-4000-8000-000000000002"]),
    assignedLocationIds: new Set(["00000000-0000-4000-8000-000000000002"]),
  }),
  requirePermission: () => {},
  can: (_: unknown, p: string) => db.planner && p === "rota.manage",
}));

/** Any query chain resolves to no rows; rpc calls return nothing. */
function query(table = ""): unknown {
  const result = { data: db.tables[table] ?? [], error: null };
  const handler: ProxyHandler<object> = {
    get: (_t, prop) => {
      if (prop === "then")
        return (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
          Promise.resolve(result).then(ok, ko);
      if (prop === "maybeSingle" || prop === "single")
        return () => Promise.resolve({ data: null, error: null });
      return () => proxy;
    },
  };
  const proxy: object = new Proxy({}, handler);
  return proxy;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => query(table),
    rpc: (name: string) =>
      Promise.resolve(name === "rota_visitors_away" ? db.away : { data: [], error: null }),
  }),
}));

const { reviewRotaChanges, publishRotaWeek } = await import("./board-actions");
const { proposeFill } = await import("./build-actions");

const base = {
  orgSlug: "acme",
  locationId: "00000000-0000-4000-8000-000000000002",
  week: "2030-06-03",
};
const dayOff = {
  op: "day_off" as const,
  membership_id: "00000000-0000-4000-8000-000000000003",
  day: "2030-06-04",
  off: true,
};

beforeEach(() => {
  revalidatePath.mockClear();
  db.planner = false;
  db.away = { data: [], error: null };
  db.tables = {};
});

describe("rota checks that only read", () => {
  it("the first check in Review and save does not refresh the page", async () => {
    const r = await reviewRotaChanges({ ...base, changes: [dayOff], save: false });
    expect(r.status).toBe("success");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("the first check in Publish does not refresh the page", async () => {
    const r = await publishRotaWeek({ ...base, confirmed: false });
    expect(r.status).toBe("success");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("rota saves", () => {
  // The board refreshes itself in the background after a save (router.refresh), so the
  // save's own response must not also carry a re-render of the whole workspace.
  it("Save changes does not refresh the page in its own response", async () => {
    const r = await reviewRotaChanges({ ...base, changes: [dayOff], save: true });
    expect(r.status).toBe("success");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("Publish does not refresh the page in its own response", async () => {
    const r = await publishRotaWeek({ ...base, confirmed: true });
    expect(r.status).toBe("success");
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("people who also work at another property", () => {
  it("nothing is checked or saved when their days away cannot be read", async () => {
    db.planner = true;
    db.away = { data: null, error: { code: "57014" } };
    for (const save of [false, true]) {
      const r = await reviewRotaChanges({ ...base, changes: [dayOff], save });
      expect(r).toMatchObject({ status: "error" });
      expect(r.data).toBeUndefined();
    }
    expect((await publishRotaWeek({ ...base, confirmed: true })).status).toBe("error");
    // Nor is anybody suggested for the open shifts.
    const open = {
      id: "new-1",
      startsAt: "2030-06-04T09:00:00Z",
      endsAt: "2030-06-04T15:00:00Z",
      breakMinutes: 0,
    };
    const fill = await proposeFill({ ...base, open: [open], busy: [] });
    expect(fill).toMatchObject({
      status: "error",
      message: messages.rota.visitorsAwayFailed,
    });
  });

  it("the result says when hours at another property are not counted", async () => {
    db.planner = true;
    const place = (location_id: string, membership_id = dayOff.membership_id) => ({
      membership_id,
      location_id,
      department_id: null,
      added_from_elsewhere: false,
    });
    const manager = place(base.locationId, "00000000-0000-4000-8000-000000000009");
    const review = async () =>
      (await reviewRotaChanges({ ...base, changes: [dayOff], save: false })).data as {
        elsewhere: boolean;
      };
    db.tables.memberships = [{ id: dayOff.membership_id, user_id: base.locationId, role_id: null }];
    db.tables.employee_assignments = [manager, place(base.locationId)];
    expect((await review()).elsewhere).toBe(false);
    db.tables.employee_assignments = [manager, place(base.locationId), place(dayOff.membership_id)];
    expect((await review()).elsewhere).toBe(true);
    // The same before publishing: the week's own people are checked.
    db.tables.shifts = [
      {
        id: "00000000-0000-4000-8000-000000000060",
        location_id: base.locationId,
        membership_id: dayOff.membership_id,
        department_id: null,
        starts_at: "2030-06-04T09:00:00Z",
        ends_at: "2030-06-04T15:00:00Z",
        break_minutes: 0,
        status: "draft",
      },
    ];
    const publish = await publishRotaWeek({ ...base, confirmed: false });
    expect(publish.data).toMatchObject({ elsewhere: true });
  });
});
