import { useTranslations } from "next-intl";
import { DateSteps } from "@/components/ui/date-steps";
import { monthWords, type MonthView } from "@/core/month-view";

/** Steps through the months of a list of records; says which month is open. */
export function MonthSteps({ view }: { view: MonthView }) {
  const t = useTranslations("common.months");
  return (
    <DateSteps
      previous={view.previous ? { href: view.previous, label: t("previous") } : null}
      next={view.next ? { href: view.next, label: t("next") } : null}
      now={view.latest ? { href: view.latest, label: t("latest") } : null}
    >
      {view.month ? monthWords(view.month.first) : t("latest")}
    </DateSteps>
  );
}
