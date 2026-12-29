import { propertyLimits } from "@/core/property-limits";
import { DepartmentLimit } from "@/components/department-limit";
import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { canOpenDepartment } from "@/core/department-access";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatTime } from "@/core/time";
import { archiveChecklistTemplate } from "@/modules/daily-operations/actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("checklists");
  return { title: t("templatesTitle") };
}

export default async function TemplatesPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/checklists/templates">) {
  const { orgSlug } = await params;
  const { saved, archived: archivedParam } = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "daily_operations");
  if (!can(ws, "checklists.manage")) notFound();
  const t = await getTranslations("checklists");
  const base = `/app/${ws.organisation.slug}/checklists`;

  const limits = await propertyLimits(ws);
  // A checklist for all locations is changed by people who run every property.
  const mayAtProperty = (tpl: { location_id: string | null }) =>
    tpl.location_id !== null || limits.wholeBusiness;
  // A department's checklist is changed by the people who run it or the whole property.
  const mayInDepartment = (tpl: { location_id: string | null; department_id: string | null }) =>
    tpl.department_id === null ||
    canOpenDepartment(ws, { id: tpl.department_id, location_id: tpl.location_id });
  const mayChange = (tpl: { location_id: string | null; department_id: string | null }) =>
    mayAtProperty(tpl) && mayInDepartment(tpl);
  const supabase = await createClient();
  const [
    { data: templates },
    { data: versions },
    { data: locations },
    { data: departments, error: departmentsError },
  ] = await Promise.all([
    loaded(
      supabase
        .from("checklist_templates")
        .select(
          "id, name, category, frequency, weekdays, due_time, location_id, department_id, archived_at, current_version_id",
        )
        .eq("organisation_id", ws.organisation.id)
        .order("name"),
    ),
    loaded(
      supabase
        .from("checklist_template_versions")
        .select("id, version_no")
        .eq("organisation_id", ws.organisation.id),
    ),
    loaded(supabase.from("locations").select("id, name").eq("organisation_id", ws.organisation.id)),
    supabase.from("departments").select("id, name").eq("organisation_id", ws.organisation.id),
  ]);
  const versionNo = new Map((versions ?? []).map((v) => [v.id, v.version_no]));
  const locationName = new Map((locations ?? []).map((l) => [l.id, l.name]));
  const departmentName = new Map((departments ?? []).map((d) => [d.id, d.name]));
  const active = (templates ?? []).filter((x) => !x.archived_at);
  const archived = (templates ?? []).filter((x) => x.archived_at);

  const showArchived = archivedParam === "1" && archived.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: base, label: t("backToToday") }}
        title={t("templatesTitle")}
        description={t("templatesDescription")}
        actions={
          <Button asChild>
            <Link href={`${base}/templates/new`}>{t("newTemplate")}</Link>
          </Button>
        }
      />
      {saved ? <Alert tone="success">{t("templateSaved")}</Alert> : null}
      {(templates ?? []).some((x) => !mayAtProperty(x)) ? (
        <DepartmentLimit area="checklists" failed={limits.failed} />
      ) : null}
      {(templates ?? []).some((x) => !mayInDepartment(x)) ? (
        <DepartmentLimit area="checklistDepartment" failed={false} />
      ) : null}
      {departmentsError ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}

      {active.length === 0 ? (
        <EmptyState title={t("noTemplates")} body={t("noTemplatesBody")} />
      ) : (
        <ListRows title={t("title")} count={active.length}>
          {active.map((tpl) => (
            <li key={tpl.id} className="flex items-center gap-2 pr-5">
              <ListRow
                className="min-w-0 flex-1 pr-0"
                href={`${base}/templates/${tpl.id}`}
                title={tpl.name}
                fullTitle
                meta={[
                  t(`categories.${tpl.category}`),
                  t(`frequencies.${tpl.frequency}`),
                  tpl.due_time ? t("dueBy", { time: formatTime(tpl.due_time) }) : null,
                  tpl.location_id ? locationName.get(tpl.location_id) : t("builder.allLocations"),
                  tpl.department_id ? departmentName.get(tpl.department_id) : null,
                  tpl.current_version_id
                    ? t("version", { number: versionNo.get(tpl.current_version_id) ?? 1 })
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
              {mayChange(tpl) ? (
                <ActionForm action={archiveChecklistTemplate}>
                  <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                  <input type="hidden" name="templateId" value={tpl.id} />
                  <SubmitButton variant="ghost" size="sm" className="h-11">
                    {t("archive")}
                  </SubmitButton>
                </ActionForm>
              ) : null}
            </li>
          ))}
        </ListRows>
      )}

      {showArchived ? (
        <ListRows title={t("archivedTemplates")} count={archived.length} tone="cream">
          {archived.map((tpl) => (
            <ListRow
              key={tpl.id}
              title={tpl.name}
              fullTitle
              trailing={
                mayChange(tpl) ? (
                  <ActionForm action={archiveChecklistTemplate}>
                    <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                    <input type="hidden" name="templateId" value={tpl.id} />
                    <input type="hidden" name="archive" value="false" />
                    <SubmitButton variant="secondary" size="sm" className="h-11">
                      {t("restore")}
                    </SubmitButton>
                  </ActionForm>
                ) : null
              }
            />
          ))}
        </ListRows>
      ) : null}
      {archived.length > 0 ? (
        <Link
          href={showArchived ? `${base}/templates` : `${base}/templates?archived=1`}
          className="text-accent-text inline-flex min-h-11 items-center self-start font-semibold hover:underline"
        >
          {showArchived ? t("hideArchived") : t("showArchived", { count: archived.length })}
        </Link>
      ) : null}
    </div>
  );
}
