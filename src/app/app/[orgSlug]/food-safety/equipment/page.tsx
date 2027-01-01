import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FoodSafetyTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { ListRows } from "@/components/ui/list-row";
import { ActionRow, BoxBody, OpenRow } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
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
  searchParams,
}: PageProps<"/app/[orgSlug]/food-safety/equipment">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "food_safety");
  if (!can(ws, "food_safety.manage")) notFound();
  const t = await getTranslations("foodSafety");
  const { current } = await getCurrentProperty(ws);
  const slug = ws.organisation.slug;
  const limitWords = {
    range: t.raw("limits.range") as string,
    below: t.raw("limits.below") as string,
    above: t.raw("limits.above") as string,
  };

  const tc = await getTranslations("common");
  const base = `/app/${slug}/food-safety/equipment`;

  const header = (actions?: React.ReactNode) => (
    <>
      <PageHeader
        title={t("equipment.title")}
        description={t("equipment.description")}
        actions={actions}
      />
      <FoodSafetyTabs ws={ws} />
    </>
  );
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        {header()}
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

  const adding = setup.allowed && sp.new === "1";
  const about = (e: NonNullable<typeof equipment>[number]) => (
    <>
      <p>
        {t(`kinds.${e.kind}`)} · {t("limits.label")}: {describeLimits(e.min_c, e.max_c, limitWords)}
        {e.department_id ? ` · ${departmentName(e.department_id)}` : null}
      </p>
      {e.department_id && told && !told.has(e.id) ? (
        <p className="text-(--danger-text)">{t("equipment.departmentFallback")}</p>
      ) : null}
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      {header(
        setup.allowed && !adding ? (
          <Button asChild>
            <Link href={`${base}?new=1`}>{t("equipment.addHeading")}</Link>
          </Button>
        ) : undefined,
      )}
      <SetupNote access={setup} />
      {setup.allowed ? <Alert tone="info">{t("equipment.limitsNote")}</Alert> : null}
      {departmentRows.error || homes.error ? (
        <Alert tone="warning">{t("equipment.departmentsLoadFailed")}</Alert>
      ) : null}

      {adding ? (
        <TintBox
          heading="h2"
          tone="mauve"
          title={t("equipment.addHeading")}
          description={t("equipment.addDescription", { property: current.name })}
        >
          <BoxBody>
            <EquipmentAddForm orgSlug={slug} locationId={current.id} departments={choices} />
            <Button asChild variant="secondary" className="self-start">
              <Link href={base}>{tc("cancel")}</Link>
            </Button>
          </BoxBody>
        </TintBox>
      ) : null}

      <ListRows
        title={t("equipment.listTitle", { property: current.name })}
        description={setup.allowed ? t("equipment.listDescription") : undefined}
        count={error ? undefined : (equipment ?? []).length}
      >
        {error ? (
          <BoxBody>
            <Alert tone="danger">{t("loadFailed")}</Alert>
          </BoxBody>
        ) : (equipment ?? []).length ? (
          (equipment ?? []).map((e) =>
            setup.allowed ? (
              <OpenRow key={e.id} title={e.name} meta={about(e)}>
                <div className="flex flex-col gap-3">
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
                            {e.department_id && !choices.some((d) => d.id === e.department_id) ? (
                              <option value={e.department_id}>
                                {departmentName(e.department_id)}
                              </option>
                            ) : null}
                          </Select>
                        </div>
                      ) : null}
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`eq-min-${e.id}`}>{t("equipment.fields.minShort")}</Label>
                        <Input
                          id={`eq-min-${e.id}`}
                          name="minC"
                          inputMode="decimal"
                          className="tabular-nums"
                          defaultValue={e.min_c ?? ""}
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`eq-max-${e.id}`}>{t("equipment.fields.maxShort")}</Label>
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
                </div>
              </OpenRow>
            ) : (
              <ActionRow key={e.id} title={e.name} meta={about(e)} />
            ),
          )
        ) : (
          <EmptyState title={t("equipment.none")} />
        )}
      </ListRows>
    </div>
  );
}
