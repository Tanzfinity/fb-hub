/** Room events the housekeeping report lists. */
export const HOUSEKEEPING_REPORT_KINDS = [
  "clean_finished",
  "inspected",
  "sent_back",
  "service",
  "fault_reported",
] as const;

type Event = { kind: string; to_value: string | null; mt_job_id: string | null };

/**
 * The "What happened" message key for a room event and whether it is a problem (red).
 * `lateAfter` is the check-in time a clean finished after, or null when it was on time.
 */
export function housekeepingWhat(
  e: Event,
  lateAfter: string | null,
): { key: string; bad: boolean } {
  switch (e.kind) {
    case "clean_finished":
      return lateAfter
        ? { key: "event.cleanedLate", bad: true }
        : { key: "event.clean_finished", bad: false };
    case "service":
      if (e.to_value === "out_of_order")
        return { key: e.mt_job_id ? "event.outOfOrderJob" : "event.outOfOrder", bad: true };
      if (e.to_value === "in_service") return { key: "event.backInService", bad: false };
      return { key: "event.outOfService", bad: false };
    case "fault_reported":
    case "sent_back":
      return { key: `event.${e.kind}`, bad: true };
    default:
      return { key: `event.${e.kind}`, bad: false };
  }
}
