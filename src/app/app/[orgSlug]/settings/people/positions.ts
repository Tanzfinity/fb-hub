import { uuidSchema } from "@/core/schemas";

type Assignment = { id: string; job_position_id: string | null };
type Position = { id: string; archived_at: string | null };
export type PositionChange = { assignmentId: string; positionId: string | null };

/**
 * Reads the "Job position" form (`position_<assignmentId>` = "" | <positionId>) against the
 * person's own assignments and the business's positions. Returns the changes to make, or null
 * when the form names something it should not (another assignment, an unknown position, or an
 * archived one that the person does not already hold). The database checks the same again.
 */
export function positionChanges(
  entries: Iterable<[string, FormDataEntryValue]>,
  assignments: Assignment[],
  positions: Position[],
): PositionChange[] | null {
  const byId = new Map(assignments.map((a) => [a.id, a]));
  const known = new Map(positions.map((p) => [p.id, p]));
  const changes: PositionChange[] = [];
  for (const [key, raw] of entries) {
    if (!key.startsWith("position_")) continue;
    const assignment = byId.get(key.slice("position_".length));
    if (!assignment) return null;
    const value = String(raw);
    const positionId = value === "" ? null : value;
    if (positionId !== null) {
      if (!uuidSchema.safeParse(positionId).success) return null;
      const position = known.get(positionId);
      if (!position) return null;
      if (position.archived_at && positionId !== assignment.job_position_id) return null;
    }
    if (positionId !== assignment.job_position_id) {
      changes.push({ assignmentId: assignment.id, positionId });
    }
  }
  return changes;
}
