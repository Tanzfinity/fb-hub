import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ClipboardList } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { formatLongDate } from "@/core/time";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { DepartmentLimitPage } from "@/components/department-limit";
import { kitchenBoards } from "@/core/kitchen-boards";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { archivePrepItem, savePrepItem } from "@/modules/fnb/actions";
import {
  loadDepartments,
  loadPrepLibrary,
  type Department,
  type PrepItem,
} from "@/modules/fnb/data";
import { PREP_UNITS } from "@/modules/fnb/rules";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("fnb");
  return { title: t("prep.libraryTitle") };
}

/** The prep items (par levels) each day's list is built from. Managers only. */
export default async function PrepLibraryPage({
  params,
}: PageProps<"/app/[orgSlug]/kitchen/prep/library">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "daily_operations");
  requirePermission(ws, "fnb.prep_manage");
  const t = await getTranslations("fnb");
  const slug = ws.organisation.slug;
  const back = { href: `/app/${slug}/kitchen/prep`, label: t("prep.back") };

  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("prep.libraryTitle")} back={back} />
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }
  const boards = await kitchenBoards(ws, current.id);
  if (!boards.prep)
    return (
      <DepartmentLimitPage
        title={t("prep.libraryTitle")}
        back={back}
        area="prep"
        failed={boards.failed}
      />
    );
  const supabase = await createClient();
  const [library, departments] = await Promise.all([
    loadPrepLibrary(ws, supabase, current.id),
    loadDepartments(ws, supabase, current.id),
  ]);
  const active = library.items.filter((i) => !i.archived_at);
  const archived = library.items.filter((i) => i.archived_at);

  const formProps = { departments, slug, locationId: current.id };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("prep.libraryTitle")}
        description={t("prep.libraryDescription")}
        back={back}
      />
      {library.failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      <Card>
        <CardContent className="pt-6">
          <h2 className="mb-4 text-base font-bold">{t("prep.addItem")}</h2>
          <ItemForm idPrefix="new" {...formProps} />
        </CardContent>
      </Card>

      {!library.failed && active.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={t("prep.noLibrary")}
          body={t("prep.noLibraryBody")}
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {active.map((item) => (
            <li key={item.id}>
              <details className="border-border bg-surface rounded-2xl border p-4">
                <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-semibold">{item.name}</span>
                  <span className="text-muted-foreground text-sm">
                    {[
                      item.section,
                      item.par_quantity !== null
                        ? t("prep.par", {
                            quantity: Number(item.par_quantity),
                            unit: t(`units.${item.unit as (typeof PREP_UNITS)[number]}`),
                          })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </summary>
                <div className="mt-4 flex flex-col gap-4">
                  <ItemForm item={item} idPrefix={item.id} {...formProps} />
                  <ActionForm action={archivePrepItem}>
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="itemId" value={item.id} />
                    <input type="hidden" name="archive" value="1" />
                    <SubmitButton size="sm" variant="secondary" className="self-start">
                      {t("prep.archive")}
                    </SubmitButton>
                  </ActionForm>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}

      {archived.length ? (
        <section aria-labelledby="prep-archived" className="flex flex-col gap-3">
          <h2 id="prep-archived" className="text-base font-bold">
            {t("prep.archived")}
          </h2>
          <ul className="border-border bg-surface divide-border divide-y rounded-2xl border">
            {archived.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-3 p-4">
                <span className="flex-1 font-semibold">{item.name}</span>
                <Badge tone="draft">{t("prep.archived")}</Badge>
                <ActionForm action={archivePrepItem}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="itemId" value={item.id} />
                  <input type="hidden" name="archive" value="0" />
                  <SubmitButton size="sm" variant="secondary">
                    {t("prep.restore")}
                  </SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

async function ItemForm({
  item,
  idPrefix,
  departments,
  slug,
  locationId,
}: {
  item?: PrepItem;
  idPrefix: string;
  departments: Department[];
  slug: string;
  locationId: string;
}) {
  const t = await getTranslations("fnb");
  const id = (f: string) => `item-${idPrefix}-${f}`;
  return (
    <ActionForm action={savePrepItem}>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="locationId" value={locationId} />
      {item ? <input type="hidden" name="itemId" value={item.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field id={id("name")} label={t("prep.itemName")}>
          <Input name="name" required minLength={2} maxLength={120} defaultValue={item?.name} />
        </Field>
        <Field
          id={id("section")}
          label={t("prep.section")}
          hint={t("prep.sectionHint")}
          optionalLabel={t("optional")}
        >
          <Input name="section" maxLength={40} defaultValue={item?.section ?? ""} />
        </Field>
        <Field id={id("dept")} label={t("prep.department")} optionalLabel={t("optional")}>
          <Select name="departmentId" defaultValue={item?.department_id ?? ""}>
            <option value="">{t("prep.anyDepartment")}</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          id={id("par")}
          label={t("prep.parLevel")}
          hint={t("prep.parHint")}
          optionalLabel={t("optional")}
        >
          <Input
            name="par"
            type="number"
            min={0}
            step="any"
            inputMode="decimal"
            defaultValue={item?.par_quantity ?? ""}
          />
        </Field>
        <Field id={id("unit")} label={t("prep.unit")}>
          <Select name="unit" defaultValue={item?.unit ?? "each"}>
            {PREP_UNITS.map((u) => (
              <option key={u} value={u}>
                {t(`units.${u}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={id("sort")} label={t("prep.sort")} optionalLabel={t("optional")}>
          <Input name="sort" type="number" min={0} max={10000} defaultValue={item?.sort ?? ""} />
        </Field>
      </div>
      <SubmitButton size="md" className="self-start">
        {t("prep.save")}
      </SubmitButton>
    </ActionForm>
  );
}
