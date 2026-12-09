import "server-only";
import { throwDbError, type Supabase } from "@/core/server-action";
import { parseRecordWarnings, type RecordWarnings } from "./requests/logic";

/**
 * What a manager should see before recording leave for someone (public.leave_record_warnings,
 * which checks the caller): the person's own overlapping leave (the database refuses that, as
 * for a staff request), their unavailability on those dates, and colleagues in the same
 * department already off. Unavailability and cover never block; the manager confirms them.
 */
export async function recordWarnings(
  supabase: Supabase,
  a: {
    org: string;
    membershipId: string;
    from: string;
    to: string;
    startTime?: string | null;
    endTime?: string | null;
  },
): Promise<RecordWarnings> {
  const { data, error } = await supabase.rpc("leave_record_warnings", {
    p_org: a.org,
    p_membership: a.membershipId,
    p_from: a.from,
    p_to: a.to,
    p_start_time: a.startTime ?? null,
    p_end_time: a.endTime ?? null,
  });
  if (error) await throwDbError(error);
  return parseRecordWarnings(data);
}
