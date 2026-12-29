import { DepartmentLimitPage } from "@/components/department-limit";
import { propertyLimits } from "@/core/property-limits";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody } from "@/components/ui/open-row";
import { WordFilter } from "../../_hubs/word-filter";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { TableScroll } from "@/components/ui/table-scroll";
import { formatPence } from "@/core/money";
import { getCurrentProperty, listMyProperties } from "@/core/properties";
import { dishNote } from "@/core/setup-steps";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { costMoved, costStatus, formatPct } from "@/modules/stock/costing";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("stock.costing");
  return { title: t("title") };
}

const LINK =
  "text-accent-text inline-flex min-h-11 items-center font-semibold underline underline-offset-4";
const SORTS = ["gp", "cost", "price", "name"] as const;
type Sort = (typeof SORTS)[number];

/**
 * Expected cost, price and gross profit for every costed dish at one site, from current stock
 * prices. Needs Stock and Allergens (dishes live in Allergens) and stock.manage.
 */
export default async function RecipeCostingPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/stock/costing">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  if (!ws.enabledModules.has("allergens") || !can(ws, "stock.manage")) notFound();
  const t = await getTranslations("stock.costing");
  const appBase = `/app/${ws.organisation.slug}`;

  const [properties, { current }] = await Promise.all([
    listMyProperties(ws),
    getCurrentProperty(ws),
  ]);
  const wanted = typeof sp.site === "string" ? sp.site : current?.id;
  const limits = await propertyLimits(ws);
  // Costs only for the properties where this person runs stock.
  const mine = properties.filter((p) => limits.covers("stock", p.id));
  if (properties.length > 0 && mine.length === 0)
    return (
      <DepartmentLimitPage
        back={{ href: `${appBase}/stock`, label: (await getTranslations("stock"))("title") }}
        title={t("title")}
        area="stock"
        failed={limits.failed}
      />
    );
  const site = mine.find((p) => p.id === wanted) ?? mine[0];
  const sort: Sort = SORTS.includes(sp.sort as Sort) ? (sp.sort as Sort) : "gp";

  const supabase = await createClient();
  const { data, error } = site
    ? await supabase.rpc("rc_costing", { p_org: ws.organisation.id, p_location: site.id })
    : { data: [], error: null };
  const rows = data ?? [];
  const note = dishNote((permission) => can(ws, permission));

  const order = (a: (typeof rows)[number], b: (typeof rows)[number]) => {
    const nullsLast = (x: number | null, y: number | null, dir: 1 | -1) =>
      x == null ? (y == null ? 0 : 1) : y == null ? -1 : (x - y) * dir;
    const byName = a.name.localeCompare(b.name, "en-GB");
    if (sort === "name") return byName;
    if (sort === "cost") return nullsLast(a.cost_pence, b.cost_pence, -1) || byName;
    if (sort === "price") return nullsLast(a.price_pence, b.price_pence, -1) || byName;
    return nullsLast(a.gp_pct, b.gp_pct, 1) || byName;
  };
  const dishes = rows.filter((r) => !r.is_sub_recipe).sort(order);
  const subs = rows.filter((r) => r.is_sub_recipe).sort(order);
  const href = (siteId: string, s: Sort) => `${appBase}/stock/costing?site=${siteId}&sort=${s}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `${appBase}/stock`, label: (await getTranslations("stock"))("title") }}
        title={t("title")}
        description={t("description")}
      />

      {mine.length > 1 && site ? (
        <LinkTabs
          label={t("site")}
          tabs={mine.map((p) => ({
            href: href(p.id, sort),
            label: p.name,
            active: p.id === site.id,
          }))}
        />
      ) : null}

      {error ? <Alert tone="danger">{t("errors.invalid")}</Alert> : null}

      {site && rows.length ? (
        <WordFilter
          label={t("sortLabel")}
          options={SORTS.map((s) => ({
            href: href(site.id, s),
            label: t(`sort.${s}`),
            active: s === sort,
          }))}
        />
      ) : null}

      {!error && rows.length === 0 ? (
        note ? (
          <EmptyState
            title={t("emptyTitle")}
            body={t(`emptyNote.${note}`)}
            action={
              note === "headChef" ? (
                <Link href={`${appBase}/settings/people`} className={LINK}>
                  {(await getTranslations("allergens"))("lookup.appointLink")}
                </Link>
              ) : undefined
            }
          />
        ) : (
          <EmptyState
            title={t("empty")}
            action={
              <Link href={`${appBase}/allergens/dishes`} className={LINK}>
                {t("emptyDishes")}
              </Link>
            }
          />
        )
      ) : null}

      {[
        { key: "dishes", list: dishes },
        { key: "subRecipes", list: subs },
      ].map(({ key, list }) =>
        list.length ? (
          <TintBox
            key={key}
            heading="h2"
            tone={key === "dishes" ? "peach" : "mauve"}
            title={t(key)}
            count={list.length}
          >
            <BoxBody className="pt-1">
              <TableScroll label={t(key)}>
                <table className="w-full">
                  <caption className="sr-only">{t(key)}</caption>
                  <thead>
                    <tr className="text-muted-foreground text-left text-sm">
                      <th scope="col" className="py-2 pr-3 font-medium">
                        {t("columns.dish")}
                      </th>
                      <th scope="col" className="py-2 pr-3 text-right font-medium">
                        {t("columns.cost")}
                      </th>
                      {key === "dishes" ? (
                        <>
                          <th scope="col" className="py-2 pr-3 text-right font-medium">
                            {t("columns.price")}
                          </th>
                          <th scope="col" className="py-2 pr-3 text-right font-medium">
                            {t("columns.gp")}
                          </th>
                          <th scope="col" className="py-2 pr-3 text-right font-medium">
                            {t("columns.target")}
                          </th>
                          <th scope="col" className="py-2 font-medium">
                            {t("columns.status")}
                          </th>
                        </>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody className="divide-border divide-y">
                    {list.map((r) => {
                      const status = costStatus(r);
                      const moved = costMoved(r.cost_moved_pct);
                      return (
                        <tr key={r.recipe_id}>
                          <th scope="row" className="py-2 pr-3 text-left font-semibold">
                            <Link
                              href={`${appBase}/allergens/dishes/${r.recipe_id}`}
                              className="underline-offset-2 hover:underline"
                            >
                              {r.name}
                            </Link>
                            {moved ? (
                              <span className="text-muted-foreground block text-sm font-normal">
                                {t(r.cost_moved_pct! > 0 ? "costUp" : "costDown", {
                                  pct: formatPct(Math.abs(r.cost_moved_pct!)),
                                })}
                              </span>
                            ) : null}
                          </th>
                          <td className="py-2 pr-3 text-right tabular-nums">
                            {r.cost_pence == null ? "–" : formatPence(Math.round(r.cost_pence))}
                          </td>
                          {key === "dishes" ? (
                            <>
                              <td className="py-2 pr-3 text-right tabular-nums">
                                {r.price_pence == null ? "–" : formatPence(r.price_pence)}
                              </td>
                              <td
                                className={`py-2 pr-3 text-right font-semibold tabular-nums ${status === "below" ? "text-(--danger-text)" : ""}`}
                              >
                                {r.gp_pct == null ? "–" : formatPct(r.gp_pct)}
                              </td>
                              <td className="text-muted-foreground py-2 pr-3 text-right tabular-nums">
                                {formatPct(r.target_gp_pct)}
                              </td>
                              <td className="py-2">
                                <span
                                  className={
                                    status === "below" || status === "incomplete"
                                      ? "font-bold text-(--danger-text)"
                                      : ""
                                  }
                                >
                                  {t(`status.${status}`)}
                                </span>
                              </td>
                            </>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableScroll>
            </BoxBody>
          </TintBox>
        ) : null,
      )}

      <p className="text-muted-foreground text-sm">{t("footer")}</p>
    </div>
  );
}
