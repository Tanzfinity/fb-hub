import "server-only";
import { getTranslations } from "next-intl/server";
import type { Workspace } from "@/core/tenancy";
import { addDays, formatDate, londonToday } from "@/core/time";
import type { ReportFile } from "@/lib/report-file/model";
import { yearName } from "@/modules/finance/budget";
import { ownedSections, purchaseSections } from "@/modules/finance/capex-file";
import { addMonths, formatMonth, monthOf } from "@/modules/finance/months";
import type { Say } from "@/modules/finance/pl-words";
import { loadOwned, loadPurchases, type PurchaseYear } from "@/modules/finance/purchase-load";
import { reportBase } from "./context";

/** The two lists of CAPEX as a file, from the pages' own loaders, so it holds only what the same person can read there. */
export async function capexFile(
  ws: Workspace,
  o: {
    what: "purchases" | "items";
    place: string | null;
    name: string;
    year: PurchaseYear;
    nameOf: (id: string | null) => string;
    generatedAt: Date;
  },
): Promise<ReportFile> {
  const t = (await getTranslations("finance")) as unknown as Say;
  const today = londonToday();
  const items = o.what === "items";
  const base = await reportBase(
    {
      ws,
      generatedAt: o.generatedAt,
      scope: {
        period: "custom",
        from: items ? monthOf(today) : o.year.year,
        to: addDays(addMonths(items ? monthOf(today) : o.year.year, items ? 1 : 12), -1),
        location: "",
        locations: [],
        properties: [],
        propertyLabel: o.name,
      },
    },
    items
      ? { title: t("capex.items.title"), about: t("capex.file.ownedAbout") }
      : {
          title: `${t("capex.title")} ${yearName(o.year.year)}`,
          about: t("capex.file.about"),
        },
  );
  const sections = items
    ? ownedSections(t, await loadOwned(ws, o.place), o.nameOf, formatDate)
    : purchaseSections(
        t,
        await loadPurchases(ws, o.place, o.year.year),
        o.year.items.filter((i) => !i.purchase_id),
        o.nameOf,
      );
  return {
    ...base,
    meta: items
      ? [
          ...base.meta,
          [
            t("capex.items.value"),
            t("capex.items.valueNote", { month: formatMonth(monthOf(today)) }),
          ],
        ]
      : base.meta,
    sections,
    footnote: t("capex.foot"),
  };
}
