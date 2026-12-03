import { describe, expect, it } from "vitest";
import {
  applyDraft,
  diffDraft,
  onDate,
  summarise,
  type BoardBase,
  type BoardShift,
  type DraftOp,
} from "./draft";

const LOC = "loc-1";
const shift = (over: Partial<BoardShift>): BoardShift => ({
  id: "s1",
  membershipId: "ann",
  departmentId: null,
  startsAt: "2026-12-08T09:00:00.000Z", // Tue 09:00 GMT
  endsAt: "2026-12-08T17:00:00.000Z",
  breakMinutes: 30,
  breakStart: null,
  roleLabel: "Chef",
  notes: null,
  isTraining: false,
  requiredSkillId: null,
  status: "published",
  changed: false,
  ...over,
});
const base: BoardBase = {
  shifts: [shift({}), shift({ id: "s2", membershipId: "bob", status: "draft" })],
  daysOff: new Set(["bob|2026-12-10"]),
};

describe("onDate", () => {
  it("keeps the London clock times, across the clocks changing and overnight", () => {
    const summer = { startsAt: "2026-03-27T22:00:00.000Z", endsAt: "2026-03-28T06:00:00.000Z" };
    // Friday 22:00 GMT → Monday 30/03 22:00 BST (21:00 UTC), ending Tuesday 06:00 BST.
    expect(onDate(summer, "2026-03-30")).toEqual({
      startsAt: "2026-03-30T21:00:00.000Z",
      endsAt: "2026-03-31T05:00:00.000Z",
    });
  });
});

describe("drafts", () => {
  it("a normal drag moves the shift: the source is gone, nothing is copied", () => {
    const ops = [{ kind: "move", id: "s1", membershipId: "bob", date: "2026-12-09" }] as const;
    const d = applyDraft(base, ops);
    expect(d.shifts.filter((s) => s.id === "s1")).toHaveLength(1);
    const moved = d.shifts.find((s) => s.id === "s1")!;
    expect(moved.membershipId).toBe("bob");
    expect(moved.startsAt).toBe("2026-12-09T09:00:00.000Z");
    expect(d.shifts).toHaveLength(2);
    expect(diffDraft(base, ops, LOC)).toEqual([
      expect.objectContaining({ op: "update", id: "s1", membership_id: "bob" }),
    ]);
  });

  it("Shift-drag copies to another person and keeps the source unchanged", () => {
    const ops = [
      { kind: "copy", id: "s1", membershipId: "bob", date: "2026-12-08", newId: "new-1" },
    ] as const;
    const d = applyDraft(base, ops);
    expect(d.shifts).toHaveLength(3);
    expect(d.shifts.find((s) => s.id === "s1")).toEqual(base.shifts[0]);
    const copy = d.shifts.find((s) => s.id === "new-1")!;
    expect(copy).toMatchObject({ membershipId: "bob", status: "draft", roleLabel: "Chef" });
    const changes = diffDraft(base, ops, LOC);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ op: "insert", ref: "new-1", location_id: LOC });
  });

  it("discarding (no operations) restores the saved rota exactly", () => {
    const d = applyDraft(base, []);
    expect(d.shifts).toEqual(base.shifts);
    expect([...d.daysOff]).toEqual([...base.daysOff]);
    expect(diffDraft(base, [], LOC)).toEqual([]);
  });

  it("saving sends only real differences, in a safe order", () => {
    const ops = [
      { kind: "move", id: "s1", membershipId: "ann", date: "2026-12-09" },
      { kind: "move", id: "s1", membershipId: "ann", date: "2026-12-08" }, // back again
      { kind: "remove", id: "s2" },
      { kind: "dayOff", membershipId: "ann", date: "2026-12-11", off: true },
      {
        kind: "add",
        shift: shift({ id: "new-2", membershipId: "bob", status: "draft" }),
      },
    ] as const;
    const changes = diffDraft(base, ops, LOC);
    expect(changes.map((c) => c.op)).toEqual(["cancel", "insert", "day_off"]);
    expect(summarise(base, changes)).toMatchObject({ added: 1, removed: 1, daysOff: 1, total: 3 });
  });

  it("a shift on a day off replaces the day off; leave can open the person's shifts", () => {
    const onDayOff = applyDraft(base, [
      { kind: "move", id: "s2", membershipId: "bob", date: "2026-12-10" },
    ]);
    expect(onDayOff.daysOff.has("bob|2026-12-10")).toBe(false);

    const ops = [
      {
        kind: "leave",
        membershipId: "ann",
        typeId: "t1",
        typeName: "Holiday",
        from: "2026-12-08",
        to: "2026-12-09",
        openShifts: true,
      },
    ] as const;
    const d = applyDraft(base, ops);
    expect(d.shifts.find((s) => s.id === "s1")!.membershipId).toBeNull();
    const changes = diffDraft(base, ops, LOC);
    expect(changes.map((c) => c.op)).toEqual(["update", "leave"]);
    expect(summarise(base, changes).publishedTouched).toBe(1);
  });
});

describe("batches (Build week)", () => {
  it("adds several shifts and assignments as one change, and removing it undoes them all", () => {
    const added = shift({ id: "new-srv-1", membershipId: "ann", status: "draft" });
    const open = shift({ id: "new-srv-2", membershipId: null, status: "draft" });
    const batch: DraftOp = {
      kind: "batch",
      ops: [
        { kind: "add", shift: added },
        { kind: "add", shift: open },
        { kind: "assign", id: "new-srv-2", membershipId: "bob" },
      ],
    };
    const d = applyDraft(base, [batch]);
    expect(d.shifts.find((s) => s.id === "new-srv-2")?.membershipId).toBe("bob");
    const changes = diffDraft(base, [batch], LOC);
    expect(changes.filter((c) => c.op === "insert")).toHaveLength(2);
    // Undo removes the last operation: the whole batch.
    expect(diffDraft(base, [batch].slice(0, -1), LOC)).toEqual([]);
  });
});
