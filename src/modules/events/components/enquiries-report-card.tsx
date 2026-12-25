import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";
import { TableScroll } from "@/components/ui/table-scroll";
import type { EventType } from "../constants";

export type EnquiriesReport = {
  months: {
    /** YYYY-MM */
    month: string;
    enquiries: number;
    answered: number;
    /** Middle time to the first answer. */
    hours: number | null;
    won: number;
  }[];
  types: { event_type: EventType; enquiries: number; won: number }[];
};

const monthName = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** Website enquiries received in the period, by month and type (events managers). */
export async function EnquiriesReportCard({ report }: { report: EnquiriesReport }) {
  const t = await getTranslations("reports.enquiries");
  const te = await getTranslations("events");
  const share = (won: number, all: number) =>
    t("wonOf", { won, share: Math.round((won / all) * 100) });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("hint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {report.months.length ? (
          <>
            <TableScroll>
              <Table className="min-w-[32rem]">
                <caption className="sr-only">{t("byMonth")}</caption>
                <TableHeader>
                  <tr>
                    <TableHead>{t("month")}</TableHead>
                    <TableHead className="text-right">{t("enquiries")}</TableHead>
                    <TableHead className="text-right">{t("answered")}</TableHead>
                    <TableHead className="text-right">{t("time")}</TableHead>
                    <TableHead className="text-right">{t("won")}</TableHead>
                  </tr>
                </TableHeader>
                <TableBody>
                  {report.months.map((m) => (
                    <TableRow key={m.month}>
                      <TableRowHead>{monthName.format(new Date(`${m.month}-01`))}</TableRowHead>
                      <TableCell className="text-right tabular-nums">{m.enquiries}</TableCell>
                      <TableCell className="text-right tabular-nums">{m.answered}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {m.hours === null ? t("noTime") : t("hours", { hours: m.hours })}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {share(m.won, m.enquiries)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableScroll>
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">{t("byType")}</h3>
              <ul className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                {report.types.map((x) => (
                  <li key={x.event_type}>
                    {te(`types.${x.event_type}`)}:{" "}
                    <span className="font-semibold tabular-nums">
                      {t("typeLine", { enquiries: x.enquiries, won: x.won })}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </>
        ) : (
          <p className="text-muted-foreground text-sm">{t("none")}</p>
        )}
        <p className="text-muted-foreground text-xs">{t("note")}</p>
      </CardContent>
    </Card>
  );
}
