import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { listPeople } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { EventForm } from "@/modules/events/components/event-form";
import { isClosed } from "@/modules/events/constants";
import {
  EVENT_COLUMNS,
  loadAnswers,
  loadFields,
  loadSpaces,
  type EventRow,
} from "@/modules/events/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events");
  return { title: t("edit") };
}

export default async function EditEventPage({
  params,
}: PageProps<"/app/[orgSlug]/events/[eventId]/edit">) {
  const { orgSlug, eventId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  requirePermission(ws, "events.manage");
  if (!uuidSchema.safeParse(eventId).success) notFound();
  const t = await getTranslations("events");
  const base = `/app/${ws.organisation.slug}/events`;
  const org = ws.organisation.id;
  const supabase = await createClient();
  const [{ data: row }, { data: details }, people, { fields }, answers] = await Promise.all([
    supabase
      .from("ev_events")
      .select(EVENT_COLUMNS)
      .eq("id", eventId)
      .eq("organisation_id", org)
      .maybeSingle(),
    supabase
      .from("ev_event_details")
      .select(
        "contact_name, company, phone, email, quoted_total_pence, deposit_pence, deposit_due_on, deposit_paid_on, sales_notes",
      )
      .eq("event_id", eventId)
      .eq("organisation_id", org)
      .maybeSingle(),
    listPeople(ws),
    loadFields(supabase, org),
    loadAnswers(supabase, org, eventId),
  ]);
  if (!row) notFound();
  const e = row as EventRow;
  const { spaces } = await loadSpaces(supabase, org, e.location_id);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader back={{ href: `${base}/${e.id}`, label: e.title }} title={t("edit")} />
      {isClosed(e.status) ? (
        <Alert tone="info">{t("closedHint")}</Alert>
      ) : (
        <Card>
          <CardContent className="pt-6">
            <EventForm
              orgSlug={ws.organisation.slug}
              spaces={spaces}
              people={people}
              fields={fields}
              answers={answers}
              values={{
                ...e,
                contact_name: details?.contact_name ?? null,
                company: details?.company ?? null,
                phone: details?.phone ?? null,
                email: details?.email ?? null,
                quoted_total_pence: details?.quoted_total_pence ?? null,
                deposit_pence: details?.deposit_pence ?? null,
                deposit_due_on: details?.deposit_due_on ?? null,
                deposit_paid_on: details?.deposit_paid_on ?? null,
                sales_notes: details?.sales_notes ?? null,
              }}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
