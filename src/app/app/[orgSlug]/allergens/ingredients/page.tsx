import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { ListRow } from "@/components/ui/list-row";
import { ListRows } from "../../_hubs/list-rows";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody } from "@/components/ui/open-row";
import { PageHeader } from "@/components/app-shell/page-header";
import { AllergenTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { addIngredient } from "@/modules/allergens/actions";
import { INGREDIENT_SOURCES } from "@/modules/allergens/constants";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("allergens");
  return { title: t("ingredients.title") };
}

export default async function AllergenIngredientsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/allergens/ingredients">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "allergens");
  const canManage = can(ws, "allergens.manage");
  if (!canManage && !can(ws, "allergens.approve")) notFound();
  const [t, tc] = await Promise.all([getTranslations("allergens"), getTranslations("common")]);
  const base = `/app/${ws.organisation.slug}/allergens`;

  const supabase = await createClient();
  const [{ data: ingredients, error }, { data: suppliers, error: suppliersError }] =
    await Promise.all([
      fetchAll((from, to) =>
        supabase
          .from("allergen_ingredients")
          .select("id, name, supplier_id, product_code, spec_path, checked_at")
          .eq("organisation_id", ws.organisation.id)
          .is("archived_at", null)
          .order("name")
          .order("id")
          .range(from, to),
      ),
      supabase
        .from("allergen_suppliers")
        .select("id, name")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ]);
  const supplierName = new Map((suppliers ?? []).map((s) => [s.id, s.name]));
  const supplierOf = (id: string | null) =>
    id ? (suppliersError ? t("ingredients.supplierNotLoaded") : supplierName.get(id)) : null;

  // Without the suppliers the form could only save "no supplier".
  const canAdd = canManage && !suppliersError;
  const adding = canAdd && sp.new === "ingredient";
  const list = ingredients ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("ingredients.title")}
        description={t("ingredients.description")}
        actions={
          canAdd && !adding ? (
            <Button asChild>
              <Link href={`${base}/ingredients?new=ingredient#new-ingredient`}>
                {t("ingredients.addHeading")}
              </Link>
            </Button>
          ) : undefined
        }
      />
      <AllergenTabs ws={ws} />

      {suppliersError ? <Alert tone="danger">{t("ingredients.suppliersLoadFailed")}</Alert> : null}

      {adding ? (
        <TintBox
          heading="h2"
          id="new-ingredient"
          title={t("ingredients.addHeading")}
          description={t("ingredients.addDescription")}
          tone="peach"
          className="scroll-mt-24"
        >
          <BoxBody>
            <ActionForm action={addIngredient}>
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <Field id="ingredient-name" label={t("fields.name")}>
                <Input name="name" required minLength={2} maxLength={120} />
              </Field>
              <Field
                id="ingredient-supplier"
                label={t("fields.supplier")}
                optionalLabel={t("optional")}
              >
                <Select name="supplierId" defaultValue="">
                  <option value="">{t("fields.noSupplier")}</option>
                  {(suppliers ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                id="ingredient-code"
                label={t("fields.productCode")}
                optionalLabel={t("optional")}
              >
                <Input name="productCode" maxLength={60} />
              </Field>
              <Field
                id="ingredient-source"
                label={t("fields.source")}
                hint={t("fields.sourceHint")}
              >
                <Select name="source" defaultValue="spec_sheet">
                  {INGREDIENT_SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {t(`sources.${s}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex flex-wrap gap-2">
                <SubmitButton size="md">{t("ingredients.add")}</SubmitButton>
                <Button asChild variant="secondary">
                  <Link href={`${base}/ingredients`}>{tc("cancel")}</Link>
                </Button>
              </div>
            </ActionForm>
          </BoxBody>
        </TintBox>
      ) : null}

      {error ? (
        <Alert tone="danger">{t("loadFailed")}</Alert>
      ) : (
        <ListRows title={t("ingredients.title")} count={list.length}>
          {list.length ? null : (
            <EmptyState title={t("ingredients.empty")} body={t("ingredients.emptyBody")} />
          )}
          {list.map((i) => (
            <ListRow
              key={i.id}
              href={`${base}/ingredients/${i.id}`}
              title={i.name}
              fullTitle
              meta={[
                supplierOf(i.supplier_id),
                i.product_code,
                i.spec_path ? t("ingredients.hasSpec") : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              trailing={
                i.checked_at ? (
                  <Badge tone="success">
                    {t("ingredients.checkedOn", { date: formatDate(i.checked_at) })}
                  </Badge>
                ) : (
                  <Badge tone="warning">{t("status.notChecked")}</Badge>
                )
              }
            />
          ))}
        </ListRows>
      )}
    </div>
  );
}
