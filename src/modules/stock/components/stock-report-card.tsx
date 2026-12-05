import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPence } from "@/core/money";
import { TableScroll } from "@/components/ui/table-scroll";

export type StockReport = {
  properties: {
    location_id: string;
    name: string;
    delivered_pence: number;
    delivery_lines: number;
    waste_pence: number;
    waste_records: number;
    stocktakes: number;
    variance_pence: number;
    variance_abs_pence: number;
    stock_value_pence: number;
    low_items: number;
    items: number;
  }[];
  reasons: { reason: string; value_pence: number; records: number }[];
  top_waste: {
    item_id: string;
    name: string;
    location: string;
    value_pence: number;
    records: number;
  }[];
};

/** Stock for the period: deliveries, waste and stocktake differences by property (stock managers). */
export async function StockReportCard({ report }: { report: StockReport }) {
  const t = await getTranslations("reports.stock");
  const ts = await getTranslations("stock");
  const props = report.properties.filter((p) => p.items > 0);
  const active = props.some((p) => p.delivery_lines > 0 || p.waste_records > 0 || p.stocktakes > 0);

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("hint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {props.length > 0 ? (
          <TableScroll>
            <table className="w-full min-w-[40rem] text-sm">
              <caption className="sr-only">{t("byProperty")}</caption>
              <thead>
                <tr className="text-muted-foreground border-border border-b text-left">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    {t("property")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    {t("delivered")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    {t("wasted")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    {t("variance")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    {t("stockValue")}
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    {t("low")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {props.map((p) => (
                  <tr key={p.location_id} className="border-border border-b last:border-0">
                    <th scope="row" className="py-2 pr-3 text-left font-medium">
                      {p.name}
                    </th>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {formatPence(p.delivered_pence)}
                      <span className="text-muted-foreground block text-xs">
                        {t("lines", { count: p.delivery_lines })}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {formatPence(p.waste_pence)}
                      <span className="text-muted-foreground block text-xs">
                        {t("records", { count: p.waste_records })}
                      </span>
                    </td>
                    <td
                      className={`py-2 pr-3 text-right tabular-nums ${p.variance_pence < 0 ? "text-danger" : ""}`}
                    >
                      {formatPence(p.variance_pence)}
                      <span className="text-muted-foreground block text-xs">
                        {t("stocktakes", { count: p.stocktakes })}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {formatPence(p.stock_value_pence)}
                    </td>
                    <td className="py-2 text-right tabular-nums">{p.low_items}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ) : null}
        {!active ? <p className="text-muted-foreground text-sm">{t("none")}</p> : null}

        {report.reasons.length > 0 || report.top_waste.length > 0 ? (
          <div className="grid gap-6 sm:grid-cols-2">
            {report.reasons.length > 0 ? (
              <section className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">{t("reasonsTitle")}</h3>
                <ul className="flex flex-col gap-1 text-sm">
                  {report.reasons.map((r) => (
                    <li key={r.reason} className="flex justify-between gap-3">
                      <span>
                        {ts(`wasteReasons.${r.reason}` as "wasteReasons.other")}
                        <span className="text-muted-foreground">
                          {" "}
                          · {t("records", { count: r.records })}
                        </span>
                      </span>
                      <span className="tabular-nums">{formatPence(r.value_pence)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {report.top_waste.length > 0 ? (
              <section className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">{t("topWasteTitle")}</h3>
                <ul className="flex flex-col gap-1 text-sm">
                  {report.top_waste.map((w) => (
                    <li key={w.item_id} className="flex justify-between gap-3">
                      <span>
                        {w.name}
                        <span className="text-muted-foreground"> · {w.location}</span>
                      </span>
                      <span className="tabular-nums">{formatPence(w.value_pence)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}
        <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
      </CardContent>
    </Card>
  );
}
