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

function readJson(value: FormDataEntryValue | null): unknown {
  try {
    return JSON.parse(String(value ?? ""));
  } catch {
    return null;
  }
}

/**
 * The extra-detail answers a form posted, or null when it posted none (the business has no
 * extra fields, so the form had no extra details section): there is then nothing to save.
 * Unreadable JSON comes back as null for validation to reject.
 */
export function postedAnswers(
  fd: Pick<FormData, "get">,
): { answers: unknown; answersInitial: unknown } | null {
  const answers = fd.get("answers");
  if (answers === null) return null;
  return { answers: readJson(answers), answersInitial: readJson(fd.get("answersInitial") ?? "{}") };
}
