import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody } from "@/components/ui/open-row";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { listPeople, withCurrent } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { departmentCover } from "@/core/department-kind";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { eventsWorkspace } from "@/modules/events/access";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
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
  const [{ data: row }, { data: details, error: detailsError }, people, cover] = await Promise.all([
    loaded(
      supabase
        .from("ev_events")
        .select(EVENT_COLUMNS)
        .eq("id", eventId)
        .eq("organisation_id", org)
        .maybeSingle(),
    ),
    supabase
      .from("ev_event_details")
      .select(
        "contact_name, company, phone, email, quoted_total_pence, deposit_pence, deposit_due_on, deposit_paid_on, sales_notes, updated_at",
      )
      .eq("event_id", eventId)
      .eq("organisation_id", org)
      .maybeSingle(),
    listPeople(ws),
    departmentCover(ws),
  ]);
  // Saving an empty form would wipe the organiser's details.
  if (detailsError) throw new Error(`ev_event_details: ${detailsError.code}`);
  if (!row) notFound();
  const e = row as EventRow;
  if (eventsWorkspace(ws, cover, e.location_id).limited)
    return <EventsLimitPage title={t("edit")} back={base} failed={cover.failed} />;
  const closed = isClosed(e.status);
  // A closed booking shows only a notice, so its rooms, fields and answers are not read.
  const [{ spaces }, { fields }, answersRead] = closed
    ? [{ spaces: [] }, { fields: [] }, { answers: {}, failed: false }]
    : await Promise.all([
        loadSpaces(supabase, org, e.location_id),
        loadFields(supabase, org),
        loadAnswers(supabase, org, eventId),
      ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader back={{ href: `${base}/${e.id}`, label: e.title }} keepBack title={t("edit")} />
      {closed ? (
        <Alert tone="info">{t("closedHint")}</Alert>
      ) : (
        <>
          {answersRead.failed ? <Alert tone="warning">{t("answersLoadError")}</Alert> : null}
          <TintBox heading="h2" tone="peach" title={t("bookingDetails")}>
            <BoxBody className="[&>form]:max-w-3xl">
              <EventForm
                orgSlug={ws.organisation.slug}
                spaces={spaces}
                people={await withCurrent(ws, people, e.coordinator_id)}
                // Answers that could not be read are left out, so saving cannot overwrite them.
                fields={answersRead.failed ? [] : fields}
                answers={answersRead.answers}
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
                  details_saved_at: details?.updated_at ?? null,
                }}
              />
            </BoxBody>
          </TintBox>
        </>
      )}
    </div>
  );
}
