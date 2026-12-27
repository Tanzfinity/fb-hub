import "server-only";
import { getTranslations } from "next-intl/server";
import type { Workspace } from "@/core/tenancy";
import type { ReportFile } from "@/lib/report-file/model";
import { loadHeld } from "@/modules/finance/held-load";
import { heldAnswer, heldSections, sameAsCash } from "@/modules/finance/money-held";
import type { Say } from "@/modules/finance/pl-words";
import type { FinanceSetup } from "@/modules/finance/setup";
import { reportBase } from "./context";

/** The money held for others in a month, as a file, from the page's own loader. Totals only: no names and no voucher codes. */
export async function moneyHeldFile(
  ws: Workspace,
  setup: Pick<FinanceSetup, "companies">,
  o: { place: string | null; name: string; month: string; generatedAt: Date },
): Promise<ReportFile> {
  const t = (await getTranslations("finance")) as unknown as Say;
  const held = await loadHeld(ws, o.place, o.month);
  const { answer, why } = heldAnswer(t, held);
  const base = await reportBase(
    {
      ws,
      generatedAt: o.generatedAt,
      scope: {
        period: "custom",
        from: o.month,
        to: held.on_day,
        location: "",
        locations: [],
        properties: [],
        propertyLabel: o.name,
      },
    },
    { title: t("held.title"), about: t("held.file.about") },
  );
  return {
    ...base,
    findings: [
      answer,
      why,
      held.ran_out.length ? t("held.ranOut.about") : undefined,
      held.kept.length ? t("held.kept.about") : undefined,
      t("held.moves"),
    ].flatMap((text) => (text ? [{ text }] : [])),
    sections: heldSections(t, held, sameAsCash(setup, o.place, held)),
    footnote: t("footNote"),
  };
}
