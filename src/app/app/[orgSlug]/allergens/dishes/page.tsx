import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ChevronRight, ChefHat } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { AllergenTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addRecipe } from "@/modules/allergens/actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("allergens");
  return { title: t("dishes.title") };
}

/** Manager list of dishes and sub-recipes with their approval status. */
export default async function AllergenDishesPage({
  params,
}: PageProps<"/app/[orgSlug]/allergens/dishes">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "allergens");
  const canManage = can(ws, "allergens.manage");
  if (!canManage && !can(ws, "allergens.approve")) notFound();
  const t = await getTranslations("allergens");
  const base = `/app/${ws.organisation.slug}/allergens`;

  const supabase = await createClient();
  const { data: recipes, error } = await supabase
    .from("allergen_recipes")
    .select("id, name, category, is_sub_recipe, approved_version_id, review_since")
    .eq("organisation_id", ws.organisation.id)
    .is("archived_at", null)
    .order("is_sub_recipe")
    .order("name");
  const dishes = (recipes ?? []).filter((r) => !r.is_sub_recipe);
  const subs = (recipes ?? []).filter((r) => r.is_sub_recipe);

  const status = (r: (typeof dishes)[number]) => {
    if (r.is_sub_recipe) return <Badge tone="neutral">{t("status.subRecipe")}</Badge>;
    if (!r.approved_version_id) return <Badge tone="danger">{t("status.notApproved")}</Badge>;
    if (r.review_since) return <Badge tone="warning">{t("status.needsReview")}</Badge>;
    return <Badge tone="success">{t("status.approved")}</Badge>;
  };

  const list = (items: typeof dishes) => (
    <ul className="divide-border flex flex-col divide-y">
      {items.map((r) => (
        <li key={r.id}>
          <Link
            href={`${base}/dishes/${r.id}`}
            className="hover:bg-surface-muted -mx-3 flex items-center gap-3 rounded-md px-3 py-3"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-semibold">{r.name}</span>
              {r.category ? (
                <span className="text-muted-foreground text-sm">{r.category}</span>
              ) : null}
            </span>
            {status(r)}
            <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={t("title")}
        title={t("dishes.title")}
        description={t("dishes.description")}
      />
      <AllergenTabs ws={ws} />

      <Card>
        <CardHeader>
          <CardTitle>{t("dishes.dishesHeading")}</CardTitle>
        </CardHeader>
        <CardContent>
          {error ? (
            <Alert tone="danger">{t("loadFailed")}</Alert>
          ) : dishes.length ? (
            list(dishes)
          ) : (
            <EmptyState icon={ChefHat} title={t("dishes.empty")} />
          )}
        </CardContent>
      </Card>

      {subs.length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("dishes.subsHeading")}</CardTitle>
            <CardDescription>{t("dishes.subsDescription")}</CardDescription>
          </CardHeader>
          <CardContent>{list(subs)}</CardContent>
        </Card>
      ) : null}

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("dishes.addHeading")}</CardTitle>
            <CardDescription>{t("dishes.addDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={addRecipe}>
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <Field id="recipe-name" label={t("fields.name")}>
                <Input name="name" required minLength={2} maxLength={120} />
              </Field>
              <Field
                id="recipe-category"
                label={t("fields.category")}
                hint={t("fields.categoryHint")}
                optionalLabel={t("optional")}
              >
                <Input name="category" maxLength={60} />
              </Field>
              <CheckboxTile
                name="isSubRecipe"
                value="on"
                label={t("fields.isSubRecipe")}
                hint={t("fields.isSubRecipeHint")}
              />
              <SubmitButton className="self-start">{t("dishes.add")}</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
