import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import type { Workspace } from "@/core/tenancy";
import { formatDateTime, londonToday } from "@/core/time";
import { readingsOf } from "../link-compare";
import { loadFromLink } from "../link-figure-load";
import { monthOf } from "../months";

/** Under the figures of a period that come from the accounting software: when it was read, and whether that is still going on. */
export async function AccountsFrom({
  ws,
  place,
  from,
  to,
}: {
  ws: Workspace;
  /** null: every place. */
  place: string | null;
  from: string;
  to: string;
}) {
  const [places, t] = await Promise.all([
    loadFromLink(ws, from === to ? from : null),
    getTranslations("finance.links.figures"),
  ]);
  // The figures are right without it; not to know is said, and no reason to take them away.
  if (places === null) return <p className="text-muted-foreground text-sm">{t("fromUnknown")}</p>;
  const readings = readingsOf(
    places.filter((p) => p.month >= from && p.month <= to),
    place,
    { month: monthOf(londonToday()), at: new Date() },
  );
  return readings.map(({ readAt, state }) => {
    const words = t("from", { when: formatDateTime(readAt) });
    return state === "old" ? (
      <Alert key={state} tone="warning" live={false} title={t("old")}>
        {words}
      </Alert>
    ) : (
      <p key={state} className="text-muted-foreground text-sm">
        {words}
        {state === "ended" ? <strong className="text-foreground"> {t("ended")}.</strong> : null}
      </p>
    );
  });
}
