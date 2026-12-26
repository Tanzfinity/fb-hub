import type { ReportFile } from "@/lib/report-file/model";

/** The database is still working the figures out for somebody else: say so, never send a file with gaps. */
export class ReportBusy extends Error {}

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
