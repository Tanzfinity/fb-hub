import { createOutbox } from "@/lib/outbox";
import type { CountPayload } from "./till-count";

/** Counts made without a connection, kept on this phone with the time they were made. The database stores each one once. */
export type CountEntry = {
  clientId: string;
  orgSlug: string;
  till: string;
  tillName: string;
  day: string;
  countedAt: string;
  payload: CountPayload;
};
export const countOutbox = createOutbox<CountEntry>("fbhub.till-counts.v1.");
