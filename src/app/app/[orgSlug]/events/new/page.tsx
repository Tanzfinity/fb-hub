import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { listPeople } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { departmentCover } from "@/core/department-kind";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { eventsWorkspace } from "@/modules/events/access";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { EventForm } from "@/modules/events/components/event-form";
import { loadFields, loadSpaces, loadTemplateChoices } from "@/modules/events/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events");
  return { title: t("new") };
}

export default async function NewEventPage({ params }: PageProps<"/app/[orgSlug]/events/new">) {
  const { orgSlug } = await params;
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
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("title") }}
        eyebrow={current?.name}
        title={t("new")}
        description={t("newHint")}
      />
      {!current ? (
        <Alert tone="info">{t("chooseProperty")}</Alert>
      ) : (
        <Card>
          <CardContent className="pt-6">
            <EventForm
              orgSlug={ws.organisation.slug}
              spaces={spaces}
              people={people}
              fields={fields}
              templates={choices}
              values={{
                id: null,
                location_id: current.id,
                space_id: null,
                title: "",
                event_type: "private_dining",
                starts_at: null,
                ends_at: null,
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
          </CardContent>
        </Card>
      )}
    </div>
  );
}
