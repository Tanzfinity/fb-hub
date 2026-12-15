import { z } from "zod";
import { londonLocalToIso } from "@/core/time";

// Lost property and fault reporting: pure rules shared by the actions and the screens.

export const LOST_STATUSES = [
  "held",
  "claimed",
  "returned",
  "handed_to_police",
  "disposed",
] as const;
export type LostStatus = (typeof LOST_STATUSES)[number];

/** Statuses that close an item (claimed stays open until it is returned). */
export const CLOSED_LOST_STATUSES: readonly LostStatus[] = [
  "returned",
  "handed_to_police",
  "disposed",
];

export const LOST_CATEGORIES = [
  "clothing",
  "electronics",
  "jewellery",
  "documents",
  "money",
  "keys",
  "bag",
  "other",
] as const;
export type LostCategory = (typeof LOST_CATEGORIES)[number];

export const FAULT_PRIORITIES = ["low", "normal", "high", "urgent"] as const;

export type Tone = "info" | "success" | "warning" | "neutral";

export function lostStatusTone(status: LostStatus): Tone {
  switch (status) {
    case "held":
      return "info";
    case "claimed":
      return "warning";
    case "returned":
      return "success";
    default:
      return "neutral";
  }
}

/** True once the keeping date (YYYY-MM-DD) is before today (YYYY-MM-DD, business time). */
export function isPastKeeping(disposeAfter: string, today: string): boolean {
  return disposeAfter < today;
}

const emptyToNull = (v: unknown) =>
  v === "" || v === undefined || v === null || (typeof v === "string" && v.trim() === "")
    ? null
    : v;

export const faultSchema = z.object({
  roomId: z.uuid(),
  clientId: z.uuid(),
  title: z.string().trim().min(3).max(80),
  details: z.preprocess(emptyToNull, z.string().trim().max(2000).nullable()),
  priority: z.enum(FAULT_PRIORITIES),
  outOfOrder: z.preprocess((v) => v === "1" || v === "on" || v === true, z.boolean()),
});

export const lostStatusSchema = z
  .object({
    itemId: z.uuid(),
    status: z.enum(["claimed", "returned", "handed_to_police", "disposed"]),
    note: z.preprocess(emptyToNull, z.string().trim().max(500).nullable()),
  })
  .refine((d) => d.status !== "disposed" || d.note !== null, { path: ["note"] });

export const keepDaysSchema = z.coerce.number().int().min(1).max(3650);

export const lostItemSchema = z.object({
  locationId: z.uuid(),
  roomId: z.preprocess(emptyToNull, z.uuid().nullable()),
  description: z.string().trim().min(3).max(300),
  category: z.enum(LOST_CATEGORIES),
  storage: z.preprocess(emptyToNull, z.string().trim().max(120).nullable()),
  // A datetime-local value in London time; blank means "now" (the database fills it in).
  foundAt: z.preprocess(
    emptyToNull,
    z
      .string()
      .nullable()
      .transform((v, ctx) => {
        if (v === null) return null;
        const iso = londonLocalToIso(v);
        if (!iso) ctx.addIssue({ code: "custom", message: "foundAt" });
        return iso;
      }),
  ),
  clientId: z.uuid(),
});

export type LostFilters = {
  status: LostStatus | "all";
  roomId: string | null;
  from: string | null;
  to: string | null;
  q: string;
};

/** The list's filters from the address bar: unknown values fall back to the defaults. */
export function parseLostFilters(sp: Record<string, string | string[] | undefined>): LostFilters {
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  const status = one("status");
  const date = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const room = one("room");
  return {
    status:
      status === "all" || (LOST_STATUSES as readonly string[]).includes(status)
        ? (status as LostFilters["status"])
        : "held",
    roomId: z.uuid().safeParse(room).success ? room : null,
    from: date(one("from")),
    to: date(one("to")),
    q: one("q").trim().slice(0, 100),
  };
}
