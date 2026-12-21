/**
 * Device outbox for records made without a connection.
 *
 * Each entry carries a client-generated id (idempotency key) and the time it was
 * recorded on the device, so replaying it later cannot create duplicates and
 * keeps the true time. Stored in localStorage, one list per user and purpose.
 */
export type Outbox<T extends { clientId: string }> = {
  read(userId: string): T[];
  add(userId: string, entry: T): void;
  remove(userId: string, clientId: string): void;
  clear(userId: string): void;
  /**
   * Sends queued entries in order. Stops at the first network failure (the send
   * throws) or at a passing server failure (`retry`), so nothing is lost and order
   * is kept. Entries the server refuses for a reason are dropped and reported back.
   * Overlapping flushes for the same user send each entry once.
   */
  flush(
    userId: string,
    send: (entry: T) => Promise<{ ok: boolean; error?: string; retry?: boolean }>,
  ): Promise<{ sent: number; rejected: { entry: T; error: string }[]; remaining: number }>;
};

export function createOutbox<T extends { clientId: string }>(prefix: string): Outbox<T> {
  const key = (userId: string) => `${prefix}${userId}`;
  const inFlight = new Map<string, Promise<unknown>>();

  function read(userId: string): T[] {
    try {
      const raw = localStorage.getItem(key(userId));
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }

  function write(userId: string, entries: T[]) {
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

  return {
    read,
    add(userId, entry) {
      write(userId, [...read(userId).filter((e) => e.clientId !== entry.clientId), entry]);
    },
    remove,
    clear: (userId) => write(userId, []),
    async flush(userId, send) {
      const running = inFlight.get(userId);
      if (running) {
        await running.catch(() => undefined);
        return { sent: 0, rejected: [], remaining: read(userId).length };
      }
      const run = (async () => {
        let sent = 0;
        const rejected: { entry: T; error: string }[] = [];
        for (const entry of read(userId)) {
          let result: { ok: boolean; error?: string; retry?: boolean };
          try {
            result = await send(entry);
          } catch {
            break; // still offline
          }
          if (!result.ok && result.retry) break; // server briefly unavailable: keep it
          remove(userId, entry.clientId);
          if (result.ok) sent += 1;
          else rejected.push({ entry, error: result.error ?? "" });
        }
        return { sent, rejected, remaining: read(userId).length };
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
