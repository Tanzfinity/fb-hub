import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ListRow } from "@/components/ui/list-row";
import { ListRows } from "../../../_hubs/list-rows";
import { LinkTabs } from "@/components/ui/link-tabs";
import { BoxBody, OpenRow } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SeenField } from "@/components/forms/seen-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime } from "@/core/time";
import { uuidSchema } from "@/core/schemas";
import {
  acknowledgeDish,
  addRecipeItem,
  approveDish,
  archiveRecipe,
  removeCrossContact,
  removeRecipeItem,
  saveCrossContact,
  updateRecipe,
} from "@/modules/allergens/actions";
import { ALLERGEN_KEYS, ALLERGEN_KINDS, type AllergenKey } from "@/modules/allergens/constants";
import {
  allergenFingerprint,
  describeAllergens,
  parseApprovedAllergens,
  parseApprovedComponents,
  seenCrossContact,
} from "@/modules/allergens/format";
import { ApprovedSummary } from "@/modules/allergens/components/approved-summary";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  DishCostingSection,
  loadDishCosting,
  showsDishCosting,
} from "@/modules/stock/components/dish-costing";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("allergens");
  return { title: t("dish.title") };
}

const STATUS_TONE = {
  contains: "danger",
  may_contain: "warning",
  not_checked: "neutral",
  not_present: "neutral",
} as const;

