/** What publish_rota_week returns: how many shifts went out, and whose shifts became open. */
export type Published = {
  count: number;
  opened: { membership_id: string; name: string | null; shifts: number }[];
};

type T = (key: "published" | "openedShifts", values: Record<string, string | number>) => string;

/** "5 shifts published. …", and the people whose shifts are open now because they cannot work them. */
export function publishedMessage(t: T, data: unknown, formerColleague: string): string {
  const { count = 0, opened = [] } = (data ?? {}) as Partial<Published>;
  const done = t("published", { count });
  if (!opened.length) return done;
  const names = opened.map((o) => `${o.name || formerColleague} (${o.shifts})`).join(", ");
  const shifts = opened.reduce((n, o) => n + o.shifts, 0);
  return `${done} ${t("openedShifts", { count: shifts, names })}`;
}
