// External-reference mapping, so a record from another system is never imported twice.
// The database enforces it (integration_external_refs is unique per connection, external type
// and external id, and integration_upsert_ref returns the record already mapped); these
// helpers also remove repeats inside one batch and tell new records from updates.
import type { IntegrationStore } from "./store.ts";
import type { ExternalRecord } from "./types.ts";

const SNAKE = /^[a-z][a-z0-9_]{1,40}$/;

export function refKey(r: Pick<ExternalRecord, "externalType" | "externalId">): string {
  return `${r.externalType}\u0000${r.externalId}`;
}

export function isValidRecord(r: ExternalRecord): boolean {
  return (
    SNAKE.test(r.externalType) &&
    SNAKE.test(r.entityType) &&
    r.externalId.length >= 1 &&
    r.externalId.length <= 200
  );
}

/** Keeps the last copy of each external record in the batch and drops invalid ones. */
export function dedupeRecords(records: readonly ExternalRecord[]): {
  records: ExternalRecord[];
  skipped: number;
} {
  const last = new Map<string, ExternalRecord>();
  let skipped = 0;
  for (const r of records) {
    if (!isValidRecord(r)) {
      skipped++;
      continue;
    }
    const k = refKey(r);
    if (last.delete(k)) skipped++;
    last.set(k, r);
  }
  return { records: [...last.values()], skipped };
}

/**
 * Maps one record during a running sync. Returns the Taventra Hub record id it belongs to and
 * whether it is new (the candidate id was taken) or already known.
 */
export async function resolveRef(
  store: IntegrationStore,
  runId: string,
  record: ExternalRecord,
  newId: () => string = () => crypto.randomUUID(),
): Promise<{ entityId: string; isNew: boolean }> {
  const candidate = newId();
  const entityId = await store.upsertRef(runId, {
    externalType: record.externalType,
    externalId: record.externalId,
    entityType: record.entityType,
    candidate,
  });
  return { entityId, isNew: entityId === candidate };
}
