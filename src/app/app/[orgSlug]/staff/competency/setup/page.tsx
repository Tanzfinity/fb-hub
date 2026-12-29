import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ShowMoreRows } from "@/components/ui/show-more";
import { PageHeader } from "@/components/app-shell/page-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import {
  addQualificationRequirement,
  addQualificationType,
  removeQualificationRequirement,
  setQualificationTypeArchived,
} from "@/modules/staff/competency-actions";
import { manageableDepartmentIds } from "@/modules/staff/competency";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("competency.setup");
  return { title: t("title") };
}

/**
 * Qualification types (obtained elsewhere) and which roles and departments require them.
 * For people with staff.manage; RLS limits department managers to their own departments.
 */
export default async function CompetencySetupPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/staff/competency/setup">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  if (!can(ws, "staff.manage")) notFound();
  const t = await getTranslations("competency.setup");
  const slug = ws.organisation.slug;
  const org = ws.organisation.id;

  const supabase = await createClient();
  // Same rule as RLS (private.rls_all_department_orgs): these two keys mean every department.
  const allDepartments = can(ws, "departments.access_all") || can(ws, "locations.access_all");
  const [
    { data: types },
    { data: requirements },
    { data: roles },
    { data: departments },
    locs,
    { data: mine },
  ] = await Promise.all([
    loaded(
      supabase
        .from("qualification_types")
        .select("id, name, description, archived_at")
        .eq("organisation_id", org)
        .order("name"),
    ),
    loaded(
      supabase
        .from("qualification_requirements")
        .select("id, qualification_type_id, role_id, department_id")
        .eq("organisation_id", org)
        .order("created_at"),
    ),
    loaded(
      supabase
        .from("roles")
        .select("id, name")
        .eq("organisation_id", org)
        .is("archived_at", null)
        .order("name"),
    ),
    loaded(
      supabase
        .from("departments")
        .select("id, name, location_id")
        .eq("organisation_id", org)
        .is("archived_at", null)
        .order("name"),
    ),
    loaded(supabase.from("locations").select("id, name").eq("organisation_id", org)),
    loaded(
      supabase
        .from("employee_assignments")
        .select("location_id, department_id")
        .eq("membership_id", ws.membershipId),
    ),
  ]);
  // Which departments' requirements this person may change; the database checks again.
  const manageable = allDepartments ? null : manageableDepartmentIds(departments ?? [], mine ?? []);
  const canChange = (departmentId: string | null) =>
    manageable === null || (departmentId !== null && manageable.has(departmentId));
  const pickable = (departments ?? []).filter((d) => canChange(d.id));
  const active = (types ?? []).filter((q) => !q.archived_at);
  const typeName = new Map((types ?? []).map((q) => [q.id, q.name]));
  const roleName = new Map((roles ?? []).map((r) => [r.id, r.name]));
  const locName = new Map((locs.data ?? []).map((l) => [l.id, l.name]));
  const deptLabel = (d: { name: string; location_id: string | null }) =>
    d.location_id && locName.get(d.location_id)
      ? `${d.name} · ${locName.get(d.location_id)}`
      : d.name;
  const deptName = new Map((departments ?? []).map((d) => [d.id, deptLabel(d)]));
  const appliesTo = (r: { role_id: string | null; department_id: string | null }) =>
    !r.role_id && !r.department_id
      ? t("everyone")
      : [
          r.role_id ? (roleName.get(r.role_id) ?? "—") : t("anyRole"),
          r.department_id ? (deptName.get(r.department_id) ?? "—") : t("anyDepartment"),
        ].join(" · ");
  const sorted = [...(requirements ?? [])].sort((a, b) =>
    (typeName.get(a.qualification_type_id) ?? "").localeCompare(
      typeName.get(b.qualification_type_id) ?? "",
      "en-GB",
    ),
  );

  const here = `/app/${slug}/staff/competency/setup`;
  // With no qualification types there is nothing to require yet, so the list comes first.
  const tab = sp.tab === "types" || (sp.tab !== "needs" && !types?.length) ? "types" : "needs";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `/app/${slug}/staff/competency`, label: t("back") }}
        title={t("title")}
        description={t("description")}
      />
      <WorkforceTabs ws={ws} />
      <LinkTabs
        label={t("title")}
        tabs={[
          { href: `${here}?tab=needs`, label: t("requirementsTitle"), active: tab === "needs" },
          { href: `${here}?tab=types`, label: t("typesTitle"), active: tab === "types" },
        ]}
      />

      {tab === "types" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("typesTitle")}</CardTitle>
            <CardDescription>{t("typesDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {types?.length ? (
              <ShowMoreRows as="ul" className="divide-border flex flex-col divide-y">
                {types.map((q) => (
                  <li key={q.id} className="flex flex-wrap items-center gap-3 py-2">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="font-semibold break-words">{q.name}</span>
                      {q.description ? (
                        <span className="text-muted-foreground text-sm break-words">
                          {q.description}
                        </span>
                      ) : null}
                    </span>
                    {q.archived_at ? <Badge tone="neutral">{t("archived")}</Badge> : null}
                    {allDepartments ? (
                      <ActionForm action={setQualificationTypeArchived}>
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="typeId" value={q.id} />
                        <input
                          type="hidden"
                          name="archive"
                          value={q.archived_at ? "false" : "true"}
                        />
                        <SubmitButton
                          size="md"
                          variant="secondary"
                          aria-label={t(q.archived_at ? "restoreLabel" : "archiveLabel", {
                            name: q.name,
                          })}
                        >
                          {t(q.archived_at ? "restore" : "archive")}
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                  </li>
                ))}
              </ShowMoreRows>
            ) : (
              <EmptyState title={t("noTypes")} />
            )}
            {types?.some((q) => q.archived_at) ? (
              <p className="text-muted-foreground text-sm">{t("archivedHint")}</p>
            ) : null}
            <ActionForm action={addQualificationType} className="grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="orgSlug" value={slug} />
              <Field id="qt-name" label={t("typeName")}>
                <Input
                  name="name"
                  required
                  minLength={2}
                  maxLength={120}
                  placeholder={t("typeNamePlaceholder")}
                />
              </Field>
              <Field id="qt-description" label={t("typeDescription")} optionalLabel={t("optional")}>
                <Input name="description" maxLength={500} />
              </Field>
              <SubmitButton className="self-start">{t("addType")}</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      {tab === "needs" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("requirementsTitle")}</CardTitle>
            <CardDescription>{t("requirementsDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <Alert tone="info">{t("scopeNote")}</Alert>
            {sorted.length ? (
              <ShowMoreRows as="ul" className="divide-border flex flex-col divide-y">
                {sorted.map((r) => {
                  const name = typeName.get(r.qualification_type_id) ?? "—";
                  return (
                    <li key={r.id} className="flex flex-wrap items-center gap-3 py-2">
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="font-semibold break-words">{name}</span>
                        <span className="text-muted-foreground text-sm">{appliesTo(r)}</span>
                      </span>
                      {canChange(r.department_id) ? (
                        <ActionForm action={removeQualificationRequirement}>
                          <input type="hidden" name="orgSlug" value={slug} />
                          <input type="hidden" name="requirementId" value={r.id} />
                          <SubmitButton
                            size="md"
                            variant="ghost"
                            aria-label={t("remove", { name })}
                          >
                            {t("removeButton")}
                          </SubmitButton>
                        </ActionForm>
                      ) : null}
                    </li>
                  );
                })}
              </ShowMoreRows>
            ) : (
              <p className="text-muted-foreground text-sm">{t("noRequirements")}</p>
            )}
            {active.length && (allDepartments || pickable.length) ? (
              <ActionForm
                action={addQualificationRequirement}
                className="grid gap-4 sm:grid-cols-3"
              >
                <input type="hidden" name="orgSlug" value={slug} />
                <Field id="qr-type" label={t("type")}>
                  <Select name="typeId" required defaultValue="">
                    <option value="" disabled>
                      —
                    </option>
                    {active.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="qr-role" label={t("role")}>
                  <Select name="roleId" defaultValue="">
                    <option value="">{t("anyRole")}</option>
                    {(roles ?? []).map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="qr-department" label={t("department")}>
                  <Select name="departmentId" defaultValue="" required={!allDepartments}>
                    {allDepartments ? (
                      <option value="">{t("anyDepartment")}</option>
                    ) : (
                      <option value="" disabled>
                        —
                      </option>
                    )}
                    {pickable.map((d) => (
                      <option key={d.id} value={d.id}>
                        {deptLabel(d)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <SubmitButton className="self-start">{t("addRequirement")}</SubmitButton>
              </ActionForm>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
