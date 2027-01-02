import { propertyLimits } from "@/core/property-limits";
import { DepartmentLimitPage } from "@/components/department-limit";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { uuidSchema } from "@/core/schemas";
import { canOpenDepartment } from "@/core/department-access";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatTime } from "@/core/time";
import { ChecksToRead } from "@/modules/daily-operations/components/checks-to-read";
import {
  TemplateBuilder,
  type TemplateBuilderInitial,
} from "@/modules/daily-operations/components/template-builder";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("checklists");
  return { title: t("editTemplate") };
}

export default async function EditTemplatePage({
  params,
}: PageProps<"/app/[orgSlug]/checklists/templates/[templateId]">) {
  const { orgSlug, templateId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "daily_operations");
  if (!can(ws, "checklists.manage") || !uuidSchema.safeParse(templateId).success) notFound();
  const t = await getTranslations("checklists");

  const supabase = await createClient();
  const { data: tpl } = await loaded(
    supabase
      .from("checklist_templates")
      .select("*")
      .eq("id", templateId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
  );
  if (!tpl) notFound();
  const limits = await propertyLimits(ws);
  const wrongProperty = tpl.location_id === null && !limits.wholeBusiness;
  const wrongDepartment =
    tpl.department_id !== null &&
    !canOpenDepartment(ws, { id: tpl.department_id, location_id: tpl.location_id });
  // Everyone who sees the checklist may read its checks; RLS decides, as when completing it.
  if (wrongProperty || wrongDepartment) {
    const { data: checks } = await loaded(
      tpl.current_version_id
        ? supabase
            .from("checklist_items")
            .select("id, kind, label, required, min_value, max_value, unit, guidance")
            .eq("version_id", tpl.current_version_id)
            .order("position")
        : Promise.resolve({ data: [] as never[] }),
    );
    return (
      <DepartmentLimitPage
        back={{
          href: `/app/${ws.organisation.slug}/checklists/templates`,
          label: t("templatesTitle"),
        }}
        title={tpl.name}
        area={wrongProperty ? "checklists" : "checklistDepartment"}
        failed={wrongProperty && limits.failed}
      >
        <ChecksToRead checks={checks ?? []} />
      </DepartmentLimitPage>
    );
  }

  const [
    { data: items },
    { data: version },
    { data: locations },
    { data: departments, error: departmentsError },
  ] = await Promise.all([
    loaded(
      tpl.current_version_id
        ? supabase
            .from("checklist_items")
            .select("kind, label, required, min_value, max_value, unit, guidance")
            .eq("version_id", tpl.current_version_id)
            .order("position")
        : Promise.resolve({ data: [] as never[] }),
    ),
    loaded(
      tpl.current_version_id
        ? supabase
            .from("checklist_template_versions")
            .select("version_no")
            .eq("id", tpl.current_version_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ),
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
      .order("name"),
  ]);

  const initial: TemplateBuilderInitial = {
    templateId: tpl.id,
    seen: tpl.updated_at,
    locationId: tpl.location_id,
    departmentId: tpl.department_id,
    name: tpl.name,
    description: tpl.description ?? "",
    category: tpl.category as TemplateBuilderInitial["category"],
    frequency: tpl.frequency as TemplateBuilderInitial["frequency"],
    weekdays: tpl.weekdays,
    dueTime: tpl.due_time ? formatTime(tpl.due_time) : null,
    items: (items ?? []).map((i) => ({
      kind: i.kind as TemplateBuilderInitial["items"][number]["kind"],
      label: i.label,
      required: i.required,
      min: i.min_value?.toString() ?? "",
      max: i.max_value?.toString() ?? "",
      unit: i.unit ?? "",
      guidance: i.guidance ?? "",
    })),
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{
          href: `/app/${ws.organisation.slug}/checklists/templates`,
          label: t("templatesTitle"),
        }}
        title={tpl.name}
        eyebrow={version ? t("version", { number: version.version_no }) : undefined}
      />
      {/* Without the departments, saving could drop the one already chosen. */}
      {departmentsError ? (
        <Alert tone="warning">{t("loadFailed")}</Alert>
      ) : (
        <TemplateBuilder
          orgSlug={ws.organisation.slug}
          locations={locations ?? []}
          allLocations={limits.wholeBusiness}
          departments={(departments ?? []).filter(
            (d) => canOpenDepartment(ws, d) || d.id === tpl.department_id,
          )}
          initial={initial}
          versionNote={t("newVersionNote", { number: (version?.version_no ?? 0) + 1 })}
        />
      )}
    </div>
  );
}
