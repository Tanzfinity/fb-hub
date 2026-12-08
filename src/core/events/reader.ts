import "server-only";
import { z } from "zod";
import type { createClient } from "@/lib/supabase/server";
import { BUSINESS_EVENT_KINDS, toBusinessEvent, type BusinessEvent } from "./types";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Newest first; at most 500 a call (below PostgREST's 1,000-row cap). */
export const EVENTS_PAGE_LIMIT = 500;

const COLUMNS =
  "id, organisation_id, location_id, department_id, occurred_at, kind, entity_type, entity_id, actor_membership_id, subject_membership_id, sensitivity, payload";

export const eventQuerySchema = z
  .object({
    organisationId: z.uuid(),
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
    kinds: z.array(z.enum(BUSINESS_EVENT_KINDS)).min(1).optional(),
    locationId: z.uuid().optional(),
    /** Keyset paging: pass the last event's occurredAt and id to read the next page. */
    before: z.object({ occurredAt: z.iso.datetime({ offset: true }), id: z.uuid() }).optional(),
    limit: z.number().int().min(1).max(EVENTS_PAGE_LIMIT).default(100),
  })
  .refine((q) => Date.parse(q.from) < Date.parse(q.to), { message: "from must be before to" });

export type EventQuery = z.input<typeof eventQuerySchema>;

/**
 * Reads business events as the signed-in person: RLS decides which they see (each kind
 * under its source record's rules as the record was when the event was written: same module,
 * permission and scope; an event outlives a deleted source row; restricted events never). Time range is [from, to). The query is limited to the kinds
 * this build knows (all of them when `kinds` is omitted), so a page is never shortened by
 * rows of newer kinds that would be dropped here: a page shorter than `limit` is the end.
 */
export async function listBusinessEvents(
  supabase: Supabase,
  query: EventQuery,
): Promise<{ events: BusinessEvent[]; error: string | null }> {
  const parsed = eventQuerySchema.safeParse(query);
  if (!parsed.success) return { events: [], error: "invalid_query" };
  const q = parsed.data;

  let req = supabase
    .from("business_events")
    .select(COLUMNS)
    .eq("organisation_id", q.organisationId)
    .gte("occurred_at", q.from)
    .lt("occurred_at", q.to);
  req = req.in("kind", q.kinds ?? [...BUSINESS_EVENT_KINDS]);
  if (q.locationId) req = req.eq("location_id", q.locationId);
  if (q.before) {
    // Keyset: strictly older, or the same time with a smaller id (the order's tie-breaker).
    const at = JSON.stringify(q.before.occurredAt);
    req = req.or(`occurred_at.lt.${at},and(occurred_at.eq.${at},id.lt.${q.before.id})`);
  }
  const { data, error } = await req
    .order("occurred_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(q.limit);
  if (error) return { events: [], error: error.code ?? "query_failed" };
  const events = (data ?? []).flatMap((row) => {
    const e = toBusinessEvent(row);
    return e ? [e] : [];
  });
  return { events, error: null };
}
