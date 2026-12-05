import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPence } from "@/core/money";
import type { EventType } from "../constants";
import { TableScroll } from "@/components/ui/table-scroll";

export type EventsReport = {
  properties: {
    location_id: string;
    name: string;
    events: number;
    confirmed: number;
    completed: number;
    cancelled: number;
    pending: number;
    guests: number;
    quoted_pence: number;
  }[];
  types: { event_type: EventType; events: number; guests: number }[];
};

/** Events starting in the period, by property and type (events managers). */
export async function EventsReportCard({ report }: { report: EventsReport }) {
  const t = await getTranslations("reports.events");
  const te = await getTranslations("events");
  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("hint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {report.properties.length ? (
          <TableScroll>
            <table className="w-full min-w-[36rem] text-sm">
              <caption className="sr-only">{t("byProperty")}</caption>
              <thead>
                <tr className="text-muted-foreground border-border border-b text-left">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    {t("property")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    {t("booked")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    {t("pending")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    {t("cancelled")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    {t("guests")}
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    {t("value")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.properties.map((p) => (
                  <tr key={p.location_id} className="border-border border-b last:border-0">
                    <th scope="row" className="py-2 pr-3 text-left font-medium">
                      {p.name}
                    </th>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {p.confirmed + p.completed}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{p.pending}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{p.cancelled}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{p.guests}</td>
                    <td className="py-2 text-right tabular-nums">{formatPence(p.quoted_pence)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ) : (
          <p className="text-muted-foreground text-sm">{t("none")}</p>
        )}
        {report.types.length ? (
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">{t("byType")}</h3>
            <ul className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
              {report.types.map((x) => (
                <li key={x.event_type}>
                  {te(`types.${x.event_type}`)}:{" "}
                  <span className="font-semibold tabular-nums">{x.events}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="text-muted-foreground text-xs">{t("note")}</p>
      </CardContent>
    </Card>
  );
}
