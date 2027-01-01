import { tellStuck } from "./stuck";

/** An entry on the device, with what the server said if it was refused and kept. */
export type Kept<T> = T & { refused?: string };

/**
 * Device outbox for records made without a connection.
 *
 * Each entry carries a client-generated id (idempotency key) and the time it was
 * recorded on the device, so replaying it later cannot create duplicates and
 * keeps the true time. Stored in localStorage, one list per user and purpose.
 */
export type Outbox<T extends { clientId: string }> = {
  /** `refused`: what the server said. Only where refused entries are kept. */
  read(userId: string): Kept<T>[];
  add(userId: string, entry: T): void;
  remove(userId: string, clientId: string): void;
  clear(userId: string): void;
  /** Lets a refused entry be sent again with the next flush. */
  retry(userId: string, clientId: string): void;
  /**
   * Sends queued entries in order. Stops at the first network failure (the send
   * throws) or at a passing server failure (`retry`), so nothing is lost and order
   * is kept. Entries the server refuses for a reason are reported back, and dropped; with `keepRefused` they stay on
   * the device and are not sent again until the person says so. `remaining` counts what still waits to be sent.
   * A record of a business the person is not in any more ("not found") is refused too, with an empty `error`.
   * Overlapping flushes for the same user send each entry once.
   */
  flush(
    userId: string,
    send: (entry: T) => Promise<{ ok: boolean; error?: string; retry?: boolean }>,
  ): Promise<{ sent: number; rejected: { entry: T; error: string }[]; remaining: number }>;
};

/** Next's "not found", thrown by the action: the person has left that business, so it will never be saved. */
const isNotFound = (error: unknown) =>
  String((error as { digest?: unknown })?.digest).startsWith("NEXT_HTTP_ERROR_FALLBACK");

export function createOutbox<T extends { clientId: string }>(
  prefix: string,
  { keepRefused = false }: { keepRefused?: boolean } = {},
): Outbox<T> {
  const key = (userId: string) => `${prefix}${userId}`;
  const inFlight = new Map<string, Promise<unknown>>();

  function read(userId: string): Kept<T>[] {
    try {
      const raw = localStorage.getItem(key(userId));
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? (parsed as Kept<T>[]) : [];
    } catch {
      return [];
    }
  }

  function write(userId: string, entries: Kept<T>[]) {
    try {
      if (entries.length === 0) localStorage.removeItem(key(userId));
      else localStorage.setItem(key(userId), JSON.stringify(entries));
    } catch {
      // Storage full or blocked: the UI keeps showing the item as unsent.
    }
  }

  const remove = (userId: string, clientId: string) =>
    write(
      userId,
      read(userId).filter((e) => e.clientId !== clientId),
    );

  const waiting = (userId: string) => read(userId).filter((e) => e.refused === undefined);
  const mark = (userId: string, clientId: string, refused: string | undefined) =>
    write(
      userId,
      read(userId).map((e) => (e.clientId === clientId ? { ...e, refused } : e)),
    );

  return {
    read,
    retry: (userId, clientId) => mark(userId, clientId, undefined),
    add(userId, entry) {
      write(userId, [...read(userId).filter((e) => e.clientId !== entry.clientId), entry]);
    },
    remove,
    clear: (userId) => write(userId, []),
    async flush(userId, send) {
      const running = inFlight.get(userId);
      if (running) {
        await running.catch(() => undefined);
        return { sent: 0, rejected: [], remaining: waiting(userId).length };
      }
      const run = (async () => {
        let sent = 0;
        const rejected: { entry: T; error: string }[] = [];
        for (const entry of waiting(userId)) {
          let result: { ok: boolean; error?: string; retry?: boolean };
          try {
            result = await send(entry);
          } catch (error) {
            tellStuck(error);
            if (!isNotFound(error)) break; // still offline
            result = { ok: false };
          }
          if (!result.ok && result.retry) break; // server briefly unavailable: keep it
          if (!result.ok && keepRefused) mark(userId, entry.clientId, result.error ?? "");
          else remove(userId, entry.clientId);
          if (result.ok) sent += 1;
          else rejected.push({ entry, error: result.error ?? "" });
        }
        return { sent, rejected, remaining: waiting(userId).length };
      })();
      inFlight.set(userId, run);
      try {
        return await run;
      } finally {
        inFlight.delete(userId);
      }
    },
  };
}
