import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { HandoverForm } from "@/modules/handovers/components/handover-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("handovers");
  return { title: t("write") };
}

export default async function NewHandoverPage({
  params,
}: PageProps<"/app/[orgSlug]/handovers/new">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "handovers");
  if (!can(ws, "handovers.write")) notFound();
  const t = await getTranslations("handovers");
  const supabase = await createClient();
  const [{ data: locations }, { data: departments }, { current }] = await Promise.all([
    supabase
      .from("locations")
      .select("id, name")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .order("name"),
    supabase
      .from("departments")
      .select("id, name, location_id")
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .order("name"),
    getCurrentProperty(ws),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${ws.organisation.slug}/handovers`, label: t("title") }}
        title={t("write")}
        description={t("writeDescription")}
      />
      {!locations?.length ? (
        <Alert tone="info">{t("noLocations")}</Alert>
      ) : (
        <HandoverForm
          orgSlug={ws.organisation.slug}
          locations={locations}
          departments={departments ?? []}
          defaultLocationId={current?.id}
        />
      )}
    </div>
  );
}
