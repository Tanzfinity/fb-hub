import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TableScroll } from "@/components/ui/table-scroll";

export type AuditReport = {
  properties: {
    location_id: string;
    name: string;
    audits: number;
    avg_score: number | null;
    passed: number;
    failed: number;
    critical: number;
    actions_opened: number;
    actions_done: number;
    actions_on_time: number;
    actions_overdue: number;
  }[];
  trend: {
    location_id: string;
    name: string;
    month: string;
    avg_score: number | null;
    audits: number;
  }[];
};

const monthLabel = (ym: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }).format(
    new Date(`${ym}-01T00:00:00Z`),
  );

/** Audit results for the period by property, and the average score by month over the past year. */
export async function AuditReportCard({
  period,
  trend,
}: {
  period: AuditReport;
  trend: AuditReport | null;
}) {
  const t = await getTranslations("reports.audits");
  const props = period.properties.filter((p) => p.audits > 0 || p.actions_opened > 0);
  const months = [...new Set((trend?.trend ?? []).map((r) => r.month))].sort();
  const trendProps = [
    ...new Map((trend?.trend ?? []).map((r) => [r.location_id, r.name])).entries(),
  ];
  const cell = new Map((trend?.trend ?? []).map((r) => [`${r.location_id}|${r.month}`, r]));
  const pct = (v: number | null) => (v === null ? "—" : t("pct", { pct: Number(v) }));

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("hint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {props.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("none")}</p>
        ) : (
          <TableScroll>
            <table className="w-full min-w-[36rem] text-sm">
              <caption className="sr-only">{t("byProperty")}</caption>
              <thead>
                <tr className="text-muted-foreground border-border border-b text-left">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    {t("property")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    {t("audits")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    {t("avgScore")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    {t("passedFailed")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    {t("critical")}
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    {t("actions")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {props.map((p) => (
                  <tr key={p.location_id}>
                    <th scope="row" className="py-2 pr-3 text-left font-medium">
                      {p.name}
                    </th>
                    <td className="py-2 pr-3 text-right tabular-nums">{p.audits}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{pct(p.avg_score)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {t("passedOf", { passed: p.passed, failed: p.failed })}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{p.critical}</td>
                    <td className="py-2 text-right tabular-nums">
                      {t("actionsLine", {
                        opened: p.actions_opened,
                        done: p.actions_done,
                        onTime: p.actions_on_time,
                        overdue: p.actions_overdue,
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}

        {months.length > 0 ? (
          <div className="flex flex-col gap-2">
            <h3 className="font-semibold">{t("trendTitle")}</h3>
            <TableScroll>
              <table className="w-full text-sm">
                <caption className="sr-only">{t("trendTitle")}</caption>
                <thead>
                  <tr className="text-muted-foreground border-border border-b text-left">
                    <th scope="col" className="py-2 pr-3 font-medium">
                      {t("property")}
                    </th>
                    {months.map((mo) => (
                      <th key={mo} scope="col" className="py-2 pr-3 text-right font-medium">
                        {monthLabel(mo)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-border divide-y">
                  {trendProps.map(([id, name]) => (
                    <tr key={id}>
                      <th scope="row" className="py-2 pr-3 text-left font-medium">
                        {name}
                      </th>
                      {months.map((mo) => {
                        const c = cell.get(`${id}|${mo}`);
                        const v = c?.avg_score ?? null;
                        return (
                          <td key={mo} className="py-2 pr-3 text-right align-bottom tabular-nums">
                            <span className="flex flex-col items-end gap-1">
                              <span
                                className="bg-primary/70 block w-6 rounded-sm"
                                style={{
                                  height:
                                    v === null ? 0 : `${Math.max(2, (Number(v) / 100) * 40)}px`,
                                }}
                                aria-hidden
                              />
                              <span>{pct(v)}</span>
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
            <p className="text-muted-foreground text-xs">{t("trendNote")}</p>
          </div>
        ) : null}
        <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
      </CardContent>
    </Card>
  );
}
