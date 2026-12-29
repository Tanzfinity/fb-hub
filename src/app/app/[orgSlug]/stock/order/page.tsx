import { DepartmentLimitPage } from "@/components/department-limit";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TintBox } from "@/components/ui/tint-box";
import { BoxBody } from "@/components/ui/open-row";
import { TableScroll } from "@/components/ui/table-scroll";
import { PageHeader } from "@/components/app-shell/page-header";
import { StockTabs } from "@/components/app-shell/section-tabs";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { formatPence } from "@/core/money";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { PrintButton } from "@/modules/stock/components/print-button";
import { formatQuantity, orderList, stockLevel, valuePence } from "@/modules/stock/constants";
import { loadStock } from "@/modules/stock/data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("stock");
  return { title: t("order.title") };
}

export default async function StockOrderPage({ params }: PageProps<"/app/[orgSlug]/stock/order">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "stock");
  requirePermission(ws, "stock.manage");
  const t = await getTranslations("stock");
  const base = `/app/${ws.organisation.slug}/stock`;
  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const { items, suppliers, here, limit, failed } = await loadStock(ws, supabase, {
    locationId: current?.id ?? null,
  });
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
      {failed ? <Alert tone="danger">{t("loadError")}</Alert> : null}
      <p className="hidden text-sm print:block">
        {t("order.printedOn", { date: formatDate(londonToday()) })}
      </p>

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
