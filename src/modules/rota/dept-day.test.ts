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
      for (const m of ["select", "eq", "or", "gte", "lt", "gt", "order"])
        b[m] = (...args: unknown[]) => (call.push([m, ...args]), b);
      b.then = (done: (r: Result) => unknown) => done(db.results[table] as Result);
      return b;
    },
  }),
}));

import {
  breakPlan,
  coverGaps,
  loadDeptRotaDay,
  londonDay,
  rotaRows,
  timelineSpan,
  type DeptRotaDay,
  type DeptShift,
  type StaffingLevel,
} from "./dept-day";

const FAIL: Result = { data: null, error: { code: "57014", message: "statement timeout" } };
const DAY = "2026-12-22";

function ws(permissions = ["rota.view", "rota.manage"], modules = ["rota"]): Workspace {
  return {
    organisation: { id: "org" },
    permissions: new Set(permissions),
    enabledModules: new Set(modules),
  } as unknown as Workspace;
}
const row = (over: Record<string, unknown> = {}) => ({
  id: "s1",
  location_id: "loc",
  department_id: "dept",
  membership_id: "m1",
  starts_at: `${DAY}T09:00:00+00:00`,
  ends_at: `${DAY}T17:00:00+00:00`,
  break_minutes: 30,
  break_start: "13:00:00",
  role_label: "Waiter",
  status: "published",
  is_training: false,
  changed_since_publish: false,
  published_version: null,
  member: { profile: { full_name: "Sam Example", preferred_name: null } },
  ...over,
});
const load = (w = ws(), day = DAY, loc: string | null = "loc") =>
  loadDeptRotaDay(w, "dept", loc, day);

