import { DepartmentLimitPage } from "@/components/department-limit";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody } from "@/components/ui/open-row";
import { TableScroll } from "@/components/ui/table-scroll";
import { PageHeader } from "@/components/app-shell/page-header";
import { StockTabs } from "@/components/app-shell/section-tabs";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { formatPence } from "@/core/money";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { OpenOrders } from "@/modules/stock/components/open-orders";
import { SaveOrderForm, type OrderLine } from "@/modules/stock/components/order-form";
import { PrintButton } from "@/modules/stock/components/print-button";
import { formatQuantity, orderList, stockLevel, valuePence } from "@/modules/stock/constants";
import { priceFor } from "@/modules/stock/cost";
import { loadOpenOrders, loadStock } from "@/modules/stock/data";
import { onOrder, stillToOrder } from "@/modules/stock/orders";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("stock");
  return { title: t("order.title") };
}

export default async function StockOrderPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/stock/order">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  requirePermission(ws, "stock.manage");
  const t = await getTranslations("stock");
  const tc = await getTranslations("common");
  const base = `/app/${ws.organisation.slug}/stock`;
  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const [{ items, suppliers, here, limit, failed }, sp, open] = await Promise.all([
    loadStock(ws, supabase, { locationId: current?.id ?? null }),
    searchParams,
    current ? loadOpenOrders(ws, supabase, current.id) : { orders: [], failed: false },
  ]);
  if (limit)
    return (
      <DepartmentLimitPage
        back={{ href: base, label: t("title") }}
        title={t("order.title")}
        area="stock"
        failed={limit.failed}
      />
    );
  const supplierById = new Map(suppliers.map((s) => [s.id, s]));
  const { data: details } = await loaded(
    supabase
      .from("suppliers")
      .select("id, phone, email, account_ref, order_days")
      .eq("organisation_id", ws.organisation.id),
  );
  const detailById = new Map((details ?? []).map((d) => [d.id, d]));
  const groups = orderList(items, (id) => supplierById.get(id)?.name);
  const coming = onOrder(open.orders);
  /** The lines of one supplier that are not on their way already. */
  const toSave = (g: (typeof groups)[number]): OrderLine[] =>
    g.lines.flatMap((l) => {
      const left = stillToOrder(l.suggested, coming.get(l.id));
      const paid = priceFor(l.unit_cost_pence ?? 0);
      return left === null
        ? []
        : [{ id: l.id, name: l.name, unit: l.unit, quantity: String(left), ...paid }];
    });
  // An order is for one property: with several on show there is no place to save it to.
  const saving = current
    ? groups.find((g) => g.supplierId && g.supplierId === sp.order && toSave(g).length)
    : undefined;
  const total = groups.reduce(
    (sum, g) =>
      sum + g.lines.reduce((s, l) => s + valuePence(l.suggested, l.unit_cost_pence ?? 0), 0),
    0,
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("order.title")}
        description={t("order.description")}
        actions={groups.length ? <PrintButton label={t("order.print")} /> : null}
      />
      <div className="print:hidden">
        <StockTabs ws={here} />
      </div>
      {failed || open.failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}
      <p className="hidden text-sm print:block">
        {t("order.printedOn", { date: formatDate(londonToday()) })}
      </p>

      {saving && current ? (
        <TintBox
          heading="h2"
          tone="cream"
          title={t("order.save.title", { supplier: saving.supplier ?? "" })}
          className="print:hidden"
        >
          <BoxBody>
            <SaveOrderForm
              key={saving.supplierId}
              orgSlug={ws.organisation.slug}
              locationId={current.id}
              supplierId={saving.supplierId!}
              today={londonToday()}
              lines={toSave(saving)}
              cancel={
                <Button asChild variant="secondary" size="lg">
                  <Link href={`${base}/order`}>{tc("cancel")}</Link>
                </Button>
              }
            />
          </BoxBody>
        </TintBox>
      ) : (
        <OpenOrders
          orders={open.orders}
          base={base}
          orgSlug={ws.organisation.slug}
          manager
          today={londonToday()}
        />
      )}

      {groups.length === 0 ? (
        failed ? null : (
          <EmptyState title={t("order.noneTitle")} body={t("order.noneBody")} />
        )
      ) : (
        <TintBox
          heading="h2"
          tone="peach"
          title={t("order.toOrder")}
          count={groups.reduce((n, g) => n + g.lines.length, 0)}
          description={
            <>
              {t("order.total", { value: formatPence(total) })} {t("order.totalHint")}
            </>
          }
        >
          <BoxBody className="pt-1">
            <TableScroll label={t("order.title")}>
              <table className="w-full sm:min-w-[36rem]">
                <thead>
                  <tr className="text-muted-foreground border-border border-b text-left text-sm">
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      {t("order.item")}
                    </th>
                    <th
                      scope="col"
                      className="hidden py-2 pr-3 text-right font-semibold sm:table-cell"
                    >
                      {t("order.onHand")}
                    </th>
                    <th
                      scope="col"
                      className="hidden py-2 pr-3 text-right font-semibold sm:table-cell"
                    >
                      {t("order.par")}
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-semibold">
                      {t("order.suggested")}
                    </th>
                    <th scope="col" className="hidden py-2 text-right font-semibold sm:table-cell">
                      {t("order.estimate")}
                    </th>
                  </tr>
                </thead>
                {groups.map((g) => {
                  const d = g.supplierId ? detailById.get(g.supplierId) : undefined;
                  const subtotal = g.lines.reduce(
                    (s, l) => s + valuePence(l.suggested, l.unit_cost_pence ?? 0),
                    0,
                  );
                  return (
                    <tbody key={g.supplierId ?? "none"} className="break-inside-avoid">
                      <tr className="border-border border-b">
                        <th scope="rowgroup" colSpan={5} className="pt-5 pb-2 text-left">
                          {g.supplierId ? (
                            <Link
                              href={`${base}/suppliers/${g.supplierId}`}
                              className="underline-offset-4 hover:underline"
                            >
                              {g.supplier}
                            </Link>
                          ) : (
                            t("order.noSupplier")
                          )}
                          {d ? (
                            <span className="text-muted-foreground block text-sm font-normal">
                              {[
                                d.phone,
                                d.email,
                                d.account_ref && t("order.account", { ref: d.account_ref }),
                                d.order_days,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          ) : null}
                          {current && g.supplierId && g !== saving && toSave(g).length ? (
                            <Link
                              href={`${base}/order?order=${g.supplierId}`}
                              aria-label={t("order.save.titleOf", { supplier: g.supplier ?? "" })}
                              className="text-accent-text inline-flex min-h-11 items-center font-bold underline-offset-4 hover:underline print:hidden"
                            >
                              {t("order.save.button")}
                            </Link>
                          ) : null}
                        </th>
                      </tr>
                      {g.lines.map((l) => {
                        const out = stockLevel(l) === "out";
                        return (
                          <tr key={l.id} className="border-border border-b">
                            <th scope="row" className="py-2 pr-3 text-left font-normal">
                              <Link
                                href={`${base}/items/${l.id}`}
                                className="underline-offset-4 hover:underline"
                              >
                                {l.name}
                              </Link>
                              {l.supplier_code ? (
                                <span className="text-muted-foreground text-sm">
                                  {" "}
                                  {l.supplier_code}
                                </span>
                              ) : null}
                              {coming.has(l.id) ? (
                                <span className="text-accent-text block text-sm font-semibold">
                                  {t("order.open.onOrder", {
                                    quantity: `${formatQuantity(coming.get(l.id)!)} ${t(`units.${l.unit}`)}`,
                                  })}
                                </span>
                              ) : null}
                              {/* On a phone the other columns are words under the name. */}
                              <span className="text-muted-foreground block text-sm sm:hidden">
                                {out ? (
                                  <span className="font-bold text-(--danger-text)">
                                    {t("levels.out")}
                                    {" · "}
                                  </span>
                                ) : null}
                                {[
                                  t("order.onHandIs", { quantity: formatQuantity(l.on_hand) }),
                                  l.par_level !== null
                                    ? t("order.parIs", { quantity: formatQuantity(l.par_level) })
                                    : null,
                                  formatPence(valuePence(l.suggested, l.unit_cost_pence ?? 0)),
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </th>
                            <td className="hidden py-2 pr-3 text-right tabular-nums sm:table-cell">
                              {formatQuantity(l.on_hand)}
                              {out ? (
                                <span className="block text-sm font-bold text-(--danger-text)">
                                  {t("levels.out")}
                                </span>
                              ) : null}
                            </td>
                            <td className="hidden py-2 pr-3 text-right tabular-nums sm:table-cell">
                              {l.par_level !== null ? formatQuantity(l.par_level) : "—"}
                            </td>
                            <td className="py-2 pr-3 text-right font-bold tabular-nums">
                              {formatQuantity(l.suggested)} {t(`units.${l.unit}`)}
                            </td>
                            <td className="hidden py-2 text-right tabular-nums sm:table-cell">
                              {formatPence(valuePence(l.suggested, l.unit_cost_pence ?? 0))}
                            </td>
                          </tr>
                        );
                      })}
                      <tr className="sm:hidden">
                        <td colSpan={5} className="py-2 text-right">
                          {t("order.subtotal")}{" "}
                          <strong className="tabular-nums">{formatPence(subtotal)}</strong>
                        </td>
                      </tr>
                      <tr className="max-sm:hidden">
                        <th scope="row" colSpan={4} className="py-2 pr-3 text-right font-normal">
                          {t("order.subtotal")}
                        </th>
                        <td className="py-2 text-right font-bold tabular-nums">
                          {formatPence(subtotal)}
                        </td>
                      </tr>
                    </tbody>
                  );
                })}
              </table>
            </TableScroll>
          </BoxBody>
        </TintBox>
      )}
      <p className="text-muted-foreground text-xs">{t("order.disclaimer")}</p>
    </div>
  );
}
