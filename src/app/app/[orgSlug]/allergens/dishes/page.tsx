import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { ListRow } from "@/components/ui/list-row";
import { ListRows } from "../../_hubs/list-rows";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody } from "@/components/ui/open-row";
import { WordFilter } from "../../_hubs/word-filter";
import { PageHeader } from "@/components/app-shell/page-header";
import { AllergenTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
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
  searchParams,
}: PageProps<"/app/[orgSlug]/allergens/dishes">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "allergens");
  const canManage = can(ws, "allergens.manage");
  if (!canManage && !can(ws, "allergens.approve")) notFound();
  const [t, tc] = await Promise.all([getTranslations("allergens"), getTranslations("common")]);
  const base = `/app/${ws.organisation.slug}/allergens`;
  const adding = canManage && sp.new === "dish";

  const supabase = await createClient();
  const { data: recipes, error } = await supabase
    .from("allergen_recipes")
    .select("id, name, category, is_sub_recipe, approved_version_id, review_since")
    .eq("organisation_id", ws.organisation.id)
    .is("archived_at", null)
    .order("is_sub_recipe")
    .order("name");
  const all = recipes ?? [];
  const type = sp.type === "dishes" || sp.type === "subs" ? sp.type : "all";
  const shown = type === "all" ? all : all.filter((r) => r.is_sub_recipe === (type === "subs"));
  const hasSubs = all.some((r) => r.is_sub_recipe);

  const status = (r: (typeof all)[number]) => {
    if (r.is_sub_recipe) return <Badge tone="neutral">{t("status.subRecipe")}</Badge>;
    if (!r.approved_version_id) return <Badge tone="danger">{t("status.notApproved")}</Badge>;
    if (r.review_since) return <Badge tone="warning">{t("status.needsReview")}</Badge>;
    return <Badge tone="success">{t("status.approved")}</Badge>;
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("dishes.title")}
        description={t("dishes.description")}
        actions={
          canManage && !adding ? (
            <Button asChild>
              <Link href={`${base}/dishes?new=dish#new-dish`}>{t("dishes.addHeading")}</Link>
            </Button>
          ) : undefined
        }
      />
      <AllergenTabs ws={ws} />

      {adding ? (
        <TintBox
          heading="h2"
          id="new-dish"
          title={t("dishes.addHeading")}
          description={t("dishes.addDescription")}
          tone="peach"
          className="scroll-mt-24"
        >
          <BoxBody>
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
              <div className="flex flex-wrap gap-2">
                <SubmitButton size="md">{t("dishes.add")}</SubmitButton>
                <Button asChild variant="secondary">
                  <Link href={`${base}/dishes`}>{tc("cancel")}</Link>
                </Button>
              </div>
            </ActionForm>
          </BoxBody>
        </TintBox>
      ) : null}

      {hasSubs ? (
        <WordFilter
          label={t("dishes.show")}
          options={(["all", "dishes", "subs"] as const).map((k) => ({
            href: k === "all" ? `${base}/dishes` : `${base}/dishes?type=${k}`,
            label:
              k === "all"
                ? t("dishes.showAll")
                : t(k === "dishes" ? "dishes.dishesHeading" : "dishes.subsHeading"),
            active: k === type,
          }))}
        />
      ) : null}

      {error ? (
        <Alert tone="danger">{t("loadFailed")}</Alert>
      ) : (
        <ListRows
          title={
            type === "subs"
              ? t("dishes.subsHeading")
              : type === "dishes" || !hasSubs
                ? t("dishes.dishesHeading")
                : t("dishes.bothHeading")
          }
          count={shown.length}
          description={hasSubs && type !== "dishes" ? t("dishes.subsDescription") : undefined}
        >
          {shown.length ? null : <EmptyState title={t("dishes.empty")} />}
          {shown.map((r) => (
            <ListRow
              key={r.id}
              href={`${base}/dishes/${r.id}`}
              title={r.name}
              fullTitle
              meta={r.category}
              trailing={status(r)}
            />
          ))}
        </ListRows>
      )}
    </div>
  );
}
