import { addDays, isoToLondonLocal, londonLocalToIso } from "@/core/time";

/**
 * Draft edits on the manager's rota board. Moves, copies, new shifts, removals,
 * days off and leave are kept in the browser as a list of operations until the
 * manager saves them; nothing is written before then. Pure functions, so the
 * semantics (a normal drag moves, Shift-drag copies and keeps the source,
 * discard restores, save sends only the reviewed changes) are unit-tested.
 */

export type BoardShift = {
  id: string;
  membershipId: string | null;
  departmentId: string | null;
  startsAt: string;
  endsAt: string;
  breakMinutes: number;
  breakStart: string | null;
  roleLabel: string | null;
  notes: string | null;
  isTraining: boolean;
  requiredSkillId: string | null;
  status: "draft" | "published";
  /** Changed since it was last published (saved, not yet announced). */
  changed: boolean;
};

export type DraftOp =
  | { kind: "move"; id: string; membershipId: string | null; date: string }
  | { kind: "copy"; id: string; membershipId: string | null; date: string; newId: string }
  | { kind: "add"; shift: BoardShift }
  | { kind: "remove"; id: string }
  | { kind: "assign"; id: string; membershipId: string | null }
  | { kind: "dayOff"; membershipId: string; date: string; off: boolean }
  | {
      kind: "leave";
      membershipId: string;
      typeId: string;
      typeName: string;
      from: string;
      to: string;
      openShifts: boolean;
    }
  /** Several changes added at once (copy a week, regular schedules, fill, import); undone together. */
  | { kind: "batch"; ops: DraftOp[] };

export type DraftLeave = Extract<DraftOp, { kind: "leave" }>;

export type BoardBase = {
  shifts: BoardShift[];
  /** "membershipId|YYYY-MM-DD" */
  daysOff: ReadonlySet<string>;
};

export type DraftState = {
  shifts: BoardShift[];
  daysOff: Set<string>;
  leave: DraftLeave[];
  /** Ids of shifts that differ from the saved rota (moved, copied, added, reassigned). */
  touched: Set<string>;
};

/** Operations sent to the server (public.apply_rota_changes). */
export type ServerOp =
  | ({ op: "update"; id: string } & ShiftFields)
  | ({ op: "insert"; ref: string; location_id: string } & ShiftFields)
  | { op: "cancel"; id: string }
  | { op: "day_off"; membership_id: string; day: string; off: boolean }
  | { op: "leave"; membership_id: string; type_id: string; starts_on: string; ends_on: string };

export type ShiftFields = {
  membership_id: string | null;
  department_id: string | null;
  starts_at: string;
  ends_at: string;
  break_minutes: number;
  break_start: string | null;
  role_label: string | null;
  notes: string | null;
  is_training: boolean;
  required_skill_id: string | null;
};

export const NEW_PREFIX = "new-";
export const isNewId = (id: string) => id.startsWith(NEW_PREFIX);
export const dayKey = (membershipId: string, date: string) => `${membershipId}|${date}`;
/** London date of a shift's start. */
export const shiftDate = (s: Pick<BoardShift, "startsAt">) =>
  isoToLondonLocal(s.startsAt).slice(0, 10);

/** The same London clock times on another day (an overnight shift stays overnight). */
export function onDate(s: Pick<BoardShift, "startsAt" | "endsAt">, date: string) {
  const from = isoToLondonLocal(s.startsAt);
  const to = isoToLondonLocal(s.endsAt);
  const span = Math.round(
    (Date.parse(`${to.slice(0, 10)}T12:00:00Z`) - Date.parse(`${from.slice(0, 10)}T12:00:00Z`)) /
      864e5,
  );
  const startsAt = londonLocalToIso(`${date}T${from.slice(11, 16)}`) ?? s.startsAt;
  const endsAt = londonLocalToIso(`${addDays(date, span)}T${to.slice(11, 16)}`) ?? s.endsAt;
  return { startsAt, endsAt };
}

