import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Thermometer } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { FoodSafetyTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { archiveEquipment, updateEquipment } from "@/modules/food-safety/actions";
import { EquipmentAddForm } from "@/modules/food-safety/components/equipment-add-form";
import { SetupNote } from "@/modules/food-safety/components/setup-note";
import { EQUIPMENT_KINDS } from "@/modules/food-safety/constants";
import { describeLimits } from "@/modules/food-safety/format";
import { setupAccess } from "@/modules/food-safety/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("foodSafety");
  return { title: t("equipment.title") };
}

/** Fridges, freezers and hot holding at the current property, with their limits. */
export default async function EquipmentPage({
  params,
}: PageProps<"/app/[orgSlug]/food-safety/equipment">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "food_safety");
  if (!can(ws, "food_safety.manage")) notFound();
  const t = await getTranslations("foodSafety");
  const { current } = await getCurrentProperty(ws);
  const slug = ws.organisation.slug;
  const limitWords = {
    range: t("limits.range"),
    below: t("limits.below"),
    above: t("limits.above"),
  };

  const header = (
    <>
      <PageHeader
        eyebrow={t("title")}
        title={t("equipment.title")}
        description={t("equipment.description")}
      />
      <FoodSafetyTabs ws={ws} />
    </>
  );
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }

  const supabase = await createClient();
  const [setup, { data: equipment, error }, departmentRows, homes] = await Promise.all([
    setupAccess(ws, current.id),
    supabase
      .from("fs_equipment")
      .select("id, name, kind, min_c, max_c, department_id")
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", current.id)
      .is("archived_at", null)
      .order("name"),
    supabase
      .from("departments")
      .select("id, name, location_id, archived_at")
      .eq("organisation_id", ws.organisation.id)
      .order("name")
      .limit(1000),
    supabase.rpc("fs_equipment_departments", { p_organisation_id: ws.organisation.id }),
  ]);
  const departments = departmentRows.error ? null : (departmentRows.data ?? []);
  const choices =
    departments?.filter(
      (d) => !d.archived_at && (d.location_id === null || d.location_id === current.id),
    ) ?? null;
  /** The department as chosen, even when it is archived or no longer at this property. */
  const departmentName = (id: string) => {
    const d = departments?.find((x) => x.id === id);
    if (!d) return t(departments ? "equipment.departmentElsewhere" : "notLoaded");
    return d.archived_at ? t("equipment.departmentArchived", { name: d.name }) : d.name;
  };
  // A department with nobody to deal with an alert: everyone is told instead, and the list says so.
  const told = homes.error ? null : new Set((homes.data ?? []).map((h) => h.equipment_id));

  return (
    <div className="flex flex-col gap-6">
      {header}
      <SetupNote access={setup} />
      {setup.allowed ? <Alert tone="info">{t("equipment.limitsNote")}</Alert> : null}
      {departmentRows.error || homes.error ? (
        <Alert tone="warning">{t("equipment.departmentsLoadFailed")}</Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("equipment.listTitle", { property: current.name })}</CardTitle>
          {setup.allowed ? (
            <CardDescription>{t("equipment.listDescription")}</CardDescription>
          ) : null}
        </CardHeader>
        <CardContent>
          {error ? (
            <Alert tone="danger">{t("loadFailed")}</Alert>
          ) : (equipment ?? []).length ? (
            <ul className="divide-border flex flex-col divide-y">
              {(equipment ?? []).map((e) => (
                <li key={e.id} className="flex flex-col gap-2 py-4">
                  {setup.allowed ? (
                    <>
                      <ActionForm action={updateEquipment} className="gap-3">
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="equipmentId" value={e.id} />
                        <div className="grid gap-3 sm:grid-cols-2 sm:items-end xl:grid-cols-[2fr_1.5fr_1.75fr_1fr_1fr_auto]">
                          <div className="flex flex-col gap-1.5">
                            <Label htmlFor={`eq-name-${e.id}`}>{t("equipment.fields.name")}</Label>
                            <Input
                              id={`eq-name-${e.id}`}
                              name="name"
                              defaultValue={e.name}
                              required
                              minLength={2}
                              maxLength={80}
                            />
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <Label htmlFor={`eq-kind-${e.id}`}>{t("equipment.fields.kind")}</Label>
                            <Select id={`eq-kind-${e.id}`} name="kind" defaultValue={e.kind}>
                              {EQUIPMENT_KINDS.map((k) => (
                                <option key={k} value={k}>
                                  {t(`kinds.${k}`)}
                                </option>
                              ))}
                            </Select>
                          </div>
                          {choices ? (
                            <div className="flex flex-col gap-1.5">
                              <Label htmlFor={`eq-dept-${e.id}`}>
                                {t("equipment.fields.department")}
                              </Label>
                              <Select
                                id={`eq-dept-${e.id}`}
                                name="departmentId"
                                defaultValue={e.department_id ?? ""}
                              >
                                <option value="">{t("equipment.noDepartment")}</option>
                                {choices.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.name}
                                  </option>
                                ))}
                                {e.department_id &&
                                !choices.some((d) => d.id === e.department_id) ? (
                                  <option value={e.department_id}>
                                    {departmentName(e.department_id)}
                                  </option>
                                ) : null}
                              </Select>
                            </div>
                          ) : null}
                          <div className="flex flex-col gap-1.5">
                            <Label htmlFor={`eq-min-${e.id}`}>
                              {t("equipment.fields.minShort")}
                            </Label>
                            <Input
                              id={`eq-min-${e.id}`}
                              name="minC"
                              inputMode="decimal"
                              className="tabular-nums"
                              defaultValue={e.min_c ?? ""}
                            />
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <Label htmlFor={`eq-max-${e.id}`}>
                              {t("equipment.fields.maxShort")}
                            </Label>
                            <Input
                              id={`eq-max-${e.id}`}
                              name="maxC"
                              inputMode="decimal"
                              className="tabular-nums"
                              defaultValue={e.max_c ?? ""}
                            />
                          </div>
                          <SubmitButton
                            size="md"
                            variant="secondary"
                            aria-label={t("equipment.saveNamed", { name: e.name })}
                          >
                            {t("equipment.save")}
                          </SubmitButton>
                        </div>
                      </ActionForm>
                      <ActionForm action={archiveEquipment} className="gap-0 self-start">
                        <input type="hidden" name="orgSlug" value={slug} />
                        <input type="hidden" name="equipmentId" value={e.id} />
                        <SubmitButton
                          variant="ghost"
                          size="sm"
                          aria-label={t("equipment.archiveNamed", { name: e.name })}
                        >
                          {t("equipment.archive")}
                        </SubmitButton>
                      </ActionForm>
                    </>
                  ) : (
                    <span className="flex flex-col gap-0.5">
                      <span className="font-semibold">{e.name}</span>
                      <span className="text-muted-foreground text-sm">
                        {t(`kinds.${e.kind}`)} · {t("limits.label")}:{" "}
                        {describeLimits(e.min_c, e.max_c, limitWords)}
                        {e.department_id ? ` · ${departmentName(e.department_id)}` : null}
                      </span>
                    </span>
                  )}
                  {e.department_id && told && !told.has(e.id) ? (
                    <p className="text-warning text-sm">{t("equipment.departmentFallback")}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Thermometer} title={t("equipment.none")} />
          )}
        </CardContent>
      </Card>

      {setup.allowed ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("equipment.addHeading")}</CardTitle>
            <CardDescription>
              {t("equipment.addDescription", { property: current.name })}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EquipmentAddForm orgSlug={slug} locationId={current.id} departments={choices} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
