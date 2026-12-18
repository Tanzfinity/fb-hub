import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ShieldAlert } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { AllergenTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import { Label, Select } from "@/components/ui/form-controls";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { ALLERGEN_KEYS, type AllergenKey } from "@/modules/allergens/constants";
import {
  allergyCheck,
  parseSelected,
  type CheckDish,
  type CheckHit,
} from "@/modules/allergens/check";
import { loadCheckDishes, loadMenus } from "@/modules/allergens/data";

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
  const kind = (k: string) => t(`kinds.${k}`);
  const [dishes, menus] = await Promise.all([loadCheckDishes(ws), loadMenus(ws)]);
  // An unknown or removed menu falls back to every dish.
  const menu = menus.find((m) => m.id === sp.menu) ?? null;
  const onMenu = menu ? new Set(menu.recipeIds) : undefined;
  const result = allergyCheck(dishes, selected, onMenu);
  const checkedCount = onMenu ? dishes.filter((d) => onMenu.has(d.id)).length : dishes.length;
  const chosen = new Set(selected);
  const action = `/app/${ws.organisation.slug}/allergens/check`;
  const list = new Intl.ListFormat("en-GB", { type: "disjunction" });
  const ticked = list.format(selected.map((k) => name(k).toLowerCase()));

  const hitLine = (h: CheckHit) => {
    const label = h.kinds.length ? `${name(h.key)} (${h.kinds.map(kind).join(", ")})` : name(h.key);
    return h.status === "contains"
      ? t("allergyCheck.contains", { allergen: label })
      : t("allergyCheck.mayContain", { allergen: label });
  };

  const approvedLine = (d: CheckDish) =>
    d.approved
      ? t("allergyCheck.approvedBy", {
          name: d.approved.approvedByName,
          date: formatDate(d.approved.approvedAt),
          number: d.approved.versionNo,
        })
      : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("allergyCheck.title")} description={t("allergyCheck.description")} />
      <AllergenTabs ws={ws} />

      <Alert tone="warning" title={t("allergyCheck.warningTitle")}>
        {t("allergyCheck.warningBody")}
      </Alert>

      <Card>
        <CardContent className="p-4 sm:p-5">
          <form method="get" action={action} className="flex flex-col gap-4">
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
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {ALLERGEN_KEYS.map((k) => (
                  <label
                    key={k}
                    className="border-border has-checked:border-accent has-checked:bg-tint flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm font-medium"
                  >
                    <input
                      type="checkbox"
                      name="a"
                      value={k}
                      defaultChecked={chosen.has(k)}
                      className="size-4 shrink-0"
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
        </CardContent>
      </Card>

      {!dishes.length ? (
        <Card>
          <EmptyState
            icon={ShieldAlert}
            title={t("allergyCheck.empty")}
            body={t("allergyCheck.emptyBody")}
          />
        </Card>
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

          <Group
            title={t("allergyCheck.containsTitle")}
            hint={t("allergyCheck.containsHint")}
            tone="danger"
            count={result.contains.length}
          >
            {result.contains.map(({ dish, hits }) => (
              <DishRow key={dish.id} dish={dish} meta={approvedLine(dish)}>
                <HitList hits={hits} line={hitLine} t={t} />
              </DishRow>
            ))}
          </Group>

          <Group
            title={t("allergyCheck.mayTitle")}
            hint={t("allergyCheck.mayHint")}
            tone="warning"
            count={result.mayContain.length}
          >
            {result.mayContain.map(({ dish, hits }) => (
              <DishRow key={dish.id} dish={dish} meta={approvedLine(dish)}>
                <HitList hits={hits} line={hitLine} t={t} />
              </DishRow>
            ))}
          </Group>

          <Group
            title={t("allergyCheck.notConfirmedTitle")}
            hint={t("allergyCheck.notConfirmedHint")}
            tone="neutral"
            count={result.notConfirmed.length}
          >
            {result.notConfirmed.map((dish) => (
              <DishRow key={dish.id} dish={dish} meta={null}>
                <Badge tone="warning" className="self-start">
                  {dish.approved ? t("allergyCheck.underReview") : t("allergyCheck.notApproved")}
                </Badge>
              </DishRow>
            ))}
          </Group>

          <Group
            title={t("allergyCheck.noneTitle")}
            hint={t("allergyCheck.noneHint")}
            tone="neutral"
            count={result.noneRecorded.length}
          >
            {result.noneRecorded.map((dish) => (
              <DishRow key={dish.id} dish={dish} meta={null}>
                <p className="text-muted-foreground text-sm">
                  {t("allergyCheck.noneLine", {
                    allergens: ticked,
                    name: dish.approved!.approvedByName,
                    date: formatDate(dish.approved!.approvedAt),
                  })}
                </p>
              </DishRow>
            ))}
          </Group>
        </div>
      )}
    </div>
  );
}

function Group({
  title,
  hint,
  tone,
  count,
  children,
}: {
  title: string;
  hint: string;
  tone: "danger" | "warning" | "neutral";
  count: number;
  children: React.ReactNode;
}) {
  if (!count) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        {title}
        <Badge tone={tone}>{count}</Badge>
      </h2>
      <p className="text-muted-foreground text-sm">{hint}</p>
      <Card>
        <ul className="divide-border divide-y">{children}</ul>
      </Card>
    </section>
  );
}

function DishRow({
  dish,
  meta,
  children,
}: {
  dish: CheckDish;
  meta: string | null;
  children: React.ReactNode;
}) {
  return (
    <li className="flex flex-col gap-1.5 px-4 py-3">
      <p className="font-semibold">
        {dish.name}
        {dish.category ? (
          <span className="text-muted-foreground text-sm font-normal"> · {dish.category}</span>
        ) : null}
      </p>
      {children}
      {meta ? <p className="text-muted-foreground text-xs">{meta}</p> : null}
    </li>
  );
}

function HitList({
  hits,
  line,
  t,
}: {
  hits: CheckHit[];
  line: (h: CheckHit) => string;
  t: Awaited<ReturnType<typeof getTranslations<"allergens">>>;
}) {
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {hits.map((h) => (
        <li key={h.key}>
          <span
            className={
              h.status === "contains" ? "text-danger font-semibold" : "text-warning font-semibold"
            }
          >
            {line(h)}
          </span>
          {h.parts.length ? (
            <span className="text-muted-foreground">
              {" "}
              · {t("allergyCheck.inParts", { parts: h.parts.join(", ") })}
            </span>
          ) : null}
          {h.sources.length ? (
            <span className="text-muted-foreground">
              {" "}
              · {t("allergyCheck.fromSources", { sources: h.sources.join(", ") })}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