/** Applies the draft operations, in order, to the saved rota. */
export function applyDraft(base: BoardBase, ops: readonly DraftOp[]): DraftState {
  let shifts = base.shifts.map((s) => ({ ...s }));
  const daysOff = new Set(base.daysOff);
  const leave: DraftLeave[] = [];
  const touched = new Set<string>();
  const clearDayOff = (s: BoardShift) => {
    if (s.membershipId) daysOff.delete(dayKey(s.membershipId, shiftDate(s)));
  };
  const run = (op: DraftOp) => {
    switch (op.kind) {
      case "batch":
        for (const o of op.ops) run(o);
        break;
      case "move": {
        const s = shifts.find((x) => x.id === op.id);
        if (!s) break;
        Object.assign(s, onDate(s, op.date), { membershipId: op.membershipId });
        touched.add(s.id);
        clearDayOff(s);
        break;
      }
      case "copy": {
        const s = shifts.find((x) => x.id === op.id);
        if (!s) break;
        const copy: BoardShift = {
          ...s,
          ...onDate(s, op.date),
          id: op.newId,
          membershipId: op.membershipId,
          status: "draft",
          changed: false,
        };
        shifts.push(copy);
        touched.add(copy.id);
        clearDayOff(copy);
        break;
      }
      case "add":
        shifts.push({ ...op.shift });
        touched.add(op.shift.id);
        clearDayOff(op.shift);
        break;
      case "remove":
        shifts = shifts.filter((x) => x.id !== op.id);
        touched.delete(op.id);
        break;
      case "assign": {
        const s = shifts.find((x) => x.id === op.id);
        if (!s) break;
        s.membershipId = op.membershipId;
        touched.add(s.id);
        clearDayOff(s);
        break;
      }
      case "dayOff":
        if (op.off) daysOff.add(dayKey(op.membershipId, op.date));
        else daysOff.delete(dayKey(op.membershipId, op.date));
        break;
      case "leave": {
        leave.push(op);
        for (let d = op.from; d <= op.to; d = addDays(d, 1))
          daysOff.delete(dayKey(op.membershipId, d));
        if (op.openShifts) {
          for (const s of shifts) {
            const d = shiftDate(s);
            if (s.membershipId === op.membershipId && op.from <= d && d <= op.to) {
              s.membershipId = null;
              touched.add(s.id);
            }
          }
        }
        break;
      }
    }
  };
  for (const op of ops) run(op);
  return { shifts, daysOff, leave, touched };
}

const fields = (s: BoardShift): ShiftFields => ({
  membership_id: s.membershipId,
  department_id: s.departmentId,
  starts_at: new Date(s.startsAt).toISOString(),
  ends_at: new Date(s.endsAt).toISOString(),
  break_minutes: s.breakMinutes,
  break_start: s.breakStart,
  role_label: s.roleLabel,
  notes: s.notes,
  is_training: s.isTraining,
  required_skill_id: s.requiredSkillId,
});
const same = (a: BoardShift, b: BoardShift) =>
  JSON.stringify(fields(a)) === JSON.stringify(fields(b));

/**
 * What saving would do: the difference between the saved rota and the draft.
 * Only real differences are sent (moving a shift away and back sends nothing).
 * Order: removals, changes, new shifts, days off, then leave.
 */
export function diffDraft(
  base: BoardBase,
  ops: readonly DraftOp[],
  locationId: string,
): ServerOp[] {
  const draft = applyDraft(base, ops);
  const byId = new Map(draft.shifts.map((s) => [s.id, s]));
  const out: ServerOp[] = [];
  for (const s of base.shifts) if (!byId.has(s.id)) out.push({ op: "cancel", id: s.id });
  for (const s of base.shifts) {
    const now = byId.get(s.id);
    if (now && !same(s, now)) out.push({ op: "update", id: s.id, ...fields(now) });
  }
  for (const s of draft.shifts)
    if (isNewId(s.id)) out.push({ op: "insert", ref: s.id, location_id: locationId, ...fields(s) });
  for (const k of draft.daysOff)
    if (!base.daysOff.has(k)) {
      const [membership_id, day] = k.split("|");
      out.push({ op: "day_off", membership_id, day, off: true });
    }
  for (const k of base.daysOff)
    if (!draft.daysOff.has(k)) {
      const [membership_id, day] = k.split("|");
      // Leave removes the day off itself; no separate change is needed.
      const coveredByLeave = draft.leave.some(
        (l) => l.membershipId === membership_id && l.from <= day && day <= l.to,
      );
      if (!coveredByLeave) out.push({ op: "day_off", membership_id, day, off: false });
    }
  for (const l of draft.leave)
    out.push({
      op: "leave",
      membership_id: l.membershipId,
      type_id: l.typeId,
      starts_on: l.from,
      ends_on: l.to,
    });
  return out;
}

/** Counts for the save bar and the confirmation summary. */
export function summarise(base: BoardBase, changes: readonly ServerOp[]) {
  const published = new Set(base.shifts.filter((s) => s.status === "published").map((s) => s.id));
  let added = 0;
  let changed = 0;
  let removed = 0;
  let daysOff = 0;
  let leave = 0;
  let publishedTouched = 0;
  for (const c of changes) {
    if (c.op === "insert") added++;
    else if (c.op === "update") changed++;
    else if (c.op === "cancel") removed++;
    else if (c.op === "day_off") daysOff++;
    else leave++;
    if ((c.op === "update" || c.op === "cancel") && published.has(c.id)) publishedTouched++;
  }
  return { added, changed, removed, daysOff, leave, publishedTouched, total: changes.length };
}
