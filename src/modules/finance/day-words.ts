import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import type { DayStop } from "./day-close";
import type { Say } from "./pl-words";

/** The words of a day: amounts to the penny, because a till is counted to the penny. Pure. */

/** "£6,250", "£33.33", "−£7.50". */
export function exact(pence: number): string {
  const words = formatPence(Math.abs(pence)).replace(/\.00$/, "");
  return pence < 0 ? `\u2212${words}` : words;
}

const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });
/** "Friday 13/11/2026". */
export const dayName = (day: string) =>
  `${WEEKDAY.format(new Date(`${day}T12:00:00Z`))} ${formatDate(day)}`;
/** "Friday 13/11". */
export const shortDay = (day: string) => dayName(day).slice(0, -5);

/** "£10 short", "£5 over", "£0", or that it is not known. */
export function differenceWords(t: Say, pence: number | null): string {
  if (pence === null) return t("notKnown");
  if (pence === 0) return "£0";
  return t(pence < 0 ? "short" : "over", { amount: exact(Math.abs(pence)) });
}

/** One thing that stops a day: "The VAT on rooms is missing". */
export const stopWords = (t: Say, s: DayStop) =>
  t(`stops.${s.code}`, {
    name: s.name ?? "",
    stream: s.stream ? t(`streams.${s.stream}`) : "",
    kind: s.kind ? t(`payKinds.${s.kind}`) : "",
  });
