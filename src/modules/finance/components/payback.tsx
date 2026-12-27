import { useTranslations } from "next-intl";
import { lifeWords } from "../capex-words";
import { pounds } from "../dash-words";
import type { Say } from "../pl-words";
import { monthlyDepreciation, payback } from "../purchases";
import { FigureTable } from "./figure-table";

/** What a purchase brings in beside what it costs, as planned and if it brings 30% less. */
export function Payback({
  cost,
  yearly,
  lifeMonths,
  more = false,
}: {
  cost: number;
  yearly: number;
  lifeMonths: number | null;
  /** Something stands under the table in the same box. */
  more?: boolean;
}) {
  const t = useTranslations("finance.capex");
  const say = useTranslations("finance") as unknown as Say;
  const [planned, lower] = [payback(cost, yearly), payback(cost, yearly, 30)];
  if (!planned || !lower) return null;
  const month = monthlyDepreciation(cost, lifeMonths);
  const two = (key: string, name: string, a: string, b: string) => ({
    key,
    name,
    cells: [{ value: a, unit: t("worth.planned").toLowerCase() }, { value: b }],
  });
  return (
    <FigureTable
      label={t("worth.title")}
      columns={[t("worth.what"), t("worth.planned"), t("worth.lower")]}
      more={more}
      rows={[
        two("yearly", t("worth.yearly"), pounds(yearly), pounds(yearly * 0.7)),
        two(
          "payback",
          t("worth.payback"),
          t("detail.years", { years: planned.years }),
          t("detail.years", { years: lower.years }),
        ),
        two("return", t("worth.return"), `${planned.returnPct}%`, `${lower.returnPct}%`),
        ...(month !== null && lifeMonths
          ? [
              two(
                "depreciation",
                t("worth.depreciation", { life: lifeWords(say, lifeMonths) }),
                pounds(month),
                pounds(month),
              ),
            ]
          : []),
      ]}
    />
  );
}
