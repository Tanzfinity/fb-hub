import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { DoorOpen } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { formatLongDate } from "@/core/time";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProperty } from "@/core/properties";
import { departmentCover } from "@/core/department-kind";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { eventsWorkspace } from "@/modules/events/access";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { setSpaceArchived } from "@/modules/events/actions";
import { SpaceForm } from "@/modules/events/components/space-form";
import { loadSpaces } from "@/modules/events/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events.rooms");
  return { title: t("title") };
}

export default async function RoomsPage({ params }: PageProps<"/app/[orgSlug]/events/rooms">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  requirePermission(ws, "events.manage");
  const t = await getTranslations("events.rooms");
  const te = await getTranslations("events");
  const slug = ws.organisation.slug;
  const [{ current }, cover] = await Promise.all([getCurrentProperty(ws), departmentCover(ws)]);
  if (eventsWorkspace(ws, cover, current?.id ?? null).limited)
    return (
      <EventsLimitPage title={t("title")} back={`/app/${slug}/events`} failed={cover.failed} />
    );
  const supabase = await createClient();
  const { spaces, failed } = current
    ? await loadSpaces(supabase, ws.organisation.id, current.id)
    : { spaces: [], failed: false };
  const active = spaces.filter((s) => !s.archived_at);
  const archived = spaces.filter((s) => s.archived_at);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
        title={t("title")}
        description={t("description")}
      />
      <EventsTabs ws={ws} />
      {failed ? <Alert tone="danger">{te("loadError")}</Alert> : null}
      {!current ? (
        <Alert tone="info">{te("chooseProperty")}</Alert>
      ) : (
        <>
          {active.length === 0 ? (
            <EmptyState icon={DoorOpen} title={t("noneTitle")} body={t("none")} />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {active.map((s) => (
                <Card key={s.id}>
                  <CardHeader>
                    <CardTitle>{s.name}</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                    <SpaceForm orgSlug={slug} locationId={null} space={s} />
                    <ActionForm action={setSpaceArchived}>
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="spaceId" value={s.id} />
                      <input type="hidden" name="archived" value="1" />
                      <SubmitButton size="sm" variant="ghost" className="self-start">
                        {t("archive")}
                      </SubmitButton>
                    </ActionForm>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
          <Card>
            <CardHeader>
              <CardTitle>{t("addTitle")}</CardTitle>
            </CardHeader>
            <CardContent>
              <SpaceForm orgSlug={slug} locationId={current.id} space={null} />
            </CardContent>
          </Card>
          {archived.length ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("archivedTitle")}</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <ul className="divide-border divide-y">
                  {archived.map((s) => (
                    <li key={s.id} className="flex items-center gap-3 px-4 py-3 sm:px-6">
                      <span className="flex-1 font-medium">{s.name}</span>
                      <Badge>{t("archived")}</Badge>
                      <ActionForm action={setSpaceArchived}>
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="spaceId" value={s.id} />
                        <input type="hidden" name="archived" value="0" />
                        <SubmitButton size="sm" variant="secondary">
                          {t("restore")}
                        </SubmitButton>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}
