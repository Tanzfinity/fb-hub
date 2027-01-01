import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import { ListRow, ListRows, type RowStatus } from "@/components/ui/list-row";
import type { Workspace } from "@/core/tenancy";
import { loadUnsigned } from "../close-load";
import { restOfMonths, type UnsignedDays } from "../day-close";
import { dayName } from "../day-words";
import { formatMonth } from "../months";
import type { Say } from "../pl-words";

/** Properties named on the overview; My work has a line for each. */
const PLACES_NAMED = 3;
const TONE = { handed_in: "accent", draft: "warning", reopened: "warning" } as const;

const statusOf = (t: Say, s: UnsignedDays["days"][number]["status"]): RowStatus => ({
  label: t(s),
  tone: s === "not_started" ? "neutral" : TONE[s],
});

/** On the daily close of a property: days of other months that nobody signed, each with a link. Nothing when there is none. */
export async function EarlierDays({
  ws,
  location,
  month,
  base,
}: {
  ws: Workspace;
  location: string;
  /** The month on the screen: its days are in the list below. */
  month: string;
  /** The address of the daily close. */
  base: string;
}) {
  const t = await getTranslations("finance.close.earlier");
  const ts = await getTranslations("finance.close.month.status");
  const loaded = await loadUnsigned(ws, location, month);
  if (!loaded) return <Alert tone="warning">{t("failed")}</Alert>;
  const [left] = loaded;
  if (!left) return null;
  return (
    <ListRows
      id="earlier"
      title={t("title")}
      count={t("count", { n: left.total })}
      description={t("hint")}
      tone="mauve"
      className="scroll-mt-24"
    >
      {left.days.map((d) => (
        <ListRow
          key={d.day}
          href={`${base}/${left.id}/${d.day}`}
          title={dayName(d.day)}
          meta={d.mine ? undefined : t("other")}
          status={statusOf(ts, d.status)}
          fullTitle
          phoneFit
        />
      ))}
      {restOfMonths(left).map((m) => (
        <ListRow
          key={m.month}
          href={`${base}?month=${m.month.slice(0, 7)}&property=${left.id}`}
          title={t("more", { n: m.n, month: formatMonth(m.month) })}
          fullTitle
        />
      ))}
    </ListRows>
  );
}

/** On the Finance overview: one line for each property, straight to the oldest day. Nothing when there is none. */
export async function EarlierDaysByProperty({
  ws,
  month,
  base,
  all,
  named,
}: {
  ws: Workspace;
  /** A month whose days the screen lists already; otherwise the running one. */
  month: string;
  /** The address of Finance. */
  base: string;
  all: boolean;
  /** More than one property: then each line says which. */
  named: boolean;
}) {
  const t = await getTranslations("finance.close.earlier");
  const ts = await getTranslations("finance.close.month.status");
  const loaded = await loadUnsigned(ws, null, month);
  if (!loaded) return <Alert tone="warning">{t("failed")}</Alert>;
  if (!loaded.length) return null;
  const shown = all || loaded.length <= PLACES_NAMED + 1 ? loaded : loaded.slice(0, PLACES_NAMED);
  const more = loaded.length - shown.length;
  const title = (l: UnsignedDays) =>
    l.total === 1 ? dayName(l.first) : t("oldest", { n: l.total, day: dayName(l.first) });
  return (
    <ListRows
      title={t("title")}
      count={t("count", { n: loaded.reduce((n, l) => n + l.total, 0) })}
      tone="mauve"
    >
      {shown.map((l) => (
        <ListRow
          key={l.id}
          href={`${base}/daily-close/${l.id}/${l.first}`}
          title={title(l)}
          meta={[named && l.name, !l.mine && t("other")].filter(Boolean).join(". ") || undefined}
          status={l.total === 1 && l.days[0] ? statusOf(ts, l.days[0].status) : undefined}
          phoneFit
          fullTitle
        />
      ))}
      {more ? (
        <ListRow
          href={`/app/${ws.organisation.slug}/inbox`}
          title={t("places", { n: more })}
          meta={t("placesHint")}
          fullTitle
        />
      ) : null}
    </ListRows>
  );
}
