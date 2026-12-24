import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { ListRows } from "../../../_hubs/list-rows";
import { BoxBody, OpenRow } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Alert, EmptyState } from "@/components/ui/feedback";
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
  searchParams,
}: PageProps<"/app/[orgSlug]/kitchen/prep/library">) {
  const { orgSlug } = await params;
  const adding = (await searchParams).new === "item";
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "daily_operations");
  requirePermission(ws, "fnb.prep_manage");
  const t = await getTranslations("fnb");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/kitchen/prep/library`;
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
        title={t("prep.libraryTitle")}
        description={t("prep.libraryDescription")}
        back={back}
        actions={
          adding ? undefined : (
            <Button asChild>
              <Link href={`${base}?new=item#new-item`}>{t("prep.addItem")}</Link>
            </Button>
          )
        }
      />
      {library.failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}

      {adding ? (
        <TintBox
          heading="h2"
          id="new-item"
          title={t("prep.addItem")}
          tone="peach"
          className="scroll-mt-24"
        >
          <BoxBody>
            <ItemForm idPrefix="new" cancel={base} {...formProps} />
          </BoxBody>
        </TintBox>
      ) : null}

      {!library.failed && active.length + archived.length === 0 ? (
        <EmptyState title={t("prep.noLibrary")} body={t("prep.noLibraryBody")} />
      ) : (
        <ListRows tone="mauve" title={t("prep.libraryTitle")} count={active.length}>
          {!library.failed && active.length === 0 ? (
            <EmptyState title={t("prep.noLibrary")} body={t("prep.noLibraryBody")} />
          ) : null}
          {active.map((item) => (
            <OpenRow
              key={item.id}
              title={item.name}
              meta={[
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
            >
              <div className="flex flex-col gap-4">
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
            </OpenRow>
          ))}
          {archived.map((item) => (
            <li key={item.id} className="flex min-h-14 flex-wrap items-center gap-3 px-5 py-2">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold break-words">{item.name}</span>
                <span className="text-muted-foreground text-sm">{t("prep.archived")}</span>
              </span>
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
        </ListRows>
      )}
    </div>
  );
}

async function ItemForm({
  item,
  idPrefix,
  departments,
  slug,
  locationId,
  cancel,
}: {
  item?: PrepItem;
  idPrefix: string;
  departments: Department[];
  slug: string;
  locationId: string;
  /** Where "Cancel" goes: the page without the form. */
  cancel?: string;
}) {
  const [t, tc] = await Promise.all([getTranslations("fnb"), getTranslations("common")]);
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
      <div className="flex flex-wrap gap-2">
        <SubmitButton size="md" variant={item ? "secondary" : "primary"}>
          {t("prep.save")}
        </SubmitButton>
        {cancel ? (
          <Button asChild variant="secondary">
            <Link href={cancel}>{tc("cancel")}</Link>
          </Button>
        ) : null}
      </div>
    </ActionForm>
  );
}
