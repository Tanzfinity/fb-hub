import { formatDateTime } from "@/core/time";
import { readingsOf, type AccountsPlace } from "./link-compare";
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
