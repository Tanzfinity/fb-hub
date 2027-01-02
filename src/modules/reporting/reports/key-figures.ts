import "server-only";
import { getTranslations } from "next-intl/server";
import type { Workspace } from "@/core/tenancy";
import { addDays, formatDateTime } from "@/core/time";
import type { ReportFile } from "@/lib/report-file/model";
import { leftOutWords } from "@/modules/finance/accounts-words";
import { loadLeftOut } from "@/modules/finance/link-figure-load";
import { loadKeyFigures } from "@/modules/finance/key-load";
import { budgetWords, keySections } from "@/modules/finance/key-words";
import { addMonths } from "@/modules/finance/months";
import type { Say } from "@/modules/finance/pl-words";
import type { FinanceSetup } from "@/modules/finance/setup";
import { reportBase } from "./context";
import { ReportBusy } from "./covers";

/** The key figures of a month as a file, from the page's own loader, so it can't hold what the screen of the same person hides. */
export async function keyFiguresFile(
  ws: Workspace,
  setup: FinanceSetup,
  o: { place: string | null; name: string; month: string; now: string; generatedAt: Date },
): Promise<ReportFile> {
  const t = (await getTranslations("finance")) as unknown as Say;
  const loaded = await loadKeyFigures(ws, setup, o.place, o.month, o.now);
  if (!loaded) throw new ReportBusy();
  const { boxes, data, plan } = loaded;
  const to = addDays(addMonths(o.month, 1), -1);
  const nameOf = (id: string) =>
    [...setup.locations, ...setup.closed_locations].find((l) => l.id === id)?.name ?? "";
  const base = await reportBase(
    {
      ws,
      generatedAt: o.generatedAt,
      scope: {
        period: "custom",
        from: o.month,
        to,
        location: "",
        locations: [],
        properties: [],
        propertyLabel: o.name,
      },
    },
    { title: t("key.title"), about: t("key.file.about") },
  );
  const without = leftOutWords(t, await loadLeftOut(ws, { from: o.month, to: o.month }), o.place);
  const hidden = boxes.some((b) => b.rows.some((r) => r.now.why?.key === "hidden"));
  return {
    ...base,
    meta: [
      ...base.meta,
      [t("pl.budget.column"), plan ? budgetWords(t, plan.budgets) : t("pl.budget.none")],
      ...(data.workedOutAt
        ? [[t("pl.file.worked"), formatDateTime(data.workedOutAt)] as [string, string]]
        : []),
    ],
    findings: [
      ...(data.current ? [] : [{ text: t("pl.file.findStale"), problem: true }]),
      ...(without ? [{ text: without, problem: true }] : []),
      ...(o.month >= o.now ? [{ text: t("key.openMonth") }] : []),
      ...(hidden ? [{ text: t("pl.file.findHidden") }] : []),
    ],
    sections: keySections(t, boxes, o.place, nameOf),
    footnote: t("footNote"),
  };
}
