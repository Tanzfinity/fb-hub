import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { ListRow } from "@/components/ui/list-row";
import { ListRows } from "../../_hubs/list-rows";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody, OpenRow } from "@/components/ui/open-row";
import { PageHeader } from "@/components/app-shell/page-header";
import { AllergenTabs } from "@/components/app-shell/section-tabs";
import { ActionForm } from "@/components/forms/action-form";
import { SeenField } from "@/components/forms/seen-field";
import { SubmitButton } from "@/components/forms/submit-button";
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
  searchParams,
}: PageProps<"/app/[orgSlug]/allergens/menus">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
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

  const base = `/app/${ws.organisation.slug}/allergens/menus`;
  const canAdd = canManage && !dishesFailed;
  const adding = canAdd && sp.new === "menu";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("menus.title")}
        description={t("menus.description")}
        actions={
          canAdd && !adding ? (
            <Button asChild>
              <Link href={`${base}?new=menu#new-menu`}>{t("menus.addHeading")}</Link>
            </Button>
          ) : undefined
        }
      />
      <AllergenTabs ws={ws} />

      {menusFailed ? <Alert tone="danger">{t("menusLoadFailed")}</Alert> : null}
      {/* Saving a menu without its dishes on screen would empty it, so the forms wait too. */}
      {dishesFailed ? <Alert tone="danger">{t("loadFailed")}</Alert> : null}

      {adding ? (
        <TintBox
          heading="h2"
          id="new-menu"
          title={t("menus.addHeading")}
          description={t("menus.addDescription")}
          tone="peach"
          className="scroll-mt-24"
        >
          <BoxBody>
            <MenuForm
              orgSlug={ws.organisation.slug}
              idPrefix="menu-new"
              menuId=""
              name=""
              chosen={new Set()}
              dishes={dishes}
              submit={t("menus.add")}
              cancel={base}
              t={t}
            />
          </BoxBody>
        </TintBox>
      ) : null}

      {menusFailed && !menus.length ? null : (
        <ListRows title={t("menus.title")} count={menus.length}>
          {menus.length ? null : (
            <EmptyState title={t("menus.empty")} body={t("menus.emptyBody")} />
          )}
          {menus.map((m) => {
            const line = [
              t("menus.dishCount", { count: m.recipeIds.length }),
              m.recipeIds
                .map((id) => names.get(id))
                .filter(Boolean)
                .sort((a, b) => a!.localeCompare(b!, "en-GB"))
                .join(", "),
            ]
              .filter(Boolean)
              .join(" · ");
            if (!canManage) return <ListRow key={m.id} title={m.name} fullTitle meta={line} />;
            return (
              <OpenRow key={m.id} title={m.name} meta={line}>
                <div className="flex flex-col gap-4">
                  {dishesFailed ? null : (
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
                  )}
                  <ActionForm action={archiveMenu}>
                    <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                    <input type="hidden" name="menuId" value={m.id} />
                    <SubmitButton
                      variant="ghost"
                      size="sm"
                      className="self-start"
                      aria-label={t("menus.archiveNamed", { name: m.name })}
                    >
                      {t("menus.archive")}
                    </SubmitButton>
                  </ActionForm>
                </div>
              </OpenRow>
            );
          })}
        </ListRows>
      )}
    </div>
  );
}

async function MenuForm({
  orgSlug,
  idPrefix,
  menuId,
  name,
  chosen,
  dishes,
  submit,
  cancel,
  t,
}: {
  orgSlug: string;
  idPrefix: string;
  menuId: string;
  name: string;
  chosen: Set<string>;
  dishes: CheckDish[];
  submit: string;
  /** Where "Cancel" goes: the page without the add form. */
  cancel?: string;
  t: Awaited<ReturnType<typeof getTranslations<"allergens">>>;
}) {
  const tc = await getTranslations("common");
  return (
    <ActionForm action={saveMenu} autoComplete="off">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="menuId" value={menuId} />
      {menuId ? <SeenField value={JSON.stringify({ name, dishes: [...chosen] })} /> : null}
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
                  className="accent-primary size-5 shrink-0"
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
      <div className="flex flex-wrap gap-2">
        <SubmitButton size="md" variant={cancel ? "primary" : "secondary"}>
          {submit}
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
