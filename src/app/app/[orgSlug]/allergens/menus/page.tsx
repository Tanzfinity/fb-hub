import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ListChecks } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { AllergenTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { archiveMenu, saveMenu } from "@/modules/allergens/actions";
import type { CheckDish } from "@/modules/allergens/check";
import { loadCheckDishes, loadMenus } from "@/modules/allergens/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("allergens");
  return { title: t("menus.title") };
}

/** Staff menus: named dish lists that narrow the Allergy check. Kitchen managers edit them. */
export default async function AllergenMenusPage({
  params,
}: PageProps<"/app/[orgSlug]/allergens/menus">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "allergens");
  const canManage = can(ws, "allergens.manage");
  if (!canManage && !can(ws, "allergens.approve")) notFound();
  const t = await getTranslations("allergens");
  const [{ menus, failed: menusFailed }, { dishes, failed: dishesFailed }] = await Promise.all([
    loadMenus(ws),
    loadCheckDishes(ws),
  ]);
  const names = new Map(dishes.map((d) => [d.id, d.name]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={t("title")}
        title={t("menus.title")}
        description={t("menus.description")}
      />
      <AllergenTabs ws={ws} />

      {menusFailed ? <Alert tone="danger">{t("menusLoadFailed")}</Alert> : null}
      {/* Saving a menu without its dishes on screen would empty it, so the forms wait too. */}
      {dishesFailed ? <Alert tone="danger">{t("loadFailed")}</Alert> : null}

      {menus.length ? (
        <div className="flex flex-col gap-3">
          {menus.map((m) => (
            <Card key={m.id}>
              <CardContent className="flex flex-col gap-3 p-4 sm:p-5">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="font-semibold">{m.name}</h2>
                    <p className="text-muted-foreground text-sm">
                      {t("menus.dishCount", { count: m.recipeIds.length })}
                      {m.recipeIds.length
                        ? ` · ${m.recipeIds
                            .map((id) => names.get(id))
                            .filter(Boolean)
                            .sort((a, b) => a!.localeCompare(b!, "en-GB"))
                            .join(", ")}`
                        : ""}
                    </p>
                  </div>
                  {canManage ? (
                    <ActionForm action={archiveMenu} className="gap-0">
                      <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                      <input type="hidden" name="menuId" value={m.id} />
                      <SubmitButton
                        variant="ghost"
                        size="sm"
                        aria-label={t("menus.archiveNamed", { name: m.name })}
                      >
                        {t("menus.archive")}
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </div>
                {canManage && !dishesFailed ? (
                  <details className="group">
                    <summary className="text-accent-text min-h-11 cursor-pointer py-2 text-sm font-semibold">
                      {t("menus.edit", { name: m.name })}
                    </summary>
                    <MenuForm
                      orgSlug={ws.organisation.slug}
                      idPrefix={`menu-${m.id}`}
                      menuId={m.id}
                      name={m.name}
                      chosen={new Set(m.recipeIds)}
                      dishes={dishes}
                      submit={t("menus.save")}
                      t={t}
                    />
                  </details>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      ) : menusFailed ? null : (
        <Card>
          <EmptyState icon={ListChecks} title={t("menus.empty")} body={t("menus.emptyBody")} />
        </Card>
      )}

      {canManage && !dishesFailed ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("menus.addHeading")}</CardTitle>
            <CardDescription>{t("menus.addDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <MenuForm
              orgSlug={ws.organisation.slug}
              idPrefix="menu-new"
              menuId=""
              name=""
              chosen={new Set()}
              dishes={dishes}
              submit={t("menus.add")}
              t={t}
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function MenuForm({
  orgSlug,
  idPrefix,
  menuId,
  name,
  chosen,
  dishes,
  submit,
  t,
}: {
  orgSlug: string;
  idPrefix: string;
  menuId: string;
  name: string;
  chosen: Set<string>;
  dishes: CheckDish[];
  submit: string;
  t: Awaited<ReturnType<typeof getTranslations<"allergens">>>;
}) {
  return (
    <ActionForm action={saveMenu}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="menuId" value={menuId} />
      <Field id={`${idPrefix}-name`} label={t("menus.name")}>
        <Input name="name" defaultValue={name} required minLength={2} maxLength={60} />
      </Field>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">{t("menus.dishes")}</legend>
        {dishes.length ? (
          <div className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
            {dishes.map((d) => (
              <label key={d.id} className="inline-flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="dish"
                  value={d.id}
                  defaultChecked={chosen.has(d.id)}
                  className="size-4 shrink-0"
                />
                <span>
                  {d.name}
                  {d.category ? (
                    <span className="text-muted-foreground"> · {d.category}</span>
                  ) : null}
                  {!d.approved ? (
                    <span className="text-muted-foreground"> ({t("menus.notApproved")})</span>
                  ) : null}
                </span>
              </label>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">{t("menus.noDishes")}</p>
        )}
      </fieldset>
      <SubmitButton className="self-start">{submit}</SubmitButton>
    </ActionForm>
  );
}
