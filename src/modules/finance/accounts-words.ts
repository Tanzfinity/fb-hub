import { formatDateTime } from "@/core/time";
import { readingsOf, type AccountsPlace } from "./link-compare";
import { formatMonth } from "./months";
import type { Say } from "./pl-words";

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
/** Which months of a period are without them. Null: none. */
export function leftOutWords(
  t: Say,
  list: LeftOut[],
  o: { place: string | null; from: string; to: string },
): string | null {
  const mine = list.filter(
    (l) => l.month >= o.from && l.month <= o.to && (o.place === null || l.location_id === o.place),
  );
  const known = mine.filter((l) => l.bills !== null);
  const months = [...new Set((known.length ? known : mine).map((l) => l.month))].sort();
  return months.length
    ? t(`links.figures.${known.length ? "leftOut" : "leftOutUnread"}`, {
        months: new Intl.ListFormat("en-GB").format(months.map(formatMonth)),
      })
    : null;
}