/** A dish or sub-recipe: the approved version for everyone; editing and approval for managers. */
export default async function AllergenDishPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/allergens/dishes/[recipeId]">) {
  const { orgSlug, recipeId } = await params;
  const sp = await searchParams;
  if (!uuidSchema.safeParse(recipeId).success) notFound();
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "allergens");
  const canManage = can(ws, "allergens.manage");
  const canApprove = can(ws, "allergens.approve");
  const manager = canManage || canApprove;
  const t = await getTranslations("allergens");
  const base = `/app/${ws.organisation.slug}/allergens`;
  const org = ws.organisation.id;
  const supabase = await createClient();
  // Costing (Stock module) loads alongside the allergen queries; it never blocks them.
  const costingPromise = (await showsDishCosting(ws))
    ? loadDishCosting(ws, recipeId).catch(() => null)
    : Promise.resolve(null);

  const [
    { data: recipe, error: recipeError },
    { data: versions, error: versionsError },
    { data: items, error: itemsError },
    { data: cross, error: crossError },
    { data: suggestion, error: suggestionError },
    { data: ingredients, error: ingredientsError },
    { data: recipes, error: recipesError },
    { data: usedIn, error: usedInError },
  ] = await Promise.all([
    supabase
      .from("allergen_recipes")
      .select(
        "id, name, category, description, is_sub_recipe, approved_version_id, review_reason, review_subject, review_since, archived_at",
      )
      .eq("id", recipeId)
      .eq("organisation_id", org)
      .maybeSingle(),
    supabase
      .from("allergen_dish_versions")
      .select(
        "id, version_no, name, category, description, allergens, components, change_note, approved_by, approved_by_name, approved_at",
      )
      .eq("recipe_id", recipeId)
      .eq("organisation_id", org)
      .order("version_no", { ascending: false })
      .limit(50),
    manager
      ? supabase
          .from("allergen_recipe_items")
          .select("id, ingredient_id, sub_recipe_id, component, sort_order")
          .eq("recipe_id", recipeId)
          .eq("organisation_id", org)
          .order("sort_order")
          .order("created_at")
      : Promise.resolve({ data: [], error: null }),
    manager
      ? supabase
          .from("allergen_recipe_cross_contact")
          .select("allergen_key, kinds, note")
          .eq("recipe_id", recipeId)
          .eq("organisation_id", org)
      : Promise.resolve({ data: [], error: null }),
    manager
      ? supabase.rpc("allergen_suggestion", { p_recipe: recipeId })
      : Promise.resolve({ data: [], error: null }),
    manager
      ? fetchAll((from, to) =>
          supabase
            .from("allergen_ingredients")
            .select("id, name, checked_at")
            .eq("organisation_id", org)
            .is("archived_at", null)
            .order("name")
            .order("id")
            .range(from, to),
        )
      : Promise.resolve({ data: [], error: null }),
    manager
      ? fetchAll((from, to) =>
          supabase
            .from("allergen_recipes")
            .select("id, name, is_sub_recipe")
            .eq("organisation_id", org)
            .is("archived_at", null)
            .order("name")
            .order("id")
            .range(from, to),
        )
      : Promise.resolve({ data: [], error: null }),
    manager
      ? supabase
          .from("allergen_recipe_items")
          .select("recipe_id")
          .eq("sub_recipe_id", recipeId)
          .eq("organisation_id", org)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (recipeError) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t("dish.title")}
          back={
            manager
              ? { href: `${base}/dishes`, label: t("dishes.title") }
              : { href: base, label: t("title") }
          }
        />
        <Alert tone="danger">{t("loadFailed")}</Alert>
      </div>
    );
  }
  if (!recipe || recipe.archived_at) notFound();
  const costing = await costingPromise;
  // Staff only see dishes, and only once a version has been approved.
  if (!manager && (recipe.is_sub_recipe || !recipe.approved_version_id)) notFound();

  const current = (versions ?? []).find((v) => v.id === recipe.approved_version_id) ?? null;
  // The dish names its approved version, so one that does not come back was not read.
  const versionFailed = Boolean(versionsError) || Boolean(recipe.approved_version_id && !current);
  const [{ data: mine, error: mineError }, { count: readCount, error: readCountError }] = current
    ? await Promise.all([
        supabase
          .from("allergen_acknowledgements")
          .select("acknowledged_at")
          .eq("version_id", current.id)
          .eq("user_id", ws.user.id)
          .maybeSingle(),
        manager
          ? supabase
              .from("allergen_acknowledgements")
              .select("id", { count: "exact", head: true })
              .eq("version_id", current.id)
          : Promise.resolve({ count: null, error: null }),
      ])
    : [
        { data: null, error: null },
        { count: null, error: null },
      ];

  const choicesFailed = Boolean(ingredientsError || recipesError);
  // Nobody approves a recipe they cannot see in full.
  const approvalFailed = Boolean(itemsError || crossError || suggestionError);
  const ingredientById = new Map((ingredients ?? []).map((i) => [i.id, i]));
  const recipeById = new Map((recipes ?? []).map((r) => [r.id, r]));
  const subOptions = (recipes ?? []).filter((r) => r.is_sub_recipe && r.id !== recipe.id);
  const parents = [...new Set((usedIn ?? []).map((u) => u.recipe_id))]
    .map((id) => recipeById.get(id))
    .filter((r): r is NonNullable<typeof r> => !!r);
  const suggestionByKey = new Map((suggestion ?? []).map((s) => [s.allergen_key, s]));
  const unchecked = (suggestion ?? []).filter((s) => s.status === "not_checked");
  const crossKeys = new Set((cross ?? []).map((c) => c.allergen_key));

  const name = (k: AllergenKey) => t(`names.${k}`);
  const kindLabel = (k: string) => t(`kinds.${k}`);
  const hidden = (
    <>
      <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
      <input type="hidden" name="recipeId" value={recipe.id} />
    </>
  );
  const sourceText = (sources: string[]) =>
    sources.map((s) => (s === "" ? t("dish.crossContactSource") : s)).join(", ");

  // Ingredients, cross-contact, the suggestion and the approval stay on one tab, in that order:
  // whoever approves has the whole recipe in front of them.
  const tabs = [
    "approved" as const,
    ...(manager ? (["recipe"] as const) : []),
    ...(costing ? (["costing"] as const) : []),
    ...(manager ? (["details"] as const) : []),
  ];
  // A manager lands on the recipe when it still needs work: not approved yet, or to be reviewed.
  const start =
    manager && (!(current || versionFailed) || recipe.review_since) ? "recipe" : "approved";
  const tab = tabs.find((x) => x === sp.tab) ?? start;
  const here = `${base}/dishes/${recipe.id}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={recipe.name}
        description={[
          recipe.is_sub_recipe ? t("status.subRecipe") : recipe.category || t("dishFallback"),
          recipe.description,
        ]
          .filter(Boolean)
          .join(" · ")}
        back={
          manager
            ? { href: `${base}/dishes`, label: t("dishes.title") }
            : { href: base, label: t("title") }
        }
      />

      {!recipe.is_sub_recipe ? (
        <Alert tone="warning" title={t("checkTitle")}>
          {t("checkBody")}
        </Alert>
      ) : null}

      {recipe.review_since && !recipe.is_sub_recipe ? (
        <Alert tone="warning" title={t("dish.needsReviewTitle")}>
          {manager && recipe.review_reason
            ? t(`reviewReasons.${recipe.review_reason}`, { subject: recipe.review_subject ?? "" }) +
              " "
            : ""}
          {current || versionFailed
            ? t("dish.needsReviewBody", { date: formatDate(recipe.review_since) })
            : t("dish.neverApproved")}
        </Alert>
      ) : null}

      {current ? null : versionFailed ? (
        <Alert tone="danger">{t("loadFailed")}</Alert>
      ) : !recipe.is_sub_recipe ? (
        <Alert tone="danger" title={t("dish.notApprovedTitle")}>
          {t("dish.notApprovedBody")}
        </Alert>
      ) : null}

      {tabs.length > 1 ? (
        <LinkTabs
          label={recipe.name}
          tabs={tabs.map((x) => ({
            href: `${here}?tab=${x}`,
            label: t(`dish.tabs.${x}`),
            active: x === tab,
          }))}
        />
      ) : null}

      {tab === "approved" && !current && recipe.is_sub_recipe && !versionFailed ? (
        <p className="text-muted-foreground">{t("dish.neverApproved")}</p>
      ) : null}
      {tab === "approved" && current ? (
        <TintBox
          heading="h2"
          tone="peach"
          title={t("dish.approvedHeading", { number: current.version_no })}
          description={t("approvedBy", {
            name: current.approved_by_name || t("someone"),
            date: formatDate(current.approved_at),
            number: current.version_no,
          })}
        >
          <BoxBody>
            <ApprovedSummary allergens={parseApprovedAllergens(current.allergens)} />
            {parseApprovedComponents(current.components).length ? (
              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">{t("dish.componentsHeading")}</h3>
                <ul className="flex flex-col gap-1 text-sm">
                  {parseApprovedComponents(current.components).map((c, i) => (
                    <li key={`${c.label}-${i}`}>
                      <span className="font-medium">{c.label}:</span>{" "}
                      {c.contains.length
                        ? describeAllergens(c.contains, name, kindLabel)
                        : t("noneRecorded")}
                      {c.may_contain.length
                        ? `; ${t("mayContain").toLowerCase()} ${describeAllergens(c.may_contain, name, kindLabel)}`
                        : ""}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {current.change_note ? (
              <p className="text-muted-foreground text-sm">
                {t("dish.changeNote")}: {current.change_note}
              </p>
            ) : null}
            {mineError ? (
              <p className="text-muted-foreground text-sm">{t("detailsLoadFailed")}</p>
            ) : mine ? (
              <p className="text-muted-foreground text-sm">
                {t("dish.youConfirmed", { date: formatDateTime(mine.acknowledged_at) })}
              </p>
            ) : current.approved_by !== ws.user.id ? (
              <ActionForm action={acknowledgeDish}>
                <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                <input type="hidden" name="versionId" value={current.id} />
                <SubmitButton variant="secondary" size="md" className="self-start">
                  {t("dish.confirmRead")}
                </SubmitButton>
              </ActionForm>
            ) : null}
            {manager ? (
              <p className="text-muted-foreground text-sm">
                {readCountError
                  ? t("dish.readCountFailed")
                  : t("dish.readCount", { count: readCount ?? 0 })}
              </p>
            ) : null}
          </BoxBody>
        </TintBox>
      ) : null}

      {manager && tab === "recipe" ? (
        <>
          {itemsError || choicesFailed ? (
            <Alert tone="danger">{t("detailsLoadFailed")}</Alert>
          ) : null}
          <ListRows
            tone="peach"
            title={t("dish.linesHeading")}
            count={itemsError ? undefined : (items ?? []).length}
            description={t("dish.linesDescription")}
          >
            {(items ?? []).map((item) => {
              const ing = item.ingredient_id ? ingredientById.get(item.ingredient_id) : null;
              const sub = item.sub_recipe_id ? recipeById.get(item.sub_recipe_id) : null;
              const href = ing
                ? `${base}/ingredients/${ing.id}`
                : sub
                  ? `${base}/dishes/${sub.id}`
                  : null;
              return (
                <li key={item.id} className="flex min-h-14 items-center gap-3 px-5 py-1.5">
                  <span className="flex min-w-0 flex-1 flex-col">
                    {href ? (
                      <Link
                        href={href}
                        className="font-semibold break-words underline-offset-4 hover:underline"
                      >
                        {ing?.name ?? sub?.name}
                      </Link>
                    ) : (
                      <span className="font-medium">
                        {choicesFailed ? t("notLoaded") : t("dish.unknownLine")}
                      </span>
                    )}
                    <span className="text-muted-foreground text-sm">
                      {[
                        sub ? t("status.subRecipe") : null,
                        item.component ? t("dish.partOf", { component: item.component }) : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  {ing && !ing.checked_at ? (
                    <Badge tone="warning">{t("status.notChecked")}</Badge>
                  ) : null}
                  {canManage ? (
                    <ActionForm action={removeRecipeItem} className="gap-0">
                      <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                      <input type="hidden" name="itemId" value={item.id} />
                      <SubmitButton
                        variant="ghost"
                        size="sm"
                        aria-label={t("dish.removeLine", {
                          name: ing?.name ?? sub?.name ?? "",
                        })}
                      >
                        {t("ingredient.specRemove")}
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </li>
              );
            })}
            {(items ?? []).length || itemsError ? null : <EmptyState title={t("dish.noLines")} />}
            {canManage ? (
              <OpenRow title={t("dish.addLine")} open>
                <ActionForm action={addRecipeItem} className="max-w-3xl">
                  {hidden}
                  <Field id="line-item" label={t("dish.lineItem")}>
                    <Select name="item" required defaultValue="">
                      <option value="" disabled>
                        {t("dish.chooseLine")}
                      </option>
                      <optgroup label={t("ingredients.title")}>
                        {(ingredients ?? []).map((i) => (
                          <option key={i.id} value={`i:${i.id}`}>
                            {i.name}
                          </option>
                        ))}
                      </optgroup>
                      {subOptions.length ? (
                        <optgroup label={t("dishes.subsHeading")}>
                          {subOptions.map((r) => (
                            <option key={r.id} value={`r:${r.id}`}>
                              {r.name}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                    </Select>
                  </Field>
                  <Field
                    id="line-component"
                    label={t("dish.component")}
                    hint={t("dish.componentHint")}
                    optionalLabel={t("optional")}
                  >
                    <Input name="component" maxLength={60} />
                  </Field>
                  <SubmitButton size="md" variant="secondary" className="self-start">
                    {t("dish.addLine")}
                  </SubmitButton>
                </ActionForm>
              </OpenRow>
            ) : null}
          </ListRows>

          <ListRows
            tone="mauve"
            title={t("dish.crossHeading")}
            count={crossError ? undefined : (cross ?? []).length}
            description={t("dish.crossDescription")}
          >
            {crossError ? (
              <li className="px-5 py-4">
                <Alert tone="danger">{t("detailsLoadFailed")}</Alert>
              </li>
            ) : (cross ?? []).length ? null : (
              <EmptyState title={t("dish.noCross")} />
            )}
            {(cross ?? []).map((c) => (
              <li key={c.allergen_key} className="flex min-h-14 items-center gap-3 px-5 py-1.5">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold">
                    {describeAllergens(
                      [{ key: c.allergen_key as AllergenKey, kinds: c.kinds }],
                      name,
                      kindLabel,
                    )}
                  </span>
                  <span className="text-muted-foreground text-sm">{c.note}</span>
                </span>
                {canManage ? (
                  <ActionForm action={removeCrossContact} className="gap-0">
                    {hidden}
                    <input type="hidden" name="allergenKey" value={c.allergen_key} />
                    <SeenField value={seenCrossContact(cross ?? [])} />
                    <SubmitButton
                      variant="ghost"
                      size="sm"
                      aria-label={t("dish.removeCross", {
                        name: name(c.allergen_key as AllergenKey),
                      })}
                    >
                      {t("ingredient.specRemove")}
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </li>
            ))}
            {canManage ? (
              <OpenRow title={t("dish.addCross")}>
                <ActionForm action={saveCrossContact} className="max-w-3xl">
                  {hidden}
                  <SeenField value={seenCrossContact(cross ?? [])} />
                  <Field id="cross-allergen" label={t("dish.crossAllergen")}>
                    <Select name="allergenKey" required defaultValue="">
                      <option value="" disabled>
                        {t("dish.chooseAllergen")}
                      </option>
                      {ALLERGEN_KEYS.map((k) => (
                        <option key={k} value={k}>
                          {name(k)}
                          {crossKeys.has(k) ? ` (${t("dish.recorded")})` : ""}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <fieldset className="flex flex-col gap-2">
                    <legend className="mb-2 text-sm font-medium">{t("dish.crossKinds")}</legend>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {(["gluten", "tree_nuts"] as const).flatMap((k) =>
                        (ALLERGEN_KINDS[k] ?? []).map((kind) => (
                          <CheckboxTile
                            key={`${k}-${kind}`}
                            name="kinds"
                            value={kind}
                            label={kindLabel(kind)}
                          />
                        )),
                      )}
                    </div>
                  </fieldset>
                  <Field id="cross-note" label={t("dish.crossNote")} hint={t("dish.crossNoteHint")}>
                    <Input name="note" required minLength={3} maxLength={300} />
                  </Field>
                  <SubmitButton size="md" variant="secondary" className="self-start">
                    {t("dish.saveCross")}
                  </SubmitButton>
                </ActionForm>
              </OpenRow>
            ) : null}
          </ListRows>

          <TintBox
            heading="h2"
            tone="cream"
            title={t("dish.suggestionHeading")}
            description={t("dish.suggestionDescription")}
          >
            <BoxBody>
              {suggestionError ? (
                <Alert tone="danger">{t("detailsLoadFailed")}</Alert>
              ) : (
                <TableScroll>
                  <Table>
                    <TableHeader>
                      <tr>
                        <TableHead>{t("dish.colAllergen")}</TableHead>
                        <TableHead>{t("dish.colStatus")}</TableHead>
                        <TableHead>{t("dish.colFrom")}</TableHead>
                      </tr>
                    </TableHeader>
                    <TableBody>
                      {ALLERGEN_KEYS.map((k) => {
                        const s = suggestionByKey.get(k);
                        const status = s?.status ?? "not_checked";
                        return (
                          <TableRow key={k}>
                            <TableRowHead>
                              {s?.kinds.length
                                ? describeAllergens([{ key: k, kinds: s.kinds }], name, kindLabel)
                                : name(k)}
                            </TableRowHead>
                            <TableCell>
                              <Badge tone={STATUS_TONE[status]}>{t(`statuses.${status}`)}</Badge>
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                              {s ? sourceText(s.sources) : ""}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableScroll>
              )}
            </BoxBody>
            {canApprove && !recipe.is_sub_recipe ? (
              <BoxBody>
                <div>
                  <h3 className="text-[17px] font-bold">{t("approval.heading")}</h3>
                  <p className="text-muted-foreground">{t("approval.description")}</p>
                </div>
                {approvalFailed ? (
                  <Alert tone="danger">{t("approval.loadFailed")}</Alert>
                ) : !(items ?? []).length ? (
                  <Alert tone="warning">{t("approval.noLines")}</Alert>
                ) : unchecked.length ? (
                  <Alert tone="warning" title={t("approval.blockedTitle")}>
                    {t("approval.blockedBody", {
                      allergens: unchecked
                        .map((u) => name(u.allergen_key as AllergenKey))
                        .join(", "),
                    })}
                  </Alert>
                ) : (
                  <ActionForm action={approveDish} className="max-w-3xl">
                    {hidden}
                    {/* What the approver is looking at; the database refuses the
                        approval if it changed in the meantime. */}
                    <input
                      type="hidden"
                      name="expected"
                      value={allergenFingerprint(suggestion ?? [])}
                    />
                    <Field
                      id="approve-note"
                      label={t("approval.note")}
                      hint={t("approval.noteHint")}
                      optionalLabel={t("optional")}
                    >
                      <Textarea name="note" maxLength={500} rows={2} />
                    </Field>
                    <CheckboxTile
                      name="confirm"
                      value="on"
                      label={t("approval.confirm")}
                      hint={t("approval.confirmHint")}
                    />
                    <SubmitButton size="md" className="self-start">
                      {t("approval.approve")}
                    </SubmitButton>
                  </ActionForm>
                )}
              </BoxBody>
            ) : null}
          </TintBox>
        </>
      ) : null}

      {manager && tab === "details" ? (
        <>
          {recipe.is_sub_recipe ? (
            <ListRows
              tone="mauve"
              title={t("dish.usedInHeading")}
              count={usedInError || recipesError ? undefined : parents.length}
            >
              {usedInError || recipesError ? (
                <li className="px-5 py-4">
                  <Alert tone="danger">{t("detailsLoadFailed")}</Alert>
                </li>
              ) : parents.length ? null : (
                <EmptyState title={t("dish.notUsed")} />
              )}
              {parents.map((p) => (
                <ListRow key={p.id} href={`${base}/dishes/${p.id}`} title={p.name} fullTitle />
              ))}
            </ListRows>
          ) : null}

          {canManage ? (
            <TintBox
              heading="h2"
              tone="peach"
              title={t("dish.detailsHeading")}
              description={t("dish.detailsDescription")}
            >
              <BoxBody>
                <ActionForm action={updateRecipe} className="max-w-3xl" autoComplete="off">
                  {hidden}
                  <SeenField
                    value={JSON.stringify({
                      name: recipe.name,
                      category: recipe.category,
                      description: recipe.description,
                    })}
                  />
                  <Field id="recipe-name" label={t("fields.name")}>
                    <Input
                      name="name"
                      required
                      minLength={2}
                      maxLength={120}
                      defaultValue={recipe.name}
                    />
                  </Field>
                  <Field
                    id="recipe-category"
                    label={t("fields.category")}
                    optionalLabel={t("optional")}
                  >
                    <Input name="category" maxLength={60} defaultValue={recipe.category ?? ""} />
                  </Field>
                  <Field
                    id="recipe-description"
                    label={t("fields.description")}
                    optionalLabel={t("optional")}
                  >
                    <Textarea
                      name="description"
                      maxLength={500}
                      rows={2}
                      defaultValue={recipe.description ?? ""}
                    />
                  </Field>
                  <SubmitButton size="md" className="self-start">
                    {t("save")}
                  </SubmitButton>
                </ActionForm>
                <ActionForm action={archiveRecipe} className="border-border border-t pt-4">
                  {hidden}
                  <p className="text-muted-foreground text-sm">{t("dish.archiveHint")}</p>
                  <SubmitButton variant="secondary" size="md" className="self-start">
                    {t("dish.archive")}
                  </SubmitButton>
                </ActionForm>
              </BoxBody>
            </TintBox>
          ) : null}

          {(versions ?? []).length ? (
            <ListRows tone="cream" title={t("dish.historyHeading")} count={(versions ?? []).length}>
              {(versions ?? []).map((v) => (
                <ListRow
                  key={v.id}
                  fullTitle
                  title={t("dish.versionLine", {
                    number: v.version_no,
                    name: v.approved_by_name || t("someone"),
                    date: formatDateTime(v.approved_at),
                  })}
                  meta={v.change_note}
                  status={
                    v.id === recipe.approved_version_id
                      ? { label: t("dish.live"), tone: "success" }
                      : undefined
                  }
                />
              ))}
            </ListRows>
          ) : null}
        </>
      ) : null}

      {costing && tab === "costing" ? (
        <DishCostingSection
          orgSlug={ws.organisation.slug}
          recipeId={recipe.id}
          isSubRecipe={recipe.is_sub_recipe}
          data={costing}
        />
      ) : null}
    </div>
  );
}
