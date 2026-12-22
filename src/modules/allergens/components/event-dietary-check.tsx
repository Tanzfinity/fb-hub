import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Label, Select } from "@/components/ui/form-controls";
import type { Workspace } from "@/core/tenancy";
import type { AllergenKey } from "../constants";
import { loadCheckDishes, loadMenus } from "../data";
import { dietaryCheck, type DietaryLine } from "../dietary-check";
import { CheckResults } from "./check-results";

/**
 * On an issued function sheet: checks each dietary line against a staff menu the reader picks.
 * The menu lives only in the page address (`allergenMenu`); nothing is saved. Staff only, never
 * printed, approved information only (docs/ALLERGEN_SOURCES.md §8).
 */
export async function EventDietaryCheck({
  ws,
  lines,
  action,
  menuId,
  version,
}: {
  ws: Workspace;
  lines: DietaryLine[];
  /** The sheet's own path, without a query string. */
  action: string;
  menuId: string | undefined;
  /** The sheet version shown (kept when the form is sent), when it is not the latest. */
  version: number | null;
}) {
  const t = await getTranslations("allergens");
  const [{ dishes, failed }, { menus, failed: menusFailed }] = await Promise.all([
    loadCheckDishes(ws),
    loadMenus(ws),
  ]);
  const menu = menus.find((m) => m.id === menuId) ?? null;
  const checks = menu ? dietaryCheck(lines, dishes, new Set(menu.recipeIds)) : [];
  const onMenu = menu ? dishes.filter((d) => menu.recipeIds.includes(d.id)).length : 0;
  const list = new Intl.ListFormat("en-GB", { type: "disjunction" });
  const words = (keys: AllergenKey[]) =>
    list.format(keys.map((k) => t(`names.${k}`).toLowerCase()));

  return (
    <section
      aria-labelledby="dietary-check-title"
      className="flex flex-col gap-4 print:hidden"
      id="dietary-check"
    >
      <h2 id="dietary-check-title" className="text-lg font-semibold">
        {t("eventCheck.title")}
      </h2>
      <p className="text-muted-foreground text-sm">{t("eventCheck.intro")}</p>
      <Alert tone="warning" title={t("allergyCheck.warningTitle")} live={false}>
        {t("allergyCheck.warningBody")}
      </Alert>
      {!lines.length ? (
        <p className="text-muted-foreground text-sm">{t("eventCheck.noDietary")}</p>
      ) : failed || menusFailed ? (
        <Alert tone="danger">{t(failed ? "loadFailed" : "menusLoadFailed")}</Alert>
      ) : !menus.length ? (
        <p className="text-sm">
          {t("eventCheck.noMenus")}{" "}
          <Link
            className="font-semibold underline"
            href={`/app/${ws.organisation.slug}/allergens/menus`}
          >
            {t("eventCheck.openMenus")}
          </Link>
        </p>
      ) : (
        <>
          <Card>
            <CardContent className="p-4 sm:p-5">
              <form
                method="get"
                action={`${action}#dietary-check`}
                className="flex flex-wrap items-end gap-3"
              >
                {version ? <input type="hidden" name="v" value={version} /> : null}
                <div className="flex min-w-56 flex-1 flex-col gap-1.5">
                  <Label htmlFor="dietary-check-menu">{t("eventCheck.menuLabel")}</Label>
                  <Select
                    id="dietary-check-menu"
                    name="allergenMenu"
                    defaultValue={menu?.id ?? ""}
                    required
                  >
                    <option value="" disabled>
                      {t("eventCheck.choose")}
                    </option>
                    {menus.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <Button type="submit">{t("eventCheck.submit")}</Button>
              </form>
            </CardContent>
          </Card>
          {menuId && !menu ? <Alert tone="warning">{t("eventCheck.unknownMenu")}</Alert> : null}
          {menu ? (
            <ol className="flex flex-col gap-6">
              {checks.map(({ line, allergens, result }, i) => (
                <li key={i} className="flex flex-col gap-3">
                  <h3 className="font-semibold">
                    {t("eventCheck.line", {
                      label: line.guest_label,
                      guests: line.guests,
                      requirement: line.requirement,
                    })}
                  </h3>
                  {result ? (
                    <>
                      <p className="text-sm font-medium">
                        {t("allergyCheck.menuSummary", {
                          count: onMenu,
                          menu: menu.name,
                          allergens: words(allergens),
                        })}
                      </p>
                      <CheckResults result={result} ticked={words(allergens)} level="h4" forLine />
                    </>
                  ) : (
                    <p className="text-muted-foreground text-sm">{t("eventCheck.noAllergens")}</p>
                  )}
                </li>
              ))}
            </ol>
          ) : null}
        </>
      )}
    </section>
  );
}
