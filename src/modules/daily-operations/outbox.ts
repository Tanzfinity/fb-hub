/**
 * Device outbox for checklist answers recorded without a connection.
 *
 * Each answer carries a client-generated id (idempotency key) and the time it
 * was recorded on the device, so replaying it later cannot create duplicates
 * and keeps the true completion time. Stored in localStorage, per user.
 */
import type { ResponseInput } from "./schemas";

const KEY_PREFIX = "fbhub.outbox.v1.";

export type OutboxEntry = ResponseInput;

function key(userId: string) {
  return `${KEY_PREFIX}${userId}`;
}

export function readOutbox(userId: string): OutboxEntry[] {
  try {
    const raw = localStorage.getItem(key(userId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as OutboxEntry[]) : [];
  } catch {
    return [];
  }
}

function write(userId: string, entries: OutboxEntry[]) {
  try {
    if (entries.length === 0) localStorage.removeItem(key(userId));
    else localStorage.setItem(key(userId), JSON.stringify(entries));
  } catch {
    // Storage full or blocked: the UI keeps showing the item as unsent.
  }
}

export function addToOutbox(userId: string, entry: OutboxEntry) {
  const entries = readOutbox(userId).filter((e) => e.clientId !== entry.clientId);
  write(userId, [...entries, entry]);
}

export function removeFromOutbox(userId: string, clientId: string) {
  write(
    userId,
    readOutbox(userId).filter((e) => e.clientId !== clientId),
  );
}

/** Clears everything for a user (called on sign-out and shared devices). */
export function clearOutbox(userId: string) {
  write(userId, []);
}

/**
 * Sends queued answers in order. Stops at the first network failure so order is
 * kept. Answers the server rejects for a reason (e.g. run already completed) are
 * dropped and reported back.
 */
export async function flushOutbox(
  userId: string,
  send: (entry: OutboxEntry) => Promise<{ ok: boolean; error?: string }>,
): Promise<{ sent: number; rejected: { entry: OutboxEntry; error: string }[]; remaining: number }> {
  let sent = 0;
  const rejected: { entry: OutboxEntry; error: string }[] = [];
  for (const entry of readOutbox(userId)) {
    let result: { ok: boolean; error?: string };
    try {
      result = await send(entry);
    } catch {
      break; // still offline
    }
    removeFromOutbox(userId, entry.clientId);
    if (result.ok) sent += 1;
    else rejected.push({ entry, error: result.error ?? "" });
  }
  return { sent, rejected, remaining: readOutbox(userId).length };
}
