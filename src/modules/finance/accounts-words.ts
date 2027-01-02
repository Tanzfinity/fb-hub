import { formatDateTime } from "@/core/time";
import { readingsOf, type AccountsPlace } from "./link-compare";
import { monthList, type Say } from "./pl-words";

/** For a file, as components/accounts-from.tsx says it on the page: where accounts of this period came from. Empty: not from there. */
export function accountsWords(
  t: Say,
  /** null: it could not be asked. */
  places: AccountsPlace[] | null,
  o: { place: string | null; from: string; to: string; now: { month: string; at: Date } },
): string[] {
  if (places === null) return [t("links.figures.fromUnknown")];
  return readingsOf(
    places.filter((p) => p.month >= o.from && p.month <= o.to),
    o.place,
    o.now,
  ).map(({ readAt, state }) =>
    [
      t("links.figures.from", { when: formatDateTime(readAt) }),
      state === "fresh" ? "" : `${t(`links.figures.${state}`)}.`,
    ]
      .filter(Boolean)
      .join(" "),
  );
}

/** Bills that are only in the accounting software, in a month whose accounts are not used (public.fin_link_left_out). bills: null when they were not read yet. */
export type LeftOut = { location_id: string | null; month: string; bills: number | null };
/** Which months are without them, or that nobody knows. Null: none. */
export function leftOutWords(
  t: Say,
  /** Of the periods that are shown. null: it could not be asked. */
  list: LeftOut[] | null,
  place: string | null,
  /** The budget page shows only the year before, by its name. */
  year?: string,
): string | null {
  if (list === null)
    return year
      ? t("links.figures.leftOutYearUnknown", { year })
      : t("links.figures.leftOutUnknown");
  const mine = list.filter((l) => place === null || l.location_id === place);
  const known = mine.filter((l) => l.bills !== null);
  const months = [...new Set((known.length ? known : mine).map((l) => l.month))];
  if (!months.length) return null;
  return t(`links.figures.${known.length ? (year ? "leftOutYear" : "leftOut") : "leftOutUnread"}`, {
    months: monthList(t, months),
    ...(year ? { year } : {}),
  });
}
