/** Events and banqueting: shared lists and helpers (pure, no server code). */

export const EVENT_TYPES = [
  "wedding",
  "private_dining",
  "party",
  "conference",
  "meeting",
  "funeral",
  "christmas",
  "other",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const EVENT_STATUSES = [
  "enquiry",
  "provisional",
  "confirmed",
  "completed",
  "cancelled",
] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const LAYOUTS = [
  "banquet",
  "cabaret",
  "theatre",
  "classroom",
  "boardroom",
  "u_shape",
  "reception",
  "other",
] as const;
export type Layout = (typeof LAYOUTS)[number];

export const SHEET_SECTIONS = [
  "timings",
  "food",
  "drinks",
  "room",
  "equipment",
  "staffing",
  "other",
] as const;
export type SheetSection = (typeof SHEET_SECTIONS)[number];

export const MAX_SHEET_ROWS = 200;
/** Reader limits; ev_set_sheet_readers enforces the same numbers. */
export const MAX_READER_DEPARTMENTS = 20;
export const MAX_READER_PEOPLE = 50;
export const MAX_FIELDS = 50;
export const MAX_TEMPLATES = 50;

export const STATUS_TONE: Record<
  EventStatus,
  "neutral" | "info" | "warning" | "success" | "danger"
> = {
  enquiry: "neutral",
  provisional: "warning",
  confirmed: "success",
  completed: "info",
  cancelled: "danger",
};

/** The moves the database allows from each status (mirrors public.ev_set_status). */
export const NEXT_STATUSES: Record<EventStatus, EventStatus[]> = {
  enquiry: ["provisional", "confirmed", "cancelled"],
  provisional: ["confirmed", "enquiry", "cancelled"],
  confirmed: ["completed", "provisional", "cancelled"],
  completed: ["confirmed"],
  cancelled: ["enquiry"],
};

/** Statuses the team (events.view) can see. */
export const TEAM_STATUSES: EventStatus[] = ["confirmed", "completed"];

export function isClosed(status: EventStatus): boolean {
  return status === "completed" || status === "cancelled";
}

/** Whole number from a form field, or null when empty; NaN when not a whole number. */
export function parseWhole(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value.trim() === "") return null;
  const v = value.trim().replace(/,/g, "");
  return /^\d+$/.test(v) ? Number(v) : Number.NaN;
}

export type SheetLine = {
  /** Present for lines already saved; lets the database keep a priced line's price. */
  id?: string;
  /** True when the line carries a price the editor cannot see (non-managers). */
  priced?: boolean;
  section: SheetSection;
  at_time: string | null;
  description: string;
  quantity: number | null;
  unit_price_pence: number | null;
  notes: string | null;
};

export type DietaryNeed = {
  guest_label: string;
  guests: number;
  requirement: string;
  allergens: string[];
};

/** The issued function sheet, as frozen by public.ev_issue_sheet (no prices). */
export type SheetSnapshot = {
  title: string;
  event_type: EventType;
  starts_at: string;
  ends_at: string;
  guests: number;
  final_guests: number | null;
  layout: Layout | null;
  team_notes: string | null;
  location: string | null;
  space: string | null;
  coordinator: string | null;
  lines: Omit<SheetLine, "unit_price_pence">[];
  dietary: DietaryNeed[];
  /** Extra booking details, frozen when issued (older snapshots have none). */
  fields?: { name: string; value: string }[];
  /** The newest current menu when issued (older snapshots have none). */
  menu?: { id: string; version: number; file_name: string } | null;
};

/** Sum of quantity × unit price for priced lines, in pence. */
export function sheetTotalPence(lines: Pick<SheetLine, "quantity" | "unit_price_pence">[]): number {
  return lines.reduce(
    (sum, l) => sum + (l.unit_price_pence !== null ? (l.quantity ?? 1) * l.unit_price_pence : 0),
    0,
  );
}

/** Groups lines by section in the fixed section order, keeping their order within a section. */
export function groupBySection<T extends { section: SheetSection }>(
  lines: T[],
): { section: SheetSection; lines: T[] }[] {
  return SHEET_SECTIONS.map((section) => ({
    section,
    lines: lines.filter((l) => l.section === section),
  })).filter((g) => g.lines.length > 0);
}

/** Guests to cater for: final numbers when recorded, otherwise the expected number. */
export function guestsToCater(e: { guests: number; final_guests: number | null }): number {
  return e.final_guests ?? e.guests;
}
