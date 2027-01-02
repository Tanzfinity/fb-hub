import type { ReportFile } from "@/lib/report-file/model";

/** The database is still working the figures out for somebody else: say so, never send a file with gaps. */
export class ReportBusy extends Error {}

/** The period is longer than this report can show at once: say so, the earlier years are still there. */
export class ReportTooLong extends Error {
  /** The longest period in days, or null when this period only has too many records. */
  constructor(readonly maxDays: number | null = null) {
    super("report period too long");
  }
}

/** Refuses a period the report's figures can't be asked for at once. */
export function checkPeriod(maxDays: number | undefined, from: string, to: string) {
  if (!maxDays) return;
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days > maxDays) throw new ReportTooLong(maxDays);
}

/** The 503 every download gives then. */
export const busyResponse = (words: string) =>
  new Response(words, {
    status: 503,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "60" },
  });

type Asked = {
  from: string;
  to: string;
  location: string;
  locations: { id: string; name: string }[];
};

/** The name of a downloaded report and what the audit log keeps: what the file holds, not only what was asked for. */
export function downloadOf(key: string, scope: Asked, covers: ReportFile["covers"]) {
  const all = scope.location === "all";
  const [one] = scope.locations;
  const place = covers ? covers.place : all ? null : { id: one?.id ?? null, name: one?.name ?? "" };
  const { from, to } = covers ?? scope;
  return {
    slug: `${key}-${place ? place.name : "all-properties"}-${from}-to-${to}`
      .replace(/[^a-z0-9]+/gi, "-")
      .toLowerCase(),
    detail: { from, to, locationId: place?.id ?? null },
  };
}
