import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { addDays, londonToday } from "@/core/time";
import { coversWholeProperty } from "@/modules/rota/scope";
import { BriefingForm } from "@/modules/briefings/components/briefing-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("briefings");
  return { title: t("publish") };
}

export default async function NewBriefingPage({
  params,
}: PageProps<"/app/[orgSlug]/briefings/new">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "briefings");
  if (!can(ws, "briefings.publish")) notFound();
  const t = await getTranslations("briefings");
  const supabase = await createClient();
  const [{ current, properties }, { data: departments }] = await Promise.all([
    getCurrentProperty(ws),
    loaded(
      supabase
        .from("departments")
        .select("id, name, location_id")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ),
  ]);
  const today = londonToday();
  // Someone who runs one department publishes for it, not for the whole property (RLS agrees).
  const wholeIds = properties.filter((p) => coversWholeProperty(ws, p.id)).map((p) => p.id);
  const mayPublishTo = (departments ?? []).filter(
    (d) => (d.location_id && wholeIds.includes(d.location_id)) || ws.departmentIds.has(d.id),
  );

  return (
    <div className="flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${ws.organisation.slug}/briefings`, label: t("title") }}
        title={t("publish")}
        description={t("publishDescription")}
      />
      {!properties.length ? (
        <Alert tone="info">{t("noLocations")}</Alert>
      ) : (
        <BriefingForm
          orgSlug={ws.organisation.slug}
          locations={properties.map(({ id, name }) => ({ id, name }))}
          departments={mayPublishTo}
          wholePropertyIds={wholeIds}
          defaultLocationId={current?.id ?? null}
          allowEveryone={can(ws, "locations.access_all")}
          today={today}
          maxDate={addDays(today, 14)}
        />
      )}
    </div>
  );
}
