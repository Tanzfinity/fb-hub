import { z } from "zod";

/**
 * RezLynx endpoints the app offers. Mirrors the keys in private.pms_endpoints (an allow-list
 * changed only by migrations); the database checks the key again. Never a free-text URL.
 * Adding an endpoint changes three places: private.pms_endpoints (a migration), this list, and
 * ALLOWED_HOST in supabase/functions/_shared/rezlynx/run.ts (then redeploy pms-sync).
 */
export const ENDPOINT_KEYS = ["rezlynx_gateway"] as const;
export type EndpointKey = (typeof ENDPOINT_KEYS)[number];

export const MODES = ["practice", "live"] as const;

const emptyToNull = (v: unknown) =>
  v === undefined || v === null || (typeof v === "string" && v.trim() === "") ? null : v;

const text = (max: number) => z.string().trim().min(1).max(max);
const optional = <T extends z.ZodType>(schema: T) => z.preprocess(emptyToNull, schema.nullable());
const required = <T extends z.ZodType>(schema: T) => z.preprocess(emptyToNull, schema);

// Interface ID (99999) and password (128) are stricter here than in the database (any positive
// integer; 200 characters), which is safe; Site ID and operator code match it (40).
const interfaceId = z.coerce.number().int().min(1).max(99999);
const rooms = z.coerce.number().int().min(1).max(5000);
const endpoint = z.enum(ENDPOINT_KEYS);
// Not trimmed: a password may start or end with a space.
const password = z.string().min(1).max(128);

const practiceSchema = z.object({
  mode: z.literal("practice"),
  // Details already entered stay with the connection, so going back to live is quick.
  siteId: optional(text(40)),
  interfaceId: optional(interfaceId),
  operatorCode: optional(text(40)),
  endpointKey: optional(endpoint),
  roomsToSell: optional(rooms),
});

const liveSchema = z.object({
  mode: z.literal("live"),
  siteId: required(text(40)),
  interfaceId: required(interfaceId),
  operatorCode: required(text(40)),
  endpointKey: required(endpoint),
  // Optional when editing: left empty, the saved password is kept.
  password: z.preprocess(
    (v) => (v === undefined || v === null || v === "" ? null : v),
    password.nullable(),
  ),
  roomsToSell: optional(rooms),
});

/** Settings → Integrations: a property's connection (practice figures or RezLynx). */
export const connectionSchema = z.discriminatedUnion("mode", [practiceSchema, liveSchema]);
export type ConnectionInput = z.infer<typeof connectionSchema>;

/** Rooms to sell on its own; empty clears it (occupancy is then not shown). `from`: the day it starts, empty for today. */
export const roomsSchema = z.object({ roomsToSell: optional(rooms) });
export const roomsFromSchema = optional(z.iso.date());

export const locationSchema = z.object({ locationId: z.uuid() });

/** What the card says about the last sync. */
export type SyncState = "never" | "ok" | "partial" | "auth" | "timeout" | "fault";

export function syncState(c: {
  last_status: string | null;
  last_error_code: string | null;
}): SyncState {
  if (c.last_status === "ok") return "ok";
  if (c.last_status === "partial") return "partial";
  if (c.last_status === "error") {
    return c.last_error_code === "auth" || c.last_error_code === "timeout"
      ? c.last_error_code
      : "fault";
  }
  return "never";
}
