import "server-only";
import { notFound } from "next/navigation";
import { departmentCover } from "@/core/department-kind";
import { getCurrentProperty } from "@/core/properties";
import { uuidSchema } from "@/core/schemas";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { eventsWorkspace } from "../access";

/** Who may work with invoices at the property that is open, or the one a link names (`at`). */
export async function invoicesProperty(orgSlug: string, at: unknown) {
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  requirePermission(ws, "events.invoices");
  const [{ current: working, properties }, cover] = await Promise.all([
    getCurrentProperty(ws),
    departmentCover(ws),
  ]);
  const current = properties.find((p) => p.id === at) ?? working;
  return {
    ws,
    current,
    base: `/app/${ws.organisation.slug}/events`,
    limited: eventsWorkspace(ws, cover, current?.id ?? null).limited,
    failed: cover.failed,
  };
}

/** One booking, for writing its invoices. A closed or past booking can still be invoiced. */
export async function bookingForInvoices(orgSlug: string, eventId: string) {
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  requirePermission(ws, "events.invoices");
  if (!uuidSchema.safeParse(eventId).success) notFound();
  const org = ws.organisation.id;
  const supabase = await createClient();
  const [cover, { data: event, error: eventError }, { data: details, error: detailsError }] =
    await Promise.all([
      departmentCover(ws),
      supabase
        .from("ev_events")
        .select("id, title, starts_at, location_id, guests, final_guests")
        .eq("organisation_id", org)
        .eq("id", eventId)
        .maybeSingle(),
      // Only people with events.manage can read these; for others there is simply no row.
      supabase
        .from("ev_event_details")
        .select("contact_name, company, deposit_pence, deposit_due_on")
        .eq("organisation_id", org)
        .eq("event_id", eventId)
        .maybeSingle(),
    ]);
  const failure = eventError ?? detailsError;
  if (failure) throw new Error(`events invoices: ${failure.code}`);
  if (!event) notFound();
  const events = `/app/${ws.organisation.slug}/events`;
  return {
    ws,
    org,
    supabase,
    event,
    details,
    limited: eventsWorkspace(ws, cover, event.location_id).limited,
    failed: cover.failed,
    events,
    base: `${events}/${eventId}/invoices`,
    tab: `${events}/${eventId}?tab=invoices`,
  };
}
