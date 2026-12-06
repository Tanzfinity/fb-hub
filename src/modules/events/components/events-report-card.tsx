import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPence } from "@/core/money";
import type { EventType } from "../constants";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";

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
            <Table className="min-w-[36rem]">
              <caption className="sr-only">{t("byProperty")}</caption>
              <TableHeader>
                <tr>
                  <TableHead>{t("property")}</TableHead>
                  <TableHead className="text-right">{t("booked")}</TableHead>
                  <TableHead className="text-right">{t("pending")}</TableHead>
                  <TableHead className="text-right">{t("cancelled")}</TableHead>
                  <TableHead className="text-right">{t("guests")}</TableHead>
                  <TableHead className="text-right">{t("value")}</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {report.properties.map((p) => (
                  <TableRow key={p.location_id}>
                    <TableRowHead>{p.name}</TableRowHead>
                    <TableCell className="text-right tabular-nums">
                      {p.confirmed + p.completed}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{p.pending}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.cancelled}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.guests}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatPence(p.quoted_pence)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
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
