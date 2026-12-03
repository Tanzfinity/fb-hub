/**
 * Device outbox for temperature readings and cleaning sign-offs made without a
 * connection (Phase 5c). Entries keep the time they were made on the device; the
 * database accepts device times up to 72 hours old and refuses clocks that are
 * more than 5 minutes ahead.
 */
import { createOutbox } from "@/lib/outbox";

export type TemperatureEntry = {
  kind: "temperature";
  clientId: string;
  orgSlug: string;
  equipmentId: string;
  equipmentName: string;
  reading: string;
  actionTaken: string;
  recordedAt: string;
  photoPath?: string | null;
};

export type CleaningEntry = {
  kind: "cleaning";
  clientId: string;
  orgSlug: string;
  taskId: string;
  title: string;
  periodStart: string;
  note: string;
  signedAt: string;
  photoPath?: string | null;
};

export type FoodSafetyEntry = TemperatureEntry | CleaningEntry;

export const foodSafetyOutbox = createOutbox<FoodSafetyEntry>("fbhub.fs-outbox.v1.");

/** Fired on window when the outbox changes, so the sync banner can update. */
export const OUTBOX_EVENT = "fbhub:fs-outbox";

export function queueFoodSafetyEntry(userId: string, entry: FoodSafetyEntry) {
  foodSafetyOutbox.add(userId, entry);
  window.dispatchEvent(new Event(OUTBOX_EVENT));
}
