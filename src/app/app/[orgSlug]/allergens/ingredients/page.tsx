import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ChevronRight, Wheat } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { AllergenTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
}: PageProps<"/app/[orgSlug]/allergens/ingredients">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "allergens");
  const canManage = can(ws, "allergens.manage");
  if (!canManage && !can(ws, "allergens.approve")) notFound();
  const t = await getTranslations("allergens");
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

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={t("title")}
        title={t("ingredients.title")}
        description={t("ingredients.description")}
      />
      <AllergenTabs ws={ws} />

      {suppliersError ? <Alert tone="danger">{t("ingredients.suppliersLoadFailed")}</Alert> : null}

      <Card>
        <CardContent className="pt-3 sm:pt-3">
          {error ? (
            <Alert tone="danger">{t("loadFailed")}</Alert>
          ) : (ingredients ?? []).length ? (
            <ul className="divide-border flex flex-col divide-y">
              {(ingredients ?? []).map((i) => (
                <li key={i.id}>
                  <Link
                    href={`${base}/ingredients/${i.id}`}
                    className="hover:bg-surface-muted -mx-3 flex items-center gap-3 rounded-md px-3 py-3"
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="font-semibold">{i.name}</span>
                      <span className="text-muted-foreground text-sm">
                        {[supplierOf(i.supplier_id), i.product_code].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {i.spec_path ? <Badge tone="neutral">{t("ingredients.hasSpec")}</Badge> : null}
                    {i.checked_at ? (
                      <Badge tone="success">
                        {t("ingredients.checkedOn", { date: formatDate(i.checked_at) })}
                      </Badge>
                    ) : (
                      <Badge tone="warning">{t("status.notChecked")}</Badge>
                    )}
                    <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={Wheat}
              title={t("ingredients.empty")}
              body={t("ingredients.emptyBody")}
            />
          )}
        </CardContent>
      </Card>

      {/* Without the suppliers the form could only save "no supplier". */}
      {canManage && !suppliersError ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("ingredients.addHeading")}</CardTitle>
            <CardDescription>{t("ingredients.addDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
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
              <SubmitButton className="self-start">{t("ingredients.add")}</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
