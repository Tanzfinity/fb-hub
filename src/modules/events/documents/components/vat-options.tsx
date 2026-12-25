import { useTranslations } from "next-intl";
import { rateText } from "../draft";

/** The UK rates, and exempt. A rate saved before stays in the list even if it is not one of them. */
const RATES = ["2000", "500", "0"];
export function VatOptions({ current }: { current: string }) {
  const t = useTranslations("events.documents.editor");
  const rates = current && !RATES.includes(current) ? [...RATES, current] : RATES;
  return (
    <>
      {rates.map((r) => (
        <option key={r} value={r}>
          {rateText(Number(r))}
        </option>
      ))}
      <option value="">{t("exempt")}</option>
    </>
  );
}
