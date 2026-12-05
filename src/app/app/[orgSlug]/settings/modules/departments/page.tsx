import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import type { ModuleKey } from "@/core/modules";
import { departmentRestriction } from "@/core/department-modules";
import { can, getWorkspace } from "@/core/tenancy";
import { saveDepartmentModules } from "../../actions";
import { ModulesTabs } from "../modules-tabs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.moduleDepartments");
  return { title: t("title") };
}

export default async function ModuleDepartmentsPage({
  params,
}: PageProps<"/app/[orgSlug]/settings/modules/departments">) {
  const { orgSlug } = await params;
  const workspace = await getWorkspace(orgSlug);
  if (!can(workspace, "modules.manage")) notFound();
  const t = await getTranslations("settings.moduleDepartments");
  const orgId = workspace.organisation.id;

  const supabase = await createClient();
  const [{ data: catalogue }, { data: locations }, { data: departments }, { data: saved }] =
    await Promise.all([
      supabase
        .from("modules")
        .select("key, name, status, department_scoped, sort_order")
        .order("sort_order"),
      supabase
        .from("locations")
        .select("id, name")
        .eq("organisation_id", orgId)
        .is("archived_at", null)
        .order("name"),
      supabase
        .from("departments")
        .select("id, name, location_id")
        .eq("organisation_id", orgId)
        .is("archived_at", null)
        .order("name"),
      supabase
        .from("department_modules")
        .select("department_id, module_key")
        .eq("organisation_id", orgId),
    ]);

  const offered = (catalogue ?? []).filter(
    (m) =>
      m.status === "available" &&
      m.department_scoped &&
      workspace.orgModules.has(m.key as ModuleKey),
  );
  const offeredKeys = offered.map((m) => m.key);
  const savedBy = new Map<string, string[]>();
  for (const row of saved ?? [])
    savedBy.set(row.department_id, [...(savedBy.get(row.department_id) ?? []), row.module_key]);
  const nameCount = new Map<string, number>();
  for (const d of departments ?? []) {
    const key = d.name.trim().toLowerCase();
    nameCount.set(key, (nameCount.get(key) ?? 0) + 1);
  }

  return (
    <div className="flex flex-col gap-6">
      <ModulesTabs orgSlug={workspace.organisation.slug} />
      <Card>
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{t("intro")}</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground text-sm">{t("peopleModules")}</p>
        </CardContent>
      </Card>

      {(departments ?? []).length === 0 ? (
        <p className="text-muted-foreground">{t("noDepartments")}</p>
      ) : offered.length === 0 ? (
        <p className="text-muted-foreground">{t("noModules")}</p>
      ) : (
        (locations ?? []).map((loc) => {
          const depts = (departments ?? []).filter((d) => d.location_id === loc.id);
          if (depts.length === 0) return null;
          return (
            <section key={loc.id} className="flex flex-col gap-3">
              <h2 className="eyebrow">{loc.name}</h2>
              <ul className="grid gap-4 lg:grid-cols-2">
                {depts.map((dept) => {
                  const rows = savedBy.get(dept.id) ?? [];
                  const { restricted, ticks, noneOn } = departmentRestriction(rows, offeredKeys);
                  const shared = (nameCount.get(dept.name.trim().toLowerCase()) ?? 0) > 1;
                  return (
                    <li key={dept.id}>
                      <Card className="h-full">
                        <CardHeader>
                          <div className="flex flex-wrap items-center gap-2">
                            <CardTitle>{dept.name}</CardTitle>
                            {restricted ? (
                              <Badge>{t("restricted", { count: ticks.size })}</Badge>
                            ) : (
                              <Badge tone="success">{t("notRestricted")}</Badge>
                            )}
                          </div>
                        </CardHeader>
                        <CardContent className="flex flex-col gap-3">
                          {noneOn ? (
                            <p className="text-muted-foreground text-sm">{t("noneOn")}</p>
                          ) : null}
                          <ActionForm action={saveDepartmentModules}>
                            <input
                              type="hidden"
                              name="orgSlug"
                              value={workspace.organisation.slug}
                            />
                            <input type="hidden" name="departmentId" value={dept.id} />
                            <fieldset className="flex flex-col gap-2">
                              <legend className="sr-only">
                                {t("legend", { name: dept.name })}
                              </legend>
                              <div className="grid gap-2 sm:grid-cols-2">
                                {offered.map((m) => (
                                  <CheckboxTile
                                    key={m.key}
                                    name="modules"
                                    value={m.key}
                                    label={m.name}
                                    defaultChecked={ticks.has(m.key)}
                                  />
                                ))}
                              </div>
                            </fieldset>
                            {shared ? (
                              <CheckboxTile
                                name="applySameName"
                                value="true"
                                label={t("applySameName", { name: dept.name })}
                              />
                            ) : null}
                            <SubmitButton variant="primary" size="md" className="self-start">
                              {t("save")}
                            </SubmitButton>
                          </ActionForm>
                        </CardContent>
                      </Card>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
