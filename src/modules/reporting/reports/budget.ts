import "server-only";
import { getTranslations } from "next-intl/server";
import type { Workspace } from "@/core/tenancy";
import { addDays } from "@/core/time";
import type { ReportFile } from "@/lib/report-file/model";
import { yearMonths, type Budget } from "@/modules/finance/budget";
import { linesSection, summarySection } from "@/modules/finance/budget-file";
import { tableOf } from "@/modules/finance/budget-table";
import { addMonths } from "@/modules/finance/months";
import type { Say } from "@/modules/finance/pl-words";
import { reportBase } from "./context";

/** A budget as a file, from what the page of the same person has: the lines to change first, then the year by month. */
export async function budgetFile(
  ws: Workspace,
  b: Budget,
  place: string,
  generatedAt: Date,
): Promise<ReportFile> {
  const t = (await getTranslations("finance")) as unknown as Say;
  const months = yearMonths(b.year_start);
  const to = addDays(addMonths(months[11], 1), -1);
  const base = await reportBase(
    {
      ws,
      generatedAt,
      scope: {
        period: "custom",
        from: months[0],
        to,
        location: "",
        locations: [],
        properties: [],
        propertyLabel: place,
      },
    },
    { title: b.name, about: t("budgets.file.about") },
  );
  const hidden = b.lines.some((l) => l.status === "hidden");
  return {
    ...base,
    meta: [
      ...base.meta,
      [t("budgets.file.version"), String(b.version)],
      [t("budgets.file.status"), t(`budgets.status.${b.status}`)],
    ],
    findings: hidden ? [{ text: t("pl.file.findHidden") }] : undefined,
    sections: [
      linesSection(t, b, months),
      summarySection(t, tableOf(b, months), months, (r) =>
        r.key.startsWith("sales_") ? t(`lines.${r.key}`) : t(`pl.rows.${r.key}`),
      ),
    ],
    footnote: t("footNote"),
  };
}
