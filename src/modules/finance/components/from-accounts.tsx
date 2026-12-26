import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import type { Workspace } from "@/core/tenancy";
import { loadAccountsPlaces } from "../data";
import { formatMonth } from "../months";
import { WHOLE_BUSINESS } from "../schemas";

/** Says when what is typed for a month is kept but does not count, because the accounts are in. */
export async function FromAccounts({
  ws,
  month,
  places,
}: {
  ws: Workspace;
  month: string;
  /** The places on show: property ids or WHOLE_BUSINESS. */
  places: { value: string; label: string }[];
}) {
  const using = await loadAccountsPlaces(ws, month);
  const names = places.filter((p) => using.includes(p.value === WHOLE_BUSINESS ? null : p.value));
  if (names.length === 0) return null;
  const t = await getTranslations("finance");
  return (
    <Alert tone="info" live={false}>
      {t("fromAccounts", {
        month: formatMonth(month),
        places: names.map((p) => p.label).join(", "),
      })}
    </Alert>
  );
}
