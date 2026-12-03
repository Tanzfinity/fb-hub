import type { Json } from "@/lib/supabase/database.types";

/**
 * What staff see of a published shift. Changes to a published shift are saved
 * on the row at once but only announced when the manager publishes them; until
 * then everyone except rota managers sees the version they were last told about
 * (shifts.published_version). Pure, so it can be tested and used anywhere.
 */
type Announceable = {
  membership_id?: string | null;
  department_id?: string | null;
  starts_at: string;
  ends_at: string;
  break_minutes?: number;
  role_label?: string | null;
  notes?: string | null;
  is_training?: boolean;
  changed_since_publish?: boolean | null;
  published_version?: Json | null;
};

const FIELDS = [
  "membership_id",
  "department_id",
  "starts_at",
  "ends_at",
  "break_minutes",
  "role_label",
  "notes",
  "is_training",
] as const;

export function asAnnounced<T extends Announceable>(s: T): T {
  const v = s.published_version;
  if (!s.changed_since_publish || !v || typeof v !== "object" || Array.isArray(v)) return s;
  const out = { ...s };
  for (const k of FIELDS) {
    if (k in out && k in v) (out as Record<string, unknown>)[k] = (v as Record<string, unknown>)[k];
  }
  // Timestamps in the stored version are Postgres text; normalise to ISO.
  out.starts_at = new Date(out.starts_at).toISOString();
  out.ends_at = new Date(out.ends_at).toISOString();
  return out;
}

/** PostgREST filter: shifts that are, or were last announced as, this person's. */
export const mineOrAnnouncedMine = (membershipId: string) =>
  `membership_id.eq.${membershipId},published_version->>membership_id.eq.${membershipId}`;
