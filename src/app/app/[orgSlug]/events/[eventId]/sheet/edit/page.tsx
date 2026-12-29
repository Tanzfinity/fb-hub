import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { uuidSchema } from "@/core/schemas";
import { departmentCover } from "@/core/department-kind";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { ForbiddenError } from "@/core/permissions";
import { formatTime } from "@/core/time";
import { eventsWorkspace } from "@/modules/events/access";
import { EventsLimitPage } from "@/modules/events/components/events-limit";
import { SheetEditor } from "@/modules/events/components/sheet-editor";
import { isClosed, type DietaryNeed } from "@/modules/events/constants";
import {
  loadAnswers,
  loadEditorLines,
  loadFields,
  loadTemplateChoices,
} from "@/modules/events/data";
import { fieldsToShow } from "@/modules/events/fields";
import { editorView } from "@/modules/events/sheet-lines";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events");
  return { title: t("sheet.editTitle") };
}

/** The working function sheet (events managers and sheet writers; only managers see prices). */
export default async function EditSheetPage({
  params,
}: PageProps<"/app/[orgSlug]/events/[eventId]/sheet/edit">) {
  const { orgSlug, eventId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  const manager = can(ws, "events.manage");
  if (!manager && !can(ws, "events.sheets")) throw new ForbiddenError("events.sheets");
  if (!uuidSchema.safeParse(eventId).success) notFound();
  const t = await getTranslations("events");
  const base = `/app/${ws.organisation.slug}/events`;
  const org = ws.organisation.id;
  const supabase = await createClient();
  const [
    { data: event },
    { lines, failed: linesFailed },
    { data: dietary, error: dietaryError },
    { data: allergens, error: allergensError },
    { fields },
    { answers, failed: answersFailed },
    { choices },
    cover,
  ] = await Promise.all([
    loaded(
      supabase
        .from("ev_events")
        .select("id, location_id, title, status, sheet_version, sheet_changed_at")
        .eq("id", eventId)
        .eq("organisation_id", org)
        .maybeSingle(),
    ),
    // Prices come back only for events managers; writers get a "priced" flag instead.
    loadEditorLines(supabase, org, eventId),
    supabase
      .from("ev_dietary")
      .select("guest_label, guests, requirement, allergens")
      .eq("event_id", eventId)
      .eq("organisation_id", org)
      .order("position"),
    supabase.from("allergens").select("key").order("sort_order"),
    loadFields(supabase, org),
    loadAnswers(supabase, org, eventId),
    loadTemplateChoices(supabase, org),
    departmentCover(ws),
  ]);
  if (!event) notFound();
  if (eventsWorkspace(ws, cover, event.location_id).limited)
    return <EventsLimitPage title={t("sheet.editTitle")} back={base} failed={cover.failed} />;
  const view = editorView({
    // Without the guests' needs, or the allergens to tick, saving would lose them.
    loadFailed: linesFailed || Boolean(dietaryError || allergensError),
    closed: isClosed(event.status as "completed"),
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `${base}/${event.id}`, label: event.title }}
        keepBack
        title={t("sheet.editTitle")}
        description={t("sheet.editHint")}
      />
      {view === "error" ? (
        <Alert tone="danger">{t("sheet.loadError")}</Alert>
      ) : view === "closed" ? (
        <Alert tone="info">{t("closedHint")}</Alert>
      ) : (
        <>
          {answersFailed ? <Alert tone="warning">{t("answersLoadError")}</Alert> : null}
          {manager ? (
            <Alert tone="info">
              {event.status === "confirmed" ? t("sheet.issueFromEvent") : t("sheet.confirmFirst")}{" "}
              <Link className="font-medium underline" href={`${base}/${event.id}`}>
                {t("sheet.backToEvent")}
              </Link>
            </Alert>
          ) : null}
          <SheetEditor
            // Remounts with fresh drafts and line ids after a save or a template is applied.
            key={`${event.sheet_changed_at}|${lines.map((l) => l.id).join(",")}|${JSON.stringify(answers)}`}
            orgSlug={ws.organisation.slug}
            eventId={event.id}
            manager={manager}
            // Answers that could not be read are left out, so saving cannot overwrite them.
            fields={answersFailed ? [] : fieldsToShow(fields, answers)}
            answers={answers}
            templates={choices}
            lines={lines.map((l) => ({
              ...l,
              // Defence in depth: a sheet writer's browser never gets a price.
              unit_price_pence: manager ? l.unit_price_pence : null,
              at_time: l.at_time ? formatTime(l.at_time) : null,
            }))}
            dietary={(dietary ?? []) as DietaryNeed[]}
            allergenKeys={(allergens ?? []).map((a) => a.key)}
          />
        </>
      )}
    </div>
  );
}
