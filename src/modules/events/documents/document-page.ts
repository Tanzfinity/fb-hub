import "server-only";
import { notFound } from "next/navigation";
import { departmentCover } from "@/core/department-kind";
import { uuidSchema } from "@/core/schemas";
import { can, getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { eventsWorkspace } from "../access";
import { isClosed, type EventStatus } from "../constants";

/**
 * One booking, for the people who sell its events: the start of every document page. `reading`:
 * people who work with invoices may read what was agreed, without changing it.
 */
export async function documentPage(
  orgSlug: string,
  eventId: string,
  { reading = false }: { reading?: boolean } = {},
) {
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  if (!reading || !can(ws, "events.invoices")) requirePermission(ws, "events.manage");
  if (!uuidSchema.safeParse(eventId).success) notFound();
  const org = ws.organisation.id;
  const supabase = await createClient();
  const [cover, { data: event, error: eventError }, { data: details, error: detailsError }] =
    await Promise.all([
      departmentCover(ws),
      supabase
        .from("ev_events")
        .select("id, title, status, starts_at, ends_at, location_id, guests")
        .eq("organisation_id", org)
        .eq("id", eventId)
        .maybeSingle(),
      supabase
        .from("ev_event_details")
        .select("contact_name, company, email, deposit_pence, deposit_due_on, deposit_paid_on")
        .eq("organisation_id", org)
        .eq("event_id", eventId)
        .maybeSingle(),
    ]);
  // A failed read shows the page's "try again", not "not found" or an empty form.
  const failure = eventError ?? detailsError;
  if (failure) throw new Error(`events documents: ${failure.code}`);
  if (!event) notFound();
  const page = `/app/${ws.organisation.slug}/events/${eventId}`;
  const here = eventsWorkspace(ws, cover, event.location_id);
  return {
    ws,
    /** May write, send and withdraw: false for somebody who only reads. */
    manages: can(here.ws, "events.manage"),
    org,
    supabase,
    event,
    details,
    /** Closed bookings keep their documents and get no new ones. */
    open: !isClosed(event.status as EventStatus) && new Date(event.ends_at).getTime() > Date.now(),
    limited: here.limited,
    failed: cover.failed,
    base: `${page}/documents`,
    tab: `${page}?tab=documents`,
  };
}
