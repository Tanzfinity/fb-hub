import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { FileText } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { uuidSchema } from "@/core/schemas";
import {
  archiveIngredient,
  saveIngredientAllergens,
  setIngredientSpec,
  updateIngredient,
} from "@/modules/allergens/actions";
import {
  ALLERGEN_KEYS,
  ALLERGEN_KINDS,
  INGREDIENT_SOURCES,
  INGREDIENT_STATUSES,
} from "@/modules/allergens/constants";
import { SpecUpload } from "@/modules/allergens/components/spec-upload";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("allergens");
  return { title: t("ingredient.title") };
}

export default async function AllergenIngredientPage({
  params,
}: PageProps<"/app/[orgSlug]/allergens/ingredients/[ingredientId]">) {
  const { orgSlug, ingredientId } = await params;
  if (!uuidSchema.safeParse(ingredientId).success) notFound();
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "allergens");
  const canManage = can(ws, "allergens.manage");
  if (!canManage && !can(ws, "allergens.approve")) notFound();
  const t = await getTranslations("allergens");
  const base = `/app/${ws.organisation.slug}/allergens`;
  const org = ws.organisation.id;
  const supabase = await createClient();

  const [
    { data: ingredient, error: ingredientError },
    { data: rows, error: rowsError },
    { data: suppliers, error: suppliersError },
    { data: usedIn, error: usedInError },
  ] = await Promise.all([
    supabase
      .from("allergen_ingredients")
      .select(
        "id, name, supplier_id, product_code, ingredients_text, source, spec_path, checked_at, archived_at",
      )
      .eq("id", ingredientId)
      .eq("organisation_id", org)
      .maybeSingle(),
    supabase
      .from("allergen_ingredient_allergens")
      .select("allergen_key, status, kinds, note")
      .eq("ingredient_id", ingredientId)
      .eq("organisation_id", org),
    supabase
      .from("allergen_suppliers")
      .select("id, name")
      .eq("organisation_id", org)
      .is("archived_at", null)
      .order("name"),
    supabase
      .from("allergen_recipe_items")
      .select("recipe_id")
      .eq("ingredient_id", ingredientId)
      .eq("organisation_id", org),
  ]);
  // Not "Page not found": the ingredient may be there.
  if (ingredientError) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t("ingredient.title")}
          back={{ href: `${base}/ingredients`, label: t("ingredients.title") }}
        />
        <Alert tone="danger">{t("loadFailed")}</Alert>
      </div>
    );
  }
  if (!ingredient || ingredient.archived_at) notFound();

  const recipeIds = [...new Set((usedIn ?? []).map((u) => u.recipe_id))];
  const [{ data: recipes, error: recipesError }, signed] = await Promise.all([
    recipeIds.length
      ? supabase
          .from("allergen_recipes")
          .select("id, name, is_sub_recipe")
          .in("id", recipeIds)
          .order("name")
      : Promise.resolve({ data: [], error: null }),
    ingredient.spec_path
      ? supabase.storage.from("allergen-specs").createSignedUrl(ingredient.spec_path, 600)
      : Promise.resolve({ data: null }),
  ]);
  const specUrl = signed.data?.signedUrl ?? null;
  const byKey = new Map((rows ?? []).map((r) => [r.allergen_key, r]));
  const hidden = (
    <>
      <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
      <input type="hidden" name="ingredientId" value={ingredient.id} />
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={t("ingredient.title")}
        title={ingredient.name}
        back={{ href: `${base}/ingredients`, label: t("ingredients.title") }}
      />

      {ingredient.checked_at ? (
        <Alert tone="success">
          {t("ingredient.checkedAt", { date: formatDateTime(ingredient.checked_at) })}
        </Alert>
      ) : (
        <Alert tone="warning" title={t("ingredient.notCheckedTitle")}>
          {t("ingredient.notCheckedBody")}
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("ingredient.allergensHeading")}</CardTitle>
          <CardDescription>{t("ingredient.allergensDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          {/* Without the saved answers the form would show "not checked" and saving would wipe them. */}
          {rowsError ? (
            <Alert tone="danger">{t("loadFailed")}</Alert>
          ) : (
            <ActionForm action={saveIngredientAllergens}>
              {hidden}
              <div className="divide-border flex flex-col divide-y">
                {ALLERGEN_KEYS.map((key) => {
                  const row = byKey.get(key);
                  const status = row?.status ?? "not_checked";
                  const kinds = ALLERGEN_KINDS[key] ?? [];
                  return (
                    <fieldset key={key} className="flex flex-col gap-3 py-4" disabled={!canManage}>
                      <legend className="sr-only">{t(`names.${key}`)}</legend>
                      <span aria-hidden className="font-semibold">
                        {t(`names.${key}`)}
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {INGREDIENT_STATUSES.map((s) => (
                          <label
                            key={s}
                            className="border-input has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring flex min-h-11 cursor-pointer items-center gap-2 rounded-sm border-[1.5px] px-3 text-sm has-focus-visible:outline-2"
                          >
                            <input
                              type="radio"
                              name={`status_${key}`}
                              value={s}
                              defaultChecked={status === s}
                              className="accent-primary size-4"
                            />
                            {t(`statuses.${s}`)}
                          </label>
                        ))}
                      </div>
                      {kinds.length ? (
                        <div className="flex flex-col gap-2">
                          <span className="text-muted-foreground text-sm">
                            {t("ingredient.whichKinds")}
                          </span>
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            {kinds.map((k) => (
                              <CheckboxTile
                                key={k}
                                name={`kinds_${key}`}
                                value={k}
                                label={t(`kinds.${k}`)}
                                defaultChecked={row?.kinds.includes(k)}
                              />
                            ))}
                          </div>
                        </div>
                      ) : null}
                      <Input
                        name={`note_${key}`}
                        maxLength={300}
                        defaultValue={row?.note ?? ""}
                        placeholder={t("ingredient.notePlaceholder")}
                        aria-label={t("ingredient.noteLabel", { allergen: t(`names.${key}`) })}
                      />
                    </fieldset>
                  );
                })}
              </div>
              {canManage ? (
                <SubmitButton className="self-start">{t("ingredient.saveAllergens")}</SubmitButton>
              ) : null}
            </ActionForm>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("ingredient.specHeading")}</CardTitle>
          <CardDescription>{t("ingredient.specDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {specUrl ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button asChild variant="secondary">
                <a href={specUrl} target="_blank" rel="noopener noreferrer">
                  <FileText aria-hidden />
                  {t("ingredient.specView")}
                </a>
              </Button>
              {canManage ? (
                <ActionForm action={setIngredientSpec} className="gap-0">
                  {hidden}
                  <input type="hidden" name="specPath" value="" />
                  <SubmitButton variant="ghost" size="md">
                    {t("ingredient.specRemove")}
                  </SubmitButton>
                </ActionForm>
              ) : null}
            </div>
          ) : ingredient.spec_path ? (
            <Alert tone="danger">{t("ingredient.specLoadFailed")}</Alert>
          ) : (
            <p className="text-muted-foreground text-sm">{t("ingredient.noSpec")}</p>
          )}
          {canManage ? (
            <SpecUpload orgSlug={ws.organisation.slug} orgId={org} ingredientId={ingredient.id} />
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("ingredient.usedInHeading")}</CardTitle>
        </CardHeader>
        <CardContent>
          {usedInError || recipesError ? (
            <Alert tone="danger">{t("loadFailed")}</Alert>
          ) : (recipes ?? []).length ? (
            <ul className="flex flex-col gap-1 text-sm">
              {(recipes ?? []).map((r) => (
                <li key={r.id}>
                  <Link href={`${base}/dishes/${r.id}`} className="font-medium hover:underline">
                    {r.name}
                  </Link>
                  {r.is_sub_recipe ? (
                    <span className="text-muted-foreground"> · {t("status.subRecipe")}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">{t("ingredient.notUsed")}</p>
          )}
        </CardContent>
      </Card>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("ingredient.detailsHeading")}</CardTitle>
            <CardDescription>{t("ingredient.detailsDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {/* Without the suppliers the form would save "no supplier". */}
            {suppliersError ? (
              <Alert tone="danger">{t("loadFailed")}</Alert>
            ) : (
              <ActionForm action={updateIngredient}>
                {hidden}
                <Field id="ingredient-name" label={t("fields.name")}>
                  <Input
                    name="name"
                    required
                    minLength={2}
                    maxLength={120}
                    defaultValue={ingredient.name}
                  />
                </Field>
                <Field
                  id="ingredient-supplier"
                  label={t("fields.supplier")}
                  optionalLabel={t("optional")}
                >
                  <Select name="supplierId" defaultValue={ingredient.supplier_id ?? ""}>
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
                  <Input
                    name="productCode"
                    maxLength={60}
                    defaultValue={ingredient.product_code ?? ""}
                  />
                </Field>
                <Field
                  id="ingredient-source"
                  label={t("fields.source")}
                  hint={t("fields.sourceHint")}
                >
                  <Select name="source" defaultValue={ingredient.source ?? ""}>
                    <option value="">{t("fields.noSource")}</option>
                    {INGREDIENT_SOURCES.map((s) => (
                      <option key={s} value={s}>
                        {t(`sources.${s}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field
                  id="ingredient-text"
                  label={t("fields.ingredientsText")}
                  hint={t("fields.ingredientsTextHint")}
                  optionalLabel={t("optional")}
                >
                  <Textarea
                    name="ingredientsText"
                    maxLength={4000}
                    rows={4}
                    defaultValue={ingredient.ingredients_text ?? ""}
                  />
                </Field>
                <SubmitButton size="md" className="self-start">
                  {t("save")}
                </SubmitButton>
              </ActionForm>
            )}
            <ActionForm action={archiveIngredient} className="border-border border-t pt-4">
              {hidden}
              <p className="text-muted-foreground text-sm">{t("ingredient.archiveHint")}</p>
              <SubmitButton variant="secondary" size="md" className="self-start">
                {t("ingredient.archive")}
              </SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
