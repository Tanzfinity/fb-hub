import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Download, TableProperties } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { AllergenTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime, formatLongDate } from "@/core/time";
import { ALLERGEN_KEYS } from "@/modules/allergens/constants";
import { loadApprovedChart } from "@/modules/allergens/data";
import { matrixCell } from "@/modules/allergens/format";
import { PrintButton } from "@/modules/time/components/print-button";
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

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("allergens");
  return { title: t("chart.title") };
}

/** Approved-only allergen matrix: one row per dish, the 14 allergens as columns. */
export default async function AllergenChartPage({
  params,
}: PageProps<"/app/[orgSlug]/allergens/chart">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "allergens");
  const t = await getTranslations("allergens");
  const { rows, failed } = await loadApprovedChart(ws);
  const kind = (k: string) => t(`kinds.${k}`);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={formatLongDate(new Date())}
        title={t("chart.title")}
        description={t("chart.description")}
        actions={
          rows.length && !failed ? (
            <div className="flex flex-wrap gap-2 print:hidden">
              <PrintButton label={t("chart.print")} />
              <Button asChild variant="secondary">
                <a href={`/app/${ws.organisation.slug}/allergens/chart/export`} download>
                  <Download aria-hidden />
                  {t("chart.csv")}
                </a>
              </Button>
            </div>
          ) : undefined
        }
      />
      <div className="print:hidden">
        <AllergenTabs ws={ws} />
      </div>

      <Alert tone="warning" title={t("checkTitle")}>
        {t("checkBody")}
      </Alert>

      {failed ? <Alert tone="danger">{t("loadFailed")}</Alert> : null}

      {rows.length ? (
        <Card>
          <CardContent className="pt-4 sm:pt-4">
            <TableScroll>
              <Table className="text-xs">
                <caption className="text-muted-foreground pb-3 text-left text-sm">
                  {t("chart.legend")}{" "}
                  {t("chart.printedAt", { date: formatDateTime(new Date().toISOString()) })}
                </caption>
                <TableHeader>
                  <tr>
                    <TableHead className="text-foreground py-2 align-bottom text-sm">
                      {t("chart.dish")}
                    </TableHead>
                    {ALLERGEN_KEYS.map((k) => (
                      <TableHead
                        key={k}
                        className="text-foreground min-w-14 px-1 py-2 align-bottom"
                      >
                        {t(`columnNames.${k}`)}
                      </TableHead>
                    ))}
                  </tr>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id} className="align-top">
                      <TableRowHead className="py-2 text-sm">
                        <span className="block">{r.name}</span>
                        <span className="text-muted-foreground block text-xs font-normal">
                          {[
                            r.category,
                            t("chart.version", {
                              number: r.versionNo,
                              date: formatDate(r.approvedAt),
                            }),
                            r.needsReview ? t("status.needsReview") : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </TableRowHead>
                      {ALLERGEN_KEYS.map((k) => {
                        const cell = matrixCell(r.allergens, k);
                        return (
                          <TableCell
                            key={k}
                            className={
                              cell?.status === "contains"
                                ? "bg-danger/10 px-1 py-2 font-semibold"
                                : cell
                                  ? "bg-warning/10 px-1 py-2"
                                  : "text-muted-foreground px-1 py-2"
                            }
                          >
                            {cell
                              ? `${cell.status === "contains" ? t("chart.yes") : t("chart.may")}${
                                  cell.kinds.length ? ` (${cell.kinds.map(kind).join(", ")})` : ""
                                }`
                              : t("chart.none")}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableScroll>
          </CardContent>
        </Card>
      ) : failed ? null : (
        <Card>
          <EmptyState icon={TableProperties} title={t("chart.empty")} body={t("chart.emptyBody")} />
        </Card>
      )}
    </div>
  );
}
