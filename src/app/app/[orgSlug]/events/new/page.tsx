import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody } from "@/components/ui/open-row";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { listPeople } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { departmentCover } from "@/core/department-kind";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { londonLocalToIso } from "@/core/time";
import { parseDay } from "@/modules/events/calendar";
import { eventsWorkspace } from "@/modules/events/access";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { EventForm } from "@/modules/events/components/event-form";
import { loadFields, loadSpaces, loadTemplateChoices } from "@/modules/events/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events");
  return { title: t("new") };
}

export default async function NewEventPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/events/new">) {
  const { orgSlug } = await params;
  // The calendar opens this page for the day (and room) that was chosen there.
  const asked = await searchParams;
  const day = parseDay(asked.date);
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  requirePermission(ws, "events.manage");
  const t = await getTranslations("events");
  const base = `/app/${ws.organisation.slug}/events`;
  const [{ current }, cover] = await Promise.all([getCurrentProperty(ws), departmentCover(ws)]);
  if (eventsWorkspace(ws, cover, current?.id ?? null).limited)
    return <EventsLimitPage title={t("new")} back={base} failed={cover.failed} />;
  const supabase = await createClient();
  const [{ spaces }, people, { fields }, { choices }] = await Promise.all([
    current ? loadSpaces(supabase, ws.organisation.id, current.id) : { spaces: [] },
    listPeople(ws),
    loadFields(supabase, ws.organisation.id),
    loadTemplateChoices(supabase, ws.organisation.id),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("title") }}
        title={t("new")}
        description={[current?.name, t("newHint")].filter(Boolean).join(" · ")}
      />
      {!current ? (
        <Alert tone="info">{t("chooseProperty")}</Alert>
      ) : (
        <TintBox heading="h2" tone="peach" title={t("bookingDetails")}>
          <BoxBody className="[&>form]:max-w-3xl">
            <EventForm
              orgSlug={ws.organisation.slug}
              spaces={spaces}
              people={people}
              fields={fields}
              templates={choices}
              values={{
                id: null,
                location_id: current.id,
                space_id: spaces.find((s) => s.id === asked.room && !s.archived_at)?.id ?? null,
                title: "",
                event_type: "private_dining",
                starts_at: day ? londonLocalToIso(`${day}T12:00`) : null,
                ends_at: day ? londonLocalToIso(`${day}T17:00`) : null,
                guests: null,
                final_numbers_due: null,
                layout: null,
                team_notes: null,
                coordinator_id: null,
                contact_name: null,
                company: null,
                phone: null,
                email: null,
                quoted_total_pence: null,
                deposit_pence: null,
                deposit_due_on: null,
                deposit_paid_on: null,
                sales_notes: null,
              }}
            />
          </BoxBody>
        </TintBox>
      )}
    </div>
  );
}
