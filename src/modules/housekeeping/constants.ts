/**
 * Housekeeping & Rooms: the values the database allows and the pure rules the board uses.
 * The database (hk_* functions and RLS) enforces every rule again; these only decide what
 * to show.
 */

export const OCCUPANCIES = ["vacant", "occupied", "due_out", "departed", "arriving"] as const;
export type Occupancy = (typeof OCCUPANCIES)[number];

export const CLEANLINESS = ["dirty", "in_progress", "clean", "inspected"] as const;
export type Cleanliness = (typeof CLEANLINESS)[number];

export const SERVICES = ["in_service", "out_of_order", "out_of_service"] as const;
export type Service = (typeof SERVICES)[number];

export const PRIORITIES = [0, 1, 2, 3] as const;

export const BOARD_FILTERS = ["all", "mine", "dirty", "inspect", "ready"] as const;
export type BoardFilter = (typeof BOARD_FILTERS)[number];

/** What the board says about a room, in one word: the state that decides what happens next. */
export const ROOM_STATES = ["out_of_order", "dirty", "in_progress", "to_inspect", "ready"] as const;
export type RoomState = (typeof ROOM_STATES)[number];

export const STATE_TONE = {
  out_of_order: "neutral",
  dirty: "danger",
  in_progress: "warning",
  to_inspect: "info",
  ready: "success",
} as const satisfies Record<RoomState, string>;

export type BoardRoom = {
  room_id: string;
  number: string;
  floor: string | null;
  zone: string | null;
  occupancy: string;
  cleanliness: string;
  service: string;
  priority: number;
  assigned_to: string | null;
};

/**
 * The room's state on the board. With inspection required (the default, owner question 1
 * still open) a clean room is "to inspect" and only an inspected room is ready; without it a
 * clean room is ready too.
 */
export function roomState(
  room: Pick<BoardRoom, "cleanliness" | "service">,
  inspectionRequired: boolean,
): RoomState {
  if (room.service !== "in_service") return "out_of_order";
  switch (room.cleanliness) {
    case "in_progress":
      return "in_progress";
    case "clean":
      return inspectionRequired ? "to_inspect" : "ready";
    case "inspected":
      return "ready";
    default:
      return "dirty";
  }
}

/** Arrivals and due-outs first (they decide when rooms must be ready), then the rest. */
const OCCUPANCY_RANK: Record<string, number> = {
  arriving: 0,
  departed: 1,
  due_out: 2,
  occupied: 3,
  vacant: 4,
};

/** Natural order for room numbers: "2" before "10", "101" before "101A". */
export function compareRoomNumbers(a: string, b: string): number {
  return a.localeCompare(b, "en-GB", { numeric: true, sensitivity: "base" });
}

export function filterRooms<T extends BoardRoom>(
  rooms: T[],
  filter: BoardFilter,
  myMembershipId: string,
  inspectionRequired: boolean,
): T[] {
  return rooms.filter((r) => {
    const state = roomState(r, inspectionRequired);
    switch (filter) {
      case "mine":
        return r.assigned_to === myMembershipId;
      case "dirty":
        return state === "dirty" || state === "in_progress";
      case "inspect":
        return r.cleanliness === "clean" && r.service === "in_service";
      case "ready":
        return state === "ready";
      default:
        return true;
    }
  });
}

/**
 * Board order: higher priority first, then arrivals, departures and due-outs, then the room
 * number. A suggestion only; nothing is scheduled automatically.
 */
export function sortRooms<T extends BoardRoom>(rooms: T[]): T[] {
  return [...rooms].sort(
    (a, b) =>
      b.priority - a.priority ||
      (OCCUPANCY_RANK[a.occupancy] ?? 9) - (OCCUPANCY_RANK[b.occupancy] ?? 9) ||
      compareRoomNumbers(a.number, b.number),
  );
}

/**
 * A floor as shown on screen. Floors are free text: "2" needs the word added, "First floor"
 * already has it.
 */
export function floorLabel(floor: string, withWord: (label: string) => string): string {
  return /\bfloor\b/i.test(floor) ? floor : withWord(floor);
}

export type RoomGroup<T> = {
  /** "floor" for a floor, "area" for an area (no floor), null for rooms with neither. */
  kind: "floor" | "area" | null;
  label: string | null;
  rooms: T[];
};

/**
 * Rooms grouped by floor (or area when there is no floor): floors first, then areas, then
 * rooms with neither, each in natural order.
 */
export function groupRooms<T extends BoardRoom>(rooms: T[]): RoomGroup<T>[] {
  const groups = new Map<string, RoomGroup<T>>();
  for (const r of rooms) {
    const kind = r.floor ? "floor" : r.zone ? "area" : null;
    const label = r.floor ?? r.zone ?? null;
    const key = `${kind ?? ""}:${label ?? ""}`;
    const group = groups.get(key) ?? { kind, label, rooms: [] };
    group.rooms.push(r);
    groups.set(key, group);
  }
  const rank = (g: RoomGroup<T>) => (g.kind === "floor" ? 0 : g.kind === "area" ? 1 : 2);
  return [...groups.values()].sort(
    (a, b) => rank(a) - rank(b) || compareRoomNumbers(a.label ?? "", b.label ?? ""),
  );
}

/** Counts for the board's summary. */
export function countStates(rooms: BoardRoom[], inspectionRequired: boolean) {
  const counts: Record<RoomState, number> = {
    out_of_order: 0,
    dirty: 0,
    in_progress: 0,
    to_inspect: 0,
    ready: 0,
  };
  for (const r of rooms) counts[roomState(r, inspectionRequired)] += 1;
  return counts;
}

export const MAX_ROOMS_AT_ONCE = 200;

/**
 * Room numbers typed for "add several rooms": commas or new lines between entries, and
 * ranges such as "101-112" (numbers only, same width kept: "01-03" → 01, 02, 03). Returns
 * null when an entry is not valid, a range runs backwards, a number is longer than 20
 * characters, there are duplicates or more than 200 rooms.
 */
export function parseRoomNumbers(input: string): string[] | null {
  const out: string[] = [];
  const parts = input
    .split(/[,\n;]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  for (const part of parts) {
    const range = /^(\d{1,6})\s*[-–]\s*(\d{1,6})$/.exec(part);
    if (range) {
      const [from, to] = [Number(range[1]), Number(range[2])];
      if (to < from || to - from + 1 > MAX_ROOMS_AT_ONCE) return null;
      const width = range[1].length === range[2].length ? range[1].length : 0;
      for (let n = from; n <= to; n++) out.push(String(n).padStart(width, "0"));
    } else {
      if (part.length > 20) return null;
      out.push(part.replace(/\s+/g, " "));
    }
    if (out.length > MAX_ROOMS_AT_ONCE) return null;
  }
  const seen = new Set(out.map((n) => n.toLowerCase()));
  if (seen.size !== out.length) return null;
  return out;
}

/** A safe "HH:MM" (24-hour) for the check-in time setting, or null. */
export function parseTime(value: string): string | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)(?::00)?$/.exec(value.trim());
  return m ? `${m[1]}:${m[2]}` : null;
}
