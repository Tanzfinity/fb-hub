import type { Metadata } from "next";
import { OtherPropertyLine } from "@/components/other-property-line";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { ActionRow, BoxBody, OpenRow } from "@/components/ui/open-row";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { ListRows } from "../../_hubs/list-rows";
import { PageHeader } from "@/components/app-shell/page-header";
import { EventsTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert, EmptyState } from "@/components/ui/feedback";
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

export default async function RoomsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/events/rooms">) {
  const { orgSlug } = await params;
  const adding = (await searchParams).new === "room";
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  requirePermission(ws, "events.manage");
  const t = await getTranslations("events.rooms");
  const te = await getTranslations("events");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/events/rooms`;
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
        title={t("title")}
        description={t("description")}
        actions={
          current && !adding ? (
            <Button asChild>
              <Link href={`${base}?new=room#new-room`}>{t("addTitle")}</Link>
            </Button>
          ) : null
        }
      />
      <EventsTabs ws={ws} />
      {!failed && spaces.length === 0 ? <OtherPropertyLine ws={ws} what="eventRooms" /> : null}
      {failed ? <Alert tone="danger">{te("loadError")}</Alert> : null}
      {!current ? (
        <Alert tone="info">{te("chooseProperty")}</Alert>
      ) : (
        <>
          {adding ? (
            <TintBox
              heading="h2"
              id="new-room"
              tone="mauve"
              title={t("addTitle")}
              className="scroll-mt-24"
            >
              <BoxBody>
                <SpaceForm orgSlug={slug} locationId={current.id} space={null} cancelHref={base} />
              </BoxBody>
            </TintBox>
          ) : null}
          {failed && spaces.length === 0 ? null : (
            <ListRows tone="peach" title={t("title")} count={active.length}>
              {active.length ? null : <EmptyState title={t("noneTitle")} body={t("none")} />}
              {active.map((s) => (
                <OpenRow
                  key={s.id}
                  title={s.name}
                  meta={[
                    s.capacity_seated !== null ? `${t("seated")} ${s.capacity_seated}` : null,
                    s.capacity_standing !== null ? `${t("standing")} ${s.capacity_standing}` : null,
                    s.notes,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                >
                  <div className="flex max-w-3xl flex-col gap-4">
                    <SpaceForm orgSlug={slug} locationId={null} space={s} />
                    <ActionForm action={setSpaceArchived}>
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="spaceId" value={s.id} />
                      <input type="hidden" name="archived" value="1" />
                      <SubmitButton size="sm" variant="ghost" className="self-start">
                        {t("archive")}
                      </SubmitButton>
                    </ActionForm>
                  </div>
                </OpenRow>
              ))}
              {archived.map((s) => (
                <ActionRow key={s.id} title={s.name} word={t("archived")}>
                  <ActionForm action={setSpaceArchived}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="spaceId" value={s.id} />
                    <input type="hidden" name="archived" value="0" />
                    <SubmitButton size="sm" variant="secondary" className="self-start">
                      {t("restore")}
                    </SubmitButton>
                  </ActionForm>
                </ActionRow>
              ))}
            </ListRows>
          )}
        </>
      )}
    </div>
  );
}
