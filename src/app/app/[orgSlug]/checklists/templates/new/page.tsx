import { propertyLimits } from "@/core/property-limits";
import { getCurrentProperty } from "@/core/properties";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { canOpenDepartment } from "@/core/department-access";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { TemplateBuilder } from "@/modules/daily-operations/components/template-builder";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("checklists");
  return { title: t("newTemplate") };
}

export default async function NewTemplatePage({
  params,
}: PageProps<"/app/[orgSlug]/checklists/templates/new">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "daily_operations");
  if (!can(ws, "checklists.manage")) notFound();
  const t = await getTranslations("checklists");
  const supabase = await createClient();
  const [limits, { current }, { data: locations }, { data: departments, error: departmentsError }] =
    await Promise.all([
      propertyLimits(ws),
      getCurrentProperty(ws),
      loaded(
        supabase
          .from("locations")
          .select("id, name")
          .eq("organisation_id", ws.organisation.id)
          .is("archived_at", null)
          .order("name"),
      ),
      supabase
        .from("departments")
        .select("id, name, location_id, archived_at")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{
          href: `/app/${ws.organisation.slug}/checklists/templates`,
          label: t("templatesTitle"),
        }}
        title={t("newTemplate")}
        description={t("newTemplateDescription")}
      />
      {departmentsError ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}
      <TemplateBuilder
        orgSlug={ws.organisation.slug}
        locations={locations ?? []}
        allLocations={limits.wholeBusiness}
        departments={(departments ?? []).filter((d) => canOpenDepartment(ws, d))}
        initial={{
          templateId: null,
          seen: null,
          locationId: limits.wholeBusiness ? null : (current?.id ?? null),
          departmentId: null,
          name: "",
          description: "",
          category: "opening",
          frequency: "daily",
          weekdays: [1, 2, 3, 4, 5, 6, 7],
          dueTime: "10:00",
          items: [],
        }}
      />
    </div>
  );
}
