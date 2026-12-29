import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/ui/feedback";
import { ListRows } from "@/components/ui/list-row";
import { OpenRow } from "@/components/ui/open-row";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { listMyProperties } from "@/core/properties";
import type { ModuleKey } from "@/core/modules";
import { departmentRestriction } from "@/core/department-modules";
import { can, getWorkspace } from "@/core/tenancy";
import { SettingsTop } from "../../_parts/settings-top";
import { Tick } from "../../_parts/tick";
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
  const [{ data: catalogue }, locations, { data: allDepartments }, { data: saved }] =
    await Promise.all([
      loaded(
        supabase
          .from("modules")
          .select("key, name, status, department_scoped, sort_order")
          .order("sort_order"),
      ),
      // The properties this person works at: the database refuses the departments of any other.
      listMyProperties(workspace),
      loaded(
        supabase
          .from("departments")
          .select("id, name, location_id")
          .eq("organisation_id", orgId)
          .is("archived_at", null)
          .order("name"),
      ),
      loaded(
        supabase
          .from("department_modules")
          .select("department_id, module_key")
          .eq("organisation_id", orgId),
      ),
    ]);

  const departments = (allDepartments ?? []).filter((d) =>
    locations.some((l) => l.id === d.location_id),
  );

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
  for (const d of departments) {
    const key = d.name.trim().toLowerCase();
    nameCount.set(key, (nameCount.get(key) ?? 0) + 1);
  }

  const slug = workspace.organisation.slug;
  const places = locations
    .map((loc) => ({ loc, depts: departments.filter((d) => d.location_id === loc.id) }))
    .filter((p) => p.depts.length > 0);

  return (
    <div className="flex flex-col gap-6">
      <SettingsTop ws={workspace} title={t("title")} description={t("intro")} />
      <ModulesTabs orgSlug={slug} />

      <ListRows
        title={t("listTitle")}
        count={places.reduce((n, p) => n + p.depts.length, 0)}
        description={t("peopleModules")}
      >
        {departments.length === 0 ? (
          <EmptyState title={t("noDepartments")} />
        ) : offered.length === 0 ? (
          <EmptyState title={t("noModules")} />
        ) : (
          places.flatMap(({ loc, depts }) =>
            depts.map((dept) => {
              const rows = savedBy.get(dept.id) ?? [];
              const { restricted, ticks, noneOn } = departmentRestriction(rows, offeredKeys);
              const shared = (nameCount.get(dept.name.trim().toLowerCase()) ?? 0) > 1;
              return (
                <OpenRow
                  phoneFit
                  key={dept.id}
                  title={dept.name}
                  meta={noneOn ? `${loc.name} · ${t("noneOn")}` : loc.name}
                  word={restricted ? t("restricted", { count: ticks.size }) : t("notRestricted")}
                >
                  <ActionForm action={saveDepartmentModules}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="departmentId" value={dept.id} />
                    <fieldset className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
                      <legend className="sr-only">{t("legend", { name: dept.name })}</legend>
                      {offered.map((m) => (
                        <Tick
                          key={m.key}
                          name="modules"
                          value={m.key}
                          label={m.name}
                          defaultChecked={ticks.has(m.key)}
                        />
                      ))}
                    </fieldset>
                    {shared ? (
                      <div className="border-border border-t pt-2">
                        <Tick
                          name="applySameName"
                          value="true"
                          label={t("applySameName", { name: dept.name })}
                        />
                      </div>
                    ) : null}
                    <SubmitButton variant="primary" size="md" className="self-start">
                      {t("save")}
                    </SubmitButton>
                  </ActionForm>
                </OpenRow>
              );
            }),
          )
        )}
      </ListRows>
    </div>
  );
}
