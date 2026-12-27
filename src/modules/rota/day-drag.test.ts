import { describe, expect, it } from "vitest";
import type { RotaShift } from "./data";
import { canDrag, moveShift, rowUnder, toUpdateOp } from "./day-drag";

const hours = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 3_600_000;
const shift = (over: Partial<RotaShift> = {}): RotaShift => ({
  id: "s1",
  membership_id: "m1",
  department_id: "d1",
  starts_at: "2026-12-15T12:00:00+00:00",
  ends_at: "2026-12-15T21:00:00+00:00",
  break_minutes: 30,
  role_label: "Waiter",
  notes: "Cover the terrace",
  status: "published",
  break_start: null,
  is_training: true,
  changed_since_publish: false,
  required_skill_id: "k1",
  ...over,
});

describe("moveShift (owner, 15/12/2026)", () => {
  it("moves 12:00–21:00 two hours later to 14:00–23:00", () => {
    const m = moveShift(shift(), 120);
    expect(m.starts_at).toBe("2026-12-15T14:00:00.000Z");
    expect(m.ends_at).toBe("2026-12-15T23:00:00.000Z");
  });
  it("snaps the move to 15 minutes", () => {
    expect(moveShift(shift(), 37).starts_at).toBe("2026-12-15T12:30:00.000Z");
    expect(moveShift(shift(), -7).starts_at).toBe("2026-12-15T12:00:00.000Z");
  });
  it("keeps a shift that ends after midnight 9 hours long", () => {
    const m = moveShift(
      shift({ starts_at: "2026-12-15T17:00:00Z", ends_at: "2026-12-16T02:00:00Z" }),
      60,
    );
    expect(hours(m.starts_at, m.ends_at)).toBe(9);
    expect(m.ends_at).toBe("2026-12-16T03:00:00.000Z");
  });
  it("keeps the real length on the day the clocks go forward (29/03/2026)", () => {
    // 10:00–18:00 London summer time is 09:00–17:00 UTC.
    const m = moveShift(
      shift({ starts_at: "2026-03-29T09:00:00Z", ends_at: "2026-03-29T17:00:00Z" }),
      60,
    );
    expect(hours(m.starts_at, m.ends_at)).toBe(8);
    expect(m.starts_at).toBe("2026-03-29T10:00:00.000Z");
  });
  it("moves a set break start with the shift", () => {
    expect(moveShift(shift({ break_start: "15:00:00" }), 90).break_start).toBe("16:30:00");
    expect(moveShift(shift({ break_start: "15:00" }), -30).break_start).toBe("14:30");
    expect(moveShift(shift({ break_start: "23:30:00" }), 60).break_start).toBe("00:30:00");
    expect(moveShift(shift(), 60).break_start).toBeNull();
  });
});

describe("toUpdateOp", () => {
  it("copies every other field and sets the new person", () => {
    const s = shift();
    const op = toUpdateOp(s, moveShift(s, 60), "m2");
    expect(op).toEqual({
      op: "update",
      id: "s1",
      membership_id: "m2",
      department_id: "d1",
      starts_at: "2026-12-15T13:00:00.000Z",
      ends_at: "2026-12-15T22:00:00.000Z",
      break_minutes: 30,
      break_start: null,
      role_label: "Waiter",
      notes: "Cover the terrace",
      is_training: true,
      required_skill_id: "k1",
    });
  });
});

describe("canDrag", () => {
  const scope = { locked: false, plannable: new Set<string | null>(["d1"]), allDepartments: false };
  it("allows a shift in a department the manager plans", () => {
    expect(canDrag(shift(), scope)).toBe(true);
  });
  it("is false when the week is locked", () => {
    expect(canDrag(shift(), { ...scope, locked: true })).toBe(false);
  });
  it("is false for another department unless all are planned", () => {
    expect(canDrag(shift({ department_id: "d2" }), scope)).toBe(false);
    expect(canDrag(shift({ department_id: "d2" }), { ...scope, allDepartments: true })).toBe(true);
  });
  it("is false for a cancelled shift", () => {
    expect(canDrag(shift({ status: "cancelled" }), scope)).toBe(false);
  });
});

describe("the row a dragged shift is dropped on", () => {
  type Node = { row: string | null; inside?: Node };
  const el = (row: string | null, inside?: Node): Node & Pick<Element, "closest" | "contains"> => {
    const node = {
      row,
      inside,
      closest: () => (row === null ? null : { dataset: { member: row } }),
      contains: (other: unknown): boolean => {
        for (let n: Node | undefined = other as Node; n; n = n.inside) if (n === node) return true;
        return false;
      },
    };
    return node as never;
  };
  const member = (stack: unknown[], bar: unknown) =>
    rowUnder(stack as Element[], bar as Element)?.dataset.member;

  it("is the row under the pointer, not the one the bar came from", () => {
    const bar = el("alice");
    const words = el("alice", bar);
    expect(member([words, bar, el("ben"), el(null)], bar)).toBe("ben");
  });

  it("is another person's row when the pointer is over a shift of theirs", () => {
    const bar = el("alice");
    expect(member([bar, el("ben"), el("ben"), el(null)], bar)).toBe("ben");
  });

  it("is its own row when it only moves along it", () => {
    const bar = el("alice");
    expect(member([bar, el("alice"), el(null)], bar)).toBe("alice");
  });

  it("is no row outside the timeline", () => {
    const bar = el("alice");
    expect(member([bar, el(null)], bar)).toBeUndefined();
  });
});
