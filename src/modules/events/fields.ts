/** Extra booking fields: pure helpers (no server code). */

export type EventField = {
  id: string;
  name: string;
  position: number;
  archived_at: string | null;
};

/** The answers that differ from when the form opened. Values are trimmed; empty becomes null. */
export function changedAnswers(
  initial: Record<string, string>,
  current: Record<string, string>,
): { field_id: string; value: string | null }[] {
  const out: { field_id: string; value: string | null }[] = [];
  for (const [fieldId, raw] of Object.entries(current)) {
    const now = raw.trim();
    const before = (initial[fieldId] ?? "").trim();
    if (now === before) continue;
    out.push({ field_id: fieldId, value: now === "" ? null : now });
  }
  return out;
}

/** Active fields in order, then archived fields that still hold an answer (retired). */
export function fieldsToShow(
  fields: EventField[],
  answers: Record<string, string>,
): (EventField & { retired: boolean })[] {
  const byPosition = [...fields].sort((a, b) => a.position - b.position);
  const active = byPosition.filter((f) => !f.archived_at).map((f) => ({ ...f, retired: false }));
  const retired = byPosition
    .filter((f) => f.archived_at && (answers[f.id] ?? "").trim() !== "")
    .map((f) => ({ ...f, retired: true }));
  return [...active, ...retired];
}
