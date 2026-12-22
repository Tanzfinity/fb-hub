import { DepartmentLimitPage } from "@/components/department-limit";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PackageCheck } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { StockTabs } from "@/components/app-shell/section-tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { formatPence } from "@/core/money";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, requireModule, requirePermission } from "@/core/tenancy";
import { formatDate, formatLongDate, londonToday } from "@/core/time";
import { PrintButton } from "@/modules/stock/components/print-button";
import {
  LEVEL_TONE,
  formatQuantity,
  orderList,
  stockLevel,
  valuePence,
} from "@/modules/stock/constants";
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
  const { data: details } = await supabase
    .from("suppliers")
    .select("id, phone, email, account_ref, order_days")
    .eq("organisation_id", ws.organisation.id);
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
        kicker={[formatLongDate(new Date()), current?.name].filter(Boolean).join(" · ")}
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
        <EmptyState icon={PackageCheck} title={t("order.noneTitle")} body={t("order.noneBody")} />
      ) : (
        <>
          <p className="text-sm">
            {t("order.total", { value: formatPence(total) })}{" "}
            <span className="text-muted-foreground">{t("order.totalHint")}</span>
          </p>
          {groups.map((g) => {
            const d = g.supplierId ? detailById.get(g.supplierId) : undefined;
            const subtotal = g.lines.reduce(
              (s, l) => s + valuePence(l.suggested, l.unit_cost_pence ?? 0),
              0,
            );
            return (
              <Card key={g.supplierId ?? "none"} className="break-inside-avoid">
                <CardHeader>
                  <CardTitle>
                    {g.supplierId ? (
                      <Link href={`${base}/suppliers/${g.supplierId}`} className="hover:underline">
                        {g.supplier}
                      </Link>
                    ) : (
                      t("order.noSupplier")
                    )}
                  </CardTitle>
                  {d ? (
                    <p className="text-muted-foreground text-sm">
                      {[
                        d.phone,
                        d.email,
                        d.account_ref && t("order.account", { ref: d.account_ref }),
                        d.order_days,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  ) : null}
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <caption className="sr-only">{g.supplier ?? t("order.noSupplier")}</caption>
                    <thead>
                      <tr className="text-muted-foreground border-border border-b text-left">
                        <th scope="col" className="py-2 pr-3 font-medium">
                          {t("order.item")}
                        </th>
                        <th scope="col" className="py-2 pr-3 text-right font-medium">
                          {t("order.onHand")}
                        </th>
                        <th scope="col" className="py-2 pr-3 text-right font-medium">
                          {t("order.par")}
                        </th>
                        <th scope="col" className="py-2 pr-3 text-right font-medium">
                          {t("order.suggested")}
                        </th>
                        <th scope="col" className="py-2 text-right font-medium">
                          {t("order.estimate")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {g.lines.map((l) => {
                        const level = stockLevel(l);
                        return (
                          <tr key={l.id} className="border-border border-b last:border-0">
                            <th scope="row" className="py-2 pr-3 text-left font-normal">
                              <span className="flex flex-wrap items-center gap-2">
                                <Link href={`${base}/items/${l.id}`} className="hover:underline">
                                  {l.name}
                                </Link>
                                {l.supplier_code ? (
                                  <span className="text-muted-foreground text-xs">
                                    {l.supplier_code}
                                  </span>
                                ) : null}
                                {level === "out" ? (
                                  <Badge tone={LEVEL_TONE.out}>{t("levels.out")}</Badge>
                                ) : null}
                              </span>
                            </th>
                            <td className="py-2 pr-3 text-right tabular-nums">
                              {formatQuantity(l.on_hand)}
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums">
                              {l.par_level !== null ? formatQuantity(l.par_level) : "—"}
                            </td>
                            <td className="py-2 pr-3 text-right font-semibold tabular-nums">
                              {formatQuantity(l.suggested)} {t(`units.${l.unit}`)}
                            </td>
                            <td className="py-2 text-right tabular-nums">
                              {formatPence(valuePence(l.suggested, l.unit_cost_pence ?? 0))}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th scope="row" colSpan={4} className="pt-2 pr-3 text-right font-medium">
                          {t("order.subtotal")}
                        </th>
                        <td className="pt-2 text-right font-semibold tabular-nums">
                          {formatPence(subtotal)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </CardContent>
              </Card>
            );
          })}
        </>
      )}
      <p className="text-muted-foreground text-xs">{t("order.disclaimer")}</p>
    </div>
  );
}
