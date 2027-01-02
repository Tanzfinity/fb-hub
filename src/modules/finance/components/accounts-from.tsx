import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { can, type Workspace } from "@/core/tenancy";
import { formatDateTime, londonToday } from "@/core/time";
import { leftOutWords } from "../accounts-words";
import { readingsOf } from "../link-compare";
import { loadFromLink, loadLeftOut } from "../link-figure-load";
import { monthOf } from "../months";
import type { Say } from "../pl-words";

/** Under the figures of a period: when those of the accounting software were read, whether that is still going on, and which bills are only there. */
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
  const [places, left, t, tf] = await Promise.all([
    loadFromLink(ws, from === to ? from : null),
    loadLeftOut(ws, from, to),
    getTranslations("finance.links.figures"),
    getTranslations("finance"),
  ]);
  const words = leftOutWords(tf as unknown as Say, left, { place, from, to });
  const without = words ? (
    <Alert tone="warning" live={false} title={t("leftOutTitle")}>
      <p>{words}</p>
      {can(ws, "finance.manage") ? (
        <Link
          href={`/app/${ws.organisation.slug}/finance/import`}
          className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
        >
          {t("look")}
        </Link>
      ) : null}
    </Alert>
  ) : null;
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