beforeEach(() => {
  db.calls = [];
  db.results = {
    shifts: { data: [row()], error: null },
    staffing_requirements: { data: [], error: null },
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("loadDeptRotaDay", () => {
  it("reads the shifts with names, and the levels, in two calls", async () => {
    const { data } = await load();
    expect(db.calls.map((c) => c[0])).toEqual(["shifts", "staffing_requirements"]);
    expect(data?.shifts[0]).toMatchObject({ name: "Sam Example", breakStart: "13:00" });
  });

  it("says when somebody on shift has no name, and never asks for an email address", async () => {
    db.results.shifts = {
      data: [
        row({ member: { profile: { full_name: null, preferred_name: "" } } }),
        row({ id: "s2", member: null }),
        row({ id: "s3", membership_id: null, member: null }),
      ],
      error: null,
    };
    const { data } = await load();
    expect(data?.shifts.map((s) => s.name)).toEqual(["unnamedColleague", null, null]);
    expect(JSON.stringify(db.calls)).not.toContain("email");
  });

  it.each(["shifts", "staffing_requirements"])(
    "is failed when %s cannot be read",
    async (table) => {
      db.results[table] = FAIL;
      expect(await load()).toEqual({ data: null, error: "failed" });
    },
  );

  it("is hidden, with no query, without the module or a rota permission", async () => {
    expect(await load(ws(["rota.view"], []))).toEqual({ data: null, error: "hidden" });
    expect(await load(ws([]))).toEqual({ data: null, error: "hidden" });
    expect(db.calls).toEqual([]);
  });

  it("does not ask for staffing levels, or claim there are none, for someone who cannot see them", async () => {
    const { data } = await load(ws(["rota.view"]));
    expect(db.calls.map((c) => c[0])).toEqual(["shifts"]);
    expect(data?.levels).toBeNull();
  });

  it("counts shifts with no department apart, and leaves them out", async () => {
    db.results.shifts = {
      data: [
        row(),
        row({ id: "s2", department_id: null }),
        row({ id: "s3", department_id: null, starts_at: "2026-12-21T22:00:00+00:00" }),
      ],
      error: null,
    };
    const { data } = await load();
    expect(data?.shifts.map((s) => s.id)).toEqual(["s1"]);
    expect(data?.noDepartment).toBe(1);
  });

  it("never asks for pay or notes", async () => {
    await load();
    expect(JSON.stringify(db.calls)).not.toMatch(/pay|rate|cost|notes|"\*"/);
  });

  it("keeps a missing name apart from an open shift", async () => {
    db.results.shifts = {
      data: [row({ member: null }), row({ id: "s2", membership_id: null, member: null })],
      error: null,
    };
    const { data } = await load();
    expect(data?.shifts.map((s) => [s.membershipId, s.name])).toEqual([
      ["m1", null],
      [null, null],
    ]);
  });

  it("shows staff the version last announced, never the new person's name on the old shift", async () => {
    db.results.shifts = {
      data: [
        row({
          changed_since_publish: true,
          published_version: { membership_id: "m9", starts_at: `${DAY} 10:00:00+00` },
        }),
      ],
      error: null,
    };
    const staff = await load(ws(["rota.view"]));
    expect(staff.data?.shifts[0]).toMatchObject({
      membershipId: "m9",
      name: null,
      startsAt: `${DAY}T10:00:00.000Z`,
      changed: false,
    });
    const manager = await load();
    expect(manager.data?.shifts[0]).toMatchObject({ membershipId: "m1", changed: true });
  });

  it("asks for the whole business only for a department with no property", async () => {
    await load(ws(), DAY, null);
    expect(JSON.stringify(db.calls)).not.toContain('location_id","loc');
    expect(JSON.stringify(db.calls[0])).toContain('["eq","department_id","dept"]');
  });

  it("uses London days when the clocks change", () => {
    expect(londonDay("2026-03-29")).toEqual({
      start: "2026-03-29T00:00:00.000Z",
      end: "2026-03-29T23:00:00.000Z",
    });
    expect(londonDay("2026-10-25")).toEqual({
      start: "2026-10-24T23:00:00.000Z",
      end: "2026-10-26T00:00:00.000Z",
    });
  });
});

const shift = (id: string, from: string, to: string, over: Partial<DeptShift> = {}): DeptShift => ({
  id,
  locationId: "loc",
  membershipId: `m-${id}`,
  name: `Name ${id}`,
  startsAt: from.includes("T") ? from : `${DAY}T${from}:00Z`,
  endsAt: to.includes("T") ? to : `${DAY}T${to}:00Z`,
  breakMinutes: 0,
  breakStart: null,
  roleLabel: null,
  training: false,
  draft: false,
  changed: false,
  ...over,
});
const level = (
  startTime: string,
  endTime: string,
  headcount: number,
  over = {},
): StaffingLevel => ({
  id: "l1",
  locationId: "loc",
  startTime,
  endTime,
  headcount,
  roleLabel: null,
  ...over,
});
const day = (
  shifts: DeptShift[],
  levels: StaffingLevel[] | null = [],
  date = DAY,
): DeptRotaDay => ({
  day: date,
  shifts,
  levels,
  noDepartment: 0,
});
const at = (hhmm: string) => Date.parse(`${DAY}T${hhmm}:00Z`);

describe("rotaRows", () => {
  it("says who is on now, next, later and finished, in that order", () => {
    const rows = rotaRows(
      day([
        shift("done", "06:00", "10:00"),
        shift("late", "18:00", "23:00"),
        shift("next", "14:00", "22:00"),
        shift("on", "09:00", "17:00"),
      ]),
      at("12:00"),
    );
    expect(rows.map((r) => [r.id, r.state])).toEqual([
      ["on", "now"],
      ["next", "next"],
      ["late", "later"],
      ["done", "finished"],
    ]);
  });

  it("is on now at the start and finished at the end", () => {
    const d = day([shift("a", "09:00", "17:00")]);
    expect(rotaRows(d, at("09:00"))[0].state).toBe("now");
    expect(rotaRows(d, at("17:00"))[0].state).toBe("finished");
  });

  it("keeps last night's shift while it runs and drops it when it ends", () => {
    const d = day([shift("night", "2026-12-21T22:00:00Z", "06:00")]);
    expect(rotaRows(d, at("05:00"))).toMatchObject([{ state: "now", startedYesterday: true }]);
    expect(rotaRows(d, at("06:00"))).toEqual([]);
  });
});

describe("breakPlan", () => {
  it("tells no break, a break with no time, and a timed break apart", () => {
    expect(breakPlan({ breakMinutes: 0, breakStart: "13:00" })).toEqual({ kind: "none" });
    expect(breakPlan({ breakMinutes: 30, breakStart: null })).toEqual({
      kind: "untimed",
      minutes: 30,
    });
    expect(breakPlan({ breakMinutes: 30, breakStart: "13:00" })).toEqual({
      kind: "timed",
      at: "13:00",
      minutes: 30,
    });
  });
});

describe("coverGaps", () => {
  const brief = (d: DeptRotaDay, after = 0) =>
    coverGaps(d, after).map((g) => [g.from.slice(11, 16), g.to.slice(11, 16), g.short, g.open]);

  it("counts two people who hand over as cover for the whole period", () => {
    expect(
      brief(
        day(
          [shift("a", "09:00", "13:00"), shift("b", "13:00", "17:00")],
          [level("09:00", "17:00", 1)],
        ),
      ),
    ).toEqual([]);
  });

  it("finds only the part that is short", () => {
    expect(
      brief(
        day(
          [shift("a", "09:00", "17:00"), shift("b", "09:00", "12:00")],
          [level("09:00", "17:00", 2)],
        ),
      ),
    ).toEqual([["12:00", "17:00", 1, 0]]);
  });

  it("does not count open or training shifts as people, and says an open shift would help", () => {
    const open = shift("o", "09:00", "17:00", { membershipId: null, name: null });
    const training = shift("t", "09:00", "17:00", { training: true });
    expect(brief(day([open, training], [level("09:00", "17:00", 1)]))).toEqual([
      ["09:00", "17:00", 1, 1],
    ]);
  });

  it("counts one person with overlapping shifts once", () => {
    const both = { membershipId: "same" };
    expect(
      brief(
        day(
          [shift("a", "09:00", "17:00", both), shift("b", "09:00", "17:00", both)],
          [level("09:00", "17:00", 2)],
        ),
      ),
    ).toEqual([["09:00", "17:00", 1, 0]]);
  });

  it("matches the role, whatever its case, and the property", () => {
    const d = (over: Partial<DeptShift>) =>
      day(
        [shift("a", "09:00", "17:00", over)],
        [level("09:00", "17:00", 1, { roleLabel: "Chef" })],
      );
    expect(brief(d({ roleLabel: " chef " }))).toEqual([]);
    expect(brief(d({ roleLabel: "Porter" }))).toHaveLength(1);
    expect(brief(d({ roleLabel: "Chef", locationId: "other" }))).toHaveLength(1);
  });

  it("starts from now, and leaves out what has passed", () => {
    const d = day([], [level("09:00", "12:00", 1), level("12:00", "17:00", 1, { id: "l2" })]);
    expect(brief(d, at("14:00"))).toEqual([["14:00", "17:00", 1, 0]]);
  });

  it("counts last night's shift towards this morning, in summer time too", () => {
    const summer = "2026-07-01";
    const night = shift("n", "2026-06-30T21:00:00Z", `${summer}T05:00:00Z`);
    expect(brief(day([night], [level("00:00", "06:00", 1)], summer))).toEqual([]);
    expect(brief(day([night], [level("00:00", "07:00", 1)], summer))).toEqual([
      ["05:00", "06:00", 1, 0],
    ]);
  });
});

describe("timelineSpan", () => {
  it("covers whole hours, at least eight, and never before midnight", () => {
    const span = timelineSpan([shift("a", "2026-12-21T22:00:00Z", "05:30")], DAY);
    expect(span).toEqual({ from: at("00:00"), to: at("08:00") });
    expect(timelineSpan([shift("a", "09:30", "22:15")], DAY)).toEqual({
      from: at("09:00"),
      to: at("23:00"),
    });
  });
});
