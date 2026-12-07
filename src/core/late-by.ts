/** How late something is: a duration, so time zones do not matter. Null when it is not late. */
export type Late = { unit: "underHour" | "hours" | "days"; n: number };

const HOUR = 3_600_000;

/** Under an hour, whole hours below 48, then whole days. Null with no due time or before it. */
export function lateBy(dueIso: string | null, now: number): Late | null {
  if (!dueIso) return null;
  const ms = now - Date.parse(dueIso);
  if (!(ms > 0)) return null;
  if (ms < HOUR) return { unit: "underHour", n: 0 };
  const hours = Math.floor(ms / HOUR);
  return hours < 48 ? { unit: "hours", n: hours } : { unit: "days", n: Math.floor(hours / 24) };
}

/** The words for how late ("3 h late", "2 days late"), from the `common.late` messages. */
export function formatLate(
  late: Late,
  t: (key: `late.${Late["unit"]}`, values: { n: number }) => string,
): string {
  return t(`late.${late.unit}`, { n: late.n });
}

/** "Overdue · 3 h late": the word first, so a red row always says why it is red. */
export function overdueLabel(
  late: Late,
  t: (
    key: `late.${Late["unit"]}` | "late.overdue",
    values: { n: number } | { late: string },
  ) => string,
): string {
  return t("late.overdue", { late: formatLate(late, (k, v) => t(k, v)) });
}
