import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import type { Workspace } from "@/core/tenancy";
import { formatDateTime, londonToday } from "@/core/time";
import { readingsOf } from "../link-compare";
import { loadFromLink, type Period } from "../link-figure-load";
import { monthOf } from "../months";
import { LeftOutNote } from "./left-out";

/** Under the figures of a period: when those of the accounting software were read, whether that is still going on, and which bills are only there. */
export async function AccountsFrom({
  ws,
  place,
  from,
  to,
  also = [],
}: {
  ws: Workspace;
  /** null: every place. */
  place: string | null;
  from: string;
  to: string;
  /** What the page compares these months with. */
  also?: Period[];
}) {
  const [places, t] = await Promise.all([
    loadFromLink(ws, from === to ? from : null),
    getTranslations("finance.links.figures"),
  ]);
  const without = <LeftOutNote ws={ws} place={place} periods={[{ from, to }, ...also]} />;
  // The figures are right without it; not to know is said, and no reason to take them away.
  if (places === null)
    return (
      <>
        {without}
        <p className="text-muted-foreground text-sm">{t("fromUnknown")}</p>
      </>
    );
  const readings = readingsOf(
    places.filter((p) => p.month >= from && p.month <= to),
    place,
    { month: monthOf(londonToday()), at: new Date() },
  );
  const lines = readings.map(({ readAt, state }) => {
    const said = t("from", { when: formatDateTime(readAt) });
    return state === "old" ? (
      <Alert key={state} tone="warning" live={false} title={t("old")}>
        {said}
      </Alert>
    ) : (
      <p key={state} className="text-muted-foreground text-sm">
        {said}
        {state === "ended" ? <strong className="text-foreground"> {t("ended")}.</strong> : null}
      </p>
    );
  });
  return (
    <>
      {without}
      {lines}
    </>
  );
}
