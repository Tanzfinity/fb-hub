import "server-only";
import { getTranslations } from "next-intl/server";
import type { Workspace } from "@/core/tenancy";
import { addDays, formatDate } from "@/core/time";
import type { ReportFile } from "@/lib/report-file/model";
import { cashSections } from "@/modules/finance/cash-file";
import { notHeld } from "@/modules/finance/cash-words";
import type { CashWeek } from "@/modules/finance/cash-flow";
import type { CashFlow } from "@/modules/finance/cash-setup";
import { pounds } from "@/modules/finance/dash-words";
import type { Say } from "@/modules/finance/pl-words";
import { reportBase } from "./context";

/** The cash flow page as a file, from the same loader, so it holds only what the same person can read there. */
export async function cashFlowReport(
  ws: Workspace,
  flow: CashFlow,
  weeks: CashWeek[],
  generatedAt: Date,
): Promise<ReportFile> {
  const t = (await getTranslations("finance")) as unknown as Say;
  const without = notHeld(t, flow);
  const company = flow.companies.find((c) => c.id === flow.company_id)?.name ?? "";
  const base = await reportBase(
    {
      ws,
      generatedAt,
      scope: {
        period: "custom",
        from: weeks[0].start,
        to: addDays(weeks.at(-1)!.start, 6),
        location: "",
        locations: [],
        properties: [],
        propertyLabel: company,
      },
    },
    { title: t("cash.title"), about: t("cash.file.about") },
  );
  return {
    ...base,
    meta: [
      ...base.meta,
      [
        t("cash.file.balance"),
        `${pounds(flow.balance!.pence)}. ${t("cash.figures.bankNote", { day: formatDate(flow.balance!.on_day) })}`,
      ],
      [
        t("cash.file.minimum"),
        flow.settings.lowest_pence === null
          ? t("cash.file.noMinimum")
          : pounds(flow.settings.lowest_pence),
      ],
      ...(without ? [[t("cash.file.held"), without] as [string, string]] : []),
    ],
    sections: cashSections(t, flow, weeks, formatDate),
    footnote: t("cash.foot"),
  };
}
