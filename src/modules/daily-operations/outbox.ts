/**
 * Device outbox for checklist answers recorded without a connection.
 * See src/lib/outbox.ts for how entries are kept and replayed.
 */
import { createOutbox } from "@/lib/outbox";
import type { ResponseInput } from "./schemas";

export type OutboxEntry = ResponseInput;

const outbox = createOutbox<OutboxEntry>("fbhub.outbox.v1.");

export const readOutbox = outbox.read;
export const addToOutbox = outbox.add;
export const removeFromOutbox = outbox.remove;
/** Clears everything for a user (shared devices). */
export const clearOutbox = outbox.clear;
export const flushOutbox = outbox.flush;
