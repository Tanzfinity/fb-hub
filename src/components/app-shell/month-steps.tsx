import { useTranslations } from "next-intl";
import { PreviousNext } from "@/components/ui/previous-next";
import { monthWords, type MonthView } from "@/core/month-view";

/** Steps through the months of a list of records; says which month is open. */
export function MonthSteps({ view }: { view: MonthView }) {
  const t = useTranslations("common.months");
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-lg font-bold">{view.month ? monthWords(view.month.first) : t("latest")}</p>
      <PreviousNext
        previous={view.previous ? { href: view.previous, label: t("previous") } : null}
        next={view.next ? { href: view.next, label: t("next") } : null}
      />
    </div>
  );
}
