import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/core/schemas";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { formatTime } from "@/core/time";
import { SheetEditor } from "@/modules/events/components/sheet-editor";
import { isClosed, type DietaryNeed, type SheetLine } from "@/modules/events/constants";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events");
  return { title: t("sheet.editTitle") };
}

/** The working function sheet (events managers). */
export default async function EditSheetPage({
  params,
}: PageProps<"/app/[orgSlug]/events/[eventId]/sheet/edit">) {
  const { orgSlug, eventId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  requirePermission(ws, "events.manage");
  if (!uuidSchema.safeParse(eventId).success) notFound();
  const t = await getTranslations("events");
  const base = `/app/${ws.organisation.slug}/events`;
  const org = ws.organisation.id;
  const supabase = await createClient();
  const [{ data: event }, { data: lines }, { data: dietary }, { data: allergens }] =
    await Promise.all([
      supabase
        .from("ev_events")
        .select("id, title, status, sheet_version")
        .eq("id", eventId)
        .eq("organisation_id", org)
        .maybeSingle(),
      supabase
        .from("ev_sheet_lines")
        .select("section, at_time, description, quantity, unit_price_pence, notes")
        .eq("event_id", eventId)
        .eq("organisation_id", org)
        .order("position"),
      supabase
        .from("ev_dietary")
        .select("guest_label, guests, requirement, allergens")
        .eq("event_id", eventId)
        .eq("organisation_id", org)
        .order("position"),
      supabase.from("allergens").select("key").order("sort_order"),
    ]);
  if (!event) notFound();

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader
        back={{ href: `${base}/${event.id}`, label: event.title }}
        title={t("sheet.editTitle")}
        description={t("sheet.editHint")}
      />
      {isClosed(event.status as "completed") ? (
        <Alert tone="info">{t("closedHint")}</Alert>
      ) : (
        <>
          <Alert tone="info">
            {event.status === "confirmed" ? t("sheet.issueFromEvent") : t("sheet.confirmFirst")}{" "}
            <Link className="font-medium underline" href={`${base}/${event.id}`}>
              {t("sheet.backToEvent")}
            </Link>
          </Alert>
          <Card>
            <CardContent className="pt-6">
              <SheetEditor
                orgSlug={ws.organisation.slug}
                eventId={event.id}
                lines={((lines ?? []) as SheetLine[]).map((l) => ({
                  ...l,
                  at_time: l.at_time ? formatTime(l.at_time) : null,
                }))}
                dietary={(dietary ?? []) as DietaryNeed[]}
                allergenKeys={(allergens ?? []).map((a) => a.key)}
              />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
