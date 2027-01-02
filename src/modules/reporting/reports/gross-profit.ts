import "server-only";
import { getTranslations } from "next-intl/server";
import type { Workspace } from "@/core/tenancy";
import { addDays, formatDateTime } from "@/core/time";
import type { ReportFile } from "@/lib/report-file/model";
import { leftOutWords } from "@/modules/finance/accounts-words";
import { loadLeftOut } from "@/modules/finance/link-figure-load";
import { loadGross } from "@/modules/finance/gross-load";
import {
  answerOf,
  grossSections,
  lateWords,
  trendOf,
  trustOf,
} from "@/modules/finance/gross-words";
import { budgetWords } from "@/modules/finance/key-words";
import { addMonths, formatMonth } from "@/modules/finance/months";
import type { Say } from "@/modules/finance/pl-words";
import type { FinanceSetup } from "@/modules/finance/setup";
import { reportBase } from "./context";
import { ReportBusy } from "./covers";

/** How the gross profit of a month is worked out, as a file, from the page's own loader, so it can't hold what the screen of the same person hides. */
export async function grossProfitFile(
  ws: Workspace,
  setup: FinanceSetup,
  o: { place: string | null; name: string; month: string; now: string; generatedAt: Date },
): Promise<ReportFile> {
  const t = (await getTranslations("finance")) as unknown as Say;
  const loaded = await loadGross(ws, setup, t, o.place, o.month, o.now);
  if (!loaded) throw new ReportBusy();
  const { g, key, months, why } = loaded;
  const { data, plan } = key;
  const late = lateWords(t, g.late);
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
    { title: t("gross.title"), about: t("gross.file.about") },
  );
  const trust = trustOf(t, g, {
    nameOf,
    several: loaded.worked.properties.length > 1,
    before: months.at(-2)?.g ?? null,
  });
  const without = leftOutWords(
    t,
    await loadLeftOut(ws, { from: months[0].month, to: o.month }),
    o.place,
  );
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
      {
        text: g.nothing
          ? t("gross.answer.nothing", { month: formatMonth(o.month) })
          : answerOf(t, g, { open: o.month >= o.now }),
      },
      ...(why ? [{ text: why }] : []),
      ...(late ? [{ text: `${t("gross.trust.late")}: ${late}` }] : []),
    ],
    sections: g.nothing ? [] : grossSections(t, g, trust, trendOf(t, months)),
    footnote: t("footNote"),
  };
}
