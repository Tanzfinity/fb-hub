import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody } from "@/components/ui/open-row";
import { PageHeader } from "@/components/app-shell/page-header";
import { AllergenTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Label, Select } from "@/components/ui/form-controls";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { ALLERGEN_KEYS, type AllergenKey } from "@/modules/allergens/constants";
import { allergyCheck, parseSelected } from "@/modules/allergens/check";
import { loadCheckDishes, loadMenus } from "@/modules/allergens/data";
import { CheckResults } from "@/modules/allergens/components/check-results";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("allergens");
  return { title: t("allergyCheck.title") };
}

/**
 * Allergy check (staff only). The ticked allergens live only in the address of
 * this page: nothing about the customer is saved. Approved information only;
 * never "safe" or "free from" (docs/ALLERGEN_SOURCES.md §8).
 */
export default async function AllergyCheckPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/allergens/check">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const selected = parseSelected(sp.a);
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "allergens");
  const t = await getTranslations("allergens");
  const name = (k: AllergenKey) => t(`names.${k}`);
  const [{ dishes, failed }, { menus, failed: menusFailed }] = await Promise.all([
    loadCheckDishes(ws),
    loadMenus(ws),
  ]);
  // An unknown or removed menu falls back to every dish.
  const menu = menus.find((m) => m.id === sp.menu) ?? null;
  const onMenu = menu ? new Set(menu.recipeIds) : undefined;
  const result = allergyCheck(dishes, selected, onMenu);
  const checkedCount = onMenu ? dishes.filter((d) => onMenu.has(d.id)).length : dishes.length;
  const chosen = new Set(selected);
  const action = `/app/${ws.organisation.slug}/allergens/check`;
  const list = new Intl.ListFormat("en-GB", { type: "disjunction" });
  const ticked = list.format(selected.map((k) => name(k).toLowerCase()));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("allergyCheck.title")} description={t("allergyCheck.description")} />
      <AllergenTabs ws={ws} />

      <Alert tone="warning" title={t("allergyCheck.warningTitle")}>
        {t("allergyCheck.warningBody")}
      </Alert>

      <TintBox heading="h2" title={t("allergyCheck.formTitle")} tone="peach">
        <BoxBody>
          <form method="get" action={action} className="flex flex-col gap-4">
            {menusFailed ? <Alert tone="danger">{t("menusLoadFailed")}</Alert> : null}
            {menus.length ? (
              <div className="flex flex-col gap-1.5 sm:max-w-xs">
                <Label htmlFor="check-menu">{t("allergyCheck.menuLabel")}</Label>
                <Select id="check-menu" name="menu" defaultValue={menu?.id ?? ""}>
                  <option value="">{t("allergyCheck.allMenus")}</option>
                  {menus.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">{t("allergyCheck.pickLegend")}</legend>
              <div className="grid grid-cols-2 gap-x-6 sm:grid-cols-3 lg:grid-cols-5">
                {ALLERGEN_KEYS.map((k) => (
                  <label
                    key={k}
                    className="flex min-h-11 items-center gap-2.5 has-checked:font-bold"
                  >
                    <input
                      type="checkbox"
                      name="a"
                      value={k}
                      defaultChecked={chosen.has(k)}
                      className="accent-primary size-[22px] shrink-0"
                    />
                    <span className="first-letter:uppercase">{name(k)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <Button type="submit">{t("allergyCheck.submit")}</Button>
              {selected.length ? (
                <Button asChild variant="secondary">
                  <Link href={action}>{t("allergyCheck.clear")}</Link>
                </Button>
              ) : null}
            </div>
          </form>
        </BoxBody>
      </TintBox>

      {failed ? (
        <Alert tone="danger">{t("loadFailed")}</Alert>
      ) : !dishes.length ? (
        <EmptyState title={t("allergyCheck.empty")} body={t("allergyCheck.emptyBody")} />
      ) : !result ? (
        <p className="text-muted-foreground text-sm">{t("allergyCheck.pickFirst")}</p>
      ) : (
        <div className="flex flex-col gap-6" aria-live="polite">
          <p className="text-sm font-medium">
            {menu
              ? t("allergyCheck.menuSummary", {
                  count: checkedCount,
                  menu: menu.name,
                  allergens: ticked,
                })
              : t("allergyCheck.summary", { count: checkedCount, allergens: ticked })}
          </p>

          <CheckResults result={result} ticked={ticked} />
        </div>
      )}
    </div>
  );
}
